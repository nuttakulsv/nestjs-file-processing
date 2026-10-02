import type { StandardSchemaV1 } from '@standard-schema/spec';
import { parse as parseCsv } from 'csv-parse';
import ExcelJS from 'exceljs';
import { Readable, Transform } from 'node:stream';
import { buffer } from 'node:stream/consumers';

export type TextEncodingName = 'utf-8' | 'windows-874';

export interface RowError {
  /** Row number as shown in the spreadsheet; the header is row 1. */
  row: number;
  /** Header text of the offending column, when the error maps to one. */
  column?: string;
  message: string;
}

export interface ImportProgress {
  rows: number;
  bytes: number;
  /** 0-100, only when totalBytes is known. */
  percent?: number;
}

export interface ImportOptions<T> {
  schema: StandardSchemaV1<unknown, T>;
  /** Map row keys to accepted header names, e.g. { name: ['ชื่อ', 'Name'] }. Unmapped columns are dropped. */
  columns?: Record<string, string | string[]>;
  /** Detected from the first bytes when omitted. */
  format?: 'csv' | 'xlsx';
  /** CSV only. "auto" picks UTF-8 when the sample is valid UTF-8, otherwise Windows-874 (TIS-620). */
  encoding?: 'auto' | TextEncodingName;
  /** Called for each valid row, in order. When omitted, valid rows are collected in `rows`. */
  onRow?: (row: T, rowNumber: number) => void | Promise<void>;
  onProgress?: (progress: ImportProgress) => void;
  /** Used to compute `percent` in progress events. */
  totalBytes?: number;
  /** Stop recording errors after this many. Counting continues. Default 1000. */
  maxErrors?: number;
}

export interface ImportResult<T> {
  format: 'csv' | 'xlsx';
  encoding?: TextEncodingName;
  total: number;
  valid: number;
  invalid: number;
  errors: RowError[];
  errorsTruncated: boolean;
  rows: T[];
}

type Cell = string | number | boolean | Date | undefined;
interface RawRow {
  row: number;
  cells: Cell[];
}

const PROGRESS_EVERY = 250;
const SAMPLE_BYTES = 64 * 1024;

export async function importSpreadsheet<T>(
  input: Readable | Buffer,
  options: ImportOptions<T>,
): Promise<ImportResult<T>> {
  const source = Buffer.isBuffer(input) ? Readable.from([input]) : input;
  let bytes = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      bytes += chunk.length;
      cb(null, chunk);
    },
  });
  source.on('error', (err) => counter.destroy(err));
  source.pipe(counter);

  const { head, stream } = await peek(counter, SAMPLE_BYTES);
  const format = options.format ?? (isZip(head) ? 'xlsx' : 'csv');
  let encoding: TextEncodingName | undefined;
  let rowCount: number | undefined;
  let rows: AsyncIterable<RawRow>;
  if (format === 'xlsx') {
    rows = readXlsx(stream, (count) => (rowCount = count));
  } else {
    encoding =
      !options.encoding || options.encoding === 'auto' ? detectEncoding(head) : options.encoding;
    rows = readCsv(stream, encoding);
  }

  const result: ImportResult<T> = {
    format,
    encoding,
    total: 0,
    valid: 0,
    invalid: 0,
    errors: [],
    errorsTruncated: false,
    rows: [],
  };
  const maxErrors = options.maxErrors ?? 1000;
  const progress = (done = false) => {
    const p: ImportProgress = { rows: result.total, bytes };
    const ratio = rowCount
      ? (result.total + 1) / rowCount
      : options.totalBytes
        ? bytes / options.totalBytes
        : undefined;
    if (ratio !== undefined) p.percent = done ? 100 : Math.min(99, Math.round(ratio * 100));
    options.onProgress?.(p);
  };
  const addError = (error: RowError) => {
    if (result.errors.length < maxErrors) result.errors.push(error);
    else result.errorsTruncated = true;
  };

  let header: { labels: string[]; keys: (string | undefined)[] } | undefined;
  for await (const raw of rows) {
    if (!header) {
      header = mapHeader(raw.cells, options.columns);
      continue;
    }
    if (raw.cells.every((c) => c === undefined)) continue;

    result.total++;
    const record: Record<string, Cell> = {};
    header.keys.forEach((key, i) => {
      if (key !== undefined && raw.cells[i] !== undefined) record[key] = raw.cells[i];
    });

    let outcome = options.schema['~standard'].validate(record);
    if (outcome instanceof Promise) outcome = await outcome;
    if (outcome.issues) {
      result.invalid++;
      for (const issue of outcome.issues) {
        const key = pathKey(issue.path?.[0]);
        const index = key === undefined ? -1 : header.keys.indexOf(key);
        addError({
          row: raw.row,
          column: index >= 0 ? header.labels[index] : key,
          message: issue.message,
        });
      }
    } else {
      result.valid++;
      if (options.onRow) await options.onRow(outcome.value, raw.row);
      else result.rows.push(outcome.value);
    }
    if (result.total % PROGRESS_EVERY === 0) progress();
  }
  progress(true);
  return result;
}

