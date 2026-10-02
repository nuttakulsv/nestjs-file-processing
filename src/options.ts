import { ConfigurableModuleBuilder } from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import type { FileStorage } from './storage/storage.js';

export type Size = number | string;

export type ImageFormat = 'webp' | 'avif' | 'jpeg' | 'png';

export interface ImageVariant {
  width?: number;
  height?: number;
  fit?: 'cover' | 'contain' | 'fill' | 'inside' | 'outside';
  format?: ImageFormat;
  quality?: number;
}

export interface ImageOptions {
  variants?: Record<string, ImageVariant>;
  /** Reject images above this many pixels before decoding. Default 40 megapixels. */
  maxPixels?: number;
  /** Add a ~16px base64 webp placeholder to the result. Default true. */
  lqip?: boolean;
}

export interface UploadProfile {
  /** Multipart field that carries the file(s). Default "file". */
  field?: string;
  maxFileSize: Size;
  /** Default 1. */
  maxFiles?: number;
  /** Detected MIME types that are allowed. "image/*" style wildcards work. */
  accept: string[];
  /** Storage key prefix. Defaults to the profile name. */
  prefix?: string;
  /** Re-encode images: auto-orient, strip metadata, build variants. */
  image?: ImageOptions;
}

export interface StoredObject {
  key: string;
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
}

export interface StoredFile extends StoredObject {
  profile: string;
  field: string;
  originalName: string;
  ext: string;
  /** SHA-256 (hex) of the bytes the client sent. */
  sha256: string;
  lqip?: string;
  variants?: Record<string, StoredObject>;
}

export interface IncomingFile {
  profile: string;
  field: string;
  originalName: string;
  mimeType: string;
  ext: string;
}

export interface FileProcessingHooks {
  /** Runs after type detection, before anything is written. Throw to reject. */
  beforeStore?(file: IncomingFile, req?: IncomingMessage): void | Promise<void>;
  /** Runs after the file and its variants are stored. Throw to reject; stored objects are removed. */
  afterStore?(
    file: StoredFile,
    ctx: { storage: FileStorage; req?: IncomingMessage },
  ): void | Promise<void>;
}

export interface FileProcessingOptions {
  storage: FileStorage;
  profiles: Record<string, UploadProfile>;
  limits?: {
    /** Max non-file fields per request. Default 20. */
    fields?: number;
    /** Max size of one non-file field. Default 64KB. */
    fieldSize?: Size;
  };
  jobs?: {
    /** Jobs running at the same time. Default 2. */
    concurrency?: number;
    /** How long finished jobs stay queryable, in ms. Default 1 hour. */
    retainMs?: number;
  };
  hooks?: FileProcessingHooks;
}

export const {
  ConfigurableModuleClass,
  MODULE_OPTIONS_TOKEN: FILE_PROCESSING_OPTIONS,
  OPTIONS_TYPE,
  ASYNC_OPTIONS_TYPE,
} = new ConfigurableModuleBuilder<FileProcessingOptions>()
  .setClassMethodName('forRoot')
  .setExtras({ isGlobal: true }, (definition, extras) => ({
    ...definition,
    global: extras.isGlobal,
  }))
  .build();
