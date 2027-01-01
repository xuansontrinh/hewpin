import { describe, expect, it } from 'vitest';
import { claudeSession, freshSession, NO_CONVERSATION } from './conversation-fixtures.js';
import { answerMinor, finalReview, ONE_PICKED, passedSlices, reviewRound } from './minor-fixes-fixtures.js';

const NEARLY_FULL = () => claudeSession().at(390_000);

describe.each([
  { size: 'nearly full', env: NEARLY_FULL, ask: true },
  { size: 'of unknown size', env: () => NO_CONVERSATION, ask: false },
])('after the last review of a large task has passed, in a conversation $size', ({ env, ask }) => {
  const asks = (repo: string, stage: string): boolean => freshSession(repo, stage, env()).ask;

  it('does not ask before Done', () => {
    expect(asks(finalReview(true, 'pass').repo, 'done')).toBe(false);
  });

  it('asks only for a known-long conversation during picked minor fixes and their fix rounds', () => {
    const s = finalReview(true, 'pass');
    answerMinor(s, ONE_PICKED);
    expect(asks(s.repo, 'build')).toBe(ask);
    expect(asks(s.repo, 'review')).toBe(ask);
    reviewRound(s, 'fail', 2, 'whole');
    expect(asks(s.repo, 'build')).toBe(ask);
    expect(asks(s.repo, 'review')).toBe(ask);
    reviewRound(s, 'pass', 3, 'whole');
    expect(asks(s.repo, 'done')).toBe(false);
  });

  it('asks only for a known-long conversation when a picked finding sends the task back to Test', () => {
    const s = finalReview(true, 'pass');
    answerMinor(s, ONE_PICKED);
    s.hp('reopen', 'test', 'picked minor finding in a locked test');
    for (const stage of ['test', 'build', 'review']) expect(asks(s.repo, stage), stage).toBe(ask);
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
