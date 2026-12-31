import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { copiedTask } from './copied-task.js';
import { git, makeRepo } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import { settingsOf, taskText } from './hp-write-helpers.js';
import { LOCKED, has, lockedTask } from './pause-fixtures.js';
import { buildTaskAs, claude, hp as sessionHp, state } from './session-fixtures.js';
import { status } from './stop-gate-helpers.js';

type Start = { args: string[]; input?: string };

const NEXT_TASKS: [string, (repo: string) => Start][] = [
  ['a new title', () => ({ args: [], input: 'Next thing\n' })],
  [
    'a named file',
    (repo) => {
      writeFileSync(join(repo, '.hewpin/tasks/next.md'), '# Next thing\n\n## Goal\n\nx\n');
      return { args: ['tasks/next.md'] };
    },
  ],
  ['a proposed stub', (repo) => ({ args: [JSON.parse(hp(repo, ['park', 'Next thing'])).stub] })],
];

function forceStart(repo: string, next: (repo: string) => Start): string {
  const { args, input } = next(repo);
  return JSON.parse(hp(repo, ['start', ...args, '--force'], input)).task;
}

/** A task with a locked test, its own commit, an answered HEAD and a moved base. */
const taskWithRecords = () =>
  copiedTask('task with records', () => {
    const repo = makeRepo();
    git(repo, ['switch', '-q', '-c', 'work']);
    git(repo, ['config', 'user.name', 'Test']);
    git(repo, ['config', 'user.email', 't@example.com']);
    writeFileSync(join(repo, '.hewpin/tasks/t.md'), '# Old thing\n\n## Goal\n\nShip it.\n');
    hp(repo, ['start', 'tasks/t.md']);
    hp(repo, ['stage', 'test']);
    mkdirSync(join(repo, 'test'));
    writeFileSync(join(repo, LOCKED), 'x');
    hp(repo, ['lock', LOCKED]);
    hp(repo, ['stage', 'build']);
    hp(repo, ['commit', '--prepare']);
    hp(repo, ['commit'], 'add the test\n');
    hp(repo, ['keep-base', '--reason', 'kept']);
    hp(repo, ['start', 'tasks/t.md', '--force', '--base', 'HEAD']);
    hp(repo, ['stage', 'build']);
    return repo;
  });

describe.each(NEXT_TASKS)('start --force with %s', (_name, next) => {
  it('starts the new task with none of the records of the old one', () => {
    const repo = taskWithRecords();
    const old = status(repo);
    expect(old.lockedTests).toHaveLength(1);
    expect(old.madeCommits).toHaveLength(1);
    expect(old.answeredHead).toBeDefined();
    expect(old.baseMovedAt).toBeGreaterThan(0);
    writeFileSync(join(repo, LOCKED), 'changed after the lock');

    const task = forceStart(repo, next);

    const fresh = status(repo);
    expect(fresh).toMatchObject({ task, stage: 'plan', lockedTests: [], verdict: null });
    expect(fresh.history.map((e: { event: string; task?: string }) => [e.event, e.task])).toEqual([['start', task]]);
    expect(fresh.baseMovedAt ?? 0).toBe(0);
    expect(fresh.pulledSnapshot).toBeUndefined();
    expect(fresh.answeredHead).toBeUndefined();
    expect(fresh.madeCommits).toBeUndefined();
    expect(JSON.parse(hp(repo, ['check-locks']))).toMatchObject({
      ok: true,
      changed: [],
      missing: [],
      lockedAfterBuild: [],
      forcedRestartAfterBuild: false,
      accepted: [],
    });
    const brief = JSON.parse(hp(repo, ['brief']));
    expect(brief.lockedTestCount).toBe(0);
    expect(brief.flaggedLocks).toBeUndefined();
  });

  it('pauses the old task with the new title in the reason', () => {
    const repo = lockedTask();

    forceStart(repo, next);

    expect(has(repo, 'tasks/t.md')).toBe(false);
    expect(has(repo, 'tasks/t')).toBe(false);
    expect(has(repo, 'tasks/paused/t/decisions.md')).toBe(true);
    const settings = settingsOf(taskText(repo, 'tasks/paused/t.md')).join('\n');
    expect(settings).toMatch(/^(\S+ )?status: paused$/m);
    expect(settings).toMatch(/^(\S+ )?paused: replaced by Next thing$/m);
  });
});

describe('the task a forced start replaced', () => {
  it('continues later with its stage, locked tests and history, and its uncommitted changes stay in the folder', () => {
    const repo = lockedTask();
    writeFileSync(join(repo, 'staged.txt'), 'staged');
    git(repo, ['add', 'staged.txt']);
    writeFileSync(join(repo, 'untracked.txt'), 'untracked');
    const changes = git(repo, ['status', '--porcelain']);
    const before = status(repo);

    hp(repo, ['start', '--force'], 'Next thing\n');

    expect(git(repo, ['status', '--porcelain'])).toBe(changes);
    expect(readFileSync(join(repo, 'untracked.txt'), 'utf8')).toBe('untracked');
    hp(repo, ['done']);
    hp(repo, ['continue', 'tasks/t.md']);
    const after = status(repo);
    expect(after).toMatchObject({ task: 'tasks/t.md', stage: 'build', lockedTests: before.lockedTests });
    expect(after.history.slice(0, before.history.length)).toEqual(before.history);
  });

  it.each(['dropped', 'stopped'])('goes to completed/ without being paused when its header says %s', (closed) => {
    const repo = lockedTask();
    hp(repo, ['set', 'status', closed]);

    hp(repo, ['start', '--force'], 'Next thing\n');

    expect(has(repo, 'tasks/t.md')).toBe(false);
    expect(has(repo, 'tasks/paused/t.md')).toBe(false);
    expect(has(repo, 'tasks/completed/t/decisions.md')).toBe(true);
    const settings = settingsOf(taskText(repo, 'tasks/completed/t.md')).join('\n');
    expect(settings).toMatch(new RegExp(`^(\\S+ )?status: ${closed}$`, 'm'));
    expect(settings).not.toMatch(/paused/);
  });
});

describe('start --force with the same task under another spelling of its path', () => {
  it('keeps the locked tests, the history and the working sessions, and pauses nothing', () => {
    const repo = buildTaskAs(claude('a'));
    const before = state(repo);

    sessionHp(repo, ['start', './tasks/t.md', '--force'], claude('b'));

    const after = state(repo);
    expect(after.lockedTests).toEqual(before.lockedTests);
    expect(after.history.slice(0, before.history.length)).toEqual(before.history);
    expect(after.sessions).toEqual(['a', 'b']);
    expect(has(repo, 'tasks/t.md')).toBe(true);
    expect(has(repo, 'tasks/paused/t.md')).toBe(false);
  });
});
