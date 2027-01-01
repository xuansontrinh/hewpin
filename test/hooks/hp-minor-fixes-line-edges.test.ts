import { describe, expect, it } from 'vitest';
import { write } from './hp-write-helpers.js';
import { ONE_PICKED, answerMinor, reviewRound } from './minor-fixes-fixtures.js';
import { nowOf, sessionCopy, sliceLine } from './progress-trail-fixtures.js';
import { allSlicesPassed, fourSliceSession, passSlice, reviewingSlice } from './reopen-slice-fixtures.js';
import { progressOf } from './task-file-fixtures.js';

const picked = () =>
  sessionCopy('picked', () => {
    const s = allSlicesPassed();
    reviewRound(s, 'pass', 1, 'whole');
    answerMinor(s, ONE_PICKED);
    return s;
  });

describe('minor fixes line', () => {
  it('is left out when a go-back of the fixes named slices', () => {
    const s = picked();
    s.hp('reopen', 'test', 'the picked finding sits in a locked test', '--slice', 'S1,S2');
    s.hp('stage', 'test');
    const built = s.hp('stage', 'build');

    expect(built.filter((l) => l.includes('minor fixes'))).toEqual([]);
    expect(sliceLine(built, 'slices 1 and 2')).toContain('Build ▶️');

    s.hp('stage', 'review');
    s.hp('verdict', 'pass', '--round', '2');
    for (const slice of ['S1', 'S2']) s.hp('mark', slice, 'passed');
    const wholeBranch = s.hp('stage', 'review');

    expect(wholeBranch.filter((l) => l.includes('minor fixes'))).toEqual([]);
    expect(sliceLine(wholeBranch, 'whole branch')).toBe('🧩 **whole branch:** Review ✅ → Review ▶️');
  });

  it('does not take the steps of a slice that Plan added during the fixes', () => {
    const s = picked();
    s.hp('stage', 'build');
    s.hp('reopen', 'plan', 'the approach is wrong');
    write(s.repo, ['add', 'slice'], 'fifth slice — AC1\n');
    const added = s.hp('stage', 'test');

    expect(sliceLine(added, 'slice 5')).toBe('🧩 **slice 5:** Test ▶️');
    expect(sliceLine(added, 'minor fixes')).not.toContain('Test');
    expect(nowOf(added)).toContain('**Now: Test, slice 5 of 5');
  });

  it('stays when a scope change follows a failed review of the fixes', () => {
    const s = picked();
    s.hp('stage', 'build');
    reviewRound(s, 'fail', 2, 'whole');
    write(s.repo, ['add', 'scope-change'], 'the fix needs another approach\n');
    const back = s.hp('reopen', 'plan', 'the fix needs another approach');

    expect(sliceLine(back, 'minor fixes')).toBe('🧩 **minor fixes:** Build ✅ → Review ❌ → ↩️ Plan ▶️');
  });

  it('is no longer named by the Now line at Done', () => {
    const s = picked();
    s.hp('stage', 'build');
    reviewRound(s, 'pass', 2, 'whole');
    const now = nowOf(s.hp('stage', 'done'));

    expect(now).toContain('**Now: Done**');
    expect(now).not.toContain('minor fixes');
  });

  it('is kept when a slice passed at the round number of the pass that closes the fixes', () => {
    const s = fourSliceSession();
    reviewingSlice(s, 1);
    s.hp('verdict', 'fail', '--round', '1');
    s.hp('stage', 'build');
    s.hp('stage', 'review');
    s.hp('verdict', 'pass', '--round', '2');
    s.hp('mark', 'S1', 'passed');
    for (const n of [2, 3, 4]) passSlice(s, n);
    reviewRound(s, 'pass', 1, 'whole');
    answerMinor(s, ONE_PICKED);
    s.hp('stage', 'build');
    const passed = reviewRound(s, 'pass', 2, 'whole');

    expect(sliceLine(passed, 'minor fixes')).toBe('🧩 **minor fixes:** Build ✅ → Review ✅');
    expect(sliceLine(passed, 'whole branch')).toBe('🧩 **whole branch:** Review ✅');
  });

  it('stays when the passing round of the fixes is logged and its verdict is not recorded yet', () => {
    const s = picked();
    s.hp('stage', 'build');
    s.hp('stage', 'review');
    const logged = progressOf(write(s.repo, ['add', 'round', '--scope', 'whole'], 'pass — reviewed\n'));

    expect(sliceLine(logged, 'minor fixes')).toBe('🧩 **minor fixes:** Build ✅ → Review ▶️');
    expect(nowOf(logged)).toContain('**Now: Review, minor fixes**');
  });
});
