import { describe, expect, it } from 'vitest';
import { largeSession, nowOf } from './progress-trail-fixtures.js';
import { briefSlice, fourSliceSession, lastEvent, passSlice, reviewingSlice } from './reopen-slice-fixtures.js';

describe('brief slice without a go-back', () => {
  it('is the first todo slice for the tester and the first tested slice for the implementer and reviewer', () => {
    const s = fourSliceSession();
    passSlice(s, 1);
    s.hp('stage', 'test');
    expect(briefSlice(s.repo, 'tester')).toBe('S2');
    s.hp('mark', 'S2', 'tested');
    s.hp('stage', 'build');
    expect(briefSlice(s.repo, 'implementer')).toBe('S2');
    expect(briefSlice(s.repo, 'reviewer')).toBe('S2');
  });
});

describe('brief slice after going back over a passed slice while a later slice is tested', () => {
  it('names the redone slice for Build and Review, then the next tested slice once it passes', () => {
    const s = largeSession();
    reviewingSlice(s, 2);
    s.hp('reopen', 'test', '--slice', 'S1', 'Slice S1 AC1 only: the test was wrong');
    s.hp('mark', 'S1', 'tested');
    s.hp('stage', 'build');
    expect(briefSlice(s.repo, 'implementer')).toBe('S1');
    expect(nowOf(s.hp('stage', 'build'))).toMatch(/^\*\*Now: Build, slice 1 of 2/);
    expect(lastEvent(s.repo, 'stage', 'build')).toMatchObject({ slice: 'S1' });
    s.hp('stage', 'review');
    expect(briefSlice(s.repo, 'reviewer')).toBe('S1');
    expect(lastEvent(s.repo, 'stage', 'review')).toMatchObject({ slice: 'S1' });
    s.hp('verdict', 'pass', '--round', '1');
    expect(lastEvent(s.repo, 'verdict')).toMatchObject({ slice: 'S1' });
    s.hp('mark', 'S1', 'passed');
    expect(briefSlice(s.repo, 'implementer')).toBe('S2');
    expect(briefSlice(s.repo, 'reviewer')).toBe('S2');
  });
});

describe('brief slice after going back to Test over the slice under review', () => {
  it('names that slice for the tester', () => {
    const s = fourSliceSession();
    reviewingSlice(s, 2);
    s.hp('reopen', 'test', 'Slice S2 AC1 only: the test was wrong');
    expect(briefSlice(s.repo, 'tester')).toBe('S2');
  });
});
