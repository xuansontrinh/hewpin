import { describe, expect, it } from 'vitest';
import { blockReason } from './helpers.js';
import { buildTaskAs, claude, edit, hp, precompact, stop, TASK } from './session-fixtures.js';

const GATE = 'no passing review';
const REFUSED = 'locked acceptance test';

/** Each session in turn is refused a locked test and the end of its turn; `counted` resets the stop-block cap. */
function expectHeld(repo: string, sessions: string[], counted: string) {
  for (const session of sessions) {
    hp(repo, ['stage', 'build'], claude(counted));
    expect(blockReason(stop(repo, session)), session).toContain(GATE);
    expect(blockReason(edit(repo, session)), session).toContain(REFUSED);
  }
}

describe('the sessions that worked on a task', () => {
  it('include a fresh one as soon as it loads the task', () => {
    const repo = buildTaskAs(claude('one'));
    hp(repo, ['context', 'main'], claude('two'));

    expect(blockReason(stop(repo, 'two'))).toContain(GATE);
    expect(blockReason(edit(repo, 'two'))).toContain(REFUSED);
    expect(precompact(repo, 'two').stdout).toContain(TASK);
  });

  it('all stay held when another one moves the task on', () => {
    const repo = buildTaskAs(claude('one'));
    hp(repo, ['context', 'main'], claude('two'));
    hp(repo, ['stage', 'build'], claude('three'));

    expectHeld(repo, ['one', 'two', 'three'], 'three');
  });

  it('all stay held after a forced restart', () => {
    const repo = buildTaskAs(claude('one'));
    hp(repo, ['context', 'main'], claude('two'));
    hp(repo, ['start', TASK, '--force'], claude('three'));

    expectHeld(repo, ['one', 'two', 'three'], 'three');
  });
});
