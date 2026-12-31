import { describe, expect, it } from 'vitest';
import { GOAL, context, contextTask, expectParts } from './context-fixtures.js';
import { MANY_DECISIONS } from './context-parts.js';
import { expectNoTrouble, startPi } from './fake-pi.js';
import { restore } from './restore-helpers.js';

const HOOK_LIMIT = 10_000;

const taskWith = (decisions: number) =>
  contextTask('test', { extraDecisions: MANY_DECISIONS.slice(0, decisions).flat() }).repo;

/** Everything of a task with all of `MANY_DECISIONS`, which is longer than one part of a starting context. */
function expectWhole(text: string): void {
  expectParts(text, [
    ...GOAL,
    'second-slice-behavior',
    ...MANY_DECISIONS.map((lines) => lines.join('\n')),
    '- assumptions: A1',
  ]);
  expect(text).not.toContain('--part');
}

describe('a long starting context after pi shortened the conversation', () => {
  it('comes back whole when it is over the limit other tools have', () => {
    const repo = taskWith(60);
    const whole = context(repo, 'main').trimEnd();
    expect(Buffer.byteLength(whole)).toBeGreaterThan(HOOK_LIMIT);
    expect(restore(repo, 'pi')).toContain(whole);
  });

  it('comes back whole when it is longer than one part', () => {
    expectWhole(restore(taskWith(MANY_DECISIONS.length), 'pi'));
  });

  it('reaches the model whole', async () => {
    const pi = await startPi(taskWith(MANY_DECISIONS.length));
    await pi.compact('while idle');
    expectWhole(pi.modelCalls[pi.callsBeforeCompaction]!);
    expectNoTrouble(pi);
  });
});

it.each(['claude', 'codex'] as const)(
  'with %s it is still cut at the hook limit and names the command for the rest',
  (tool) => {
    const text = restore(taskWith(MANY_DECISIONS.length), tool);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(HOOK_LIMIT);
    expectParts(text, [GOAL[0]!, 'hewpin.mjs" context main']);
  },
);
