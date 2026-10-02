import { Readable } from 'node:stream';
import { z } from 'zod';
import { detectEncoding, errorsToCsv, importSpreadsheet } from '../src/index.js';
import { fixture } from './helpers.js';

const schema = z.object({
  name: z.string({ error: 'ต้องระบุชื่อ' }),
  email: z.email('อีเมลไม่ถูกต้อง'),
  phone: z.coerce.string().regex(/^0[689]\d{8}$/, 'เบอร์มือถือไม่ถูกต้อง'),
  province: z.string().optional(),
});
const columns = {
  name: 'ชื่อ',
  email: ['อีเมล', 'Email'],
  phone: 'เบอร์โทร',
  province: 'จังหวัด',
};

const expectedErrors = [
  { row: 4, column: 'ชื่อ', message: 'ต้องระบุชื่อ' },
  { row: 5, column: 'อีเมล', message: 'อีเมลไม่ถูกต้อง' },
  { row: 6, column: 'เบอร์โทร', message: 'เบอร์มือถือไม่ถูกต้อง' },
  { row: 10, column: 'อีเมล', message: 'อีเมลไม่ถูกต้อง' },
  { row: 10, column: 'เบอร์โทร', message: 'เบอร์มือถือไม่ถูกต้อง' },
];

describe('importSpreadsheet', () => {
  it.each([
    ['customers-utf8.csv', 'utf-8'],
    ['customers-windows-874.csv', 'windows-874'],
  ])('reads %s with Thai headers', async (name, encoding) => {
    const result = await importSpreadsheet(fixture(name), { schema, columns });
    expect(result).toMatchObject({ format: 'csv', encoding, total: 8, valid: 4, invalid: 4 });
    expect(result.errors).toEqual(expectedErrors);
    expect(result.rows[0]).toEqual({
      name: 'สมชาย ใจดี',
      email: 'somchai@example.com',
      phone: '0812345678',
      province: 'เชียงใหม่',
    });
    expect(result.rows[3]!.name).toBe('บริษัท ไทยรุ่งเรือง จำกัด, สาขา 2');
  });

  it('handles a UTF-8 BOM and CSV split into tiny chunks', async () => {
    const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), fixture('customers-utf8.csv')]);
    const chunks = Array.from({ length: Math.ceil(bytes.length / 7) }, (_, i) =>
      bytes.subarray(i * 7, i * 7 + 7),
    );
    const result = await importSpreadsheet(Readable.from(chunks), { schema, columns });
    expect(result).toMatchObject({ encoding: 'utf-8', total: 8, valid: 4 });
    expect(result.rows[0]!.name).toBe('สมชาย ใจดี');
  });

  it('reads the first worksheet of an XLSX file', async () => {
    const result = await importSpreadsheet(fixture('customers.xlsx'), { schema, columns });
    expect(result).toMatchObject({ format: 'xlsx', total: 9, valid: 4, invalid: 5 });
    expect(result.errors.at(-1)).toEqual({
      row: 11,
      column: 'เบอร์โทร',
      message: 'เบอร์มือถือไม่ถูกต้อง',
    });
  });

  it('streams rows to onRow and reports progress', async () => {
    const seen: number[] = [];
    const progress: (number | undefined)[] = [];
    const csv = fixture('customers-utf8.csv');
    const result = await importSpreadsheet(Readable.from([csv]), {
      schema,
      columns,
      totalBytes: csv.length,
      onRow: (_row, rowNumber) => {
        seen.push(rowNumber);
      },
      onProgress: (p) => progress.push(p.percent),
    });
    expect(seen).toEqual([2, 3, 7, 9]);
    expect(result.rows).toEqual([]);
    expect(progress.at(-1)).toBe(100);
  });

  it('caps the error list but keeps counting', async () => {
    const lines = ['ชื่อ,อีเมล,เบอร์โทร', ...Array.from({ length: 50 }, (_, i) => `n${i},bad,1`)];
    const result = await importSpreadsheet(Buffer.from(lines.join('\n')), {
      schema,
      columns,
      maxErrors: 10,
    });
    expect(result.invalid).toBe(50);
    expect(result.errors).toHaveLength(10);
    expect(result.errorsTruncated).toBe(true);
  });

  it('keeps raw headers as keys when no column map is given', async () => {
    const result = await importSpreadsheet(Buffer.from('a,b\n1,2\n'), {
      schema: z.object({ a: z.coerce.number(), b: z.coerce.number() }),
    });
    expect(result.rows).toEqual([{ a: 1, b: 2 }]);
  });
});

describe('detectEncoding', () => {
  it('tells UTF-8 from TIS-620', () => {
    expect(detectEncoding(fixture('customers-utf8.csv'))).toBe('utf-8');
    expect(detectEncoding(fixture('customers-windows-874.csv'))).toBe('windows-874');
    expect(detectEncoding(Buffer.from('plain ascii'))).toBe('utf-8');
  });
});

describe('errorsToCsv', () => {
  it('writes a BOM and quotes when needed', () => {
    const csv = errorsToCsv([{ row: 3, column: 'ชื่อ', message: 'ต้องมี "ชื่อ", และนามสกุล' }]);
    expect(csv).toBe('\uFEFFrow,column,message\r\n3,ชื่อ,"ต้องมี ""ชื่อ"", และนามสกุล"\r\n');
  });
});
