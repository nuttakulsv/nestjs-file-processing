import { fileTypeFromBuffer } from 'file-type';

export const SAMPLE_BYTES = 16 * 1024;

export interface DetectedType {
  mime: string;
  ext: string;
}

const EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  tif: 'image/tiff',
  pdf: 'application/pdf',
  zip: 'application/zip',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  csv: 'text/csv',
  txt: 'text/plain',
  json: 'application/json',
  mp4: 'video/mp4',
};

export function mimeFromExt(ext: string): string {
  return EXT_MIME[ext.toLowerCase()] ?? 'application/octet-stream';
}

/**
 * Detects the type from the leading bytes only. Text formats have no magic number, so
 * a sample without binary bytes is reported as CSV when the client called it CSV,
 * otherwise as plain text.
 */
export async function detectType(sample: Buffer, claimedName: string): Promise<DetectedType> {
  const found = await fileTypeFromBuffer(sample);
  if (found) return { mime: found.mime, ext: found.ext };
  if (sample.length === 0 || !looksLikeText(sample)) {
    return { mime: 'application/octet-stream', ext: 'bin' };
  }
  return /\.csv$/i.test(claimedName)
    ? { mime: 'text/csv', ext: 'csv' }
    : { mime: 'text/plain', ext: 'txt' };
}

function looksLikeText(sample: Buffer): boolean {
  for (const byte of sample) {
    if (byte < 0x09 || (byte > 0x0d && byte < 0x20 && byte !== 0x1b)) return false;
  }
  return true;
}

export function isAccepted(accept: string[], mime: string): boolean {
  return accept.some((pattern) =>
    pattern.endsWith('/*') ? mime.startsWith(pattern.slice(0, -1)) : pattern === mime,
  );
}

const UNITS: Record<string, number> = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 };

export function parseSize(size: number | string): number {
  if (typeof size === 'number') return size;
  const match = /^\s*(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)?\s*$/i.exec(size);
  if (!match) throw new Error(`Invalid size: "${size}"`);
  return Math.floor(Number(match[1]) * UNITS[(match[2] ?? 'b').toLowerCase()]!);
}

export function sanitizeFilename(name: string): string {
  const base = name.normalize('NFC').split(/[/\\]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').trim();
  return clean.slice(0, 255) || 'file';
}
