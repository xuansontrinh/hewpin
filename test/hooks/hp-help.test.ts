import { describe, expect, it } from 'vitest';
import { makeBareRepo, runHp } from './helpers.js';

describe('hewpin.mjs help', () => {
  it.each(['--help', '-h'])('%s prints the command list on stdout and exits 0', (flag) => {
    const r = runHp(makeBareRepo(), [flag]);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/usage: hewpin\.mjs <[^>]*\bcheck-locks\b[^>]*>/);
    expect(r.stderr).toBe('');
  });

  it('no command prints the command list on stderr and exits 1', () => {
    const r = runHp(makeBareRepo(), []);
    expect(r.code).toBe(1);
    expect(r.stderr).toMatch(/usage: hewpin\.mjs <[^>]*\bcheck-locks\b[^>]*>/);
    expect(r.stdout).toBe('');
  });
});
