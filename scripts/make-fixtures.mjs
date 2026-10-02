// Writes the synthetic files in test/fixtures. All names, emails and numbers are made up.
import ExcelJS from 'exceljs';
import { mkdir, writeFile } from 'node:fs/promises';
import { crc32 } from 'node:zlib';
import sharp from 'sharp';

const dir = new URL('../test/fixtures/', import.meta.url);
await mkdir(dir, { recursive: true });
const out = (name, data) => writeFile(new URL(name, dir), data);

const header = ['ชื่อ', 'อีเมล', 'เบอร์โทร', 'จังหวัด'];
const customers = [
  ['สมชาย ใจดี', 'somchai@example.com', '0812345678', 'เชียงใหม่'],
  ['สุดา รักเรียน', 'suda@example.com', '0898765432', 'ขอนแก่น'],
  ['', 'nobody@example.com', '0861112222', 'ภูเก็ต'],
  ['วีระ กล้าหาญ', 'weera-at-example.com', '0923334444', 'ชลบุรี'],
  ['มาลี สวยงาม', 'malee@example.com', '021234567', 'กรุงเทพมหานคร'],
  ['อนันต์ มั่นคง', 'anan@example.com', '0655556666', 'นครราชสีมา'],
  ['', '', '', ''],
  ['บริษัท ไทยรุ่งเรือง จำกัด, สาขา 2', 'office@example.com', '0991231234', 'สงขลา'],
  ['ณัฐวุฒิ ทองดี', 'nattawut@example', '08-1234-5678', ''],
];

const csvCell = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const csv = [header, ...customers].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
await out('customers-utf8.csv', csv);

// Windows-874 / TIS-620: Thai block U+0E01..U+0E5B maps to bytes 0xA1..0xFB, ASCII is unchanged.
const tis620 = Buffer.from(
  Array.from(csv, (ch) => {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) return cp;
    if (cp >= 0x0e01 && cp <= 0x0e5b) return cp - 0x0e00 + 0xa0;
    throw new Error(`No TIS-620 byte for ${ch}`);
  }),
);
await out('customers-windows-874.csv', tis620);

const workbook = new ExcelJS.Workbook();
const sheet = workbook.addWorksheet('ลูกค้า');
sheet.addRow(header);
for (const row of customers) sheet.addRow(row);
// Excel turns 0812345678 typed into a cell into the number 812345678.
sheet.addRow(['ปิยะ ตัวเลข', 'piya@example.com', 812345678, 'ลำปาง']);
await out('customers.xlsx', Buffer.from(await workbook.xlsx.writeBuffer()));

const photo = await sharp({
  create: { width: 1200, height: 800, channels: 3, background: '#2f7d6d' },
})
  .composite([
    {
      input: Buffer.from(
        '<svg width="1200" height="800"><rect x="80" y="80" width="400" height="240" fill="#f2c14e"/></svg>',
      ),
    },
  ])
  .jpeg({ quality: 85 })
  .withExif({
    IFD0: { Make: 'FixtureCam', Model: 'Synthetic 1' },
    IFD3: {
      GPSLatitudeRef: 'N',
      GPSLatitude: '13/1 44/1 12/1',
      GPSLongitudeRef: 'E',
      GPSLongitude: '100/1 31/1 5/1',
    },
  })
  .withMetadata({ orientation: 6 })
  .toBuffer();
await out('photo-gps.jpg', photo);

await out(
  'logo.png',
  await sharp({ create: { width: 256, height: 256, channels: 4, background: '#1d4ed8' } })
    .png()
    .toBuffer(),
);

await out('archive.png', storedZip('readme.txt', Buffer.from('not an image\n')));

await out(
  'invoice.pdf',
  Buffer.from(
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n' +
      '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
      '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\n' +
      'trailer<</Root 1 0 R>>\n%%EOF\n',
  ),
);

function storedZip(name, data) {
  const fileName = Buffer.from(name);
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(fileName.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(fileName.length, 28);
  const centralOffset = local.length + fileName.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + fileName.length, 12);
  end.writeUInt32LE(centralOffset, 16);
  return Buffer.concat([local, fileName, data, central, fileName, end]);
}

console.log('fixtures written to test/fixtures');
