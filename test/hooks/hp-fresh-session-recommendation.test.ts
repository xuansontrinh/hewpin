import { describe, expect, it } from 'vitest';
import { freshSession, NO_CONVERSATION, piShellAt } from './conversation-fixtures.js';
import { addFixItem, answerMinor, finalReview, firstPick, ONE_PICKED, reviewRound } from './minor-fixes-fixtures.js';
import { largeSession, trailSession } from './progress-trail-fixtures.js';
import { briefSlice, passSlice } from './reopen-slice-fixtures.js';

const TIERS = ['small', 'standard', 'large'];
const HELPER_STAGES = ['test', 'build', 'review'];
const longPi = piShellAt(350_000);

describe.each(TIERS)('a %s task', (tier) => {
  const task = () => (tier === 'large' ? largeSession() : trailSession({ tier, kind: 'fix' }));

  describe.each([
    { stage: 'test', growth: 60_000 },
    { stage: 'build', growth: 40_000 },
    { stage: 'review', growth: 20_000 },
  ])('handoff to $stage', ({ stage, growth }) => {
    it.each([
      { projected: 319_999, ask: false },
      { projected: 320_000, ask: true },
      { projected: 320_001, ask: true },
    ])('sets ask to $ask at $projected projected tokens out of 400,000', ({ projected, ask }) => {
      const current = projected - growth;
      expect(freshSession(task().repo, stage, piShellAt(current))).toMatchObject({
        ask,
        long: ask,
        currentTokensUsed: current,
        expectedTokensUsed: projected,
        compactsAt: 400_000,
      });
    });

    it('asks with unknown size only on the large tier before the final pass', () => {
      expect(freshSession(task().repo, stage, NO_CONVERSATION)).toMatchObject({ ask: tier === 'large', long: null });
    });
  });
});

it('asks before whole-branch Review after Build finishes the picked minor fixes in the long pi session', () => {
  const task = largeSession();
  const at = (tokens: number) => piShellAt(tokens, 255_616);
  const firstSlice = briefSlice(task.repo, 'tester');
  freshSession(task.repo, 'test', at(100_000));
  task.hp('mark', firstSlice, 'tested');
  freshSession(task.repo, 'build', at(113_285));
  freshSession(task.repo, 'review', at(126_570));
  task.hp('verdict', 'pass', '--round', '1');
  task.hp('mark', firstSlice, 'passed');
  freshSession(task.repo, 'test', at(139_855));
  passSlice(task, 2);
  reviewRound(task, 'pass', 1, 'whole');
  answerMinor(task, ONE_PICKED);
  const item = addFixItem({ ...task, scope: 'whole' }, 'Show the empty name only once [src/widget.ts]');
  task.hp('reopen', 'test', 'a picked minor finding inside a locked test');
  freshSession(task.repo, 'test', at(186_844));
  freshSession(task.repo, 'build', at(200_129));
  task.hp('mark', item, 'done');

  expect(freshSession(task.repo, 'review', at(213_414))).toMatchObject({
    ask: true,
    long: true,
    currentTokensUsed: 213_414,
    expectedTokensUsed: 226_699,
    compactsAt: 255_616,
  });
});

it('asks before the Test of picked minor fixes when the conversation is long', () => {
  const task = firstPick(true);
  task.hp('reopen', 'test', 'a picked minor finding inside a locked test');
  expect(freshSession(task.repo, 'test', longPi)).toMatchObject({ ask: true, long: true });
});

it.each([
  { tokens: 279_999, ask: false },
  { tokens: 280_000, ask: true },
])('sets ask to $ask before a picked-fix Build after failed Review at $tokens current tokens', ({ tokens, ask }) => {
  const task = firstPick(true);
  task.hp('stage', 'build');
  reviewRound(task, 'fail', 2, 'whole');
  expect(freshSession(task.repo, 'build', piShellAt(tokens))).toMatchObject({
    ask,
    long: ask,
    expectedTokensUsed: tokens + 40_000,
  });
});

it.each(HELPER_STAGES)('does not ask before %s after the final pass when the size is unknown', (stage) => {
  const task = firstPick(true);
  if (stage === 'test') task.hp('reopen', 'test', 'a picked minor finding inside a locked test');
  expect(freshSession(task.repo, stage, NO_CONVERSATION)).toMatchObject({ ask: false, long: null });
});

it('does not ask before Done even when the conversation is long', () => {
  expect(freshSession(finalReview(true, 'pass').repo, 'done', longPi)).toMatchObject({ ask: false, long: true });
});
