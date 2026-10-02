import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import busboy from 'busboy';
import { createHash, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable, Transform } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { detectType, isAccepted, parseSize, SAMPLE_BYTES, sanitizeFilename } from './detect.js';
import { imageExt, imageMime, PROCESSABLE_IMAGES, processImage } from './image.js';
import {
  FILE_PROCESSING_OPTIONS,
  type FileProcessingOptions,
  type IncomingFile,
  type StoredFile,
  type StoredObject,
  type UploadProfile,
} from './options.js';
import { importSpreadsheet, type ImportOptions, type ImportResult } from './spreadsheet.js';
import type { FileStorage, StoredBody } from './storage/storage.js';

const MULTIPART_OVERHEAD = 1024 * 1024;

export interface UploadResult {
  files: StoredFile[];
  fields: Record<string, string>;
}

@Injectable()
export class FileProcessingService {
  private readonly uploads = new WeakMap<
    IncomingMessage,
    { profile: string; result: Promise<UploadResult> }
  >();

  constructor(@Inject(FILE_PROCESSING_OPTIONS) private readonly options: FileProcessingOptions) {
    for (const [name, profile] of Object.entries(options.profiles)) {
      if (!profile.accept?.length) {
        throw new Error(`Profile "${name}" needs at least one accepted type`);
      }
      parseSize(profile.maxFileSize);
    }
  }

  get storage(): FileStorage {
    return this.options.storage;
  }

  /** Files from a multipart request. See `parseUpload()`. */
  async handleUpload(req: IncomingMessage, profileName: string): Promise<StoredFile[]> {
    return (await this.parseUpload(req, profileName)).files;
  }

  /**
   * Streams a multipart request into storage using the named profile and returns the stored
   * files plus the text fields. On any failure, everything stored for this request is removed.
   * Repeated calls for the same request share one parse.
   */
  parseUpload(req: IncomingMessage, profileName: string): Promise<UploadResult> {
    const current = this.uploads.get(req);
    if (current) {
      if (current.profile !== profileName) {
        throw new Error(`Request already parsed with profile "${current.profile}"`);
      }
      return current.result;
    }
    const result = this.receiveRequest(req, profileName);
    this.uploads.set(req, { profile: profileName, result });
    return result;
  }

