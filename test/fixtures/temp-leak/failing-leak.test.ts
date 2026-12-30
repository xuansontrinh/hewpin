import { describe, expect, it } from 'vitest';
import { makeRepo, runHp } from '../../hooks/helpers.js';

describe.skipIf(!process.env.HEWPIN_TEMP_CLEANUP_PROBE)('temp dir probe: failing run', () => {
  it('fails after creating temp dirs', () => {
    const repo = makeRepo();
    runHp(repo, ['brief', 'tester']);
    expect(1).toBe(2);
  });
});
