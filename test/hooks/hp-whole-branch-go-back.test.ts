import { beforeAll, describe, expect, it } from 'vitest';
import { NONE_PICKED, ONE_PICKED, answerMinor, reviewRound } from './minor-fixes-fixtures.js';
import { nowOf, sliceLine } from './progress-trail-fixtures.js';
import { allSlicesPassed, briefSlice, marksOf } from './reopen-slice-fixtures.js';

function goBackTwice(answer: string | undefined, check: (progress: string[], stage: string) => void) {
  const s = allSlicesPassed();
  reviewRound(s, 'pass', 1, 'whole');
  if (answer) answerMinor(s, answer);

  const onWholeBranch = (stage: string, role: string, progress: string[]) => {
    check(progress, stage);
    expect(briefSlice(s.repo, role)).toBe('whole branch');
    return progress;
  };
  for (const reason of ['a test misses a case', 'a deviation needs a changed locked test']) {
    onWholeBranch('Test', 'tester', s.hp('reopen', 'test', reason));
    onWholeBranch('Test', 'tester', s.hp('stage', 'test'));
    onWholeBranch('Build', 'implementer', s.hp('stage', 'build'));
  }
  onWholeBranch('Review', 'reviewer', s.hp('stage', 'review'));
  const done = onWholeBranch('Review', 'reviewer', reviewRound(s, 'pass', 2, 'whole'));
  return { done, marks: marksOf(s.file) };
}

const ALL_PASSED = ['S1 passed', 'S2 passed', 'S3 passed', 'S4 passed'];

// Built before the tests, so that no test's time limit has to cover passing the four slices too.
beforeAll(() => void allSlicesPassed(), 60_000);

describe('going back to Test without --slice after a passing whole-branch review, then again from Build', () => {
  it.each([
    ['no answer on minor findings', undefined],
    ['an answer that picks no minor finding', NONE_PICKED],
  ])('with %s keeps every step on the one whole branch line with every slice passed', (_case, answer) => {
    const { done, marks } = goBackTwice(answer, (progress, stage) => {
      expect(nowOf(progress)).toContain(`**Now: ${stage}, whole branch**`);
      expect(progress.filter((l) => l.startsWith('🧩'))).toHaveLength(5);
    });
    expect(sliceLine(done, 'whole branch')).toBe(
      '🧩 **whole branch:** Review ✅ → ↩️ Test ✅ → Build ✅ → ↩️ Test ✅ → Build ✅ → Review ✅',
    );
    expect(marks).toEqual(ALL_PASSED);
  });

  it('with a picked minor finding keeps every slice passed and gives every role the whole branch', () => {
    expect(goBackTwice(ONE_PICKED, () => {}).marks).toEqual(ALL_PASSED);
  });
});
