import { firstValueFrom, toArray } from 'rxjs';
import { FileJobs, LocalStorage, type FileProcessingOptions } from '../src/index.js';

const options = (concurrency: number): FileProcessingOptions => ({
  storage: new LocalStorage({ root: '.' }),
  profiles: {},
  jobs: { concurrency },
});

const settle = async (jobs: FileJobs, id: string) => {
  for (let i = 0; i < 200; i++) {
    const job = jobs.get(id)!;
    if (job.status === 'completed' || job.status === 'failed') return job;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('job did not finish');
};

describe('FileJobs', () => {
  let jobs: FileJobs;
  afterEach(() => jobs.onModuleDestroy());

  it('runs at most `concurrency` jobs at once', async () => {
    jobs = new FileJobs(options(2));
    let active = 0;
    let peak = 0;
    const task = async () => {
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, 20));
      active--;
      return 'ok';
    };
    const ids = Array.from({ length: 5 }, () => jobs.run('t', task).id);
    expect(jobs.get(ids[4]!)!.status).toBe('queued');
    const done = await Promise.all(ids.map((id) => settle(jobs, id)));
    expect(peak).toBe(2);
    expect(done.every((j) => j.status === 'completed' && j.result === 'ok')).toBe(true);
  });

  it('streams progress and completes the observable', async () => {
    jobs = new FileJobs(options(1));
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const job = jobs.run('import', async (ctx) => {
      await gate;
      ctx.progress(40, 'reading');
      ctx.progress(40, 'reading');
      ctx.progress(90);
      return { imported: 3 };
    });
    const seen = firstValueFrom(jobs.events(job.id)!.pipe(toArray()));
    release();
    const events = (await seen).map((e) => e.data as { status: string; progress: number });
    expect(events.map((e) => `${e.status}:${e.progress}`)).toEqual([
      'running:0',
      'running:40',
      'running:90',
      'completed:100',
    ]);
  });

  it('records failures', async () => {
    jobs = new FileJobs(options(1));
    const job = jobs.run('broken', async () => {
      throw new Error('boom');
    });
    expect(await settle(jobs, job.id)).toMatchObject({ status: 'failed', error: 'boom' });
    const replay = await firstValueFrom(jobs.watch(job.id)!.pipe(toArray()));
    expect(replay).toHaveLength(1);
  });

  it('returns undefined for unknown ids', () => {
    jobs = new FileJobs(options(1));
    expect(jobs.get('nope')).toBeUndefined();
    expect(jobs.events('nope')).toBeUndefined();
  });
});
