import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REASON, approve, ask, buildingRepo } from './approved-edit-fixtures.js';
import { git, makeRepo } from './helpers.js';
import { hp } from './hp-save-helpers.js';

const TASK = 'tasks/2026-11-08-x.md';
const MANY = 68;
const ROLES = ['tester', 'implementer', 'reviewer', 'scout'];

const printed = (repo: string, ...args: string[]) => JSON.parse(hp(repo, args));

/** A task in the Test stage with `count` locked files. */
function taskWithLocks(count: number): string {
  const repo = makeRepo();
  hp(repo, ['start', TASK]);
  hp(repo, ['stage', 'test']);
  mkdirSync(join(repo, 'locked'));
  const files = Array.from({ length: count }, (_, i) => `locked/file-${i}.test.ts`);
  for (const file of files) writeFileSync(join(repo, file), `${file}\n`);
  if (count) hp(repo, ['lock', ...files]);
  return repo;
}

describe('commands that move or pause a task print a short state', () => {
  it('start prints the task, its stage and where it works', () => {
    const repo = makeRepo();
    expect(printed(repo, 'start', TASK)).toEqual({
      task: TASK,
      stage: 'plan',
      baseCommit: git(repo, ['rev-parse', 'HEAD']),
      worktree: repo,
      branch: 'main',
    });
  });

  it('await-user prints the task, its stage and the open question', () => {
    expect(printed(taskWithLocks(1), 'await-user', 'a question')).toEqual({
      task: TASK,
      stage: 'test',
      awaitingUser: 'a question',
    });
  });

  it('resume prints no question once the last one is answered', () => {
    const repo = taskWithLocks(1);
    hp(repo, ['await-user', 'a question']);
    expect(printed(repo, 'resume')).toEqual({ task: TASK, stage: 'test' });
  });

  it('resume prints the interrupted question it brings back', () => {
    const repo = taskWithLocks(1);
    hp(repo, ['await-user', 'a question']);
    hp(repo, ['await-user', '--aside', 'parking follow-up work']);
    expect(printed(repo, 'resume')).toEqual({ task: TASK, stage: 'test', awaitingUser: 'a question' });
  });

  it('done prints the task and its stage', () => {
    expect(printed(taskWithLocks(1), 'done')).toEqual({ task: TASK, stage: 'done' });
  });

  it.each([
    ['start', ['start', TASK, '--force']],
    ['await-user', ['await-user', 'a question']],
    ['resume', ['resume']],
    ['done', ['done']],
  ])('%s prints as much with 68 locked files as with none', (_name, args) => {
    expect(hp(taskWithLocks(MANY), args)).toHaveLength(hp(taskWithLocks(0), args).length);
  });
});

describe('commands that change locks print only the files they handled', () => {
  it('lock prints the files of this call and the number locked afterwards', () => {
    const repo = taskWithLocks(3);
    writeFileSync(join(repo, 'b.txt'), 'b\n');
    expect(printed(repo, 'lock', 'a.txt', 'b.txt')).toEqual({ files: ['a.txt', 'b.txt'], lockedTestCount: 5 });
  });

  it('locking a file again prints it without raising the number', () => {
    expect(printed(taskWithLocks(3), 'lock', 'locked/file-1.test.ts')).toEqual({
      files: ['locked/file-1.test.ts'],
      lockedTestCount: 3,
    });
  });

  it('unlock prints the files of this call and the number still locked', () => {
    expect(printed(taskWithLocks(3), 'unlock', 'locked/file-0.test.ts', 'locked/file-2.test.ts')).toEqual({
      files: ['locked/file-0.test.ts', 'locked/file-2.test.ts'],
      lockedTestCount: 1,
    });
  });

  it('approve-edit prints the approved file and the number locked', () => {
    const repo = buildingRepo();
    ask(repo);
    expect(printed(repo, 'approve-edit', 'a.txt', '--reason', REASON)).toEqual({
      files: ['a.txt'],
      lockedTestCount: 2,
    });
  });
});

describe('status lists the locked files', () => {
  const sha256 = (content: string) => createHash('sha256').update(content).digest('hex');

  it('status prints the path and approval of each locked file without its fingerprint', () => {
    const repo = buildingRepo();
    approve(repo);
    expect(printed(repo, 'status').lockedTests).toEqual([{ path: 'a.txt', approved: REASON }, { path: 'b.txt' }]);
  });

  it('status --history prints the locked files with their fingerprints', () => {
    const repo = buildingRepo();
    approve(repo);
    expect(printed(repo, 'status', '--history').lockedTests).toEqual([
      { path: 'a.txt', sha256: sha256('one\n'), approved: REASON },
      { path: 'b.txt', sha256: sha256('b\n') },
    ]);
  });
});

describe('brief prints the number of locked files', () => {
  it.each([[[]], ...ROLES.map((role) => [[role]])])('brief %j grows only by the digits of the number', (role) => {
    const [none, many] = [0, MANY].map((count) => hp(taskWithLocks(count), ['brief', ...role]));
    expect(JSON.parse(none!)).toMatchObject({ lockedTestCount: 0 });
    expect(JSON.parse(many!)).toMatchObject({ lockedTestCount: MANY });
    for (const brief of [none!, many!]) expect(JSON.parse(brief)).not.toHaveProperty('lockedTests');
    expect(many!.length - none!.length).toBe(1);
  });

  it('brief leaves the number out without a task', () => {
    const repo = taskWithLocks(1);
    expect(printed(repo, 'brief')).toHaveProperty('lockedTestCount', 1);
    hp(repo, ['done']);
    const brief = printed(repo, 'brief');
    expect(brief).toMatchObject({ task: null });
    expect(brief).not.toHaveProperty('lockedTestCount');
  });
});
