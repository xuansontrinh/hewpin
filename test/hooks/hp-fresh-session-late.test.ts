import { describe, expect, it } from 'vitest';
import { claudeSession, freshSession, NO_CONVERSATION } from './conversation-fixtures.js';
import { answerMinor, finalReview, ONE_PICKED, passedSlices, reviewRound } from './minor-fixes-fixtures.js';

const NEARLY_FULL = () => claudeSession().at(390_000);

const SIZES: [size: string, env: () => NodeJS.ProcessEnv][] = [
  ['nearly full', NEARLY_FULL],
  ['of unknown size', () => NO_CONVERSATION],
];

describe.each(SIZES)('after the last review of a large task has passed, in a conversation %s', (_size, env) => {
  const asks = (repo: string, stage: string): boolean => freshSession(repo, stage, env()).ask;

  it('does not ask before Done', () => {
    expect(asks(finalReview(true, 'pass').repo, 'done')).toBe(false);
  });

  it('does not ask while picked minor findings are fixed, also in their fix rounds', () => {
    const s = finalReview(true, 'pass');
    answerMinor(s, ONE_PICKED);
    expect(asks(s.repo, 'build')).toBe(false);
    expect(asks(s.repo, 'review')).toBe(false);
    reviewRound(s, 'fail', 2, 'whole');
    expect(asks(s.repo, 'build')).toBe(false);
    expect(asks(s.repo, 'review')).toBe(false);
    reviewRound(s, 'pass', 3, 'whole');
    expect(asks(s.repo, 'done')).toBe(false);
  });

  it('does not ask when a picked minor finding sends the tests back to Test', () => {
    const s = finalReview(true, 'pass');
    answerMinor(s, ONE_PICKED);
    s.hp('reopen', 'test', 'picked minor finding in a locked test');
    for (const stage of ['test', 'build', 'review']) expect(asks(s.repo, stage), stage).toBe(false);
  });

  it('asks again after a go-back to Plan, until the last review passes again', () => {
    const s = finalReview(true, 'pass');
    s.hp('reopen', 'plan', 'added scope');
    expect(asks(s.repo, 'test')).toBe(true);
    expect(asks(s.repo, 'build')).toBe(true);
    reviewRound(s, 'pass', 2, 'whole');
    expect(asks(s.repo, 'done')).toBe(false);
  });
});

describe('before the review of the whole branch has passed', () => {
  it('asks in a long conversation when every slice has passed', () => {
    expect(freshSession(passedSlices().repo, 'review', NEARLY_FULL())).toMatchObject({ ask: true });
  });

  it('asks in a long conversation before the fix round of its failed review', () => {
    expect(freshSession(finalReview(true, 'fail').repo, 'build', NEARLY_FULL())).toMatchObject({ ask: true });
  });
});
