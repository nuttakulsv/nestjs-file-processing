# nestjs-file-processing

English | [ภาษาไทย](README.th.md)

[![CI](https://github.com/nuttakulsv/nestjs-file-processing/actions/workflows/ci.yml/badge.svg)](https://github.com/nuttakulsv/nestjs-file-processing/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/nestjs-file-processing.svg)](https://www.npmjs.com/package/nestjs-file-processing)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![NestJS 12](https://img.shields.io/badge/NestJS-12-e0234e.svg)](https://nestjs.com)

File uploads for NestJS that check what a file really is, remove what users didn't mean to share, and read the spreadsheets Thai offices actually send you.

The three cases below were run against the [example app](examples/basic) in this repo. The output is copied from the terminal, nothing edited except long values cut with `...`.

**A zip renamed to `.png`, with the browser claiming `image/png`**

```console
$ curl -i -F "file=@archive.png;type=image/png" localhost:3000/avatars
HTTP/1.1 415 Unsupported Media Type
{"message":"File type application/zip is not allowed","error":"Unsupported Media Type","statusCode":415}
```

The type comes from the file's first bytes, not from the extension or the `Content-Type` the client sent.

**A phone photo with GPS coordinates in its EXIF**

```console
$ node scripts/exif.mjs test/fixtures/photo-gps.jpg
{
  Make: 'FixtureCam',
  Orientation: 6,
  GPSLatitude: [ 13, 44, 12 ],
  GPSLongitude: [ 100, 31, 5 ]
}

$ curl -F "file=@photo-gps.jpg;filename=รูปโปรไฟล์.jpg" localhost:3000/avatars
{
  "originalName": "รูปโปรไฟล์.jpg",
  "mimeType": "image/jpeg",
  "key": "avatar/2026/10/15adff26-5d1d-43a7-b730-cf1784da9bff.jpg",
  "width": 800,
  "height": 1200,
  "lqip": "data:image/webp;base64,UklGRlYAAABXRUJQV...",
  "variants": {
    "thumb": { "key": "avatar/2026/10/15adff26-..._thumb.webp", "mimeType": "image/webp", "width": 128, "height": 128 },
    "medium": { "key": "avatar/2026/10/15adff26-..._medium.webp", "mimeType": "image/webp", "width": 640, "height": 960 }
  },
  ...
}

$ curl -s localhost:3000/files/avatar/2026/10/15adff26-5d1d-43a7-b730-cf1784da9bff.jpg -o stored.jpg
$ node scripts/exif.mjs stored.jpg
no EXIF
```

The stored original has no EXIF at all, and it was rotated upright first (1200x800 sideways became 800x1200), because the orientation flag goes away with the rest of the metadata. The Thai file name survived too, which it doesn't by default (more on that [below](#thai-file-names)).

**A customer list saved as CSV from Thai Excel**

```console
$ node -e "console.log(require('fs').readFileSync('customers-windows-874.csv', 'utf8').split('\r\n')[1])"
����� 㨴�,somchai@example.com,0812345678,��§����

$ curl -F "file=@customers-windows-874.csv" localhost:3000/imports/customers
{"jobId":"f6b44ed8-c181-48ca-850c-f887deddb636","status":"/jobs/f6b44ed8-...","events":"/jobs/f6b44ed8-.../events"}

$ curl localhost:3000/jobs/f6b44ed8-c181-48ca-850c-f887deddb636
{
  "status": "completed",
  "progress": 100,
  "result": {
    "format": "csv",
    "encoding": "windows-874",
    "total": 8,
    "valid": 4,
    "invalid": 4,
    "errors": [
      { "row": 4, "column": "ชื่อ", "message": "ต้องระบุชื่อ" },
      { "row": 5, "column": "อีเมล", "message": "อีเมลไม่ถูกต้อง" },
      { "row": 6, "column": "เบอร์โทร", "message": "เบอร์มือถือต้องมี 10 หลัก ขึ้นต้นด้วย 06, 08 หรือ 09" },
      ...
    ],
    "imported": 4
  },
  ...
}
```

The encoding was detected, the Thai headers were mapped to `name`, `email`, `phone`, and every bad row comes back with the row number and column the user will see in Excel. `GET /jobs/:id/errors.csv` gives the same list as a file they can open.

![Example app after uploading a photo and importing a CSV](docs/example-page.png)

## Why

Most NestJS upload code ends up as `FileInterceptor` with memory storage, a check on `file.mimetype`, and a save call. That has a few problems that only show up later:

- `mimetype` is whatever the client says it is.
- Memory storage holds the whole file in RAM before your code runs, and the size limit is checked by counting what is already there.
- Photos from phones carry GPS coordinates. If you serve the original back, you are publishing where your user lives.
- Excel on Thai Windows still saves CSV as Windows-874 (TIS-620). Read it as UTF-8 and every Thai character turns into `�`.

This module does the boring, correct version once: stream the body, sniff the type from the bytes, enforce limits while the bytes arrive, re-encode images, decode Thai CSVs, and clean up after itself when anything fails.

## Install

```bash
npm install nestjs-file-processing
```

For S3, MinIO or Cloudflare R2, also install the AWS SDK packages (they are optional peer dependencies):

```bash
npm install @aws-sdk/client-s3 @aws-sdk/lib-storage @aws-sdk/s3-request-presigner
```

Requirements: Node.js 20.19+, NestJS 12, the Express platform (`@nestjs/platform-express`). Fastify is not supported yet.

## Quick start

```ts
// app.module.ts
import { Module } from '@nestjs/common';
import { FileProcessingModule, LocalStorage } from 'nestjs-file-processing';
import { ProfileController } from './profile.controller.js';

@Module({
  imports: [
    FileProcessingModule.forRoot({
      storage: new LocalStorage({ root: 'uploads' }),
      profiles: {
        avatar: {
          maxFileSize: '5MB',
          accept: ['image/jpeg', 'image/png', 'image/webp'],
          image: {
            variants: { thumb: { width: 128, height: 128, fit: 'cover', format: 'webp' } },
          },
        },
      },
    }),
  ],
  controllers: [ProfileController],
})
export class AppModule {}
```

```ts
// profile.controller.ts
import { Controller, Post } from '@nestjs/common';
import { FileUpload, type StoredFile } from 'nestjs-file-processing';

@Controller('me')
export class ProfileController {
  @Post('avatar')
  uploadAvatar(@FileUpload('avatar') [avatar]: StoredFile[]) {
    return avatar;
  }
}
```

`@FileUpload('avatar')` reads the multipart body with the `avatar` profile, stores the file and its variants, and gives you the result. Errors are normal Nest HTTP exceptions, so your exception filter sees them like anything else.

The module is global by default. Pass `isGlobal: false` to `forRoot()` if you'd rather import it per module.

### Configuration from ConfigService

```ts
FileProcessingModule.forRootAsync({
  imports: [ConfigModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService) => ({
    storage: new LocalStorage({ root: config.getOrThrow('UPLOAD_DIR') }),
    profiles,
  }),
});
```

## Upload profiles

A profile is a named set of rules for one kind of upload.

| Option | Default | |
| --- | --- | --- |
| `maxFileSize` | required | Bytes, or a string like `'5MB'`, `'512KB'` (binary units). |
| `accept` | required | Allowed MIME types as detected from content. `'image/*'` works. |
| `field` | `'file'` | Multipart field that carries the file. A file in any other field is a 400. |
| `maxFiles` | `1` | More than this is a 400. |
| `prefix` | profile name | First segment of the storage key. |
| `image` | none | Re-encode images, see below. |

Module-level options: `limits.fields` (default 20) and `limits.fieldSize` (default `'64KB'`) for text fields, `jobs.concurrency` (default 2), `jobs.retainMs` (default 1 hour), and `hooks`.

Storage keys look like `avatar/2026/10/0b0c4d0e-....jpg`. The extension comes from the detected type, and the client's file name is only kept as `originalName` in the result, never in the key.

### Text fields

Nest resolves handler parameters concurrently, so `@Body()` runs before the multipart body has been parsed and comes back empty. Use `@UploadFields()` with the same profile instead:

```ts
@Post('documents')
upload(
  @FileUpload('document') files: StoredFile[],
  @UploadFields('document') fields: Record<string, string>,
) {
  return { note: fields.note, count: files.length };
}
```

Both decorators share one parse of the request.

### What you get back

```ts
interface StoredFile {
  key: string;            // storage key of the stored original
  profile: string;
  field: string;
  originalName: string;   // sanitized client file name, Thai and other scripts kept
  mimeType: string;       // detected, not client-supplied
  ext: string;
  size: number;           // bytes stored
  sha256: string;         // hash of the bytes the client sent
  width?: number;         // images only
  height?: number;
  lqip?: string;          // ~16px webp as a data URI
  variants?: Record<string, { key: string; mimeType: string; size: number; width?: number; height?: number }>;
}
```

### Errors

| Situation | Status | Message |
| --- | --- | --- |
| Not a multipart request | 400 | `Expected a multipart/form-data request` |
| No file in the profile's field | 400 | `Missing file in field "file"` |
| File sent in another field | 400 | `Unexpected file field "photo"` |
| Broken body or client hung up | 400 | `Malformed multipart/form-data request` / `Upload was interrupted` |
| File over `maxFileSize` | 413 | `File is larger than 5 MB` |
| More than `maxFiles`, too many or too long text fields | 400 | `Too many files, at most 5 allowed` |
| `Content-Length` already over budget | 413 | `Request is larger than ...` (sent before reading the body, connection closed) |
| Type not in `accept` | 415 | `File type application/zip is not allowed` |
| Image over `maxPixels` | 413 | `Image is larger than 40000000 pixels` |
| Image that can't be decoded | 400 | `Image could not be decoded` |

When a request fails, everything already stored for that request is deleted, including variants and files that were uploaded earlier in the same request.

## Images

Set `image` on a profile and every JPEG, PNG, WebP, AVIF, GIF or TIFF that matches is run through [sharp](https://sharp.pixelplumbing.com):

1. The pixel count is checked from the header before decoding (`maxPixels`, default 40 megapixels). A 50,000 x 50,000 PNG can be a few hundred KB on disk and 10 GB in memory.
2. The image is rotated according to its EXIF orientation.
3. It is re-encoded without metadata. EXIF, GPS, XMP and IPTC are gone, and colours are converted to sRGB.
4. Each variant is resized (never enlarged) and encoded.

```ts
image: {
  maxPixels: 25_000_000,
  lqip: true,
  variants: {
    thumb: { width: 128, height: 128, fit: 'cover', format: 'webp' },
    large: { width: 1600, format: 'avif', quality: 60 },
  },
},
```

The original keeps its format (a JPEG stays a JPEG). Images are buffered in memory up to `maxFileSize` because libvips needs the whole image to resize it anyway; everything that isn't an image is streamed straight to storage.

## Spreadsheet imports

`importSpreadsheet()` reads CSV or XLSX, maps headers to keys, validates each row with any [Standard Schema](https://standardschema.dev) validator (Zod 4, Valibot, ArkType) and reports problems per row.

```ts
import { z } from 'zod';

const customer = z.object({
  name: z.string({ error: 'ต้องระบุชื่อ' }),
  email: z.email({ error: 'อีเมลไม่ถูกต้อง' }),
  phone: z.coerce.string().regex(/^0[689]\d{8}$/, 'เบอร์มือถือไม่ถูกต้อง'),
  province: z.string().optional(),
});

const result = await files.importSpreadsheet(storedFile, {
  schema: customer,
  columns: {
    name: ['ชื่อ', 'ชื่อ-นามสกุล', 'Name'],
    email: ['อีเมล', 'Email'],
    phone: ['เบอร์โทร', 'โทรศัพท์', 'Phone'],
    province: ['จังหวัด', 'Province'],
  },
  onRow: (row) => db.customers.insert(row),
  onProgress: ({ percent }) => console.log(percent),
});
```

- Header matching ignores case, extra spaces and zero-width characters, which Thai text copied from the web often contains.
- Empty cells are left out of the row object, so a required column that is empty fails as "required", not as "invalid string".
- CSV cells are strings; XLSX cells keep their type (numbers, dates, booleans). Use `z.coerce` when a column can be either.
- `row` in errors is the row number in the sheet, with the header as row 1.
- Without `onRow`, valid rows are collected in `result.rows`. With it, nothing is kept in memory.
- Only the first 1000 errors are kept (`maxErrors`); counting goes on.
- `errorsToCsv(result.errors)` returns a CSV with a BOM, so Excel opens the Thai text correctly.

`importSpreadsheet()` is also exported as a plain function that takes a `Buffer` or `Readable`, if you don't need storage.

### Encoding detection

With `encoding: 'auto'` (the default) the first 64 KB are checked: a UTF-8 BOM or valid UTF-8 means UTF-8, anything else is decoded as Windows-874, which is a superset of TIS-620. Decoding uses the `TextDecoder` built into Node, so there is no iconv dependency. Official Node builds include the full ICU data this needs; if you run a `small-icu` build, set `encoding` explicitly or install full ICU.

## Background jobs and progress

Imports of a few thousand rows take longer than a user wants to wait on a request. `FileJobs` runs work in the background with a concurrency limit and lets clients follow along over Server-Sent Events.

```ts
@Controller()
export class ImportsController {
  constructor(
    private readonly files: FileProcessingService,
    private readonly jobs: FileJobs,
  ) {}

  @Post('imports/customers')
  start(@FileUpload('import') [file]: StoredFile[]) {
    const job = this.jobs.run('import-customers', (ctx) =>
      this.files.importSpreadsheet(file, {
        schema: customer,
        columns,
        onRow: (row) => this.customers.insert(row),
        onProgress: ({ percent, rows }) => ctx.progress(percent ?? 0, `${rows} rows`),
      }),
    );
    return { jobId: job.id };
  }

  @Get('jobs/:id')
  status(@Param('id') id: string) {
    return this.jobs.get(id) ?? throwNotFound();
  }

  @Sse('jobs/:id/events')
  events(@Param('id') id: string) {
    return this.jobs.events(id) ?? throwNotFound();
  }
}
```

In the browser:

```js
const events = new EventSource(`/jobs/${jobId}/events`);
events.onmessage = (e) => {
  const job = JSON.parse(e.data);
  progressBar.value = job.progress;
  if (job.status === 'completed' || job.status === 'failed') events.close();
};
```

The stream sends the current state first, then every change, and ends when the job finishes.

### Moving to BullMQ

`FileJobs` keeps jobs in memory: they are lost on restart and each instance only knows its own jobs. That's fine for one server. Once you run several, move the work to a queue. The import code doesn't change, only who calls it:

```ts
// imports.processor.ts, with @nestjs/bullmq
@Processor('imports')
export class ImportsProcessor extends WorkerHost {
  constructor(private readonly files: FileProcessingService) {
    super();
  }

  process(job: Job<{ key: string }>) {
    return this.files.importSpreadsheet(job.data.key, {
      schema: customer,
      columns,
      onRow: (row) => this.customers.insert(row),
      onProgress: ({ percent }) => job.updateProgress(percent ?? 0),
    });
  }
}

// controller
@Post('imports/customers')
async start(@FileUpload('import') [file]: StoredFile[]) {
  const job = await this.queue.add('customers', { key: file.key });
  return { jobId: job.id };
}
```

Workers on other machines need to reach the same files, so use `S3Storage` (or a shared volume) rather than `LocalStorage` at that point. For progress, BullMQ's `QueueEvents` can feed the same SSE endpoint.

## Storage

### Local disk

```ts
new LocalStorage({ root: '/var/lib/myapp/uploads' });
```

Files are written to a temporary name and renamed when complete, so a half-written file is never visible. Keys are validated against a strict pattern and resolved inside `root`; `../`, absolute paths and backslashes are rejected.

### S3, MinIO, Cloudflare R2

```ts
import { S3Client } from '@aws-sdk/client-s3';
import { S3Storage } from 'nestjs-file-processing/s3';

new S3Storage({
  bucket: 'uploads',
  keyPrefix: 'prod/',
  client: new S3Client({
    region: 'auto',
    endpoint: 'https://<account>.r2.cloudflarestorage.com', // or http://localhost:9000 for MinIO
    forcePathStyle: true, // MinIO needs this
  }),
});
```

Uploads use multipart (`@aws-sdk/lib-storage`, 8 MB parts, 4 in parallel) and are aborted if the client disconnects or a limit is hit, so you don't pay for orphaned parts. `files.url(key)` returns a presigned GET URL (15 minutes by default), which the example app uses to redirect downloads.

### Your own storage

Implement four methods:

```ts
interface FileStorage {
  put(key: string, body: Readable | Buffer, meta: { contentType: string }): Promise<void>;
  get(key: string): Promise<{ body: Readable; contentType?: string; size?: number }>;
  delete(key: string): Promise<void>;
  url?(key: string, expiresInSeconds?: number): Promise<string>;
}
```

`put` must consume the stream to the end or reject; the size limit is enforced by erroring that stream.

## Hooks

```ts
FileProcessingModule.forRoot({
  storage,
  profiles,
  hooks: {
    beforeStore(file, req) {
      // file.mimeType is already detected. Throw to reject before anything is written.
    },
    async afterStore(file, { storage }) {
      // Throw to reject; the file and its variants are deleted.
    },
  },
});
```

[`examples/basic/src/clamav.ts`](examples/basic/src/clamav.ts) is an `afterStore` hook that streams each file to `clamd` with the `INSTREAM` command and rejects infected files with a 422. It has no dependencies. Turn it on in the example with `CLAMAV_HOST=127.0.0.1`.

## Without HTTP

Files that don't come from a form, like an image downloaded from a LINE webhook or a report your app generates, go through the same profile rules:

```ts
const res = await fetch(contentUrl, { headers: { Authorization: `Bearer ${token}` } });
const stored = await files.store('slip', Buffer.from(await res.arrayBuffer()), 'slip.jpg');
```

`store()` also accepts a `Readable`.

## Security notes

- Detection by magic bytes stops renamed files, but a valid PDF can still contain something nasty. Scan with a hook if users download each other's files.
- Text formats have no magic number. A file is treated as `text/csv` only when the sample has no binary bytes and the client calls it `.csv`; otherwise it's `text/plain`.
- Serve user files with `X-Content-Type-Options: nosniff`, and preferably from another origin or with `Content-Security-Policy: sandbox`. The example app sets both on `GET /files/*`.
- Put a body size limit in your reverse proxy as well. The module checks `Content-Length` up front and counts bytes as they arrive, but nginx can drop a 10 GB request before it reaches Node at all.
- `originalName` is sanitized (path separators and control characters removed) but it is still user input. Escape it when you render it.

## Deployment notes

- sharp ships prebuilt binaries for Linux (glibc and musl), macOS and Windows. In Alpine images install with `npm ci` inside the image instead of copying `node_modules` from your machine.
- In Docker, mount the `LocalStorage` root as a volume, or uploads disappear with the container.
- Uploads hold a connection for as long as the client takes to send. Raise proxy timeouts for upload routes (`client_body_timeout`, `proxy_read_timeout` in nginx) and set `client_max_body_size` to match your profiles.
- Jobs run in the same process as your HTTP server. A heavy import competes with requests for CPU; if that matters, see [Moving to BullMQ](#moving-to-bullmq).

## Limitations and FAQ

**Fastify?** Not yet. The parser reads the raw Node request, which works on Express. Fastify needs its own adapter.

**Why is XLSX loaded into memory?** ExcelJS's streaming reader silently drops data on some files (it happens on files ExcelJS itself writes, where `sharedStrings.xml` comes after the sheet). Correct results matter more here, so XLSX is read in one go. Keep the XLSX limit modest, or ask for CSV for very large imports; CSV is fully streamed.

**Only the first worksheet?** Yes, for now.

**Animated GIF?** Only the first frame is kept when an image profile re-encodes it. Leave `image` off the profile if you need animation.

**HEIC from iPhones?** The prebuilt sharp binaries can't decode HEIC, so image profiles don't re-encode it. Add `image/heic` to `accept` and it is stored as-is, metadata included. iOS Safari usually converts photos to JPEG when they are picked through a file input, so this comes up less than you'd expect.

**My phone numbers lost their leading zero.** That happens in Excel, before the file reaches you: a cell typed as `0812345678` becomes the number `812345678`. The import reports it as invalid. Ask users to format the column as text, or normalize in your schema.

<a id="thai-file-names"></a>
**Thai file names come out as `à¸£à¸¹à¸...`.** busboy decodes header parameters as Latin-1 unless told otherwise, and browsers send the name as raw UTF-8. This module sets `defParamCharset: 'utf8'`; the e2e tests cover it. If you use busboy or multer directly, that's the option you need.

## Running the example

```bash
npm install
npm run example        # http://localhost:3000
```

The app in [`examples/basic`](examples/basic) has the three endpoints from the top of this page plus `/documents`, and serves the upload page in the screenshot. Set `UPLOAD_DIR` to change where files go, or `S3_BUCKET` (plus `S3_ENDPOINT`, `S3_REGION` and the usual AWS credentials) to use S3 or MinIO.

The fixtures in `test/fixtures` are synthetic: `npm run fixtures` regenerates them, and the names, emails and phone numbers in them are made up.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Issues in Thai are fine.

## Acknowledgements

This builds on [busboy](https://github.com/mscdex/busboy), [file-type](https://github.com/sindresorhus/file-type), [sharp](https://github.com/lovell/sharp), [csv-parse](https://csv.js.org/parse/) and [ExcelJS](https://github.com/exceljs/exceljs). Status codes for limits follow what Nest's own `FileInterceptor` returns for multer errors (413 for file size, 400 for counts), so switching over doesn't change your API's responses. The `clone()` approach to many outputs from one decode comes from the sharp documentation, and the ClamAV example follows the `INSTREAM` description in the [clamd manual](https://docs.clamav.net/manual/Usage/Scanning.html).

## License

[MIT](LICENSE)
