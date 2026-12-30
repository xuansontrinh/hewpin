import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeCheckout } from '../checkout-name-helpers.js';
import { blockReason, runGuard, runHp } from './helpers.js';

function hp(cwd: string, ...args: string[]): string {
  const r = runHp(cwd, args);
  expect(r.code, r.stderr).toBe(0);
  return r.stdout;
}

// Windows does not allow these folder names.
describe.skipIf(process.platform === 'win32').each([
  ['a line break', 'repo\n'],
  ['a space', 'repo '],
])('a checkout whose folder name ends in %s', (_, name) => {
  it('keeps .hewpin/ in the checkout and leaves the neighbor untouched', () => {
    const { checkout, neighbor } = makeCheckout(name);
    hp(checkout, 'start', 'tasks/t.md');
    expect(hp(checkout, 'dir')).toBe(`${join(checkout, '.hewpin')}\n`);
    expect(readdirSync(checkout)).toContain('.hewpin');
    expect(readdirSync(neighbor)).toEqual([]);
  });

  it('locks a test and denies an edit of it', () => {
    const { checkout } = makeCheckout(name);
    hp(checkout, 'start', 'tasks/t.md');
    hp(checkout, 'stage', 'test');
    hp(checkout, 'lock', 'a.txt');
    hp(checkout, 'stage', 'build');
    const r = runGuard(checkout, 'claude', { file_path: join(checkout, 'a.txt') });
    expect(blockReason(r)).toContain('locked acceptance test');
  });
});
