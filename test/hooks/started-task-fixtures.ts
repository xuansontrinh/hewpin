import { join } from 'node:path';
import { plannedTask } from './finished-work-fixtures.js';
import { hp } from './hp-save-helpers.js';
import { TASK } from './hp-write-helpers.js';

/** An active task whose file an older version wrote: no mark of a folder, and no folder. */
export function olderTask(body: string): string {
  const repo = plannedTask(body, { oneFile: true });
  hp(repo, ['set', 'status', 'active']);
  return repo;
}

export const mainFile = (repo: string) => join(repo, '.hewpin', TASK);
