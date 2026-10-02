import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { mockClient } from 'aws-sdk-client-mock';
import { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { S3Storage } from 'nestjs-file-processing/s3';

const client = new S3Client({
  region: 'ap-southeast-1',
  credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
});
const s3 = mockClient(client);
const storage = new S3Storage({ client, bucket: 'uploads', keyPrefix: 'app/' });

describe('S3Storage', () => {
  beforeEach(() => s3.reset());

  it('uploads small bodies with a single PutObject', async () => {
    s3.on(PutObjectCommand).resolves({});
    await storage.put('avatar/2026/10/a.webp', Buffer.from('img'), { contentType: 'image/webp' });
    const [call] = s3.commandCalls(PutObjectCommand);
    expect(call!.args[0].input).toMatchObject({
      Bucket: 'uploads',
      Key: 'app/avatar/2026/10/a.webp',
      ContentType: 'image/webp',
    });
  });

  it('switches to multipart for large streams', async () => {
    s3.on(CreateMultipartUploadCommand).resolves({ UploadId: 'u1' });
    s3.on(UploadPartCommand).resolves({ ETag: '"etag"' });
    s3.on(CompleteMultipartUploadCommand).resolves({});
    const big = Readable.from([Buffer.alloc(6 * 1024 * 1024), Buffer.alloc(6 * 1024 * 1024)]);
    await new S3Storage({ client, bucket: 'uploads', partSize: 5 * 1024 * 1024 }).put(
      'big.bin',
      big,
      {
        contentType: 'application/octet-stream',
      },
    );
    expect(s3.commandCalls(UploadPartCommand)).toHaveLength(3);
    expect(s3.commandCalls(CompleteMultipartUploadCommand)).toHaveLength(1);
  });

  it('aborts the multipart upload when the body fails', async () => {
    s3.on(CreateMultipartUploadCommand).resolves({ UploadId: 'u2' });
    s3.on(UploadPartCommand).resolves({ ETag: '"etag"' });
    s3.on(AbortMultipartUploadCommand).resolves({});
    const failing = new Readable({
      read() {
        this.push(Buffer.alloc(6 * 1024 * 1024));
        this.destroy(new Error('client went away'));
      },
    });
    await expect(
      new S3Storage({ client, bucket: 'uploads', partSize: 5 * 1024 * 1024 }).put(
        'x.bin',
        failing,
        {
          contentType: 'application/octet-stream',
        },
      ),
    ).rejects.toThrow('client went away');
    expect(s3.commandCalls(AbortMultipartUploadCommand)).toHaveLength(1);
  });

  it('reads objects and maps NoSuchKey to 404', async () => {
    s3.on(GetObjectCommand, { Key: 'app/a.csv' }).resolves({
      Body: Readable.from([Buffer.from('a,b\n')]) as never,
      ContentType: 'text/csv',
      ContentLength: 4,
    });
    s3.on(GetObjectCommand, { Key: 'app/missing.csv' }).rejects(
      new NoSuchKey({ message: 'nope', $metadata: {} }),
    );
    const file = await storage.get('a.csv');
    expect(file).toMatchObject({ contentType: 'text/csv', size: 4 });
    expect(await text(file.body)).toBe('a,b\n');
    await expect(storage.get('missing.csv')).rejects.toMatchObject({ status: 404 });
  });

  it('deletes and presigns with the key prefix', async () => {
    s3.on(DeleteObjectCommand).resolves({});
    await storage.delete('a.csv');
    expect(s3.commandCalls(DeleteObjectCommand)[0]!.args[0].input.Key).toBe('app/a.csv');

    const url = new URL(await storage.url('a.csv', 60));
    expect(url.pathname).toBe('/app/a.csv');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('60');
  });

  it('refuses unsafe keys', async () => {
    await expect(storage.get('../etc/passwd')).rejects.toMatchObject({ status: 400 });
  });
});
