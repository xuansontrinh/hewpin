import { describe, expect, it } from 'vitest';
import { write } from './hp-write-helpers.js';
import {
  NONE_PICKED,
  ONE_PICKED,
  answerMinor,
  expectLeftOut,
  finalReview,
  nothingToBuild,
  reviewRound,
} from './minor-fixes-fixtures.js';
import { inBuild, largeSession, sessionCopy, trailSession } from './progress-trail-fixtures.js';

type Session = ReturnType<typeof sessionCopy>;

function backThroughTest(s: Session) {
  s.hp('reopen', 'test', 'the picked finding sits in a locked test');
  s.hp('stage', 'test');
  s.hp('stage', 'build');
}

describe.each([
  ['a task without slices', false],
  ['a large task', true],
])('nothingToBuild in brief on %s', (_name, large) => {
  const scope = large ? ('whole' as const) : undefined;
  const wholeBranch = large ? ['--slice', 'whole'] : [];

  /** The final review passed, the user gave `answer`, and the task went through Test back into Build. */
  const answeredAndTested = (answer: string) =>
    sessionCopy(`answered and tested ${large} ${answer}`, () => {
      const s = finalReview(large, 'pass');
      answerMinor(s, answer);
      backThroughTest(s);
      return s;
    });
  const addWorkItem = (s: Session, ...source: string[]) =>
    write(s.repo, ['add', 'work-item', ...source, ...wholeBranch], 'Show an empty name once [src/widget.ts]\n');

  function throughTest(s: Session) {
    if (large) return inBuild(s);
    s.hp('stage', 'test');
    s.hp('stage', 'build');
  }

  it('is true after the tester fixed every picked finding, also when Build starts again', () => {
    const s = answeredAndTested(ONE_PICKED);
    expect(nothingToBuild(s, 'implementer')).toBe(true);
    s.hp('stage', 'build');
    expect(nothingToBuild(s, 'implementer')).toBe(true);
  });

  it('is left out while the work item of a finding outside locked tests is open', () => {
    const s = finalReview(large, 'pass');
    answerMinor(s, ONE_PICKED);
    addWorkItem(s, '--from', 'Reviewer');
    backThroughTest(s);
    expectLeftOut(s, answeredAndTested(ONE_PICKED));
  });

  it('is left out once a work item is added for a failed check', () => {
    const s = answeredAndTested(ONE_PICKED);
    addWorkItem(s, '--from', 'Main thread');
    expectLeftOut(s, answeredAndTested(ONE_PICKED));
  });

  it('is left out after a second return to Test', () => {
    const s = answeredAndTested(ONE_PICKED);
    backThroughTest(s);
    expectLeftOut(s, answeredAndTested(ONE_PICKED));
  });

  it('is left out after the review of the minor fixes failed', () => {
    const s = answeredAndTested(ONE_PICKED);
    reviewRound(s, 'fail', 2, scope);
    s.hp('stage', 'build');
    expectLeftOut(s, answeredAndTested(ONE_PICKED));
  });

  it('is left out when the task returns to Test after the review of the minor fixes passed', () => {
    const s = answeredAndTested(ONE_PICKED);
    reviewRound(s, 'pass', 2, scope);
    backThroughTest(s);
    expectLeftOut(s, answeredAndTested(ONE_PICKED));
  });

  it('is left out when the user picked no minor finding', () => {
    expectLeftOut(answeredAndTested(NONE_PICKED), answeredAndTested(ONE_PICKED));
  });

  it('is left out when siblings were included with the picked findings, also after a return to Test', () => {
    const s = finalReview(large, 'pass');
    answerMinor(s, ONE_PICKED);
    write(s.repo, ['add', 'scope-change'], 'siblings included\n');
    s.hp('reopen', 'plan', 'include the siblings', ...(large ? ['--slice', 'S1'] : []));
    throughTest(s);
    expectLeftOut(s, answeredAndTested(ONE_PICKED));
    backThroughTest(s);
    expectLeftOut(s, answeredAndTested(ONE_PICKED));
  });

  it.each(['pending', 'npm test'])(
    'is left out when the checks line is %s, without a command in backticks',
    (checks) => {
      const s = answeredAndTested(ONE_PICKED);
      s.hp('set', 'checks', checks);
      expectLeftOut(s, answeredAndTested(ONE_PICKED));
    },
  );

  it('is left out in the first Build', () => {
    const s = large ? largeSession() : trailSession();
    throughTest(s);
    expectLeftOut(s, answeredAndTested(ONE_PICKED));
  });

  it('is printed for no other role', () => {
    const s = answeredAndTested(ONE_PICKED);
    expect(nothingToBuild(s, 'implementer')).toBe(true);
    for (const role of [['tester'], ['reviewer'], ['scout'], []])
      expect(nothingToBuild(s, ...role), `brief ${role.join('')}`).toBeUndefined();
  });
});
