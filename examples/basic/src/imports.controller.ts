import { Controller, Get, Header, NotFoundException, Param, Post, Sse } from '@nestjs/common';
import {
  errorsToCsv,
  FileJobs,
  FileProcessingService,
  FileUpload,
  type ImportResult,
  type StoredFile,
} from 'nestjs-file-processing';
import { customerColumns, customerSchema, type Customer } from './customer.schema.js';

type CustomerImport = Omit<ImportResult<Customer>, 'rows'> & { imported: number };

@Controller()
export class ImportsController {
  // Stand-in for a database table.
  readonly customers: Customer[] = [];

  constructor(
    private readonly files: FileProcessingService,
    private readonly jobs: FileJobs,
  ) {}

  @Post('imports/customers')
  startImport(@FileUpload('import') [file]: StoredFile[]) {
    const job = this.jobs.run<CustomerImport>('import-customers', async (ctx) => {
      let imported = 0;
      const { rows: _rows, ...summary } = await this.files.importSpreadsheet(file!, {
        schema: customerSchema,
        columns: customerColumns,
        onRow: (customer) => {
          this.customers.push(customer);
          imported++;
        },
        onProgress: ({ percent, rows }) => ctx.progress(percent ?? 0, `${rows} rows`),
      });
      await this.files.remove(file!);
      return { ...summary, imported };
    });
    return { jobId: job.id, status: `/jobs/${job.id}`, events: `/jobs/${job.id}/events` };
  }

  @Get('jobs/:id')
  job(@Param('id') id: string) {
    const job = this.jobs.get(id);
    if (!job) throw new NotFoundException('Job not found');
    return job;
  }

  @Sse('jobs/:id/events')
  events(@Param('id') id: string) {
    const events = this.jobs.events(id);
    if (!events) throw new NotFoundException('Job not found');
    return events;
  }

  @Get('jobs/:id/errors.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="import-errors.csv"')
  errors(@Param('id') id: string) {
    const job = this.jobs.get<CustomerImport>(id);
    if (!job?.result) throw new NotFoundException('No finished import with this id');
    return errorsToCsv(job.result.errors);
  }
}
