import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addWorktree } from '../checkout-name-helpers.js';
import { copiedTask } from './copied-task.js';
import { commitAll } from './fingerprint-submodule-helpers.js';
import { makeRepo, runHp } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import { settingsOf, taskText } from './hp-write-helpers.js';
import { headOf, write } from './pause-change-fixtures.js';
import { LOCKED, has, lockedTask } from './pause-fixtures.js';
import { refusesWith } from './refusal-helpers.js';
import { status } from './stop-gate-helpers.js';
import { folderTask } from './task-folder-fixtures.js';

const OTHER = '# Other\n\nstatus: done\n';

describe('a move never overwrites a task file of the same name', () => {
  it('refuses a pause when paused/ holds that name', () => {
    const repo = lockedTask();
    write(repo, '.hewpin/tasks/paused/t.md', OTHER);

    refusesWith(repo, ['pause', 'later'], /tasks\/paused\/t\.md already exists/);
  });

  it('refuses to continue when tasks/ holds that name', () => {
    const repo = lockedTask();
    hp(repo, ['pause', 'later']);
    write(repo, '.hewpin/tasks/t.md', OTHER);

    refusesWith(repo, ['continue', 'tasks/paused/t.md'], /tasks\/t\.md already exists/);
  });

  it('leaves a closed file in tasks/ with a warning when completed/ holds that name', () => {
    const repo = makeRepo();
    write(repo, '.hewpin/tasks/old.md', '# Old\n\nstatus: done\n');
    write(repo, '.hewpin/tasks/completed/old.md', OTHER);

    const r = runHp(repo, ['start', 'tasks/t.md'], 'Title\n');

    expect(r.code, r.stderr).toBe(0);
    expect(r.stderr).toContain('stays where it is');
    expect(taskText(repo, 'tasks/completed/old.md')).toBe(OTHER);
    expect(has(repo, 'tasks/old.md')).toBe(true);
  });
});

describe('pause and continue', () => {
  it('writes a reason given over several lines as one header line', () => {
    const repo = lockedTask();

    hp(repo, ['pause', 'waiting for\nthe new API']);

    expect(settingsOf(taskText(repo, 'tasks/paused/t.md')).join('\n')).toMatch(
      /^(\S+ )?paused: waiting for the new API$/m,
    );
  });

  it('says so when a forced start finds no file of the old task to pause', () => {
    const repo = makeRepo();
    hp(repo, ['start', 'tasks/missing.md']);

    const r = runHp(repo, ['start', '--force'], 'Next thing\n');

    expect(r.code, r.stderr).toBe(0);
    expect(r.stderr).toContain('tasks/missing.md is missing, so it is not paused');
  });

  it.each<[string, () => string, string, unknown]>([
    ['without lockedTests', lockedTask, 'lockedTests', undefined],
    ['without history', lockedTask, 'history', undefined],
    ['without baseCommit', lockedTask, 'baseCommit', undefined],
    ['without pausedAt', lockedTask, 'pausedAt', undefined],
    ['of a task in Plan with a null in its history', folderTask, 'history', [null]],
    ['of a task in Build with a null in its history', lockedTask, 'history', [null]],
    ['of a task in Plan with a null among its locked tests', folderTask, 'lockedTests', [null]],
    ['of a task in Build with a null among its locked tests', lockedTask, 'lockedTests', [null]],
  ])('refuses to continue a saved state %s and leaves the task paused', (_name, task, field, value) => {
    const repo = task();
    hp(repo, ['pause', 'later']);
    const saved = join(repo, '.hewpin/saved/t/state.json');
    writeFileSync(saved, JSON.stringify({ ...JSON.parse(readFileSync(saved, 'utf8')), [field]: value }));

    refusesWith(repo, ['continue', 'tasks/paused/t.md'], /saved state of [^\n]* is missing or damaged/);
    expect(has(repo, 'tasks/paused/t.md')).toBe(true);
  });
});

describe('a background review of the task in progress', () => {
  const reviewed = (): string => {
    const repo = lockedTask();
    hp(repo, ['await-user', 'codex review running']);
    return repo;
  };

  it.each([
    ['a new title', ['start', '--force'], 'Next thing\n'],
    ['another file', ['start', 'tasks/next.md', '--force'], 'Next thing\n'],
  ])('refuses a forced start with %s and changes nothing', (_name, args, input) => {
    refusesWith(reviewed(), args, /a background review of tasks\/t\.md runs/, input);
  });

  it('leaves a forced start of the same task alone', () => {
    hp(reviewed(), ['start', './tasks/t.md', '--force']);
  });

  it('is not waited for again by a continued task whose saved state holds that wait', () => {
    const repo = lockedTask();
    hp(repo, ['pause', 'later']);
    const saved = join(repo, '.hewpin/saved/t/state.json');
    const paused = JSON.parse(readFileSync(saved, 'utf8'));
    writeFileSync(saved, JSON.stringify({ ...paused, awaitingUser: 'codex review running' }));

    hp(repo, ['continue', 'tasks/paused/t.md']);

    expect(status(repo).awaitingUser).toBeUndefined();
  });
});

