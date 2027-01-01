import { expect, it } from 'vitest';
import { TOLD_TO_WAIT } from './answered-question-fixtures.js';
import { expectParts } from './context-fixtures.js';
import { freshSession, piShellAt } from './conversation-fixtures.js';
import { copiedTask } from './copied-task.js';
import { largeSession } from './progress-trail-fixtures.js';
import { hp } from './session-fixtures.js';

const OFFER = 'fresh session offer';
const COMPACTS_AT = 400_000;
const original = piShellAt(320_000, COMPACTS_AT);

function pendingBuildHandoff() {
  return copiedTask('pending Build handoff', () => {
    const { repo } = largeSession();
    freshSession(repo, 'build', original);
    hp(repo, ['await-user', OFFER], original);
    return repo;
  });
}

it.each([
  {
    situation: 'the same session without compaction below 80%',
    tokens: 279_999,
    compacted: false,
    newId: false,
    waits: false,
  },
  { situation: 'compaction to one token below 80%', tokens: 279_999, compacted: true, newId: false, waits: false },
  { situation: 'compaction to exactly 80%', tokens: 280_000, compacted: true, newId: false, waits: true },
  { situation: 'compaction to an unknown size', tokens: null, compacted: true, newId: false, waits: true },
  { situation: 'a different session below 80%', tokens: 279_999, compacted: false, newId: true, waits: false },
  { situation: 'a different session at exactly 80%', tokens: 280_000, compacted: false, newId: true, waits: true },
  { situation: 'a different session above 80%', tokens: 300_000, compacted: false, newId: true, waits: true },
  { situation: 'a different session of unknown size', tokens: null, compacted: false, newId: true, waits: false },
])('rechecks the saved Build handoff with $situation (waits: $waits)', ({ tokens, compacted, newId, waits }) => {
  const env = piShellAt(tokens, COMPACTS_AT, newId ? 'pi-fresh' : original.PI_SESSION_ID);
  if (compacted) env.HEWPIN_PI_CONVERSATION = JSON.stringify({ tokens, limit: COMPACTS_AT, compactions: 1 });
  const args = ['context', 'main', ...(compacted ? ['--restore'] : [])];
  const { stdout } = hp(pendingBuildHandoff(), args, env);
  if (waits) {
    expectParts(stdout, [OFFER, TOLD_TO_WAIT]);
    expect(stdout).not.toMatch(/^(?:Continue|Run) \/hewpin-build[.;]/m);
  } else {
    expectParts(stdout, ['/hewpin-build'], [TOLD_TO_WAIT]);
  }
});

it('acts on a saved continue-here answer even when a recheck is still long', () => {
  const repo = pendingBuildHandoff();
  hp(repo, ['save', 'answer'], original, 'Continue here');
  expectParts(hp(repo, ['context', 'main'], original).stdout, ['saved answer', 'Continue here'], [TOLD_TO_WAIT]);
  hp(repo, ['resume'], original);
  expectParts(hp(repo, ['context', 'main'], original).stdout, ['/hewpin-build'], [OFFER, TOLD_TO_WAIT]);
});
