import { describe, expect, it } from 'vitest';
import { blockReason } from './helpers.js';
import {
  ask,
  buildTaskAs,
  claude,
  ID_QUESTION,
  hp,
  PLAIN_QUESTION,
  question,
  SILENT,
  snapshot,
  state,
} from './session-fixtures.js';

/** A task that waits for the answer to a question its own session asked and saved an answer for. */
function answeredWait(): string {
  const repo = buildTaskAs(claude('one'));
  hp(repo, ['await-user', 'deviations in build'], claude('one'));
  expect(ask(repo, 'one', question('Keep the deviation?'))).toEqual(SILENT);
  hp(repo, ['save', 'answer'], claude('one'), 'Keep it.\n');
  expect(state(repo)).toMatchObject({ question: [{ question: 'Keep the deviation?' }], answered: expect.anything() });
  return repo;
}

describe('a question of a session that does not work on the task', () => {
  it('goes through although it names a task id, while the working session is still sent back', () => {
    const repo = buildTaskAs(claude('one'));
    const before = snapshot(repo);

    expect(ask(repo, 'two', ID_QUESTION)).toEqual(SILENT);
    expect(snapshot(repo)).toEqual(before);
    expect(blockReason(ask(repo, 'one', ID_QUESTION))).toContain('task ids');
  });

  it.each([
    ['in plain words', PLAIN_QUESTION],
    ['with a task id', ID_QUESTION],
  ])('%s leaves the open question of the waiting task and its answer', (_how, asked) => {
    const repo = answeredWait();
    const before = snapshot(repo);

    expect(ask(repo, 'two', asked)).toEqual(SILENT);
    expect(snapshot(repo)).toEqual(before);
  });

  it('keeps the send-back count of the working session', () => {
    const repo = buildTaskAs(claude('one'));
    expect(blockReason(ask(repo, 'one', ID_QUESTION))).toContain('task ids');
    const before = snapshot(repo);

    expect(ask(repo, 'two', PLAIN_QUESTION)).toEqual(SILENT);
    expect(snapshot(repo)).toEqual(before);
  });
});
