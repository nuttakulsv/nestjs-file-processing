import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { AppModule } from '../examples/basic/src/app.module.js';
import { fixture, gpsOf } from './helpers.js';

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
}

async function waitForJob(app: INestApplication, id: string) {
  for (let i = 0; i < 100; i++) {
    const { body } = await request(app.getHttpServer()).get(`/jobs/${id}`).expect(200);
    if (body.status === 'completed' || body.status === 'failed') return body;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('job did not finish');
}

describe('example app (e2e)', () => {
  let app: INestApplication;
  let uploadDir: string;

  beforeAll(async () => {
    uploadDir = await mkdtemp(join(tmpdir(), 'nfp-e2e-'));
    process.env.UPLOAD_DIR = uploadDir;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await rm(uploadDir, { recursive: true, force: true });
    delete process.env.UPLOAD_DIR;
  });

  beforeEach(async () => {
    await rm(uploadDir, { recursive: true, force: true });
  });

  describe('POST /avatars', () => {
    it('stores a sanitized original plus variants and keeps the Thai file name', async () => {
      const res = await request(app.getHttpServer())
        .post('/avatars')
        .attach('file', fixture('photo-gps.jpg'), 'รูปโปรไฟล์ ของฉัน.jpg')
        .expect(201);

      expect(res.body).toMatchObject({
        profile: 'avatar',
        field: 'file',
        originalName: 'รูปโปรไฟล์ ของฉัน.jpg',
        mimeType: 'image/jpeg',
        ext: 'jpg',
        width: 800,
        height: 1200,
        variants: {
          thumb: { mimeType: 'image/webp', width: 128, height: 128 },
          medium: { mimeType: 'image/webp', width: 640, height: 960 },
        },
      });
      expect(res.body.key).toMatch(/^avatar\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.jpg$/);
      expect(res.body.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(res.body.lqip).toMatch(/^data:image\/webp;base64,/);
      expect(await listFiles(uploadDir)).toHaveLength(3);

      const original = await request(app.getHttpServer())
        .get(`/files/${res.body.key}`)
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200)
        .expect('Content-Type', 'image/jpeg')
        .expect('X-Content-Type-Options', 'nosniff');
      const meta = await sharp(original.body as Buffer).metadata();
      expect(meta.exif).toBeUndefined();
      expect(gpsOf(meta.exif)).toBeUndefined();
    });

    it('rejects a zip renamed to .png with 415 and stores nothing', async () => {
      const res = await request(app.getHttpServer())
        .post('/avatars')
        .attach('file', fixture('archive.png'), { filename: 'cat.png', contentType: 'image/png' })
        .expect(415);
      expect(res.body.message).toBe('File type application/zip is not allowed');
      expect(await listFiles(uploadDir)).toEqual([]);
    });

    it('rejects files over the limit with 413 and leaves no partial file', async () => {
      const big = Buffer.concat([fixture('logo.png'), Buffer.alloc(6 * 1024 * 1024)]);
      const res = await request(app.getHttpServer())
        .post('/avatars')
        .attach('file', big, 'big.png')
        .expect(413);
      expect(res.body.message).toBe('File is larger than 5 MB');
      expect(await listFiles(uploadDir)).toEqual([]);
    });

    it('rejects a request whose Content-Length is already too large', async () => {
      const res = await request(app.getHttpServer())
        .post('/avatars')
        .set('Content-Type', 'multipart/form-data; boundary=x')
        .set('Content-Length', String(100 * 1024 * 1024))
        .send('')
        .catch((err: { response?: request.Response }) => err.response);
      expect(res?.status).toBe(413);
    });

    it('returns 400 for a missing file, a wrong field and a non-multipart body', async () => {
      const server = app.getHttpServer();
      const missing = await request(server).post('/avatars').field('note', 'hi').expect(400);
      expect(missing.body.message).toBe('Missing file in field "file"');

      const wrong = await request(server)
        .post('/avatars')
        .attach('photo', fixture('logo.png'), 'logo.png')
        .expect(400);
      expect(wrong.body.message).toBe('Unexpected file field "photo"');

      await request(server).post('/avatars').send({ file: 'x' }).expect(400);
    });

    it('returns 400 for a malformed multipart body', async () => {
      await request(app.getHttpServer())
        .post('/avatars')
        .set('Content-Type', 'multipart/form-data; boundary=abc')
        .send('--abc\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\n\r\nnope')
        .expect(400);
      expect(await listFiles(uploadDir)).toEqual([]);
    });
  });

  describe('POST /documents', () => {
    it('accepts several files and enforces maxFiles', async () => {
      const server = app.getHttpServer();
      const ok = await request(server)
        .post('/documents')
        .field('note', 'ใบเสร็จเดือนกันยายน')
        .attach('files', fixture('invoice.pdf'), 'ใบแจ้งหนี้.pdf')
        .attach('files', fixture('logo.png'), 'logo.png')
        .expect(201);
      expect(ok.body.count).toBe(2);
      expect(ok.body.note).toBe('ใบเสร็จเดือนกันยายน');
      expect(ok.body.documents.map((d: { mimeType: string }) => d.mimeType)).toEqual([
        'application/pdf',
        'image/png',
      ]);

      await rm(uploadDir, { recursive: true, force: true });
      let tooMany = request(server).post('/documents');
      for (let i = 0; i < 6; i++)
        tooMany = tooMany.attach('files', fixture('invoice.pdf'), `${i}.pdf`);
      const res = await tooMany.expect(400);
      expect(res.body.message).toBe('Too many files, at most 5 allowed');
      expect(await listFiles(uploadDir)).toEqual([]);
    });
  });

  describe('GET /files/*', () => {
    it('refuses traversal and unknown keys', async () => {
      const server = app.getHttpServer();
      await request(server).get('/files/..%2f..%2fpackage.json').expect(400);
      await request(server).get('/files/avatar/2026/10/nope.jpg').expect(404);
    });
  });

  describe('POST /imports/customers', () => {
    it.each([
      ['customers-windows-874.csv', 8, 4],
      ['customers-utf8.csv', 8, 4],
      ['customers.xlsx', 9, 4],
    ])('imports %s in a background job', async (name, total, valid) => {
      const server = app.getHttpServer();
      const started = await request(server)
        .post('/imports/customers')
        .attach('file', fixture(name), name)
        .expect(201);
      expect(started.body.status).toBe(`/jobs/${started.body.jobId}`);

      const job = await waitForJob(app, started.body.jobId);
      expect(job).toMatchObject({
        status: 'completed',
        progress: 100,
        result: { total, valid, invalid: total - valid, imported: valid },
      });

      const csv = await request(server).get(`/jobs/${job.id}/errors.csv`).expect(200);
      expect(csv.headers['content-type']).toBe('text/csv; charset=utf-8');
      expect(csv.text.startsWith('\uFEFFrow,column,message')).toBe(true);
      expect(csv.text).toContain('อีเมลไม่ถูกต้อง');
      expect(await listFiles(uploadDir)).toEqual([]);
    });

    it('streams job state over SSE until it finishes', async () => {
      const server = app.getHttpServer();
      const started = await request(server)
        .post('/imports/customers')
        .attach('file', fixture('customers-utf8.csv'), 'customers.csv')
        .expect(201);
      const sse = await request(server).get(`/jobs/${started.body.jobId}/events`).expect(200);
      expect(sse.headers['content-type']).toContain('text/event-stream');
      const events = sse.text
        .split('\n')
        .filter((line) => line.startsWith('data: '))
        .map((line) => JSON.parse(line.slice(6)));
      expect(events.at(-1)).toMatchObject({ status: 'completed', progress: 100 });
    });

    it('returns 404 for unknown jobs', async () => {
      await request(app.getHttpServer()).get('/jobs/unknown').expect(404);
      await request(app.getHttpServer()).get('/jobs/unknown/events').expect(404);
    });
  });
});
