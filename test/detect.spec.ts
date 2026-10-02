import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detectType, LocalStorage, parseSize } from '../src/index.js';
import { isAccepted, sanitizeFilename } from '../src/detect.js';
import { fixture } from './helpers.js';

describe('parseSize', () => {
  it('parses binary units', () => {
    expect(parseSize('5MB')).toBe(5 * 1024 * 1024);
    expect(parseSize('64 kb')).toBe(64 * 1024);
    expect(parseSize('1.5GB')).toBe(1.5 * 1024 ** 3);
    expect(parseSize(42)).toBe(42);
  });

  it('rejects nonsense', () => {
    expect(() => parseSize('five megs')).toThrow('Invalid size');
  });
});

describe('detectType', () => {
  it('trusts bytes, not the file name', async () => {
    expect(await detectType(fixture('archive.png'), 'archive.png')).toEqual({
      mime: 'application/zip',
      ext: 'zip',
    });
    expect((await detectType(fixture('photo-gps.jpg'), 'photo.png')).mime).toBe('image/jpeg');
    expect((await detectType(fixture('customers.xlsx'), 'x.bin')).ext).toBe('xlsx');
  });

  it('accepts text as CSV only when it is text and named .csv', async () => {
    const csv = fixture('customers-windows-874.csv');
    expect(await detectType(csv, 'ลูกค้า.csv')).toEqual({ mime: 'text/csv', ext: 'csv' });
    expect(await detectType(csv, 'notes.txt')).toEqual({ mime: 'text/plain', ext: 'txt' });
    expect((await detectType(Buffer.from([0, 1, 2, 3]), 'evil.csv')).mime).toBe(
      'application/octet-stream',
    );
  });
});

describe('isAccepted', () => {
  it('matches exact types and wildcards', () => {
    expect(isAccepted(['image/*'], 'image/webp')).toBe(true);
    expect(isAccepted(['image/png'], 'image/jpeg')).toBe(false);
    expect(isAccepted(['application/pdf'], 'application/pdf')).toBe(true);
  });
});

describe('sanitizeFilename', () => {
  it('keeps Thai names and strips paths and control characters', () => {
    expect(sanitizeFilename('../../etc/รูปโปรไฟล์.png')).toBe('รูปโปรไฟล์.png');
    expect(sanitizeFilename('C:\\Users\\a\\สลิป\u0000.jpg')).toBe('สลิป.jpg');
    expect(sanitizeFilename('')).toBe('file');
  });
});

describe('LocalStorage', () => {
  let root: string;
  let storage: LocalStorage;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'nfp-local-'));
    storage = new LocalStorage({ root });
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('round-trips a file', async () => {
    await storage.put('a/b/c.pdf', fixture('invoice.pdf'), { contentType: 'application/pdf' });
    const { body, size, contentType } = await storage.get('a/b/c.pdf');
    expect(size).toBe(fixture('invoice.pdf').length);
    expect(contentType).toBe('application/pdf');
    body.destroy();
    await storage.delete('a/b/c.pdf');
    await expect(storage.get('a/b/c.pdf')).rejects.toThrow('File not found');
  });

  it.each(['../secret', '/etc/passwd', 'a/../../b', 'a//b', 'a/./b', 'C:\\x', ''])(
    'rejects unsafe key %j',
    async (key) => {
      await expect(storage.get(key)).rejects.toThrow('Invalid file key');
      await expect(
        storage.put(key, Buffer.from('x'), { contentType: 'text/plain' }),
      ).rejects.toThrow('Invalid file key');
    },
  );
});
