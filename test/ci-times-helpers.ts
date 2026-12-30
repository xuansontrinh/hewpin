import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { readRepoFile } from './helpers.js';

export const WINDOWS_JOB = 'Typecheck & test · windows-latest · Node 24 · tests 2/3';
export const LINUX_JOB = 'Typecheck & test · ubuntu-latest · Node 24 · tests 1/2';
export const OTHER_JOB = 'Typecheck & test · windows-latest · Node 26 · tests 1/3';

/** Lines of real job logs of this repository's CI; a Windows runner ends them with CRLF. */
export const WINDOWS_LOG = readRepoFile('test/fixtures/ci-times/windows.log').split('\n').join('\r\n');
export const LINUX_LOG = readRepoFile('test/fixtures/ci-times/other.log');

/** Matches a time of `ms` milliseconds however a report writes it: in ms, seconds, minutes or m:ss. */
export function duration(ms: number): RegExp {
  const seconds = ms / 1000;
  const whole = [...new Set([Math.floor(seconds), Math.round(seconds)])].join('|');
  const [minutes, rest] = [Math.floor(seconds / 60), Math.floor(seconds % 60)];
  const forms = [`${ms} ?ms`, `(?:${whole})(?:\\.\\d+)? ?s(?:ec|econds)?\\b`];
  if (minutes) {
    forms.push(
      `${minutes} ?m(?:in|inutes)? ?0?${rest} ?s`,
      `${minutes}:${String(rest).padStart(2, '0')}`,
      `${(seconds / 60).toFixed(1).replace('.', '\\.')} ?min`,
    );
  }
  return new RegExp(`(?<![\\d.,:])(?:${forms.join('|')})`);
}

export type Run = {
  id: number;
  workflow: string;
  event: string;
  branch: string;
  status: string;
  conclusion: string | null;
  jobs: { name: string; seconds: number; log: string }[];
};
export type Issue = {
  number: number;
  title: string;
  body: string;
  state: 'OPEN' | 'CLOSED';
  labels: string[];
  comments: string[];
  author: string;
};
type World = { runs: Run[]; issues: Issue[]; labels: string[]; writes: string[]; unanswered: string[] };

/** A CI run of a push to main whose slowest job took `seconds`; a higher id is a newer run. */
export const ciRun = (id: number, seconds: number, changes: Partial<Run> = {}): Run => ({
  id,
  workflow: 'CI',
  event: 'push',
  branch: 'main',
  status: 'completed',
  conclusion: 'success',
  jobs: [
    { name: LINUX_JOB, seconds: 200, log: LINUX_LOG },
    { name: WINDOWS_JOB, seconds, log: WINDOWS_LOG },
  ],
  ...changes,
});

/**
 * A GitHub with these runs and issues behind a stand-in `gh` (test/fixtures/ci-times/gh.cjs), and the environment
 * of an Actions step that reaches it and nothing real. Not usable on Windows, where the stand-in cannot be `gh`.
 */
export function fakeGitHub(start: { runs: Run[]; issues?: Issue[] }) {
  const root = mkdtempSync(join(tmpdir(), 'hp-gh-'));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const script = resolve(__dirname, 'fixtures/ci-times/gh.cjs');
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\nexec '${process.execPath}' '${script}' "$@"\n`);
  chmodSync(join(bin, 'gh'), 0o755);

  const state = join(root, 'state.json');
  const write = (world: World) => writeFileSync(state, JSON.stringify(world));
  const read = (): World => JSON.parse(readFileSync(state, 'utf8'));
  // The labels the script could use, out of the ones the repository has.
  write({ issues: [], ...start, labels: ['bug', 'enhancement', 'maintenance', 'ci'], writes: [], unanswered: [] });

  const summary = join(root, 'summary.md');
  writeFileSync(summary, '');
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^(GH|GITHUB)_/i.test(name)),
  );
  Object.assign(env, {
    PATH: `${bin}${delimiter}${process.env['PATH']}`,
    HOME: root,
    FAKE_GH_STATE: state,
    GH_TOKEN: 'stand-in',
    GITHUB_ACTIONS: 'true',
    GITHUB_REPOSITORY: 'octo/hewpin',
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_STEP_SUMMARY: summary,
  });

  return {
    env,
    read,
    change: (edit: (world: World) => void) => {
      const world = read();
      edit(world);
      write(world);
    },
    summary: () => readFileSync(summary, 'utf8'),
  };
}
