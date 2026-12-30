import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { copiedTask } from './copied-task.js';
import { commitAll } from './fingerprint-submodule-helpers.js';
import { lw } from './lw-save-helpers.js';
import { folderTask } from './task-folder-fixtures.js';

export const LOCKED = 'test/t.test.ts';

export const has = (repo: string, rel: string) => existsSync(join(repo, '.hewpin', rel));

/** A task with a folder in Build, with LOCKED locked and no uncommitted changes. */
export const lockedTask = (): string =>
  copiedTask('locked folder task', () => {
    const repo = folderTask();
    lw(repo, ['stage', 'test']);
    mkdirSync(join(repo, 'test'));
    writeFileSync(join(repo, LOCKED), 'x');
    lw(repo, ['lock', LOCKED]);
    lw(repo, ['stage', 'build']);
    commitAll(repo, 'work');
    return repo;
  });
