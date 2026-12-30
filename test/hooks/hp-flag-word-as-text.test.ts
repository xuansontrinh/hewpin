import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hp } from './hp-save-helpers.js';
import { write } from './hp-write-helpers.js';
import { refusesWith } from './refusal-helpers.js';
import { layoutTask, startedTask } from './task-file-fixtures.js';

const SPACED = '--force flag is ignored';

const activeTask = () => startedTask(layoutTask()).repo;

describe('a single word that starts with two dashes', () => {
  it.each([
    [['set', 'tier', '--help'], '--help'],
    [['set', 'found while', '--help'], '--help'],
    [['set', 'checks', '--dry-run'], '--dry-run'],
    [['park', '--help'], '--help'],
    [['park', '--dry-run', '--blocks'], '--dry-run'],
    [['park', '--help', '--kind', 'fix'], '--help'],
    [['await-user', '--help'], '--help'],
    [['await-user', '--dry-run'], '--dry-run'],
    [['await-user', '--aside', '--help'], '--help'],
    [['await-user', '--help', '--aside'], '--help'],
  ])('is refused and nothing is written: %j', (args, word) => {
    refusesWith(activeTask(), args, new RegExp(word));
  });
});

describe('text that only begins with a dash', () => {
  it('is still a value of set when it has spaces', () => {
    const repo = activeTask();
    refusesWith(repo, ['set', 'checks', '--help'], /--help/);
    expect(write(repo, ['set', 'checks', SPACED])).toContain(`checks: ${SPACED}\n`);
  });

  it('is still a title of park with spaces, or with one dash', () => {
    const repo = activeTask();
    refusesWith(repo, ['park', '--help'], /--help/);
    for (const title of [SPACED, '-verbose']) {
      const { stub } = JSON.parse(hp(repo, ['park', title]));
      expect(readFileSync(join(repo, '.hewpin', stub), 'utf8')).toContain(`# ${title}\n`);
    }
  });

  it('is still a reason of await-user when it has spaces', () => {
    const repo = activeTask();
    refusesWith(repo, ['await-user', '--help'], /--help/);
    expect(JSON.parse(hp(repo, ['await-user', SPACED])).awaitingUser).toBe(SPACED);
  });
});
