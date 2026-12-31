import { existsSync, readFileSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { runCli } from './helpers.js';
import { newTask, oldTask, text } from './hewpin-migrate-fixtures.js';
import { checkouts, inject, settings } from './hewpin-migrate-runs.js';
import { write } from './hooks/pause-change-fixtures.js';

const killAtCreation = { action: 'kill', path: newTask } as const;
const killDuringRestore = { action: 'kill during restore', path: settings } as const;

it.each([
  ['termination just after creation', [killAtCreation]],
  ['Ctrl+C at replacement', [{ action: 'interrupt', path: settings }]],
  ['a short write of the task body', [{ action: 'short write', contents: text }]],
  ['a partial write at publication', [{ action: 'partial', path: newTask }]],
  ['a full disk at publication', [{ action: 'full', path: newTask }]],
  ['termination during rollback', [{ action: 'fail', path: settings }, killDuringRestore]],
  ['termination during recovery', [killDuringRestore]],
] as const)('restores both checkouts and permits a verified retry after %s', (failure, events) => {
  const run = checkouts();
  if (failure === 'termination during recovery')
    expect(inject(run, { action: 'kill', path: settings }).exitCode).not.toBe(0);
  const result = inject(run, ...events);
  expect(result.exitCode, result.stdout.slice(-300)).not.toBe(0);
  if (failure === 'termination just after creation') expect(readFileSync(join(run.repo, newTask), 'utf8')).toBe(text);
  if (failure.includes('write')) run.restored();
  write(run.linked, 'personal.txt', text);
  run.retry();
  expect(readFileSync(join(run.linked, 'personal.txt'), 'utf8')).toBe(text);
});

it.each(['the published path', 'an untouched worktree'])(
  'recovery does not claim matching user files at %s',
  (where) => {
    const run = checkouts();
    const { repo, home, linked, saved } = run;
    expect(inject(run, killAtCreation).exitCode).not.toBe(0);
    const root = where === 'the published path' ? repo : linked;
    const destination = join(root, newTask);
    expect(existsSync(destination)).toBe(root === repo);
    const contents = saved.get(join(root, oldTask))!.toString();
    write(root, `${newTask}.mine`, contents);
    renameSync(`${destination}.mine`, destination);
    const identity = statSync(destination, { bigint: true }).ino;
    const result = runCli(repo, ['migrate'], { home, input: 'y\n' });
    expect(result.exitCode, result.stdout.slice(-300)).not.toBe(0);
    expect(result.stdout + result.stderr).toMatch(/conflict|changed|ownership|exists/i);
    expect(readFileSync(destination, 'utf8')).toBe(contents);
    expect(statSync(destination, { bigint: true }).ino).toBe(identity);
    expect(readFileSync(join(linked, oldTask), 'utf8')).toContain('In the linked worktree.');
  },
);
