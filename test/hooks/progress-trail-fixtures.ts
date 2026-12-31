import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import { copiedTask } from './copied-task.js';
import { runHp } from './helpers.js';
import { write } from './hp-write-helpers.js';
import { DEFAULT_BODY, TASK, layoutTask, progressOf, startedTask } from './task-file-fixtures.js';

export const SLICES = `## 🧩 Slices

- S1 ⬜ [todo] first slice — AC1
- S2 ⬜ [todo] skills and docs — AC2
`;

/** The session of the started task in `repo`; `hp` runs a state tool command and returns the progress block lines. */
export function sessionAt(repo: string) {
  const file = join(repo, '.hewpin', TASK);
  const hp = (...args: string[]) => {
    const r = runHp(repo, args);
    expect(r.code, r.stderr).toBe(0);
    // `done` moves the task file to completed/.
    const now = args[0] === 'done' ? join(repo, '.hewpin/tasks/completed/t.md') : file;
    return progressOf(readFileSync(now, 'utf8'));
  };
  return { repo, file, hp };
}

export const trailSession = (settings: Record<string, string | null> = {}, body = DEFAULT_BODY) =>
  sessionAt(startedTask(layoutTask({ settings, body })).repo);

/** A session on a copy of the task of the session `build` returns, which runs once per `key` in a test file. */
export const sessionCopy = (key: string, build: () => { repo: string }) =>
  sessionAt(copiedTask(key, () => build().repo));

export const largeSession = (settings: Record<string, string | null> = {}) =>
  trailSession({ tier: 'large', ...settings }, `${DEFAULT_BODY}\n${SLICES}`);

export const HARD_BREAK = /( {2,}|\\)$/;

export const nowOf = (lines: string[]): string => lines.find((l) => l.includes('Now:'))!.replace(HARD_BREAK, '');

export const sliceLine = (lines: string[], label: string): string => {
  const line = lines.find((l) => l.startsWith(`🧩 **${label}:**`));
  expect(line, `trail line for ${label}`).toBeDefined();
  return line!.replace(HARD_BREAK, '');
};

/** The trail lines of a progress block, without the Now line. */
export const trailOf = (lines: string[]) =>
  lines.filter((l) => l && !l.includes('Now:')).map((l) => l.replace(HARD_BREAK, ''));

type Session = ReturnType<typeof largeSession>;

export function inBuild(s: Session, slice = 1) {
  s.hp('stage', 'test');
  s.hp('mark', `S${slice}`, 'tested');
  s.hp('stage', 'build');
}

export function failedReview(s: Session, round: number) {
  s.hp('stage', 'review');
  s.hp('verdict', 'fail', '--round', String(round));
  write(s.repo, ['add', 'round', '--scope', 'S1'], 'fail — 1 blocking\n');
}

/** Slice 1 reviewed twice (fail, then pass) and marked passed; slice 2 then starts in Test. */
export function throughSliceOne(s: Session) {
  inBuild(s);
  failedReview(s, 1);
  s.hp('stage', 'build');
  s.hp('stage', 'review');
  s.hp('verdict', 'pass', '--round', '2');
  s.hp('mark', 'S1', 'passed');
  return s.hp('stage', 'test');
}
