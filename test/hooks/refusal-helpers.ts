import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import { git, runHp } from './helpers.js';
import { hewpinFiles } from './hp-save-helpers.js';
import { taskRepoOn } from './commit-branch-helpers.js';

export const TASK = 'tasks/2026-12-01-x.md';
export const EXTRA = 'zzextra';

export const taskRepo = () => taskRepoOn('work');

const filesIn = (repo: string) =>
  hewpinFiles(repo)
    .sort()
    .map((rel) => [rel, readFileSync(join(repo, '.hewpin', rel), 'utf8')]);

export const snapshot = (repo: string) => ({
  files: filesIn(repo),
  state: runHp(repo, ['status', '--history']).stdout,
  head: git(repo, ['rev-parse', 'HEAD']),
  branches: git(repo, ['branch', '--list']),
  worktrees: git(repo, ['worktree', 'list']),
});

export function refusesWith(repo: string, args: string[], message: RegExp, input?: string): void {
  const before = snapshot(repo);
  const r = runHp(repo, args, input);
  expect(r.code, `${args.join(' ')}: ${r.stdout}`).toBe(1);
  expect(r.stderr).toMatch(message);
  expect(snapshot(repo)).toEqual(before);
}
