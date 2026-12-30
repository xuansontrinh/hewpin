import { readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { commitAll } from './fingerprint-submodule-helpers.js';
import { git, runLw } from './helpers.js';
import { lw } from './lw-save-helpers.js';
import { changeableTask, stashes, statusOf, write } from './pause-change-fixtures.js';

/** Every file of the folder, ignored ones included, and every index entry. */
const folderContents = (repo: string) => ({
  files: readdirSync(repo, { recursive: true, encoding: 'utf8' })
    .map((rel) => rel.split(sep).join('/'))
    .filter((rel) => !/^(\.git|\.hewpin|sub)(\/|$)/.test(rel) && statSync(join(repo, rel)).isFile())
    .sort()
    .map((rel) => [rel, readFileSync(join(repo, rel), 'utf8')]),
  index: git(repo, ['ls-files', '--stage']),
});

/**
 * Pauses a task whose stash holds a changed, an added and an untracked file, plus what `more` makes, with the
 * committed folder `lib` to change.
 */
function pausedWithStash(more: (repo: string) => void = () => {}): { repo: string; stash: string } {
  const repo = changeableTask();
  write(repo, 'lib/a.txt', 'first\n');
  write(repo, 'lib/b.txt', 'second\n');
  commitAll(repo, 'a folder');
  write(repo, 'changed.txt', 'work of the task\n');
  write(repo, 'added.txt', 'work of the task\n');
  git(repo, ['add', 'added.txt']);
  write(repo, 'zzdir/untracked.txt', 'work of the task\n');
  more(repo);
  const { stash } = JSON.parse(lw(repo, ['pause', 'later', '--stash']));
  return { repo, stash };
}

const editInFolder = (repo: string) => write(repo, 'lib/a.txt', 'work of the task\n');

const newFileInFolder = (repo: string) => {
  write(repo, 'lib/new.log', 'work of the task\n');
  git(repo, ['add', '-f', 'lib/new.log']);
};

const conflictingCommit = (repo: string) => {
  write(repo, 'changed.txt', 'conflicting\n');
  git(repo, ['commit', '-q', '-m', 'work in the meantime', 'changed.txt']);
};

const renameFolder = (repo: string) => {
  git(repo, ['mv', 'lib', 'moved']);
  commitAll(repo, 'rename a folder');
};

/** Continues while the user also has an untracked and an ignored file, and checks that nothing was put back. */
function continueKeepingStash(repo: string, stash: string): string {
  write(repo, 'mine.txt', 'untracked work of the user\n');
  write(repo, 'mine.log', 'ignored work of the user\n');
  const before = folderContents(repo);

  const r = runLw(repo, ['continue', 'tasks/t.md']);

  expect(r.code, r.stderr).toBe(0);
  expect(folderContents(repo)).toEqual(before);
  expect(stashes(repo)).toEqual([stash]);
  expect(JSON.parse(r.stdout)).toMatchObject({ task: 'tasks/t.md', stash: { kept: stash } });
  expect(r.stderr).toMatch(new RegExp(`git stash apply (--index )?${stash.slice(0, 7)}`));
  return r.stderr;
}

describe('continue with a stash that does not fit leaves every file and the index as they were', () => {
  it('keeps a staged edit of the user whose working copy was put back to HEAD', () => {
    const { repo, stash } = pausedWithStash();
    conflictingCommit(repo);
    write(repo, 'doomed.txt', 'staged by the user\n');
    git(repo, ['add', 'doomed.txt']);
    write(repo, 'doomed.txt', 'one\n');

    continueKeepingStash(repo, stash);
  });

  it('keeps a staged new file of the user that was deleted from the folder', () => {
    const { repo, stash } = pausedWithStash();
    conflictingCommit(repo);
    write(repo, 'staged.txt', 'staged by the user\n');
    git(repo, ['add', 'staged.txt']);
    rmSync(join(repo, 'staged.txt'));

    continueKeepingStash(repo, stash);
  });

  it('keeps an unstaged edit of the user in a file the stash changes', () => {
    const { repo, stash } = pausedWithStash();
    write(repo, 'changed.txt', 'work of the user\n');

    continueKeepingStash(repo, stash);
  });

  it('when a folder was renamed since the pause', () => {
    const { repo, stash } = pausedWithStash(newFileInFolder);
    renameFolder(repo);

    continueKeepingStash(repo, stash);
  });

  it.each(['conflict', 'true'])(
    'when an ignored file lies where the file of a renamed folder would go, with merge.directoryRenames %s',
    (directoryRenames) => {
      const { repo, stash } = pausedWithStash(newFileInFolder);
      git(repo, ['config', 'merge.directoryRenames', directoryRenames]);
      renameFolder(repo);
      write(repo, 'moved/new.log', 'notes of the user\n');

      const stderr = continueKeepingStash(repo, stash);

      // git reports a conflict instead of a path to write when it does not move the file by itself.
      if (directoryRenames === 'true') expect(stderr).toContain('moved/new.log');
    },
  );

  it('when a folder that holds a stashed edit was replaced by a committed file', () => {
    const { repo, stash } = pausedWithStash(editInFolder);
    git(repo, ['rm', '-r', '-q', 'lib']);
    write(repo, 'lib', 'now a file\n');
    commitAll(repo, 'a folder becomes a file');

    continueKeepingStash(repo, stash);
  });
});

it('continue puts the stash back while another file of the user is staged and edited again', () => {
  const { repo } = pausedWithStash();
  write(repo, 'doomed.txt', 'staged by the user\n');
  git(repo, ['add', 'doomed.txt']);
  write(repo, 'doomed.txt', 'staged, then edited by the user\n');

  const printed = JSON.parse(lw(repo, ['continue', 'tasks/t.md']));

  expect(printed.stash).toBe('applied');
  expect(statusOf(repo)).toBe('A  added.txt\n M changed.txt\nMM doomed.txt\n?? zzdir/untracked.txt');
  expect(git(repo, ['show', ':doomed.txt'])).toBe('staged by the user');
  expect(readFileSync(join(repo, 'doomed.txt'), 'utf8')).toBe('staged, then edited by the user\n');
  expect(readFileSync(join(repo, 'changed.txt'), 'utf8')).toBe('work of the task\n');
  expect(stashes(repo)).toEqual([]);
});
