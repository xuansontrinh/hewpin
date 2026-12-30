import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { QUESTION, ask } from './context-fixtures.js';
import { commitAll } from './fingerprint-submodule-helpers.js';
import { hp } from './hp-save-helpers.js';
import { LOCKED, lockedTask } from './pause-fixtures.js';
import {
  GOAL_INTAKE_WAIT,
  OPEN_WAIT,
  expectOpenQuestion,
  interrupt,
  status,
  waitingTask,
} from './set-aside-fixtures.js';
import { buildTask } from './stop-gate-helpers.js';

function pauseAndContinue(repo: string): void {
  hp(repo, ['pause', 'later']);
  hp(repo, ['continue', 'tasks/t.md']);
}

describe('a question open at the pause', () => {
  it.each(['test', 'build', 'review', 'done'] as const)('is open again after continuing in %s', (stage) => {
    const repo = waitingTask(stage);

    pauseAndContinue(repo);

    expect(status(repo).awaitingUser).toBe(OPEN_WAIT);
    expectOpenQuestion(repo);
  });

  it('comes back without the goal intake wait that interrupted it', () => {
    const repo = waitingTask('build');
    interrupt(repo, GOAL_INTAKE_WAIT);
    expect(status(repo).awaitingUser).toBe(GOAL_INTAKE_WAIT);

    pauseAndContinue(repo);

    expect(status(repo).awaitingUser).toBe(OPEN_WAIT);
    expect(status(repo).setAside ?? []).toEqual([]);
    expectOpenQuestion(repo);
  });

  it('is absent when only the goal intake was waiting', () => {
    const repo = lockedTask();
    hp(repo, ['await-user', '--aside', GOAL_INTAKE_WAIT]);

    pauseAndContinue(repo);

    expect(status(repo).awaitingUser).toBeUndefined();
    expect(status(repo).setAside ?? []).toEqual([]);
  });

  it('keeps its answer as the choice of the user, so a go-back and a re-lock after it are not flagged', () => {
    const repo = buildTask();
    commitAll(repo, 'work');
    hp(repo, ['await-user', OPEN_WAIT]);
    ask(repo, QUESTION);

    pauseAndContinue(repo);
    hp(repo, ['resume']);
    hp(repo, ['reopen', 'test', 'change the expected value']);
    writeFileSync(join(repo, LOCKED), 'the new expected value');
    hp(repo, ['lock', LOCKED]);

    const locks = JSON.parse(hp(repo, ['check-locks']));
    expect(locks).toMatchObject({ ok: true, lockedAfterBuild: [], forcedRestartAfterBuild: false });
    expect(locks.relockedAfterReopen.map((r: { path: string }) => r.path)).toEqual([LOCKED]);
  });
});
