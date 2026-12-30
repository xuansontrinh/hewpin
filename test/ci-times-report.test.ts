import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { duration, LINUX_JOB, LINUX_LOG, OTHER_JOB, WINDOWS_JOB, WINDOWS_LOG } from './ci-times-helpers.js';
import { lines } from './helpers.js';

const PAGE = 'docs/ci-test-times.md';

const job = (name: string, seconds: number, log = '') => ({ name, seconds, log });

/** The report on a run of these jobs, without the Markdown marks that can split a phrase or a time. */
async function report(...jobs: ReturnType<typeof job>[]): Promise<string> {
  const script = await import(pathToFileURL(resolve(__dirname, '../scripts/ci-times.mjs')).href);
  const text: string = await script.report({ url: 'https://github.com/octo/hewpin/actions/runs/1', jobs });
  return text.replace(/[*`]/g, '');
}

/** Expects the first job the report names to be `name`, on a line that also gives its time. */
function expectSlowestJob(text: string, name: string, seconds: number): void {
  const first = [LINUX_JOB, WINDOWS_JOB, OTHER_JOB]
    .filter((other) => text.includes(other))
    .sort((a, b) => text.indexOf(a) - text.indexOf(b))[0];
  expect(first).toBe(name);
  expect(lines(text, name).join('\n')).toMatch(duration(seconds * 1000));
}

const OVER = /\bover the [^\n]*limit/i;
const WITHIN = /\bwithin the [^\n]*limit/i;

describe('CI time report', () => {
  it('names the slowest job with its time', async () => {
    const text = await report(job(LINUX_JOB, 398), job(WINDOWS_JOB, 717), job(OTHER_JOB, 699));
    expectSlowestJob(text, WINDOWS_JOB, 717);
  });

  it('names the slowest test files of all job logs, slowest first, with their times', async () => {
    const text = await report(job(WINDOWS_JOB, 717, WINDOWS_LOG), job(LINUX_JOB, 398, LINUX_LOG));
    const slowest = [
      ['lw-pulled-locks-local-only.test.ts', 57660],
      ['lw-task-folder-started-task.test.ts', 47084],
      ['lw-minor-fixes-line.test.ts', 43266],
    ] as const;
    for (const [file, ms] of slowest) expect(lines(text, file).join('\n'), file).toMatch(duration(ms));
    const places = slowest.map(([file]) => text.indexOf(file));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(text).not.toContain('skill-edit-tag-pointer.test.ts');
    expect(text).not.toContain('standards-content.test.ts');
  });

  it('says a run whose slowest job took more than 8 minutes is over the limit, and points to what to do', async () => {
    const text = await report(job(LINUX_JOB, 200), job(WINDOWS_JOB, 481, WINDOWS_LOG));
    expect(text).toMatch(OVER);
    expect(text).not.toMatch(WITHIN);
    expect(text).toMatch(/\b8[ -]?min/);
    expect(text).toContain(PAGE);
  });

  it('says a run whose slowest job took exactly 8 minutes is within the limit', async () => {
    const text = await report(job(LINUX_JOB, 200), job(WINDOWS_JOB, 480, WINDOWS_LOG));
    expect(text).toMatch(WITHIN);
    expect(text).not.toMatch(OVER);
    expect(text).toMatch(/\b8[ -]?min/);
  });

  it('keeps the rest of the report when a job log has no test lines', async () => {
    const text = await report(
      job(WINDOWS_JOB, 717, '2026-12-27T10:00:07.5747949Z Post job cleanup.\r\n'),
      job(OTHER_JOB, 300),
      job(LINUX_JOB, 398, LINUX_LOG),
    );
    expectSlowestJob(text, WINDOWS_JOB, 717);
    expect(text).toMatch(OVER);
    expect(text).toContain(PAGE);
    expect(lines(text, 'lw-pulled-locks-local-only.test.ts').join('\n')).toMatch(duration(57660));
  });
});
