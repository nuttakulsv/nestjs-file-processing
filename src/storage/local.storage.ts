import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { mimeFromExt } from '../detect.js';
import { assertSafeKey, type FileStorage, type StoredBody } from './storage.js';

export class LocalStorage implements FileStorage {
  readonly root: string;

  constructor(options: { root: string }) {
    this.root = resolve(options.root);
  }

  async put(key: string, body: Readable | Buffer, _meta?: { contentType: string }): Promise<void> {
    const path = this.path(key);
    await mkdir(dirname(path), { recursive: true });
    const tmp = `${path}.${randomUUID()}.part`;
    try {
      const source = Buffer.isBuffer(body) ? Readable.from([body]) : body;
      await pipeline(source, createWriteStream(tmp, { flags: 'wx' }));
      await rename(tmp, path);
    } catch (err) {
      await rm(tmp, { force: true });
      throw err;
    }
  }

  async get(key: string): Promise<StoredBody> {
    const path = this.path(key);
    const info = await stat(path).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') throw new NotFoundException('File not found');
      throw err;
    });
    if (!info.isFile()) throw new NotFoundException('File not found');
    return {
      body: createReadStream(path),
      size: info.size,
      contentType: mimeFromExt(extname(path).slice(1)),
    };
  }

  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }

  private path(key: string): string {
    assertSafeKey(key);
    const path = resolve(this.root, key);
    if (!path.startsWith(this.root + sep)) throw new NotFoundException('File not found');
    return path;
  }
}
