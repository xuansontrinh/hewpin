import { describe, expect, it } from 'vitest';
import { holds, WINDOW } from '../pi-conversation-fixtures.js';
import { TOLD_TO_WAIT } from './answered-question-fixtures.js';
import { contextTask, expectParts } from './context-fixtures.js';
import { freshSession, piShellAt } from './conversation-fixtures.js';
import { COMPACTIONS, contentCopy, expectNoTrouble, occurrences, startingContext, startPi } from './fake-pi.js';
import { makeRepo } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import { hp as hpInSession } from './session-fixtures.js';

const ROLES = ['tester', 'implementer', 'reviewer'];

/** A session on a task before Build, whose runs the stop gate leaves alone, and the context of its role. */
async function session(entry: string) {
  const { repo } = contextTask('test');
  const copy = contentCopy();
  const role = entry === 'index' ? 'main' : entry;
  const args = role === 'reviewer' ? [role, '--pass', 'blind'] : [role];
  return { pi: await startPi(repo, { copies: [copy], entry }), own: startingContext(copy, repo, ...args) };
}

describe.each(COMPACTIONS)('after a compaction %s', (situation) => {
  it('the next model call and those after it hold the main starting context once', async () => {
    const { pi, own } = await session('index');
    await pi.compact(situation);
    const calls = pi.modelCalls.map((call) => occurrences(call, own));
    expect(calls.slice(0, pi.callsBeforeCompaction)).not.toContain(1);
    const after = calls.slice(pi.callsBeforeCompaction);
    expect(after.length).toBeGreaterThan(0);
    expect(after).toEqual(after.map(() => 1));
    expectNoTrouble(pi);
  });

  it.each(ROLES)('the %s helper gets its own starting context and no other', async (role) => {
    const { pi, own } = await session(role);
    await pi.compact(situation);
    const others = [
      'hewpin: active task',
      ...ROLES.filter((r) => r !== role).map((r) => `starting context for the ${r}`),
    ];
    expectParts(pi.modelCalls[pi.callsBeforeCompaction]!, [own], others);
    expectNoTrouble(pi);
  });
});

it('a second compaction brings the starting context back again', async () => {
  const { pi, own } = await session('index');
  await pi.compact('while idle');
  await pi.compact('between two turns');
  expect(occurrences(pi.modelCalls[pi.callsBeforeCompaction], own)).toBe(1);
});

it('a compaction at the end of a run does not start the model while the task waits for the user', async () => {
  const { repo } = contextTask('build');
  hp(repo, ['await-user', 'pick a color']);
  const copy = contentCopy();
  const pi = await startPi(repo, { copies: [copy] });
  await pi.compact('at the end of a run');
  expect(pi.modelCalls).toHaveLength(2);
  expect(pi.modelCalls[1]).toContain(startingContext(copy, repo, 'main'));
});

it.each([50_000, null])('rechecks a pending offer when pi restores context at %s tokens', async (tokens) => {
  const { repo } = contextTask('test');
  const sessionId = 'pending-offer';
  const env = piShellAt(200_000, WINDOW - 16_384, sessionId);
  expect(freshSession(repo, 'build', env).ask).toBe(true);
  hpInSession(repo, ['await-user', 'fresh session offer'], env);
  const pi = await startPi(repo, { sessionId });
  pi.model = { provider: 'openai', id: 'gpt-6-luna', contextWindow: WINDOW };
  holds(pi, tokens);
  pi.branch = [{ type: 'compaction' }];
  await pi.compact('while idle');
  const restored = pi.modelCalls[pi.callsBeforeCompaction]!;
  if (tokens === null) expectParts(restored, ['fresh session offer', TOLD_TO_WAIT], ['Continue /hewpin-build']);
  else expectParts(restored, ['Continue /hewpin-build', 'no answer is needed'], [TOLD_TO_WAIT]);
  expectNoTrouble(pi);
});

it('a compaction without a task adds nothing', async () => {
  const pi = await startPi(makeRepo());
  await pi.compact('while idle');
  expect(pi.modelCalls.join('\n')).not.toContain('hewpin');
  expectNoTrouble(pi);
});
