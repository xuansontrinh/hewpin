import { describe, expect, it } from 'vitest';
import { claudeSession, conversation, freshSession, NO_CONVERSATION, piShellAt } from './conversation-fixtures.js';
import { makeRepo } from './helpers.js';
import { largeSession } from './progress-trail-fixtures.js';

describe.each([
  ['Claude Code', () => claudeSession().at(100_000)],
  ['pi', () => piShellAt(100_000)],
])('in a %s session whose size is known', (_tool, env) => {
  it('stage prints the size now, the size expected by the end of the slice and the compaction point', () => {
    expect(freshSession(largeSession().repo, 'build', env())).toEqual({
      ask: false,
      long: false,
      currentTokensUsed: 100_000,
      expectedTokensUsed: 140_000,
      compactsAt: 400_000,
    });
  });

  it('conversation prints only the size now and the compaction point', () => {
    expect(conversation(makeRepo(), env())).toEqual({ currentTokensUsed: 100_000, compactsAt: 400_000 });
  });
});

it.each([
  ['a shell without a session id', NO_CONVERSATION],
  ['a pi session that does not know its size', piShellAt(null)],
])('stage prints the reason and no sizes in %s', (_situation, env) => {
  expect(freshSession(largeSession().repo, 'build', env)).toEqual({
    ask: true,
    long: null,
    reason: expect.stringMatching(/\S/),
  });
});
