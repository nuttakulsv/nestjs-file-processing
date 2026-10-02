// Prints the EXIF tags that matter for privacy: node scripts/exif.mjs photo.jpg
import exifReader from 'exif-reader';
import sharp from 'sharp';

const { exif, orientation } = await sharp(process.argv[2]).metadata();
if (!exif) {
  console.log('no EXIF');
} else {
  const tags = exifReader(exif);
  console.log({
    Make: tags.Image?.Make,
    Orientation: orientation,
    GPSLatitude: tags.GPSInfo?.GPSLatitude,
    GPSLongitude: tags.GPSInfo?.GPSLongitude,
  });
}
