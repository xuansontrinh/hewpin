import { expect, it } from 'vitest';
import { TOLD_TO_WAIT } from './answered-question-fixtures.js';
import { ask, expectParts, QUESTION } from './context-fixtures.js';
import { freshSession, NO_CONVERSATION, piShellAt } from './conversation-fixtures.js';
import { copiedTask } from './copied-task.js';
import { largeSession } from './progress-trail-fixtures.js';
import { hp } from './session-fixtures.js';
import { GOAL_INTAKE_WAIT } from './set-aside-fixtures.js';

const OFFER = 'fresh session offer';
const original = piShellAt(350_000, 480_000);
const beforeCompaction = ['350', '390', '480'];
const parent = { CLAUDE_CODE_SESSION_ID: 'parent-claude' };

function offer(env = original) {
  return copiedTask(`recovery of an offer ${JSON.stringify(env)}`, () => {
    const { repo } = largeSession();
    freshSession(repo, 'build', env);
    hp(repo, ['await-user', OFFER], env);
    if (env === original) {
      ask(repo, {
        ...QUESTION,
        question: '350k tokens now, 390k projected, compacts at 480k. Continue here or in a fresh session?',
        options: [
          { label: 'Fresh session', description: 'Start a new conversation.' },
          { label: 'Continue here', description: 'Keep this conversation.' },
        ],
      });
    }
    return repo;
  });
}

const tokenCount = (thousands: string) => new RegExp(`\\b${thousands}(?:[, _]?000|\\s*k)\\b`, 'i');

it.each([
  { wait: 'open', aside: false, tokens: 280_000, waits: true },
  { wait: 'set aside', aside: true, tokens: 280_000, waits: true },
  { wait: 'open', aside: false, tokens: 279_999, waits: false },
  { wait: 'set aside', aside: true, tokens: 279_999, waits: false },
])('rechecks the $wait offer after pause and continue (waits: $waits)', ({ aside, tokens, waits }) => {
  const began = piShellAt(350_000);
  const repo = offer(began);
  if (aside) hp(repo, ['await-user', '--aside', GOAL_INTAKE_WAIT], began);
  hp(repo, ['pause', 'take a break'], began);
  const now = piShellAt(tokens);
  hp(repo, ['continue', 'tasks/t.md'], now);
  const { stdout } = hp(repo, ['context', 'main'], now);
  if (waits) expectParts(stdout, [OFFER, TOLD_TO_WAIT], [GOAL_INTAKE_WAIT]);
  else expectParts(stdout, ['/hewpin-build'], [TOLD_TO_WAIT, GOAL_INTAKE_WAIT]);
});

it.each([
  { tokens: 290_000, sizes: ['290', '330', '410'] },
  { tokens: null, sizes: [] },
])('restores an unanswered offer with the rechecked sizes ($tokens current tokens)', ({ tokens, sizes }) => {
  const env = { ...original, HEWPIN_PI_CONVERSATION: JSON.stringify({ tokens, limit: 410_000, compactions: 1 }) };
  const { stdout } = hp(offer(), ['context', 'main', '--restore'], env);
  expectParts(stdout, [OFFER, TOLD_TO_WAIT]);
  for (const old of beforeCompaction) expect.soft(stdout).not.toMatch(tokenCount(old));
  for (const size of sizes) expect.soft(stdout).toMatch(tokenCount(size));
  if (tokens === null) expect(stdout).toMatch(/unknown|(?:could not|cannot|can't) (?:read|measure)/i);
});

it.each([
  {
    situation: 'the active pi id changed despite an inherited parent id',
    env: { ...piShellAt(null, 480_000, 'pi-fresh'), ...parent },
    waits: false,
  },
  { situation: 'only the inherited parent id remains', env: { ...NO_CONVERSATION, ...parent }, waits: true },
  { situation: 'there is no session id', env: NO_CONVERSATION, waits: true },
])('with unknown size, waits: $waits when $situation', ({ env, waits }) => {
  const { stdout } = hp(offer({ ...original, ...parent }), ['context', 'main'], env);
  if (waits) expectParts(stdout, [OFFER, TOLD_TO_WAIT]);
  else expectParts(stdout, ['/hewpin-build'], [TOLD_TO_WAIT]);
});
