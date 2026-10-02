import { Inject, Injectable, type MessageEvent, type OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { concat, defer, map, Observable, of, Subject, takeWhile } from 'rxjs';
import { FILE_PROCESSING_OPTIONS, type FileProcessingOptions } from './options.js';

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface Job<T = unknown> {
  id: string;
  name: string;
  status: JobStatus;
  progress: number;
  message?: string;
  result?: T;
  error?: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface JobContext {
  readonly jobId: string;
  progress(percent: number, message?: string): void;
}

interface Entry {
  job: Job;
  changes: Subject<Job>;
  task: (ctx: JobContext) => Promise<unknown>;
}

const isFinished = (job: Job) => job.status === 'completed' || job.status === 'failed';

/**
 * In-process job runner. Jobs live in memory, so they are lost on restart and are not
 * shared between instances. See the README for moving to BullMQ.
 */
@Injectable()
export class FileJobs implements OnModuleDestroy {
  private readonly entries = new Map<string, Entry>();
  private readonly queue: Entry[] = [];
  private readonly timers = new Set<NodeJS.Timeout>();
  private running = 0;
  private readonly concurrency: number;
  private readonly retainMs: number;

  constructor(@Inject(FILE_PROCESSING_OPTIONS) options: FileProcessingOptions) {
    this.concurrency = Math.max(1, options.jobs?.concurrency ?? 2);
    this.retainMs = options.jobs?.retainMs ?? 60 * 60 * 1000;
  }

  run<T>(name: string, task: (ctx: JobContext) => Promise<T>): Job<T> {
    const job: Job = {
      id: randomUUID(),
      name,
      status: 'queued',
      progress: 0,
      createdAt: new Date().toISOString(),
    };
    const entry: Entry = { job, changes: new Subject<Job>(), task };
    this.entries.set(job.id, entry);
    this.queue.push(entry);
    this.next();
    return { ...job } as Job<T>;
  }

  get<T = unknown>(id: string): Job<T> | undefined {
    const entry = this.entries.get(id);
    return entry ? ({ ...entry.job } as Job<T>) : undefined;
  }

  /** Current state first, then every change. Completes when the job finishes. */
  watch(id: string): Observable<Job> | undefined {
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    return concat(
      defer(() => of({ ...entry.job })),
      entry.changes,
    ).pipe(takeWhile((job) => !isFinished(job), true));
  }

  /** `watch()` shaped for `@Sse()` handlers. */
  events(id: string): Observable<MessageEvent> | undefined {
    return this.watch(id)?.pipe(map((job): MessageEvent => ({ data: job })));
  }

  onModuleDestroy(): void {
    for (const timer of this.timers) clearTimeout(timer);
    for (const entry of this.entries.values()) entry.changes.complete();
  }

  private next(): void {
    while (this.running < this.concurrency && this.queue.length) {
      const entry = this.queue.shift()!;
      this.running++;
      void this.execute(entry).finally(() => {
        this.running--;
        this.next();
      });
    }
  }

  private async execute(entry: Entry): Promise<void> {
    const { job } = entry;
    this.update(entry, { status: 'running', startedAt: new Date().toISOString() });
    const ctx: JobContext = {
      jobId: job.id,
      progress: (percent, message) => {
        const value = Math.max(0, Math.min(100, Math.round(percent)));
        if (value !== job.progress || message !== job.message) {
          this.update(entry, { progress: value, message });
        }
      },
    };
    try {
      const result = await entry.task(ctx);
      this.update(entry, {
        status: 'completed',
        progress: 100,
        result,
        finishedAt: new Date().toISOString(),
      });
    } catch (err) {
      this.update(entry, {
        status: 'failed',
        error: err instanceof Error ? err.message : String(err),
        finishedAt: new Date().toISOString(),
      });
    }
    entry.changes.complete();
    const timer = setTimeout(() => {
      this.entries.delete(job.id);
      this.timers.delete(timer);
    }, this.retainMs);
    timer.unref();
    this.timers.add(timer);
  }

  private update(entry: Entry, patch: Partial<Job>): void {
    Object.assign(entry.job, patch);
    entry.changes.next({ ...entry.job });
  }
}
