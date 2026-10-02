import { BadRequestException } from '@nestjs/common';
import type { Readable } from 'node:stream';

export interface StoredBody {
  body: Readable;
  contentType?: string;
  size?: number;
}

export interface FileStorage {
  put(key: string, body: Readable | Buffer, meta: { contentType: string }): Promise<void>;
  get(key: string): Promise<StoredBody>;
  delete(key: string): Promise<void>;
  /** Signed URL for direct download. Storages without one are served through the app. */
  url?(key: string, expiresInSeconds?: number): Promise<string>;
}

const SAFE_KEY = /^[\w-]+(?:\.[\w-]+)*(?:\/[\w-]+(?:\.[\w-]+)*)*$/;

export function assertSafeKey(key: string): void {
  if (key.length > 512 || !SAFE_KEY.test(key)) throw new BadRequestException('Invalid file key');
}
