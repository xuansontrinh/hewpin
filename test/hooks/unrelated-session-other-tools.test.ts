import { describe, expect, it } from 'vitest';
import { COMPACTIONS, expectNoTrouble, startPi } from './fake-pi.js';
import { blockReason } from './helpers.js';
import {
  buildTaskAs,
  codex,
  edit,
  GOAL,
  LOCKED,
  hp,
  piShell,
  restore,
  SILENT,
  snapshot,
  state,
  stop,
  stubNoSession,
  TASK,
} from './session-fixtures.js';

const GATE = 'no passing review';
const REFUSED = 'locked acceptance test';

describe('codex', () => {
  const task = () => buildTaskAs(codex('one'));

  it('lets another session finish without output or change, and holds the working one', () => {
    const repo = task();
    const before = snapshot(repo);

    expect(stop(repo, 'two', 'codex')).toEqual(SILENT);
    expect(snapshot(repo)).toEqual(before);
    expect(blockReason(stop(repo, 'one', 'codex'))).toContain(GATE);
  });

  it('lets another session edit a locked test, and refuses the working one', () => {
    const repo = task();

    expect(edit(repo, 'two', { tool: 'codex' })).toEqual(SILENT);
    expect(blockReason(edit(repo, 'one', { tool: 'codex' }))).toContain(REFUSED);
  });

  it('restores the task for the working session only', () => {
    const repo = task();

    expect(restore(repo, 'two', 'codex')).toEqual(SILENT);
    const restored = JSON.parse(restore(repo, 'one', 'codex').stdout).hookSpecificOutput.additionalContext;
    expect(restored).toContain(TASK);
  });
});

describe('pi', () => {
  /** A pi session with the id `sessionId`, on a task that the shell of the session pi-one took to build. */
  async function session(sessionId: string) {
    stubNoSession();
    const repo = buildTaskAs(piShell('pi-one'));
    return { repo, pi: await startPi(repo, { sessionId }) };
  }

  it('lets another session edit a locked test and finish its run', async () => {
    const { repo, pi } = await session('pi-two');
    const before = snapshot(repo);

    expect(await pi.toolCall('edit', LOCKED)).toBeNull();
    await pi.prompt();

    expect(pi.continuedWith).toEqual([]);
    expect(snapshot(repo)).toEqual(before);
    expectNoTrouble(pi);
  });

  it('adds nothing about the task to another session after compaction', async () => {
    const { pi } = await session('pi-two');

    await pi.compact(COMPACTIONS[0]!);

    const after = pi.modelCalls.slice(pi.callsBeforeCompaction).join('\n');
    expect(after).not.toContain(TASK);
    expect(after).not.toContain(GOAL);
  });

  it('keeps every protection in the working session', async () => {
    const { repo, pi } = await session('pi-one');

    expect(await pi.toolCall('edit', LOCKED)).toContain(REFUSED);
    await pi.compact(COMPACTIONS[0]!);

    expect(pi.continuedWith[0]).toContain(GATE);
    expect(state(repo).stopBlocks).toBe(3);
    expect(pi.modelCalls.slice(pi.callsBeforeCompaction).join('\n')).toContain(GOAL);
  });
});

it.each([
  ['codex', codex],
  ['pi', piShell],
])('a side job in another %s session leaves the task as it is', (_tool, shell) => {
  const repo = buildTaskAs(shell('one'));
  const before = snapshot(repo);

  hp(repo, ['await-user', '--aside', 'tidying the instruction files'], shell('two'));
  hp(repo, ['resume'], shell('two'));

  expect(snapshot(repo)).toEqual(before);
});