  private async receiveRequest(req: IncomingMessage, profileName: string): Promise<UploadResult> {
    const profile = this.profile(profileName);
    if (!/^multipart\/form-data/i.test(req.headers['content-type'] ?? '')) {
      throw new BadRequestException('Expected a multipart/form-data request');
    }

    const field = profile.field ?? 'file';
    const maxFileSize = parseSize(profile.maxFileSize);
    const maxFiles = profile.maxFiles ?? 1;
    const maxFields = this.options.limits?.fields ?? 20;
    const fieldSize = parseSize(this.options.limits?.fieldSize ?? '64KB');
    const hardLimit = maxFiles * maxFileSize + maxFields * fieldSize + MULTIPART_OVERHEAD;

    if (Number(req.headers['content-length']) > hardLimit) {
      closeAfterResponse(req);
      throw new PayloadTooLargeException(`Request is larger than ${formatSize(hardLimit)}`);
    }

    let parser: busboy.Busboy;
    try {
      parser = busboy({
        headers: req.headers,
        defParamCharset: 'utf8',
        limits: {
          // One extra byte so a file of exactly maxFileSize is still accepted.
          fileSize: maxFileSize + 1,
          files: maxFiles,
          fields: maxFields,
          fieldSize,
          parts: maxFiles + maxFields,
        },
      });
    } catch {
      throw new BadRequestException('Malformed multipart/form-data request');
    }

    return new Promise<UploadResult>((resolve, reject) => {
      const uploads: Promise<StoredFile>[] = [];
      const fields = new Map<string, string>();
      let failure: unknown;
      let settled = false;
      let received = 0;
      const fail = (err: unknown) => {
        failure ??= err;
      };

      const finish = async (err?: unknown) => {
        if (settled) return;
        settled = true;
        req.off('data', countBytes);
        const outcomes = await Promise.allSettled(uploads);
        const stored = outcomes.flatMap((o) => (o.status === 'fulfilled' ? [o.value] : []));
        let error = err ?? failure;
        if (!error && stored.length === 0) {
          error = new BadRequestException(`Missing file in field "${field}"`);
        }
        if (error) {
          await Promise.allSettled(stored.map((file) => this.remove(file)));
          reject(asHttpError(error));
          return;
        }
        const body = Object.fromEntries(fields);
        (req as IncomingMessage & { body?: unknown }).body = body;
        resolve({ files: stored, fields: body });
      };

      const countBytes = (chunk: Buffer) => {
        received += chunk.length;
        if (received > hardLimit) {
          req.unpipe(parser);
          closeAfterResponse(req);
          const error = new PayloadTooLargeException(
            `Request is larger than ${formatSize(hardLimit)}`,
          );
          parser.destroy(error);
          void finish(error);
        }
      };

      parser.on('file', (name, stream, info) => {
        if (failure || name !== field) {
          if (!failure) fail(new BadRequestException(`Unexpected file field "${name}"`));
          stream.resume();
          return;
        }
        const upload = this.receive(profileName, profile, stream, info.filename, maxFileSize, req);
        upload.catch(fail);
        uploads.push(upload);
      });
      parser.on('field', (name, value, info) => {
        if (info.valueTruncated) fail(new BadRequestException(`Field "${name}" is too large`));
        else fields.set(name, value);
      });
      parser.on('filesLimit', () =>
        fail(new BadRequestException(`Too many files, at most ${maxFiles} allowed`)),
      );
      parser.on('fieldsLimit', () => fail(new BadRequestException('Too many fields')));
      parser.on('partsLimit', () => fail(new BadRequestException('Too many parts')));
      parser.on('error', (err) => void finish(err));
      parser.on('close', () => void finish());

      req.on('data', countBytes);
      req.once('close', () => {
        if (!req.complete) parser.destroy(new BadRequestException('Upload was interrupted'));
      });
      req.pipe(parser);
    });
  }

  /** Stores a file outside of an HTTP request, e.g. an image fetched from a chat webhook. */
  store(profileName: string, input: Buffer | Readable, filename: string): Promise<StoredFile> {
    const profile = this.profile(profileName);
    const stream = Buffer.isBuffer(input) ? Readable.from([input]) : input;
    return this.receive(profileName, profile, stream, filename, parseSize(profile.maxFileSize));
  }

  open(key: string): Promise<StoredBody> {
    return this.options.storage.get(key);
  }

  /** Signed download URL, or undefined when the storage serves files through the app. */
  async url(key: string, expiresInSeconds?: number): Promise<string | undefined> {
    return this.options.storage.url?.(key, expiresInSeconds);
  }

  async remove(file: StoredFile | string): Promise<void> {
    const keys =
      typeof file === 'string'
        ? [file]
        : [file.key, ...Object.values(file.variants ?? {}).map((v) => v.key)];
    await Promise.all(keys.map((key) => this.options.storage.delete(key)));
  }

  /** Reads a stored CSV/XLSX file and validates every row. Progress includes `percent`. */
  async importSpreadsheet<T>(
    file: StoredFile | string,
    options: Omit<ImportOptions<T>, 'totalBytes'>,
  ): Promise<ImportResult<T>> {
    const key = typeof file === 'string' ? file : file.key;
    const { body, size } = await this.open(key);
    return importSpreadsheet(body, {
      ...options,
      totalBytes: typeof file === 'string' ? size : file.size,
    });
  }

  private profile(name: string): UploadProfile {
    const profile = this.options.profiles[name];
    if (!profile) throw new Error(`Unknown upload profile "${name}"`);
    return profile;
  }

