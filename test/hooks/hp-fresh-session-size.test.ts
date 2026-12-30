import { describe, expect, it } from 'vitest';
import { claudeSession, freshSession, NO_CONVERSATION, piShellAt } from './conversation-fixtures.js';
import { largeSession, trailSession } from './progress-trail-fixtures.js';

const TOOLS: [tool: string, shellAt: (tokens: number) => NodeJS.ProcessEnv][] = [
  ['Claude Code', (tokens) => claudeSession().at(tokens)],
  ['pi', (tokens) => piShellAt(tokens)],
];

describe.each(TOOLS)('a large task in a %s session', (_tool, shellAt) => {
  it('asks when the size and the expected growth reach 70% of the limit', () => {
    expect(freshSession(largeSession().repo, 'test', shellAt(220_000))).toMatchObject({
      ask: true,
      long: true,
      currentTokensUsed: 220_000,
      expectedTokensUsed: 280_000,
      compactsAt: 400_000,
    });
  });

  it('does not ask just below 70% of the limit', () => {
    expect(freshSession(largeSession().repo, 'test', shellAt(219_999))).toMatchObject({
      ask: false,
      long: false,
      currentTokensUsed: 219_999,
      expectedTokensUsed: 279_999,
      compactsAt: 400_000,
    });
  });
});

it('asks by the compaction window the user set in Claude Code', () => {
  const env = { ...claudeSession().at(80_000), CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200000' };
  expect(freshSession(largeSession().repo, 'test', env)).toMatchObject({ ask: true, compactsAt: 200_000 });
});

it('asks by the compaction point pi reports', () => {
  expect(freshSession(largeSession().repo, 'test', piShellAt(50_000, 100_000))).toMatchObject({
    ask: true,
    compactsAt: 100_000,
  });
});

describe.each([
  ['standard', 'test', 230_000, 200_000],
  ['small', 'build', 250_000, 200_000],
])('a %s task', (tier, stage, longSize, shortSize) => {
  const task = () => trailSession({ tier }).repo;

  it('is not asked about a long conversation, which it calls long with the expected growth counted', () => {
    expect(freshSession(task(), stage, claudeSession().at(longSize))).toMatchObject({ ask: false, long: true });
  });

  it('is not asked about a short conversation, which it does not call long', () => {
    expect(freshSession(task(), stage, claudeSession().at(shortSize))).toMatchObject({ ask: false, long: false });
  });

  it('is not asked when the size is unknown, and does not say whether the conversation is long', () => {
    expect(freshSession(task(), stage, NO_CONVERSATION)).toMatchObject({
      ask: false,
      long: null,
      reason: expect.stringMatching(/\S/),
    });
  });
});
