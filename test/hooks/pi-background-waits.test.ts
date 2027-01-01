import { expect, it, vi } from 'vitest';
import { copiedTask } from './copied-task.js';
import { expectNoTrouble, startPi, type PiSession } from './fake-pi.js';
import { buildTaskAs, hp, piShell } from './session-fixtures.js';
import { status } from './stop-gate-helpers.js';

const SESSION_ID = 'pi-background-wait-session';
const GATE =
  'hewpin: no passing review for the current code. Run /hewpin-review (or finish the fix loop) before stopping.';
const LIMIT = 'hewpin: stop-gate limit reached; review gate NOT satisfied.';

type ResumeRequest = { sessionId: string; respond: (answer: unknown) => void };
type Responder = (request: ResumeRequest) => void;

async function startWorkingSession(stage: 'build' | 'review', responder?: Responder) {
  const env = piShell(SESSION_ID);
  const repo = copiedTask(`pi working session in ${stage}`, () => {
    const repo = buildTaskAs(env);
    if (stage === 'review') hp(repo, ['stage', stage], env);
    return repo;
  });
  const pi = await startPi(repo, {
    sessionId: SESSION_ID,
    others: responder ? [(api) => api.events.on('background:will-resume', responder)] : [],
  });
  return { repo, pi };
}

async function expectUnfinishedStop(repo: string, pi: PiSession) {
  await pi.prompt();
  expect(pi.continuedWith).toEqual([GATE, GATE, GATE]);
  expect(pi.warnings).toEqual([LIMIT]);
  expect(status(repo).stopBlocks).toBe(3);
  expect(pi.errors).toEqual([]);
}

it.each([
  ['build', 'the implementer is running'],
  ['review', 'the reviewer is running'],
  ['review', 'the reviewer result is ready but awaiting delivery'],
  ['build', 'a managed command was started in the background'],
  ['build', 'a managed command was moved to the background automatically'],
] as const)('allows only the confirmed wait in %s when %s', async (stage, _work) => {
  let firstRespond: ResumeRequest['respond'] | undefined;
  const extension = vi.fn(({ sessionId, respond }: ResumeRequest) => {
    if (sessionId !== SESSION_ID) return;
    firstRespond ??= respond;
    firstRespond({ willResume: true });
  });
  const { repo, pi } = await startWorkingSession(stage, extension);
  const { verdict } = status(repo);

  await pi.prompt();

  const after = status(repo);
  expect({ warnings: pi.warnings, continuedWith: pi.continuedWith, stopBlocks: after.stopBlocks }).toEqual({
    warnings: [],
    continuedWith: [],
    stopBlocks: 0,
  });
  expectNoTrouble(pi);
  expect(pi.modelCalls).toHaveLength(1);
  expect(extension.mock.calls).toEqual([[{ sessionId: SESSION_ID, respond: expect.any(Function) }]]);
  expect(after.verdict).toEqual(verdict);

  await expectUnfinishedStop(repo, pi);
});

it('takes all three stop attempts and warns at the limit when no extension confirms a wait', async () => {
  const { repo, pi } = await startWorkingSession('review');
  await expectUnfinishedStop(repo, pi);
});

const unconfirmed: [string, Responder][] = [
  ['missing', () => {}],
  ['negative', ({ respond }) => respond({ willResume: false })],
  ['malformed with a truthy field', ({ respond }) => respond({ willResume: 'true' })],
  ['malformed with no field', ({ respond }) => respond(true)],
  ['null', ({ respond }) => respond(null)],
  ['late', ({ respond }) => queueMicrotask(() => respond({ willResume: true }))],
];

it.each(unconfirmed)('keeps the stop gate in place when the extension’s answer is %s', async (_answer, responder) => {
  const { repo, pi } = await startWorkingSession('build', responder);
  await expectUnfinishedStop(repo, pi);
});
