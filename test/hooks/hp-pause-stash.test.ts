import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { commitAll } from './fingerprint-submodule-helpers.js';
import { git, nestedRepo, runHp } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import {
  PARENT_CHANGES,
  SUBMODULE_CHANGES,
  change,
  changeableTask,
  folderState,
  pauseWithStash,
  resumeTask,
  stashes,
  statusOf,
  write,
} from './pause-change-fixtures.js';
import { has } from './pause-fixtures.js';
import { refusesWith } from './refusal-helpers.js';
import { status } from './stop-gate-helpers.js';
import { newTask } from './task-folder-fixtures.js';

const textOf = (repo: string, rel: string) =>
  existsSync(join(repo, rel)) ? readFileSync(join(repo, rel), 'utf8') : null;

const CHANGED = PARENT_CHANGES.map(([, file]) => file);
const textsOf = (repo: string) => CHANGED.map((file) => [file, textOf(repo, file)]);

describe('pause --stash', () => {
  it('stashes changed and untracked files, leaving the folder clean, and prints the stash', () => {
    const repo = changeableTask();
    change(repo, PARENT_CHANGES);
    write(repo, 'zzignored.log', 'x');
    nestedRepo(join(repo, 'zzvendored'), 'inner.txt');

    const printed = pauseWithStash(repo);

    expect(stashes(repo)).toHaveLength(1);
    expect(printed).toMatchObject({ paused: 'tasks/paused/t.md', stash: stashes(repo)[0] });
    expect(statusOf(repo)).toBe('?? zzvendored/');
    expect(textOf(repo, 'zzignored.log')).toBe('x');
    expect(has(repo, 'tasks/paused/t.md')).toBe(true);
  });

  it('records no stash when there is nothing to stash, so continue leaves older stashes alone', () => {
    const repo = changeableTask();
    write(repo, 'changed.txt', 'older work\n');
    git(repo, ['stash', 'push', '-q']);
    nestedRepo(join(repo, 'zzvendored'), 'inner.txt');
    const own = stashes(repo);

    expect(pauseWithStash(repo).stash).toBeUndefined();
    expect(resumeTask(repo).stash).toBeUndefined();

    expect(stashes(repo)).toEqual(own);
    expect(textOf(repo, 'changed.txt')).toBe('one\n');
  });

  it.each(SUBMODULE_CHANGES)('refuses and changes nothing with %s', (_name, _file, make) => {
    const repo = changeableTask();
    make(repo);
    write(repo, 'changed.txt', 'two\n');
    const before = folderState(repo);

    refusesWith(repo, ['pause', 'later', '--stash'], /submodule/i);

    expect(folderState(repo)).toEqual(before);
    expect(stashes(join(repo, 'sub'))).toEqual([]);
  });
});

describe('continue after pause --stash', () => {
  it('puts back the stash of the pause, not a newer one', () => {
    const repo = changeableTask();
    change(repo, PARENT_CHANGES);
    const texts = textsOf(repo);
    pauseWithStash(repo);
    write(repo, 'newer.txt', 'newer\n');
    git(repo, ['stash', 'push', '-q', '-u']);
    write(repo, 'changed.txt', 'newer\n');
    git(repo, ['stash', 'push', '-q']);
    const newer = stashes(repo).slice(0, 2);

    const printed = resumeTask(repo);

    expect(printed).toMatchObject({ task: 'tasks/t.md', stage: 'build', stash: 'applied' });
    expect(textsOf(repo)).toEqual(texts);
    expect(
      statusOf(repo)
        .split('\n')
        .map((line) => line.slice(3))
        .sort(),
    ).toEqual([...CHANGED].sort());
    expect(stashes(repo)).toEqual(newer);
  });

  it.each(['false', 'true'])('gives back locked tests that match their locks with core.autocrlf %s', (autocrlf) => {
    const repo = newTask();
    git(repo, ['config', 'core.autocrlf', autocrlf]);
    write(repo, 'test/tracked.test.ts', 'old expectation\n');
    commitAll(repo, 'a test');
    hp(repo, ['stage', 'test']);
    write(repo, 'test/tracked.test.ts', 'new expectation\n');
    write(repo, 'test/untracked.test.ts', 'another expectation\n');
    hp(repo, ['lock', 'test/tracked.test.ts', 'test/untracked.test.ts']);
    hp(repo, ['stage', 'build']);

    pauseWithStash(repo);
    expect(statusOf(repo)).toBe('');
    resumeTask(repo);

    expect(JSON.parse(hp(repo, ['check-locks']))).toMatchObject({ ok: true, changed: [], missing: [] });
  });

  it.each([
    [
      'a commit made since the pause changed the same lines',
      (repo: string) => {
        write(repo, 'changed.txt', 'other work\n');
        commitAll(repo, 'other work');
      },
    ],
    [
      'the user has an uncommitted change of the same file',
      (repo: string) => write(repo, 'changed.txt', 'work of the user\n'),
    ],
    [
      'a file now exists where the stash holds an untracked one',
      (repo: string) => write(repo, 'zzdir/untracked.txt', 'work of the user\n'),
    ],
  ])('keeps the stash and leaves the folder as it was when %s', (_name, block) => {
    const repo = changeableTask();
    change(repo, PARENT_CHANGES);
    const { stash } = pauseWithStash(repo);
    block(repo);
    write(repo, 'mine.txt', 'untouched work of the user\n');
    const before = { ...folderState(repo), texts: textsOf(repo), mine: textOf(repo, 'mine.txt') };

    const r = runHp(repo, ['continue', 'tasks/t.md']);

    expect(r.code, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ task: 'tasks/t.md', stash: { kept: stash } });
    expect(r.stdout + r.stderr).toMatch(new RegExp(`git stash apply (--index )?${stash.slice(0, 7)}`));
    expect({ ...folderState(repo), texts: textsOf(repo), mine: textOf(repo, 'mine.txt') }).toEqual(before);
    expect(before.stashes).toEqual([stash]);
    expect(status(repo).task).toBe('tasks/t.md');
  });
});