describe('starting a completed task again', () => {
  const completedTask = (): string =>
    copiedTask('completed task', () => {
      const repo = lockedTask();
      hp(repo, ['set', 'status', 'done']);
      hp(repo, ['done']);
      return repo;
    });

  it('brings it back with its task folder, active at Plan and listed as in progress', () => {
    const repo = completedTask();

    hp(repo, ['start', 'tasks/t.md']);

    expect(status(repo).task).toBe('tasks/t.md');
    expect(has(repo, 'tasks/t/decisions.md')).toBe(true);
    expect(has(repo, 'tasks/completed/t.md')).toBe(false);
    const settings = settingsOf(taskText(repo, 'tasks/t.md')).join('\n');
    expect(settings).toMatch(/^(\S+ )?status: active$/m);
    expect(settings).toMatch(/^(\S+ )?stage: plan$/m);
    expect(JSON.parse(hp(repo, ['tasks'])).inProgress).toMatchObject([{ task: 'tasks/t.md', stage: 'plan' }]);
  });

  it('has the new base commit in the header as in the state', () => {
    const repo = completedTask();
    write(repo, 'later.txt', 'work in the meantime\n');
    commitAll(repo, 'later');

    hp(repo, ['start', 'tasks/t.md']);

    expect(status(repo).baseCommit).toBe(headOf(repo));
    expect(settingsOf(taskText(repo, 'tasks/t.md')).join('\n')).toContain(`base commit: ${headOf(repo)}`);
  });

  it('gets a base commit line in its header when it was a dropped stub', () => {
    const repo = makeRepo();
    const { stub } = JSON.parse(hp(repo, ['park', 'Some idea']));
    hp(repo, ['set', 'status', 'dropped', '--file', stub]);

    hp(repo, ['start', stub]);

    expect(settingsOf(taskText(repo, stub)).join('\n')).toContain(`base commit: ${headOf(repo)}`);
  });

  it('says Plan in its header also when done alone completed it', () => {
    const repo = lockedTask();
    hp(repo, ['done']);

    hp(repo, ['start', 'tasks/t.md']);

    expect(settingsOf(taskText(repo, 'tasks/t.md')).join('\n')).toMatch(/^(\S+ )?stage: plan$/m);
  });

  it('is paused with its records by a forced start of another task', () => {
    const repo = completedTask();
    hp(repo, ['start', 'tasks/t.md']);
    hp(repo, ['stage', 'test']);
    hp(repo, ['lock', LOCKED]);

    hp(repo, ['start', '--force'], 'Next thing\n');
    hp(repo, ['done']);
    hp(repo, ['continue', 'tasks/paused/t.md']);

    expect(status(repo).lockedTests).toMatchObject([{ path: LOCKED }]);
  });

  it.each([
    ['file', 'tasks/t.md'],
    ['task folder', 'tasks/t/notes.md'],
  ])('refuses and changes nothing when tasks/ holds a %s of its name', (_, taken) => {
    const repo = completedTask();
    write(repo, `.hewpin/${taken}`, OTHER);

    refusesWith(repo, ['start', 'tasks/completed/t.md'], /tasks[\\/]t(\.md)? already exists/);
  });
});

describe('set status with a closed status on a file of another worktree', () => {
  it('moves a stub to completed/ there, and leaves the task in progress of that worktree in place', () => {
    const repo = makeRepo();
    const wt = addWorktree(repo, 'wt', 'feat');
    hp(wt, ['start', 'tasks/w.md'], 'In progress\n');
    const { stub } = JSON.parse(hp(wt, ['park', 'Some idea']));
    const file = (rel: string) => join(wt, '.hewpin', rel);

    hp(repo, ['set', 'status', 'dropped', '--file', file(stub)]);
    hp(repo, ['set', 'status', 'stopped', '--file', file('tasks/w.md')]);

    expect(has(wt, stub)).toBe(false);
    expect(has(wt, stub.replace('tasks/', 'tasks/completed/'))).toBe(true);
    expect(has(wt, 'tasks/w.md')).toBe(true);
  });
});
