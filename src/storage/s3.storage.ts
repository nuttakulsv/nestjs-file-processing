import {
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  type S3Client,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { NotFoundException } from '@nestjs/common';
import type { Readable } from 'node:stream';
import { assertSafeKey, type FileStorage, type StoredBody } from './storage.js';

export interface S3StorageOptions {
  client: S3Client;
  bucket: string;
  /** Prepended to every key, e.g. "uploads/". */
  keyPrefix?: string;
  /** Multipart part size in bytes. Default 8MB (S3 minimum is 5MB). */
  partSize?: number;
  /** Parallel part uploads per file. Default 4. */
  queueSize?: number;
  /** Lifetime of presigned GET URLs. Default 900 seconds. */
  urlExpiresIn?: number;
}

export class S3Storage implements FileStorage {
  constructor(private readonly options: S3StorageOptions) {}

  async put(key: string, body: Readable | Buffer, meta: { contentType: string }): Promise<void> {
    await new Upload({
      client: this.options.client,
      params: {
        Bucket: this.options.bucket,
        Key: this.key(key),
        Body: body,
        ContentType: meta.contentType,
      },
      partSize: this.options.partSize ?? 8 * 1024 * 1024,
      queueSize: this.options.queueSize ?? 4,
    }).done();
  }

  async get(key: string): Promise<StoredBody> {
    try {
      const res = await this.options.client.send(
        new GetObjectCommand({ Bucket: this.options.bucket, Key: this.key(key) }),
      );
      return {
        body: res.Body as Readable,
        contentType: res.ContentType,
        size: res.ContentLength,
      };
    } catch (err) {
      if (err instanceof NoSuchKey) throw new NotFoundException('File not found');
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    await this.options.client.send(
      new DeleteObjectCommand({ Bucket: this.options.bucket, Key: this.key(key) }),
    );
  }

  url(key: string, expiresInSeconds = this.options.urlExpiresIn ?? 900): Promise<string> {
    return getSignedUrl(
      this.options.client,
      new GetObjectCommand({ Bucket: this.options.bucket, Key: this.key(key) }),
      { expiresIn: expiresInSeconds },
    );
  }

  private key(key: string): string {
    assertSafeKey(key);
    return (this.options.keyPrefix ?? '') + key;
  }
}
