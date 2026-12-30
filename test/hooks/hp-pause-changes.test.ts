import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { git, nestedRepo, runHp } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import {
  PARENT_CHANGES,
  SUBMODULE_CHANGES,
  change,
  changeableTask,
  folderState,
  write,
} from './pause-change-fixtures.js';
import { has } from './pause-fixtures.js';
import { refusesWith } from './refusal-helpers.js';

const CHANGES = [...PARENT_CHANGES, ...SUBMODULE_CHANGES];

/** A message that holds every one of `files`, in any order. */
const naming = (files: string[]) => new RegExp(`^${files.map((file) => `(?=[^]*${file})`).join('')}`);

function refusesPause(repo: string, files: string[]): void {
  const before = folderState(repo);
  refusesWith(repo, ['pause', 'later'], naming(files));
  expect(folderState(repo)).toEqual(before);
}

describe('pause with uncommitted changes and no flag', () => {
  it.each(CHANGES)('refuses on %s, names it and changes nothing', (_name, file, make) => {
    const repo = changeableTask();
    make(repo);

    refusesPause(repo, [file]);
  });

  it('names every changed file', () => {
    const repo = changeableTask();
    change(repo, CHANGES);

    refusesPause(
      repo,
      CHANGES.map(([, file]) => file),
    );
  });

  it('counts neither ignored files nor untracked nested git repos as uncommitted changes', () => {
    const repo = changeableTask();
    write(repo, 'zzignored.log', 'x');
    nestedRepo(join(repo, 'zzvendored'), 'inner.txt');
    write(repo, 'zzvendored/inner.txt', 'changed inside\n');
    nestedRepo(join(repo, 'zzunborn'), 'inner.txt', false);
    write(repo, 'changed.txt', 'two\n');

    const refused = runHp(repo, ['pause', 'later']);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('changed.txt');
    expect(refused.stderr).not.toMatch(/zzignored|zzvendored|zzunborn/);

    git(repo, ['checkout', '-q', '--', 'changed.txt']);
    hp(repo, ['pause', 'later']);
    expect(has(repo, 'tasks/paused/t.md')).toBe(true);
  });
});

describe('pause --keep-changes', () => {
  it('pauses the task and leaves every change in the folder', () => {
    const repo = changeableTask();
    change(repo, CHANGES);
    const before = folderState(repo);

    const printed = JSON.parse(hp(repo, ['pause', 'later', '--keep-changes']));

    expect(printed).toMatchObject({ paused: 'tasks/paused/t.md', stage: 'build', reason: 'later' });
    expect(printed.stash).toBeUndefined();
    expect(has(repo, 'tasks/paused/t.md')).toBe(true);
    expect(folderState(repo)).toEqual(before);
  });
});
