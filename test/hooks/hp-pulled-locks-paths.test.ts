import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { git, makeRepo, runHp } from './helpers.js';

const TASK = 'tasks/2026-11-08-x.md';

describe('brief pulledLocks with unusual paths', () => {
  it('lists a pulled locked file whose name holds non-ASCII characters', () => {
    const repo = makeRepo();
    const file = 'tést.txt';
    const commit = (content: string) => {
      writeFileSync(join(repo, file), content);
      git(repo, ['add', file]);
      git(repo, ['commit', '-q', '-m', 'edit']);
    };
    commit('original\n');
    runHp(repo, ['start', TASK]);
    runHp(repo, ['stage', 'test']);
    runHp(repo, ['lock', file]);
    runHp(repo, ['stage', 'build']);
    commit('pulled\n');
    runHp(repo, ['start', TASK, '--force', '--base', 'HEAD']);
    runHp(repo, ['stage', 'build']);
    expect(JSON.parse(runHp(repo, ['brief', 'implementer']).stdout).pulledLocks).toEqual([file]);
  });
});
