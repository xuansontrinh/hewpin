import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { copiedTask } from './copied-task.js';
import { addSubmodule, commitAll } from './fingerprint-submodule-helpers.js';
import { git, makeBareRepo } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import { lockedTask } from './pause-fixtures.js';

export function write(repo: string, rel: string, text: string): void {
  mkdirSync(dirname(join(repo, rel)), { recursive: true });
  writeFileSync(join(repo, rel), text);
}

/** `lockedTask` with committed files to change and delete, ignored `*.log` files and a committed submodule `sub`. */
export const changeableTask = (): string =>
  copiedTask('changeable task', () => {
    const repo = lockedTask();
    // Git for Windows turns this on, and stash and checkout would then rewrite the line endings the tests compare.
    git(repo, ['config', 'core.autocrlf', 'false']);
    write(repo, '.gitignore', '*.log\n');
    write(repo, 'changed.txt', 'one\n');
    write(repo, 'doomed.txt', 'one\n');
    addSubmodule(repo, makeBareRepo(), 'sub');
    commitAll(repo, 'files to change');
    return repo;
  });

export const headOf = (repo: string) => git(repo, ['rev-parse', 'HEAD']);
export const pauseWithStash = (repo: string) => JSON.parse(hp(repo, ['pause', 'later', '--stash']));
export const resumeTask = (repo: string) => JSON.parse(hp(repo, ['continue', 'tasks/t.md']));

type Change = [name: string, file: string, make: (repo: string) => void];

export const PARENT_CHANGES: Change[] = [
  ['a changed file', 'changed.txt', (repo) => write(repo, 'changed.txt', 'two\n')],
  [
    'a file added to the index',
    'added.txt',
    (repo) => {
      write(repo, 'added.txt', 'new\n');
      git(repo, ['add', 'added.txt']);
    },
  ],
  ['a deleted file', 'doomed.txt', (repo) => rmSync(join(repo, 'doomed.txt'))],
  ['an untracked file in a new folder', 'zzdir/untracked.txt', (repo) => write(repo, 'zzdir/untracked.txt', 'u\n')],
];

export const SUBMODULE_CHANGES: Change[] = [
  ['a file changed inside a submodule', 'sub/a.txt', (repo) => write(repo, 'sub/a.txt', 'two\n')],
  ['an untracked file inside a submodule', 'sub/untracked.txt', (repo) => write(repo, 'sub/untracked.txt', 'u\n')],
];

export const change = (repo: string, changes: Change[]) => changes.forEach(([, , make]) => make(repo));

export const stashes = (repo: string): string[] =>
  git(repo, ['stash', 'list', '--format=%H']).split('\n').filter(Boolean);

export const statusOf = (repo: string) => git(repo, ['status', '--porcelain', '-uall']);

/** The uncommitted changes of the folder, submodule contents included, and its stashes. */
export const folderState = (repo: string) => ({
  status: statusOf(repo),
  staged: git(repo, ['diff', '--cached', '--submodule=diff']),
  unstaged: git(repo, ['diff', '--submodule=diff']),
  stashes: stashes(repo),
});
