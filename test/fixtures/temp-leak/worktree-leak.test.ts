import { describe, expect, it } from 'vitest';
import { makeRepo, runHp } from '../../hooks/helpers.js';

describe.skipIf(!process.env.HEWPIN_TEMP_CLEANUP_PROBE)('temp dir probe: worktree', () => {
  it('creates a sibling worktree next to the repo', () => {
    const repo = makeRepo();
    expect(runHp(repo, ['worktree', 'Fix login crash'], 'Login crashes.').code).toBe(0);
  });
});
