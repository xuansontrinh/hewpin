import { beforeAll, describe, expect, it } from 'vitest';
import { recordAnswer } from './chosen-go-back-fixtures.js';
import { expectNoSnapshot, runHp } from './helpers.js';
import { addPickedItem } from './locked-pick-fixtures.js';
import { write } from './hp-write-helpers.js';
import { NONE_PICKED, addFixItem, answerMinor, finalReview, firstPick, reviewRound } from './minor-fixes-fixtures.js';

type Session = ReturnType<typeof firstPick>;

const expectSnapshot = (s: Session) => expect(runHp(s.repo, ['review-diff']).code).toBe(0);

function goBack(s: Session, target: 'plan' | 'test') {
  s.hp('await-user', 'going back');
  s.hp('resume');
  s.hp('reopen', target, 'the empty name must be refused instead');
}

/** No snapshot right after the go-back, and none in the Review that follows it. */
function expectFullReview(s: Session) {
  expectNoSnapshot(s.repo, 'reviewer');
  s.hp('stage', 'build');
  s.hp('stage', 'review');
  expectNoSnapshot(s.repo, 'reviewer');
}

function pickInLockedTest(large: boolean) {
  const s = firstPick(large);
  addPickedItem(s, 'Compare the whole name');
  expectSnapshot(s);
  return s;
}

/** A pick outside locked tests, fixed in Build and reviewed with `result`. */
function reviewedFix(large: boolean, result: 'pass' | 'fail') {
  const s = firstPick(large);
  const item = addFixItem(s, 'Show an empty name once [src/widget.ts]');
  s.hp('stage', 'build');
  s.hp('mark', item, 'done');
  reviewRound(s, result, 2, s.scope);
  return s;
}

describe.each([
  ['a task without slices', false],
  ['a large task', true],
])('a go-back that is not the return to Test for picked minor findings, on %s', (_name, large) => {
  beforeAll(() => {
    firstPick(large);
  }, 30_000);

  it.each([
    ['to Test again from Test', 'test', false],
    ['to Plan from Test', 'plan', false],
    ['to Test from Build', 'test', true],
    ['to Plan from Build', 'plan', true],
  ] as const)('drops the snapshot before the picked fixes are reviewed: %s', (_how, target, fromBuild) => {
    const s = pickInLockedTest(large);
    goBack(s, 'test');
    s.hp('stage', 'test');
    if (fromBuild) s.hp('stage', 'build');
    goBack(s, target);
    expectFullReview(s);
  });

  it('drops the snapshot on a go-back to Plan directly after the pick', () => {
    const s = pickInLockedTest(large);
    goBack(s, 'plan');
    expectFullReview(s);
  });

  it('drops the snapshot on a go-back to Test after an answer that picked none', () => {
    const s = finalReview(large, 'pass');
    answerMinor(s, NONE_PICKED);
    expectSnapshot(s);
    goBack(s, 'test');
    expectFullReview(s);
  });

  it('drops the snapshot on a go-back to Test without any answer about minor findings', () => {
    const s = finalReview(large, 'pass');
    expectSnapshot(s);
    goBack(s, 'test');
    expectFullReview(s);
  });

  it('drops the snapshot on a go-back for an undecided finding', () => {
    const s = finalReview(large, 'fail');
    expectSnapshot(s);
    recordAnswer(s, 'an undecided finding', 'finding', 'src/a.ts:3: back to Test — refuse the empty name');
    s.hp('reopen', 'test', 'refuse the empty name');
    expectFullReview(s);
  });

  it('drops the snapshot on a go-back for an undecided finding of the review of the picked fixes', () => {
    const s = reviewedFix(large, 'fail');
    expectSnapshot(s);
    recordAnswer(s, 'an undecided finding', 'finding', 'src/a.ts:3: back to Test — refuse the empty name');
    s.hp('reopen', 'test', 'refuse the empty name');
    expectFullReview(s);
  });

  it('drops the snapshot on a go-back from Done after the picked fixes passed', () => {
    const s = reviewedFix(large, 'pass');
    s.hp('stage', 'done');
    expectSnapshot(s);
    recordAnswer(s, 'go back from Done', 'scope-change', 'the empty name must be refused instead');
    s.hp('reopen', 'test', 'the empty name must be refused instead');
    expectFullReview(s);
  });
});

it('drops the snapshot on the go-back to Plan for included siblings and a picked minor finding', () => {
  const s = pickInLockedTest(false);
  write(s.repo, ['add', 'scope-change'], 'siblings included\n');
  s.hp('reopen', 'plan', 'include the siblings and the picked minor finding');
  expectFullReview(s);
});