  private async receive(
    profileName: string,
    profile: UploadProfile,
    stream: Readable,
    filename: string | undefined,
    maxFileSize: number,
    req?: IncomingMessage,
  ): Promise<StoredFile> {
    const originalName = sanitizeFilename(filename ?? '');
    const hash = createHash('sha256');
    let size = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        size += chunk.length;
        if (size > maxFileSize) {
          cb(new PayloadTooLargeException(`File is larger than ${formatSize(maxFileSize)}`));
          return;
        }
        hash.update(chunk);
        cb(null, chunk);
      },
    });
    meter.on('error', () => {});
    stream.on('error', (err) => meter.destroy(err));

    const written: string[] = [];
    try {
      const head = await readHead(stream, SAMPLE_BYTES);
      const type = await detectType(head, originalName);
      if (!isAccepted(profile.accept, type.mime)) {
        throw new UnsupportedMediaTypeException(`File type ${type.mime} is not allowed`);
      }
      const incoming: IncomingFile = {
        profile: profileName,
        field: profile.field ?? 'file',
        originalName,
        mimeType: type.mime,
        ext: type.ext,
      };
      await this.options.hooks?.beforeStore?.(incoming, req);

      meter.write(head);
      stream.pipe(meter);

      const id = storageId(profile.prefix ?? profileName);
      const storage = this.options.storage;
      let file: StoredFile;

      if (profile.image && PROCESSABLE_IMAGES.has(type.mime)) {
        const image = await processImage(await buffer(meter), profile.image);
        const put = async (
          suffix: string,
          output: typeof image.original,
        ): Promise<StoredObject> => {
          const key = `${id}${suffix}.${imageExt(output.format)}`;
          const mimeType = imageMime(output.format);
          await storage.put(key, output.data, { contentType: mimeType });
          written.push(key);
          return {
            key,
            mimeType,
            size: output.data.length,
            width: output.width,
            height: output.height,
          };
        };
        const original = await put('', image.original);
        const variants: Record<string, StoredObject> = {};
        for (const [name, output] of Object.entries(image.variants)) {
          variants[name] = await put(`_${name}`, output);
        }
        file = {
          ...incoming,
          ...original,
          ext: imageExt(image.original.format),
          sha256: hash.digest('hex'),
          lqip: image.lqip,
          variants,
        };
      } else {
        const key = `${id}.${type.ext}`;
        await storage.put(key, meter, { contentType: type.mime });
        written.push(key);
        file = { ...incoming, key, size, sha256: hash.digest('hex') };
      }

      await this.options.hooks?.afterStore?.(file, { storage, req });
      return file;
    } catch (err) {
      stream.unpipe(meter);
      stream.resume();
      await Promise.allSettled(written.map((key) => this.options.storage.delete(key)));
      throw err;
    }
  }
}

function readHead(stream: Readable, bytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let length = 0;
    const done = () => {
      stream.off('data', onData);
      stream.off('end', done);
      stream.off('error', reject);
      stream.pause();
      resolve(Buffer.concat(chunks));
    };
    const onData = (chunk: Buffer) => {
      chunks.push(chunk);
      length += chunk.length;
      if (length >= bytes) done();
    };
    stream.on('data', onData);
    stream.once('end', done);
    stream.once('error', reject);
  });
}

function storageId(prefix: string): string {
  const now = new Date();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${prefix}/${now.getUTCFullYear()}/${month}/${randomUUID()}`;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${+(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${+(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${+(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function asHttpError(err: unknown): unknown {
  if (err instanceof HttpException) return err;
  if (err instanceof Error && /Unexpected end of form|Malformed|boundary/i.test(err.message)) {
    return new BadRequestException('Malformed multipart/form-data request');
  }
  return err;
}

function closeAfterResponse(req: IncomingMessage): void {
  const res = (req as IncomingMessage & { res?: ServerResponse }).res;
  if (res && !res.headersSent) res.setHeader('Connection', 'close');
}
