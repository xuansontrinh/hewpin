import { describe, expect, it } from 'vitest';
import { TOLD_TO_WAIT, opening } from './answered-question-fixtures.js';
import { write } from './lw-write-helpers.js';
import { NONE_PICKED, ONE_PICKED, finalReview, minorAnswer } from './minor-fixes-fixtures.js';
import { sessionCopy } from './progress-trail-fixtures.js';

const REASON = 'the empty name must be refused instead';
const LATER = 'the next question';

const ANSWERS = [
  {
    answer: 'going back to Plan for a wrong approach',
    result: 'fail',
    question: 'go back to Plan or patch',
    record: ['scope-change', REASON],
    next: /\/hewpin-review\b.*go-back to Plan/,
    act: ['reopen', 'plan', REASON],
  },
  {
    answer: 'going back to Test for an undecided finding',
    result: 'fail',
    question: 'an undecided finding',
    record: ['finding', `src/a.ts:3: back to Test — ${REASON}`],
    next: /\/hewpin-review\b.*go-back to Test/,
    act: ['reopen', 'test', REASON],
  },
  {
    answer: 'including the siblings',
    result: 'pass',
    question: 'siblings of the fixed bug',
    record: ['scope-change', 'siblings included'],
    next: /\/hewpin-review\b.*go-back to Plan/,
    act: ['reopen', 'plan', 'include siblings in the fix'],
  },
  {
    answer: 'picking a minor finding',
    result: 'pass',
    question: 'minor findings',
    record: ['minor-answer', ONE_PICKED],
    next: /\/hewpin-review\b.*picked minor findings/,
    act: ['stage', 'build'],
  },
  {
    answer: 'going back from Done',
    result: 'pass',
    atDone: true,
    question: 'go back from done',
    record: ['scope-change', REASON],
    next: /\/hewpin-done\b.*go-back/,
    act: ['reopen', 'plan', REASON],
  },
] as const;

type Answer = (typeof ANSWERS)[number];

/** The user's answer is in the task file, and the task still waits. */
const answered = (large: boolean, { answer, result, question, record: [type, text], ...rest }: Answer) =>
  sessionCopy(`answered ${large} ${answer}`, () => {
    const s = finalReview(large, result);
    if ('atDone' in rest) s.lw('stage', 'done');
    s.lw('await-user', question);
    write(s.repo, ['add', type], `${text.trimEnd()}\n`);
    return s;
  });

describe.each([
  ['a task without slices', false],
  ['a large task', true],
])('a recorded answer on %s', (_size, large) => {
  it.each(ANSWERS)('$answer is the next step before and after `resume`, until it has run', (answer) => {
    const s = answered(large, answer);
    const waiting = opening(s.repo);
    expect(waiting).toMatch(answer.next);
    expect(waiting).not.toContain(TOLD_TO_WAIT);
    expect(waiting).toContain('hewpin.mjs resume');
    expect(waiting).not.toContain('already ran');

    s.lw('resume');
    expect(opening(s.repo)).toMatch(answer.next);

    s.lw(...answer.act);
    expect(opening(s.repo)).not.toMatch(answer.next);
  });

  it('picking no minor finding leads to Done before and after `resume`', () => {
    const s = finalReview(large, 'pass');
    s.lw('await-user', 'minor findings');
    write(s.repo, minorAnswer(NONE_PICKED), NONE_PICKED);
    expect(opening(s.repo)).toContain('/hewpin-done');
    expect(opening(s.repo)).not.toContain(TOLD_TO_WAIT);
    s.lw('resume');
    expect(opening(s.repo)).toContain('/hewpin-done');
  });
});

describe('a question opened after a recorded answer', () => {
  it.each(ANSWERS)('is shown as open after $answer', (answer) => {
    const s = answered(false, answer);
    expect(opening(s.repo)).toMatch(answer.next);
    s.lw('await-user', LATER);
    expect(opening(s.repo)).toContain(`Waiting on the user: ${LATER} — ${TOLD_TO_WAIT}`);
  });
});
