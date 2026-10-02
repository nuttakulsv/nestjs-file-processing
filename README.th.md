# nestjs-file-processing

[English](README.md) | ภาษาไทย

[![CI](https://github.com/nuttakulsv/nestjs-file-processing/actions/workflows/ci.yml/badge.svg)](https://github.com/nuttakulsv/nestjs-file-processing/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/nestjs-file-processing.svg)](https://www.npmjs.com/package/nestjs-file-processing)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![NestJS 12](https://img.shields.io/badge/NestJS-12-e0234e.svg)](https://nestjs.com)

โมดูลรับอัปโหลดไฟล์สำหรับ NestJS ที่ดูจากเนื้อไฟล์จริงว่าเป็นไฟล์อะไร ลบข้อมูลที่ผู้ใช้ไม่ได้ตั้งใจส่งมา และอ่าน CSV ภาษาไทยที่ export จาก Excel ได้โดยไม่เป็นภาษาต่างดาว

ตัวอย่างข้างล่างรันกับ [example app](examples/basic) ใน repo นี้ ผลลัพธ์ copy มาจาก terminal ตรง ๆ ตัดเฉพาะค่าที่ยาวเกินด้วย `...`

**ไฟล์ zip ที่เปลี่ยนนามสกุลเป็น `.png` และ browser บอกว่าเป็น `image/png`**

```console
$ curl -i -F "file=@archive.png;type=image/png" localhost:3000/avatars
HTTP/1.1 415 Unsupported Media Type
{"message":"File type application/zip is not allowed","error":"Unsupported Media Type","statusCode":415}
```

ชนิดไฟล์ดูจาก byte แรก ๆ ของไฟล์ ไม่ได้เชื่อนามสกุลหรือ `Content-Type` ที่ client ส่งมา

**รูปจากมือถือที่มีพิกัด GPS ติดมาใน EXIF**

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

ไฟล์ที่เก็บจริงไม่มี EXIF เหลือเลย และถูกหมุนให้ตั้งตรงก่อน (จาก 1200x800 แนวนอนกลายเป็น 800x1200) เพราะพอลบ metadata ค่า orientation ก็หายไปด้วย ชื่อไฟล์ภาษาไทยก็ยังอยู่ครบ ซึ่งปกติจะไม่รอด (ดู[หัวข้อข้างล่าง](#thai-file-names))

**รายชื่อลูกค้าที่ save เป็น CSV จาก Excel ภาษาไทย**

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

encoding ถูกตรวจเจอเอง หัวคอลัมน์ภาษาไทยถูก map เป็น `name`, `email`, `phone` และแถวที่ผิดจะบอกเลขแถวกับชื่อคอลัมน์ตรงกับที่ผู้ใช้เห็นใน Excel ส่วน `GET /jobs/:id/errors.csv` ให้รายการเดียวกันเป็นไฟล์ที่เปิดใน Excel ได้เลย

![หน้า example app หลังอัปโหลดรูปและ import CSV](docs/example-page.png)

## ทำไมถึงมีโปรเจกต์นี้

โค้ดอัปโหลดใน NestJS ส่วนใหญ่จบที่ `FileInterceptor` + memory storage แล้วเช็ก `file.mimetype` ก่อน save ซึ่งมีปัญหาที่มักโผล่มาทีหลัง

- `mimetype` คือค่าที่ client บอกมา จะใส่อะไรก็ได้
- memory storage เก็บทั้งไฟล์ไว้ใน RAM ก่อนโค้ดเราจะได้ทำอะไร
- รูปจากมือถือมีพิกัด GPS ติดมา ถ้าเอาไฟล์ต้นฉบับไปแสดงต่อ ก็เท่ากับบอกคนอื่นว่าผู้ใช้อยู่ที่ไหน
- Excel บน Windows ภาษาไทยยัง save CSV เป็น Windows-874 (TIS-620) อยู่ อ่านเป็น UTF-8 เมื่อไหร่ ภาษาไทยกลายเป็น `�` ทั้งไฟล์

โมดูลนี้ทำเวอร์ชันที่ถูกต้องไว้ให้ครั้งเดียว stream body ตรวจชนิดไฟล์จาก byte จริง ตัดเมื่อเกิน limit ระหว่างที่ข้อมูลยังไหลเข้ามา encode รูปใหม่ อ่าน CSV ภาษาไทย และเก็บกวาดไฟล์ที่ค้างเองเมื่อมีอะไรพัง

## ติดตั้ง

```bash
npm install nestjs-file-processing
```

ถ้าใช้ S3, MinIO หรือ Cloudflare R2 ให้ลง AWS SDK เพิ่ม (เป็น optional peer dependency)

```bash
npm install @aws-sdk/client-s3 @aws-sdk/lib-storage @aws-sdk/s3-request-presigner
```

ต้องใช้ Node.js 20.19 ขึ้นไป, NestJS 12 และ `@nestjs/platform-express` ตอนนี้ยังไม่รองรับ Fastify

## เริ่มใช้งาน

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

`@FileUpload('avatar')` จะอ่าน multipart body ตามกฎของ profile `avatar` เก็บไฟล์กับ variant ต่าง ๆ แล้วส่งผลลัพธ์มาให้ error ทั้งหมดเป็น HTTP exception ปกติของ Nest exception filter ที่มีอยู่ก็จับได้เหมือนเดิม

โมดูลเป็น global เป็นค่าเริ่มต้น ถ้าอยาก import ทีละโมดูลให้ส่ง `isGlobal: false`

ถ้าค่า config มาจาก `ConfigService` ใช้ `forRootAsync()` ได้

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

## Upload profile

profile คือชุดกฎสำหรับการอัปโหลดแต่ละแบบ ตั้งชื่อเองได้

| Option | ค่าเริ่มต้น | |
| --- | --- | --- |
| `maxFileSize` | ต้องระบุ | เป็น byte หรือ string เช่น `'5MB'`, `'512KB'` (หน่วย 1024) |
| `accept` | ต้องระบุ | MIME type ที่ยอมรับ ตรวจจากเนื้อไฟล์ ใช้ `'image/*'` ได้ |
| `field` | `'file'` | ชื่อ field ที่ส่งไฟล์มา ถ้ามาใน field อื่นตอบ 400 |
| `maxFiles` | `1` | เกินนี้ตอบ 400 |
| `prefix` | ชื่อ profile | ส่วนแรกของ storage key |
| `image` | ไม่มี | ให้ encode รูปใหม่ ดูหัวข้อรูปภาพ |

ระดับโมดูลมี `limits.fields` (20) กับ `limits.fieldSize` (`'64KB'`) สำหรับ text field, `jobs.concurrency` (2), `jobs.retainMs` (1 ชั่วโมง) และ `hooks`

storage key หน้าตาประมาณ `avatar/2026/10/0b0c4d0e-....jpg` นามสกุลมาจากชนิดไฟล์ที่ตรวจได้ ชื่อไฟล์ของ client เก็บไว้แค่ใน `originalName` ไม่เคยถูกเอาไปใช้เป็น key

### Text field ที่ส่งมาพร้อมไฟล์

Nest resolve parameter ของ handler พร้อมกันทุกตัว `@Body()` จึงทำงานก่อนที่ multipart body จะ parse เสร็จและได้ค่าว่าง ให้ใช้ `@UploadFields()` ที่ระบุ profile เดียวกันแทน

```ts
@Post('documents')
upload(
  @FileUpload('document') files: StoredFile[],
  @UploadFields('document') fields: Record<string, string>,
) {
  return { note: fields.note, count: files.length };
}
```

สอง decorator นี้ใช้ผลการ parse request ครั้งเดียวกัน

### ผลลัพธ์ที่ได้

```ts
interface StoredFile {
  key: string;            // key ของไฟล์ต้นฉบับใน storage
  profile: string;
  field: string;
  originalName: string;   // ชื่อไฟล์จาก client ที่ทำความสะอาดแล้ว ภาษาไทยยังอยู่
  mimeType: string;       // ตรวจจากเนื้อไฟล์ ไม่ใช่ค่าที่ client ส่งมา
  ext: string;
  size: number;           // ขนาดที่เก็บจริง
  sha256: string;         // hash ของ byte ที่ client ส่งมา
  width?: number;         // เฉพาะรูป
  height?: number;
  lqip?: string;          // webp ขนาด ~16px เป็น data URI
  variants?: Record<string, { key: string; mimeType: string; size: number; width?: number; height?: number }>;
}
```

### Error

| กรณี | Status | Message |
| --- | --- | --- |
| ไม่ใช่ multipart | 400 | `Expected a multipart/form-data request` |
| ไม่มีไฟล์ใน field ของ profile | 400 | `Missing file in field "file"` |
| ส่งไฟล์มาใน field อื่น | 400 | `Unexpected file field "photo"` |
| body เสีย หรือ client ตัดการเชื่อมต่อ | 400 | `Malformed multipart/form-data request` / `Upload was interrupted` |
| ไฟล์ใหญ่เกิน `maxFileSize` | 413 | `File is larger than 5 MB` |
| ไฟล์เกิน `maxFiles` หรือ text field เยอะ/ยาวเกิน | 400 | `Too many files, at most 5 allowed` |
| `Content-Length` เกินงบตั้งแต่แรก | 413 | `Request is larger than ...` (ตอบก่อนอ่าน body แล้วปิด connection) |
| ชนิดไฟล์ไม่อยู่ใน `accept` | 415 | `File type application/zip is not allowed` |
| รูปมี pixel เกิน `maxPixels` | 413 | `Image is larger than 40000000 pixels` |
| รูป decode ไม่ได้ | 400 | `Image could not be decoded` |

ถ้า request ไหนพัง ไฟล์ทุกไฟล์ที่เก็บไปแล้วใน request นั้นจะถูกลบ รวมถึง variant และไฟล์ที่อัปโหลดสำเร็จก่อนหน้าใน request เดียวกัน

## รูปภาพ

ใส่ `image` ใน profile แล้ว JPEG, PNG, WebP, AVIF, GIF, TIFF ที่ผ่านเข้ามาจะผ่าน [sharp](https://sharp.pixelplumbing.com) ตามลำดับนี้

1. เช็กจำนวน pixel จาก header ก่อน decode (`maxPixels` ค่าเริ่มต้น 40 ล้าน pixel) PNG ขนาด 50,000 x 50,000 อาจมีขนาดไฟล์แค่ไม่กี่ร้อย KB แต่ใช้ RAM 10 GB ตอน decode
2. หมุนรูปตาม EXIF orientation
3. encode ใหม่โดยไม่มี metadata EXIF, GPS, XMP, IPTC หายหมด และแปลงสีเป็น sRGB
4. resize แต่ละ variant (ไม่ขยายรูปเล็กให้ใหญ่ขึ้น) แล้ว encode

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

ไฟล์ต้นฉบับใช้ format เดิม (JPEG ก็ยังเป็น JPEG) รูปจะถูกอ่านเข้า memory ไม่เกิน `maxFileSize` เพราะ libvips ต้องใช้ทั้งรูปในการ resize อยู่แล้ว ส่วนไฟล์ที่ไม่ใช่รูปจะ stream ลง storage ตรง ๆ

## Import CSV / XLSX

`importSpreadsheet()` อ่าน CSV หรือ XLSX จับคู่หัวคอลัมน์กับ key ตรวจทีละแถวด้วย validator ที่รองรับ [Standard Schema](https://standardschema.dev) (Zod 4, Valibot, ArkType) แล้วรายงานปัญหาเป็นรายแถว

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

- การจับคู่หัวคอลัมน์ไม่สนตัวพิมพ์เล็กใหญ่ ช่องว่างเกิน และ zero-width character ที่มักติดมากับข้อความไทยที่ copy จากเว็บ
- cell ว่างจะไม่ถูกใส่ใน object ของแถว คอลัมน์บังคับที่ว่างจึงขึ้น error ว่า "ต้องระบุ" ไม่ใช่ "string ไม่ถูกต้อง"
- cell ใน CSV เป็น string เสมอ ส่วน XLSX เก็บชนิดเดิมไว้ (ตัวเลข วันที่ boolean) คอลัมน์ไหนเป็นได้ทั้งสองแบบให้ใช้ `z.coerce`
- `row` ใน error คือเลขแถวใน sheet โดยหัวตารางเป็นแถวที่ 1
- ถ้าไม่ใส่ `onRow` แถวที่ผ่านจะถูกเก็บใน `result.rows` ถ้าใส่ จะไม่เก็บอะไรไว้ใน memory
- เก็บ error ไว้แค่ 1000 รายการแรก (`maxErrors`) แต่ยังนับต่อจนจบ
- `errorsToCsv(result.errors)` คืน CSV ที่มี BOM เปิดใน Excel แล้วภาษาไทยไม่เพี้ยน

`importSpreadsheet()` export เป็นฟังก์ชันเดี่ยว ๆ ด้วย รับ `Buffer` หรือ `Readable` ได้ ถ้าไม่ได้ใช้ storage

### การตรวจ encoding

ค่าเริ่มต้น `encoding: 'auto'` จะดู 64 KB แรก ถ้ามี UTF-8 BOM หรือเป็น UTF-8 ที่ถูกต้องก็อ่านเป็น UTF-8 นอกนั้นอ่านเป็น Windows-874 ซึ่งครอบคลุม TIS-620 การ decode ใช้ `TextDecoder` ที่มากับ Node ไม่ต้องลง iconv แต่ต้องเป็น Node ที่มี full ICU (build ทางการมีอยู่แล้ว) ถ้าใช้ build แบบ `small-icu` ให้กำหนด `encoding` เองหรือติดตั้ง full ICU

## Background job และ progress

import ไม่กี่พันแถวก็นานเกินกว่าจะให้ผู้ใช้รอ request ค้างไว้ `FileJobs` รันงานเบื้องหลังโดยจำกัดจำนวนงานพร้อมกัน และให้ client ติดตามความคืบหน้าผ่าน Server-Sent Events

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

ฝั่ง browser

```js
const events = new EventSource(`/jobs/${jobId}/events`);
events.onmessage = (e) => {
  const job = JSON.parse(e.data);
  progressBar.value = job.progress;
  if (job.status === 'completed' || job.status === 'failed') events.close();
};
```

stream จะส่งสถานะปัจจุบันก่อน ตามด้วยทุกการเปลี่ยนแปลง แล้วจบเองเมื่องานเสร็จ

### ย้ายไป BullMQ

`FileJobs` เก็บงานไว้ใน memory restart แล้วหาย และแต่ละ instance เห็นแค่งานของตัวเอง เครื่องเดียวใช้ได้สบาย แต่ถ้ารันหลาย instance ควรย้ายไปใช้ queue โค้ด import ไม่ต้องแก้ เปลี่ยนแค่คนเรียก

```ts
// imports.processor.ts ใช้ @nestjs/bullmq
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

worker ที่อยู่คนละเครื่องต้องเข้าถึงไฟล์เดียวกันได้ ถึงตอนนั้นให้ใช้ `S3Storage` (หรือ volume ที่แชร์กัน) แทน `LocalStorage` ส่วน progress ใช้ `QueueEvents` ของ BullMQ ป้อนเข้า SSE endpoint เดิมได้

## Storage

### ดิสก์ในเครื่อง

```ts
new LocalStorage({ root: '/var/lib/myapp/uploads' });
```

ไฟล์จะถูกเขียนเป็นชื่อชั่วคราวแล้ว rename เมื่อเขียนเสร็จ จึงไม่มีใครเห็นไฟล์ที่เขียนไม่ครบ key ถูกตรวจด้วย pattern ที่เข้มงวดและต้องอยู่ใต้ `root` เท่านั้น `../`, absolute path และ backslash ถูกปฏิเสธหมด

### S3, MinIO, Cloudflare R2

```ts
import { S3Client } from '@aws-sdk/client-s3';
import { S3Storage } from 'nestjs-file-processing/s3';

new S3Storage({
  bucket: 'uploads',
  keyPrefix: 'prod/',
  client: new S3Client({
    region: 'auto',
    endpoint: 'https://<account>.r2.cloudflarestorage.com', // MinIO ใช้ http://localhost:9000
    forcePathStyle: true, // MinIO ต้องเปิด
  }),
});
```

อัปโหลดแบบ multipart (`@aws-sdk/lib-storage` part ละ 8 MB ส่งพร้อมกัน 4 part) และยกเลิกให้เองถ้า client หลุดหรือเกิน limit จะได้ไม่เสียเงินค่า part ที่ค้าง `files.url(key)` คืน presigned GET URL (ค่าเริ่มต้น 15 นาที) ซึ่ง example app ใช้ redirect ตอนดาวน์โหลด

### เขียน storage เอง

implement 4 method นี้

```ts
interface FileStorage {
  put(key: string, body: Readable | Buffer, meta: { contentType: string }): Promise<void>;
  get(key: string): Promise<{ body: Readable; contentType?: string; size?: number }>;
  delete(key: string): Promise<void>;
  url?(key: string, expiresInSeconds?: number): Promise<string>;
}
```

`put` ต้องอ่าน stream จนจบหรือไม่ก็ reject เพราะ size limit ทำงานโดยทำให้ stream นั้น error

## Hook

```ts
FileProcessingModule.forRoot({
  storage,
  profiles,
  hooks: {
    beforeStore(file, req) {
      // file.mimeType ตรวจมาแล้ว throw เพื่อปฏิเสธก่อนเขียนอะไรลง storage
    },
    async afterStore(file, { storage }) {
      // throw เพื่อปฏิเสธ ไฟล์และ variant จะถูกลบ
    },
  },
});
```

[`examples/basic/src/clamav.ts`](examples/basic/src/clamav.ts) เป็น hook `afterStore` ที่ stream ไฟล์ไปให้ `clamd` ด้วยคำสั่ง `INSTREAM` แล้วตอบ 422 ถ้าเจอไวรัส ไม่มี dependency เพิ่ม เปิดใช้ใน example ได้ด้วย `CLAMAV_HOST=127.0.0.1`

## ใช้นอก HTTP request

ไฟล์ที่ไม่ได้มาจากฟอร์ม เช่น รูปที่ดาวน์โหลดจาก webhook ของ LINE หรือรายงานที่ระบบสร้างเอง ใช้กฎของ profile เดียวกันได้

```ts
const res = await fetch(contentUrl, { headers: { Authorization: `Bearer ${token}` } });
const stored = await files.store('slip', Buffer.from(await res.arrayBuffer()), 'slip.jpg');
```

`store()` รับ `Readable` ได้ด้วย

## เรื่องความปลอดภัย

- การตรวจจาก magic bytes กันไฟล์เปลี่ยนนามสกุลได้ แต่ PDF ที่ถูกต้องก็ยังซ่อนของอันตรายได้ ถ้าผู้ใช้ดาวน์โหลดไฟล์ของกันและกัน ควรสแกนไวรัสด้วย hook
- ไฟล์ text ไม่มี magic number ไฟล์จะถูกมองเป็น `text/csv` ก็ต่อเมื่อตัวอย่างข้อมูลไม่มี byte แบบ binary และ client ตั้งชื่อเป็น `.csv` ไม่งั้นจะเป็น `text/plain`
- เวลาเสิร์ฟไฟล์ของผู้ใช้ ให้ใส่ `X-Content-Type-Options: nosniff` และถ้าทำได้ให้เสิร์ฟจาก origin อื่น หรือใส่ `Content-Security-Policy: sandbox` example app ใส่ทั้งสองอย่างใน `GET /files/*`
- ตั้ง body size limit ที่ reverse proxy ด้วย โมดูลเช็ก `Content-Length` ตั้งแต่แรกและนับ byte ระหว่างรับ แต่ nginx ตัด request 10 GB ทิ้งได้ตั้งแต่ก่อนถึง Node
- `originalName` ผ่านการทำความสะอาดแล้ว (ลบตัวคั่น path และ control character) แต่ก็ยังเป็น input จากผู้ใช้ เวลาแสดงผลต้อง escape

## Deploy

- sharp มี binary สำเร็จรูปสำหรับ Linux (glibc และ musl), macOS และ Windows ถ้าใช้ Alpine ให้ `npm ci` ใน image ไม่ใช่ copy `node_modules` จากเครื่องตัวเอง
- ใน Docker ให้ mount โฟลเดอร์ของ `LocalStorage` เป็น volume ไม่งั้นไฟล์จะหายไปพร้อม container
- การอัปโหลดถือ connection ไว้นานเท่าที่ client ใช้ส่ง ให้เพิ่ม timeout ของ proxy สำหรับ route อัปโหลด (`client_body_timeout`, `proxy_read_timeout` ใน nginx) และตั้ง `client_max_body_size` ให้สัมพันธ์กับ profile
- job รันใน process เดียวกับ HTTP server import หนัก ๆ จะแย่ง CPU กับ request ถ้าเป็นปัญหา ดูหัวข้อ[ย้ายไป BullMQ](#ย้ายไป-bullmq)

## ข้อจำกัดและคำถามที่พบบ่อย

**ใช้กับ Fastify ได้ไหม** ยังไม่ได้ ตัว parser อ่าน Node request ตรง ๆ ซึ่งใช้ได้กับ Express ส่วน Fastify ต้องมี adapter แยก

**ทำไม XLSX ต้องโหลดเข้า memory ทั้งไฟล์** streaming reader ของ ExcelJS ทำข้อมูลหายแบบเงียบ ๆ กับไฟล์บางแบบ (เจอกับไฟล์ที่ ExcelJS เขียนเองด้วย ซึ่ง `sharedStrings.xml` อยู่หลัง sheet) ความถูกต้องสำคัญกว่า จึงอ่าน XLSX ทีเดียวทั้งไฟล์ ตั้ง limit ของ XLSX ให้พอดี ๆ ถ้าข้อมูลเยอะมากให้ขอเป็น CSV แทน ซึ่ง stream ได้ทั้งหมด

**อ่านได้แค่ worksheet แรก?** ใช่ ตอนนี้แค่ sheet แรก

**GIF เคลื่อนไหว** ถ้า profile มี `image` จะเหลือแค่เฟรมแรก ถ้าต้องการภาพเคลื่อนไหวอย่าใส่ `image` ใน profile นั้น

**HEIC จาก iPhone** sharp แบบสำเร็จรูป decode HEIC ไม่ได้ profile ที่มี `image` จึงไม่ encode ให้ ถ้าใส่ `image/heic` ใน `accept` ไฟล์จะถูกเก็บตามเดิมพร้อม metadata ทั้งหมด แต่ปกติ Safari บน iOS จะแปลงรูปเป็น JPEG ให้ตอนเลือกผ่าน file input อยู่แล้ว

**เบอร์โทรหายเลข 0 ข้างหน้า** เกิดใน Excel ตั้งแต่ก่อนไฟล์มาถึงเรา cell ที่พิมพ์ `0812345678` จะกลายเป็นตัวเลข `812345678` ระบบ import จะรายงานว่าไม่ถูกต้อง ให้ผู้ใช้ตั้ง format คอลัมน์เป็น text หรือแก้ใน schema

<a id="thai-file-names"></a>
**ชื่อไฟล์ภาษาไทยกลายเป็น `à¸£à¸¹à¸...`** busboy decode parameter ใน header เป็น Latin-1 ถ้าไม่ได้ตั้งค่าอะไร ขณะที่ browser ส่งชื่อไฟล์มาเป็น UTF-8 ดิบ ๆ โมดูลนี้ตั้ง `defParamCharset: 'utf8'` ไว้ให้และมี e2e test ครอบอยู่ ถ้าใช้ busboy หรือ multer ตรง ๆ option นี้แหละที่ต้องตั้ง

## รัน example

```bash
npm install
npm run example        # http://localhost:3000
```

app ใน [`examples/basic`](examples/basic) มี endpoint ทั้งสามตัวที่อยู่ด้านบนสุดของหน้านี้ บวก `/documents` และเสิร์ฟหน้าอัปโหลดในภาพ screenshot ตั้ง `UPLOAD_DIR` เพื่อเปลี่ยนที่เก็บไฟล์ หรือตั้ง `S3_BUCKET` (พร้อม `S3_ENDPOINT`, `S3_REGION` และ AWS credentials ตามปกติ) เพื่อใช้ S3 หรือ MinIO

ไฟล์ใน `test/fixtures` สร้างขึ้นมาทั้งหมด `npm run fixtures` สร้างใหม่ได้ ชื่อ อีเมล และเบอร์โทรในไฟล์เป็นข้อมูลสมมติ

## ร่วมพัฒนา

ดู [CONTRIBUTING.md](CONTRIBUTING.md) เปิด issue เป็นภาษาไทยได้เลย

## ขอบคุณ

โปรเจกต์นี้สร้างอยู่บน [busboy](https://github.com/mscdex/busboy), [file-type](https://github.com/sindresorhus/file-type), [sharp](https://github.com/lovell/sharp), [csv-parse](https://csv.js.org/parse/) และ [ExcelJS](https://github.com/exceljs/exceljs) status code ของ limit ต่าง ๆ ยึดตามที่ `FileInterceptor` ของ Nest ตอบเวลา multer error (413 เมื่อไฟล์ใหญ่เกิน 400 เมื่อจำนวนเกิน) ย้ายมาใช้แล้ว API จะตอบเหมือนเดิม วิธีใช้ `clone()` เพื่อสร้างหลาย output จากการ decode ครั้งเดียวมาจากเอกสารของ sharp และตัวอย่าง ClamAV ทำตามคำอธิบาย `INSTREAM` ใน[คู่มือ clamd](https://docs.clamav.net/manual/Usage/Scanning.html)

## License

[MIT](LICENSE)
