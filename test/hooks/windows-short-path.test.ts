import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blockReason, makeRepo, runGuard, runHp } from './helpers.js';
import { toShortPath } from './short-path.js';

describe.skipIf(process.platform !== 'win32')('short-form paths', () => {
  it('hewpin.mjs lock works in a short-form path and the guard denies an edit through it', () => {
    const repo = toShortPath(makeRepo());
    // Soft, so a run in a long path still reports whether the lock and the guard work.
    expect
      .soft(repo, 'the repo path is not in the Windows short form (are short names turned off on this drive?)')
      .toContain('~');

    writeFileSync(join(repo, '.hewpin/tasks/2026-11-08-x.md'), '# T\n\n## Goal\n\nx\n');
    expect(runHp(repo, ['start', 'tasks/2026-11-08-x.md']).code).toBe(0);
    expect(runHp(repo, ['stage', 'test']).code).toBe(0);
    mkdirSync(join(repo, 'test'));
    const testFile = join(repo, 'test', 't.test.ts');
    writeFileSync(testFile, 'x');
    const lock = runHp(repo, ['lock', 'test/t.test.ts']);
    expect(lock.code, lock.stderr).toBe(0);
    expect(runHp(repo, ['stage', 'build']).code).toBe(0);

    expect(blockReason(runGuard(repo, 'claude', { file_path: testFile }))).toContain('locked acceptance test');
  });
});
