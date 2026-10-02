import sharp from 'sharp';
import { processImage } from '../src/index.js';
import { fixture, gpsOf } from './helpers.js';

describe('processImage', () => {
  it('auto-orients, strips EXIF/GPS and builds variants', async () => {
    const input = fixture('photo-gps.jpg');
    const before = await sharp(input).metadata();
    expect(before.orientation).toBe(6);
    expect(gpsOf(before.exif)).toMatchObject({ GPSLatitude: [13, 44, 12], GPSLatitudeRef: 'N' });

    const result = await processImage(input, {
      variants: {
        thumb: { width: 128, height: 128, fit: 'cover', format: 'webp' },
        medium: { width: 400, format: 'avif' },
      },
    });

    expect(result.original).toMatchObject({ format: 'jpeg', width: 800, height: 1200 });
    const after = await sharp(result.original.data).metadata();
    expect(after.exif).toBeUndefined();
    expect(after.orientation).toBeUndefined();

    expect(result.variants.thumb).toMatchObject({ format: 'webp', width: 128, height: 128 });
    expect(result.variants.medium).toMatchObject({ format: 'heif', width: 400, height: 600 });
    expect(result.lqip).toMatch(/^data:image\/webp;base64,/);
  });

  it('never upscales', async () => {
    const result = await processImage(fixture('logo.png'), {
      variants: { big: { width: 1024 } },
      lqip: false,
    });
    expect(result.variants.big).toMatchObject({ width: 256, height: 256, format: 'png' });
    expect(result.lqip).toBeUndefined();
  });

  it('rejects images over the pixel limit before decoding', async () => {
    await expect(processImage(fixture('photo-gps.jpg'), { maxPixels: 1000 })).rejects.toMatchObject(
      {
        status: 413,
      },
    );
  });

  it('rejects data that is not a decodable image', async () => {
    const broken = Buffer.concat([fixture('logo.png').subarray(0, 64), Buffer.alloc(64)]);
    await expect(processImage(broken, {})).rejects.toMatchObject({ status: 400 });
  });
});