export function errorsToCsv(errors: RowError[]): string {
  const quote = (v: string | number | undefined) => {
    const s = v === undefined ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = errors.map((e) => [e.row, e.column, e.message].map(quote).join(','));
  // The BOM makes Excel open UTF-8 Thai text correctly.
  return `\uFEFFrow,column,message\r\n${lines.join('\r\n')}${lines.length ? '\r\n' : ''}`;
}

export function detectEncoding(sample: Buffer): TextEncodingName {
  if (sample[0] === 0xef && sample[1] === 0xbb && sample[2] === 0xbf) return 'utf-8';
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(sample, { stream: true });
    return 'utf-8';
  } catch {
    return 'windows-874';
  }
}

async function* readCsv(stream: Readable, encoding: TextEncodingName): AsyncIterable<RawRow> {
  const decoder = new TextDecoder(encoding);
  const text = new Transform({
    readableObjectMode: true,
    transform(chunk: Buffer, _enc, cb) {
      cb(null, decoder.decode(chunk, { stream: true }));
    },
    flush(cb) {
      cb(null, decoder.decode());
    },
  });
  const parser = parseCsv({
    bom: true,
    relax_column_count: true,
    relax_quotes: true,
    skip_empty_lines: true,
    info: true,
  });
  stream.on('error', (err) => parser.destroy(err));
  text.on('error', (err) => parser.destroy(err));
  stream.pipe(text).pipe(parser);

  for await (const { record, info } of parser as AsyncIterable<{
    record: string[];
    info: { lines: number };
  }>) {
    yield { row: info.lines, cells: record.map(textCell) };
  }
}

// ExcelJS's streaming WorkbookReader drops worksheets when sharedStrings.xml comes after the
// sheet in the archive (the layout ExcelJS itself writes), so XLSX is loaded in one go.
async function* readXlsx(
  stream: Readable,
  onRowCount: (count: number) => void,
): AsyncIterable<RawRow> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load((await buffer(stream)) as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return;
  onRowCount(sheet.actualRowCount);
  for (let number = 1; number <= sheet.rowCount; number++) {
    const row = sheet.getRow(number);
    if (!row.hasValues) continue;
    const values = Array.isArray(row.values) ? row.values.slice(1) : [];
    yield { row: number, cells: Array.from(values, xlsxCell) };
  }
}

function textCell(value: string): Cell {
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function xlsxCell(value: ExcelJS.CellValue | undefined): Cell {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string') return textCell(value);
  if (typeof value === 'number' || typeof value === 'boolean' || value instanceof Date)
    return value;
  if ('richText' in value) return textCell(value.richText.map((t) => t.text).join(''));
  if ('formula' in value || 'sharedFormula' in value) {
    return xlsxCell((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
  }
  if ('text' in value) return textCell(String(value.text));
  return undefined;
}

function mapHeader(cells: Cell[], columns?: Record<string, string | string[]>) {
  const labels = cells.map((c) => (c === undefined ? '' : String(c)));
  if (!columns) return { labels, keys: labels.map((l) => l || undefined) };
  const lookup = new Map<string, string>();
  for (const [key, names] of Object.entries(columns)) {
    for (const name of [key, ...(Array.isArray(names) ? names : [names])]) {
      lookup.set(normalizeHeader(name), key);
    }
  }
  return { labels, keys: labels.map((l) => lookup.get(normalizeHeader(l))) };
}

function normalizeHeader(value: string): string {
  return value
    .normalize('NFC')
    .replace(/[\u200b-\u200d\uFEFF]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function pathKey(segment: PropertyKey | StandardSchemaV1.PathSegment | undefined) {
  if (segment === undefined) return undefined;
  const key = typeof segment === 'object' ? segment.key : segment;
  return String(key);
}

function isZip(head: Buffer): boolean {
  return head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
}

/** Reads up to `bytes` from the stream and returns a stream that replays them first. */
async function peek(stream: Readable, bytes: number): Promise<{ head: Buffer; stream: Readable }> {
  const chunks: Buffer[] = [];
  let length = 0;
  const iterator = stream[Symbol.asyncIterator]();
  while (length < bytes) {
    const { value, done } = await iterator.next();
    if (done) break;
    chunks.push(value as Buffer);
    length += (value as Buffer).length;
  }
  const head = Buffer.concat(chunks);
  async function* replay() {
    if (head.length) yield head;
    for (;;) {
      const { value, done } = await iterator.next();
      if (done) return;
      yield value as Buffer;
    }
  }
  return { head, stream: Readable.from(replay(), { objectMode: false }) };
}
