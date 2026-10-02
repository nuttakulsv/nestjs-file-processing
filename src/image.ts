import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import sharp, { type Sharp } from 'sharp';
import type { ImageOptions } from './options.js';

export const PROCESSABLE_IMAGES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/tiff',
]);

export interface ImageOutput {
  data: Buffer;
  format: string;
  width: number;
  height: number;
}

export interface ProcessedImage {
  original: ImageOutput;
  variants: Record<string, ImageOutput>;
  lqip?: string;
}

export async function processImage(input: Buffer, options: ImageOptions): Promise<ProcessedImage> {
  const maxPixels = options.maxPixels ?? 40_000_000;
  const base = sharp(input, { limitInputPixels: maxPixels, failOn: 'error' }).autoOrient();

  try {
    // Output without withMetadata() drops EXIF, XMP and IPTC, including GPS.
    const original = await render(base.clone());
    const variants: Record<string, ImageOutput> = {};
    for (const [name, v] of Object.entries(options.variants ?? {})) {
      const pipeline = base.clone().resize({
        width: v.width,
        height: v.height,
        fit: v.fit ?? 'inside',
        withoutEnlargement: true,
      });
      variants[name] = await render(
        v.format ? pipeline.toFormat(v.format, { quality: v.quality }) : pipeline,
      );
    }
    const lqip =
      options.lqip === false
        ? undefined
        : `data:image/webp;base64,${(
            await base.clone().resize(16, 16, { fit: 'inside' }).webp({ quality: 40 }).toBuffer()
          ).toString('base64')}`;
    return { original, variants, lqip };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/pixel limit/i.test(message)) {
      throw new PayloadTooLargeException(`Image is larger than ${maxPixels} pixels`);
    }
    throw new BadRequestException('Image could not be decoded');
  }
}

async function render(pipeline: Sharp): Promise<ImageOutput> {
  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
  return { data, format: info.format, width: info.width, height: info.height };
}

export function imageMime(format: string): string {
  return format === 'jpeg' ? 'image/jpeg' : format === 'heif' ? 'image/avif' : `image/${format}`;
}

export function imageExt(format: string): string {
  return format === 'jpeg' ? 'jpg' : format === 'heif' ? 'avif' : format;
}
