import { describe, expect, it } from 'vitest';
import { blockReason } from './helpers.js';
import { buildTaskAs, claude, hp, SILENT, snapshot, state, stop } from './session-fixtures.js';

const NOT_ITS_TASK = /does not work on (the|this|that) task/i;
const OPEN = 'deviations in build';

const sideJob = (repo: string, args: string[]) => {
  const r = hp(repo, args, claude('two'));
  return r.stdout + r.stderr;
};

describe('a side job of a session that does not work on the task', () => {
  it.each(['tidying the instruction files', 'handing a new goal to a new worktree'])(
    'changes nothing in a task in build and says so (%s)',
    (reason) => {
      const repo = buildTaskAs(claude('one'));

      const before = snapshot(repo);
      const waited = sideJob(repo, ['await-user', '--aside', reason]);
      expect(snapshot(repo)).toEqual(before);
      expect(waited).toMatch(NOT_ITS_TASK);
      expect(blockReason(stop(repo, 'one'))).toContain('no passing review');

      const held = snapshot(repo);
      const resumed = sideJob(repo, ['resume']);
      expect(snapshot(repo)).toEqual(held);
      expect(resumed).toMatch(NOT_ITS_TASK);
      expect(stop(repo, 'two')).toEqual(SILENT);

      hp(repo, ['await-user', '--aside', reason], claude('one'));
      expect(stop(repo, 'one')).toEqual(SILENT);
    },
  );

  it('leaves the open question the task waits on', () => {
    const repo = buildTaskAs(claude('one'));
    hp(repo, ['await-user', OPEN], claude('one'));
    const before = snapshot(repo);

    for (const args of [['await-user', '--aside', 'tidying the instruction files'], ['resume'], ['resume']]) {
      const said = sideJob(repo, args);
      expect(snapshot(repo), args.join(' ')).toEqual(before);
      expect(said, args.join(' ')).toMatch(NOT_ITS_TASK);
    }
    expect(state(repo).awaitingUser).toBe(OPEN);
  });
});
