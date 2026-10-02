import exifReader from 'exif-reader';
import { readFileSync } from 'node:fs';

export const fixture = (name: string): Buffer =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

export const gpsOf = (exif: Buffer | undefined) => (exif ? exifReader(exif).GPSInfo : undefined);
