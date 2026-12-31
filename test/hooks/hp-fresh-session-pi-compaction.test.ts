import { expect, it } from 'vitest';
import { expectedGrowth, freshSession, piShellAt } from './conversation-fixtures.js';
import { largeSession } from './progress-trail-fixtures.js';
import { hp } from './session-fixtures.js';

/** The shell of a pi session whose conversation was compacted `compactions` times. */
function piShellAfter(compactions: number, tokens: number): NodeJS.ProcessEnv {
  const env = piShellAt(tokens);
  const report = { ...JSON.parse(env['HEWPIN_PI_CONVERSATION']!), compactions };
  return { ...env, HEWPIN_PI_CONVERSATION: JSON.stringify(report) };
}

it('does not measure a stage in which a pi conversation was compacted and grew past its start again', () => {
  const { repo } = largeSession();
  freshSession(repo, 'test', piShellAt(5_000));
  freshSession(repo, 'build', piShellAt(10_000));
  freshSession(repo, 'review', piShellAfter(1, 20_000));
  hp(repo, ['verdict', 'pass', '--round', '1'], piShellAfter(1, 20_000));
  hp(repo, ['mark', 'S1', 'passed'], piShellAfter(1, 20_000));
  // Two stages are measured, so the estimate of 20,000 for each stays.
  expect(expectedGrowth(repo, 'test', piShellAfter(1, 30_000))).toBe(60_000);
});
