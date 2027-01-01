import { describe, expect, it } from 'vitest';
import { nextStep } from './context-fixtures.js';
import { briefSlice, lastEvent, reviewingOfFour } from './reopen-slice-fixtures.js';

type Session = ReturnType<typeof reviewingOfFour>;

/** Two slices reviewed together and passed; only the first is marked passed so far. */
function secondSliceStillOpen() {
  const s = reviewingOfFour(2);
  s.hp('reopen', 'test', '--slice', 'S2,S3', 'Slices S2 and S3: the tests were wrong');
  s.hp('mark', 'S3', 'tested');
  s.hp('stage', 'build');
  s.hp('stage', 'review');
  s.hp('verdict', 'pass', '--round', '1');
  s.hp('mark', 'S2', 'passed');
  return s;
}

function expectGoBackScope(s: Session, reason: string, slice: string) {
  s.hp('reopen', 'test', reason);
  expect(lastEvent(s.repo, 'reopen', 'test')).toMatchObject({ slice });
  s.hp('stage', 'test');
  expect(lastEvent(s.repo, 'stage', 'test')).toMatchObject({ slice });
}

/** Slice 1 passed, slice 2 tested; a pulled commit sends slice 1 back through Test, Build and a failed review. */
function failedPullReview() {
  const s = reviewingOfFour(2);
  s.hp('reopen', 'test', '--slice', 'S1', 'A pulled commit changed slice S1 tests');
  s.hp('stage', 'build');
  s.hp('stage', 'review');
  s.hp('verdict', 'fail', '--round', '2');
  return s;
}

describe('a go-back over several slices until each is marked passed', () => {
  it('keeps the whole scope for a second review after a passing verdict, then releases it', () => {
    const s = secondSliceStillOpen();
    expect(briefSlice(s.repo, 'reviewer')).toBe('S2,S3');
    s.hp('stage', 'review');
    expect(lastEvent(s.repo, 'stage', 'review')).toMatchObject({ slice: 'S2,S3' });
    s.hp('mark', 'S3', 'passed');
    expect(briefSlice(s.repo, 'reviewer')).toBe('S4');
  });

  it('keeps the reviewed scope after a failed review although its first slice is already marked passed', () => {
    const s = secondSliceStillOpen();
    s.hp('stage', 'review');
    s.hp('verdict', 'fail', '--round', '2');
    expectGoBackScope(s, 'Slices S2 and S3: a finding shows the tests are wrong', 'S2,S3');
  });

  it('keeps the slice of a failed review whose mark stayed passed through a pull', () => {
    const s = failedPullReview();
    expectGoBackScope(s, 'The tests of slice S1 are wrong', 'S1');
  });

  it('resumes at the pending slice commit and advances only after re-marking all of the reopened slices', () => {
    const s = reviewingOfFour(3);
    s.hp('reopen', 'test', '--slice', 'S1,S2', 'The pulled tests cover both slices');
    s.hp('stage', 'review');
    s.hp('verdict', 'pass', '--round', '1');
    expect(nextStep(s.repo)).toContain('After a pass');
    s.hp('mark', 'S1', 'passed');
    expect(briefSlice(s.repo, 'reviewer')).toBe('S1,S2');
    expect(nextStep(s.repo)).toContain('After a pass');
    s.hp('mark', 'S2', 'passed');
    expect(nextStep(s.repo)).toMatch(/Continue \/hewpin-build/);
    expect(briefSlice(s.repo, 'implementer')).toBe('S3');
  });

  it('keeps the slice of a pull go-back when the next Build goes back again without --slice', () => {
    const s = failedPullReview();
    s.hp('reopen', 'test', 'The tests of slice S1 are wrong');
    s.hp('stage', 'test');
    s.hp('stage', 'build');
    expectGoBackScope(s, 'The build shows slice S1 tests are wrong', 'S1');
  });
});
