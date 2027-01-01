import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expectParts } from './context-fixtures.js';
import { git, makeRepo, runHp } from './helpers.js';
import { hp } from './session-fixtures.js';
import { TASK } from './task-file-fixtures.js';

export const TITLE = 'Add the widget';
export const SUGGESTED = 'add-the-widget';
export const MESSAGE = 'Add the widget\n\nUsers asked for it.\n';

function setCommitIdentity(repo: string): void {
  git(repo, ['config', 'user.name', 'Test']);
  git(repo, ['config', 'user.email', 't@example.com']);
}

export function useWorkingBranch(repo: string): void {
  hp(repo, ['branch', 'work']);
  setCommitIdentity(repo);
}

/** A repo with a started task, on `branch` (created from main), or on a detached HEAD when `branch` is null. */
export function taskRepoOn(branch: string | null): string {
  const repo = makeRepo();
  setCommitIdentity(repo);
  if (branch === null) git(repo, ['checkout', '-q', '--detach']);
  else if (branch !== 'main') git(repo, ['switch', '-q', '-c', branch]);
  const r = runHp(repo, ['start', 'tasks/2026-12-01-x.md'], TITLE);
  if (r.code !== 0) throw new Error(r.stderr);
  return repo;
}

export function pauseAndContinueWithCommit(
  repo: string,
  commitAnswer: string,
  expectedAnswers: string[],
  env?: NodeJS.ProcessEnv,
): void {
  hp(repo, ['await-user', '--aside', 'uncommitted changes before a pause'], env);
  hp(repo, ['save', 'answer'], env, commitAnswer);
  hp(repo, ['resume'], env);
  expectParts(hp(repo, ['saved', 'answers'], env).stdout, expectedAnswers);
  hp(repo, ['commit', '--prepare'], env);
  hp(repo, ['commit'], env, MESSAGE);
  hp(repo, ['pause', 'take a break'], env);
  hp(repo, ['continue', TASK], env);
}

export function changeFiles(repo: string): void {
  writeFileSync(join(repo, 'a.txt'), 'two\n');
  mkdirSync(join(repo, 'dir'), { recursive: true });
  writeFileSync(join(repo, 'dir', 'deep.txt'), 'deep\n');
}

export const indexFiles = (repo: string) => git(repo, ['diff', '--cached', '--name-only']).split('\n').filter(Boolean);

export function writeConfig(repo: string, config: object): void {
  writeFileSync(join(repo, '.hewpin', 'config.json'), JSON.stringify(config));
}

export function installHook(repo: string, script: string, name = 'pre-commit'): void {
  const hook = join(repo, '.git', 'hooks', name);
  writeFileSync(hook, `#!/bin/sh\n${script}\n`);
  chmodSync(hook, 0o755);
}

export const history = (repo: string) =>
  JSON.parse(runHp(repo, ['status', '--history']).stdout).history as { event: string }[];
