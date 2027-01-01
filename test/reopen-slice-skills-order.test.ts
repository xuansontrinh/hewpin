import { describe, expect, it } from 'vitest';
import { lines, readSkill } from './helpers.js';

describe('the Review skill after a pass', () => {
  const body = readSkill('review');

  it('marks every slice of the scope passed before handing off', () => {
    const line = lines(body, /for every slice in the scope/)[0]!;
    expect(line).toMatch(/mark S<n> passed.*for every slice in the scope.*Then use the fresh session offer/);
  });

  it('moves the task to a remaining tested slice before any todo slice when it makes the fresh session offer', () => {
    const line = lines(body, /continue here or in a fresh session/)[0]!;
    expect(line).toMatch(/stage build` when a `\[tested\]` slice remains, else [^,]*stage test` when a `\[todo\]`/);
  });

  it('gives the reviewer every slice of the scope and no claim that earlier slices passed', () => {
    const line = lines(body, /Blind pass\./)[0];
    expect(line).toContain('naming every slice id of the scope');
    expect(line).not.toContain('earlier slices passed');
  });

  it('passes --slice on the blocking go-back to Plan', () => {
    const line = lines(body, /reopen plan '<the findings/)[0];
    expect(line).toContain('--slice S<n>,S<m>');
  });
});
