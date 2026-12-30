import { describe, expect, it } from 'vitest';
import { expectNoSnapshot, runHp } from './helpers.js';
import { doneSession, passSlice, reviewingOfFour } from './reopen-slice-fixtures.js';

const reviewed = (repo: string) => JSON.parse(runHp(repo, ['brief', 'reviewer']).stdout).reviewed;

describe('the reviewed snapshot of a scope', () => {
  it('is offered only to a review of the scope it came from', () => {
    const s = reviewingOfFour(2);
    expectNoSnapshot(s.repo, 'reviewer');
    s.hp('verdict', 'fail', '--round', '1');
    expect(reviewed(s.repo)).toEqual({ round: 1 });
    expect(runHp(s.repo, ['review-diff']).code).toBe(0);
  });

  it('is not offered to a slice resumed after another slice was reviewed in between', () => {
    const s = reviewingOfFour(2);
    s.hp('verdict', 'fail', '--round', '1');
    s.hp('reopen', 'test', '--slice', 'S1', 'Slice S1 needs a change');
    passSlice(s, 1);
    s.hp('stage', 'review');
    expectNoSnapshot(s.repo, 'reviewer');
  });

  it('is not offered to the whole-branch review after a slice review', () => {
    const s = doneSession();
    s.hp('stage', 'review');
    expectNoSnapshot(s.repo, 'reviewer');
  });
});
