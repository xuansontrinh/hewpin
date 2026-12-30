import { describe, expect, it } from 'vitest';
import { nextStep } from './context-fixtures.js';
import { write } from './hp-write-helpers.js';
import { NONE_PICKED, answerMinor, finalReview, firstPick, reviewRound } from './minor-fixes-fixtures.js';

const DONE = 'Run /hewpin-done.';

describe.each([
  ['a task without slices', false],
  ['a large task after the whole-branch review', true],
])('next step after the final review of %s', (_name, large) => {
  const finalPass = () => finalReview(large, 'pass');
  const expectPickedFindingsNext = (repo: string) => {
    expect(nextStep(repo)).toMatch(/\/hewpin-review\b/);
    expect(nextStep(repo)).toMatch(/picked/i);
    expect(nextStep(repo)).toMatch(/\b(no|not|without|never|before)\b[^.]{0,40}\breview\b/i);
    expect(nextStep(repo)).not.toContain('hewpin-done');
  };

  it('is Review with the picked minor findings, without a new review', () => {
    expectPickedFindingsNext(firstPick(large).repo);
  });

  it('is still Review when the session ended after a work item was added', () => {
    const s = firstPick(large);
    write(
      s.repo,
      ['add', 'work-item', '--from', 'Reviewer', ...(s.scope ? ['--slice', s.scope] : [])],
      'Show an empty name once [src/widget.ts]\n',
    );
    expectPickedFindingsNext(s.repo);
  });

  it('is Done when the user was asked about no minor finding', () => {
    expect(nextStep(finalPass().repo)).toBe(DONE);
  });

  it('is Done when the user picked no minor finding', () => {
    const s = finalPass();
    answerMinor(s, NONE_PICKED);
    expect(nextStep(s.repo)).toBe(DONE);
  });

  it.each([
    ['in Build', ['stage', 'build']],
    ['after a return to Test', ['reopen', 'test', 'the picked finding sits in a locked test']],
  ])('is Done once the review of the picked findings fixed %s has passed', (_how, goBack) => {
    const s = firstPick(large);
    s.hp(...goBack);
    s.hp('stage', 'build');
    reviewRound(s, 'pass', 2, s.scope);
    expect(nextStep(s.repo)).toBe(DONE);
  });
});
