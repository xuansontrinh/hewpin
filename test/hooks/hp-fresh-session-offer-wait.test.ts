import { describe, expect, it } from 'vitest';
import { TOLD_TO_WAIT, opening } from './answered-question-fixtures.js';
import { QUESTION, ask, contextTask, expectParts, questionParts } from './context-fixtures.js';
import { piShellAt } from './conversation-fixtures.js';
import { hp } from './hp-save-helpers.js';
import { hp as hpInSession, piShell } from './session-fixtures.js';
import { OPEN_WAIT, PARK_QUESTION, PARK_WAIT, interrupt } from './set-aside-fixtures.js';

const offerSession = piShellAt(350_000);
const freshContext = (repo: string) => hpInSession(repo, ['context', 'main'], piShell('fresh-pi')).stdout;

/** A task moved on to `stage`, where the user has not answered the offer of a fresh session. */
function offered(stage: string) {
  const { repo } = contextTask('review');
  hpInSession(repo, ['stage', stage], offerSession);
  hpInSession(repo, ['await-user', 'fresh session offer'], offerSession);
  ask(repo, QUESTION);
  return repo;
}

function expectGoesOn(repo: string, stage: string): void {
  const stdout = freshContext(repo);
  expect(stdout).toMatch(new RegExp(`^(?:Continue|Run) /hewpin-${stage}[.;]`, 'm'));
  expectParts(stdout, [], [TOLD_TO_WAIT, ...questionParts(QUESTION)]);
}

describe('a new session while the fresh session offer has no answer', () => {
  it.each(['test', 'build', 'review', 'done'])('goes on with the next stage, %s', (stage) => {
    expectGoesOn(offered(stage), stage);
  });

  it('gets the question that interrupted the offer, and goes on once that one is answered', () => {
    const repo = offered('build');
    interrupt(repo);
    const text = freshContext(repo);
    expect(text).toContain(`Waiting on the user: ${PARK_WAIT} — ${TOLD_TO_WAIT}`);
    expectParts(text, questionParts(PARK_QUESTION), questionParts(QUESTION));
    hp(repo, ['resume']);
    expectGoesOn(repo, 'build');
  });

  it('keeps the offer set aside in the same session until the interruption ends', () => {
    const repo = offered('build');
    interrupt(repo);
    expectParts(hpInSession(repo, ['context', 'main'], offerSession).stdout, ['fresh session offer', PARK_WAIT]);
    hpInSession(repo, ['resume'], offerSession);
    expectParts(
      hpInSession(repo, ['context', 'main'], offerSession).stdout,
      [TOLD_TO_WAIT, 'Ask whether to continue here or in a fresh session'],
      [PARK_WAIT, ...questionParts(QUESTION)],
    );
  });

  it('rechecks the projection when context restore sees a compaction that predates the offer', () => {
    const repo = offered('build');
    const reportAt = (tokens: number) => ({
      ...offerSession,
      HEWPIN_PI_CONVERSATION: JSON.stringify({ tokens, limit: 400_000, compactions: 1 }),
    });
    hpInSession(repo, ['await-user', 'fresh session offer'], reportAt(350_000));
    expectParts(
      hpInSession(repo, ['context', 'main', '--restore'], reportAt(100_000)).stdout,
      ['Continue /hewpin-build', 'no answer is needed'],
      [TOLD_TO_WAIT],
    );
  });

  it('uses the saved answer even in a different session and stops showing it after resume', () => {
    const repo = offered('build');
    hpInSession(repo, ['save', 'answer'], offerSession, 'Continue here');
    expectParts(freshContext(repo), ['saved answer', 'Continue here'], [TOLD_TO_WAIT]);
    hpInSession(repo, ['resume'], offerSession);
    expectParts(hpInSession(repo, ['context', 'main'], offerSession).stdout, ['hewpin-build'], ['Continue here']);
  });

  it('keeps waiting when multiple inherited ids leave the active session unknown', () => {
    const env = { ...piShell('fresh-pi'), CLAUDE_CODE_SESSION_ID: 'also-present' };
    expectParts(
      hpInSession(offered('build'), ['context', 'main'], env).stdout,
      [TOLD_TO_WAIT],
      ['Continue /hewpin-build'],
    );
  });

  it('gets the question asked after the offer', () => {
    const repo = offered('build');
    hp(repo, ['await-user', OPEN_WAIT]);
    ask(repo, PARK_QUESTION);
    expect(opening(repo)).toContain(`Waiting on the user: ${OPEN_WAIT} — ${TOLD_TO_WAIT}`);
    expectParts(freshContext(repo), questionParts(PARK_QUESTION));
  });
});
