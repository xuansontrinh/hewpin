import { describe, expect, it } from 'vitest';
import { blockReason } from './helpers.js';
import { buildTaskAs, claude, hp, SILENT, snapshot, state, stop } from './session-fixtures.js';

const GATE = 'no passing review';

describe.each(['build', 'review'])('the end of a turn while a task one session works on is in %s', (stage) => {
  it('lets another session finish without output or change, and still holds the working one', () => {
    const repo = buildTaskAs(claude('one'));
    hp(repo, ['stage', stage], claude('one'));
    const before = snapshot(repo);

    for (let turn = 0; turn < 4; turn++) expect(stop(repo, 'two')).toEqual(SILENT);
    expect(snapshot(repo)).toEqual(before);

    expect(blockReason(stop(repo, 'one'))).toContain(GATE);
    expect(state(repo).stopBlocks).toBe(1);
  });
});

it('lets a session finish that only looked at the task', () => {
  const repo = buildTaskAs(claude('one'));
  for (const command of ['status', 'tasks', 'brief', 'dir', 'config']) hp(repo, [command], claude('two'));
  const before = snapshot(repo);

  expect(stop(repo, 'two')).toEqual(SILENT);
  expect(snapshot(repo)).toEqual(before);
});
