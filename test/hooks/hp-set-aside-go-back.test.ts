import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REASON, buildingRepo, editBlock } from './approved-edit-fixtures.js';
import { runHp } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import { refusesWith } from './refusal-helpers.js';
import { OPEN_WAIT, OVERRIDE_QUESTION, OVERRIDE_WAIT, interrupt } from './set-aside-fixtures.js';

const APPROVE = ['approve-edit', 'a.txt', '--reason', REASON];

const INTERRUPTIONS: [string, (repo: string) => void][] = [
  [
    'an interruption',
    (repo) => {
      interrupt(repo);
      hp(repo, ['resume']);
    },
  ],
  [
    'an interruption inside another',
    (repo) => {
      interrupt(repo);
      interrupt(repo, OVERRIDE_WAIT, OVERRIDE_QUESTION);
      hp(repo, ['resume']);
      hp(repo, ['resume']);
    },
  ],
];

function waitingInBuild(): string {
  const repo = buildingRepo();
  hp(repo, ['await-user', OPEN_WAIT]);
  return repo;
}

/** Goes back to Test, locks a changed test again and returns how `check-locks` reports it. */
function relockAfterGoBack(repo: string) {
  hp(repo, ['reopen', 'test', REASON]);
  writeFileSync(join(repo, 'a.txt'), 'rewritten\n');
  hp(repo, ['lock', 'a.txt']);
  hp(repo, ['stage', 'build']);
  const { lockedAfterBuild, relockedAfterReopen } = JSON.parse(hp(repo, ['check-locks']));
  return { lockedAfterBuild, relockedAfterReopen };
}

describe.each(INTERRUPTIONS)('the answer to a question that came back after %s', (_name, interruptAndResume) => {
  it('makes a go-back count as chosen by the user', () => {
    const repo = waitingInBuild();
    interruptAndResume(repo);
    hp(repo, ['resume']);
    expect(relockAfterGoBack(repo)).toEqual({
      lockedAfterBuild: [],
      relockedAfterReopen: [{ path: 'a.txt', reason: REASON }],
    });
  });

  it('lets the user approve an edit of a locked test', () => {
    const repo = waitingInBuild();
    interruptAndResume(repo);
    hp(repo, ['resume']);
    const r = runHp(repo, APPROVE);
    expect(r.code, r.stderr).toBe(0);
    expect(editBlock(repo)).toBeNull();
  });
});

describe('an interruption while the question has no answer', () => {
  it('does not make a go-back count as chosen by the user', () => {
    const repo = waitingInBuild();
    interrupt(repo);
    hp(repo, ['resume']);
    expect(relockAfterGoBack(repo)).toEqual({ lockedAfterBuild: ['a.txt'], relockedAfterReopen: [] });
  });

  it('does not approve an edit of a locked test', () => {
    const repo = waitingInBuild();
    interrupt(repo);
    hp(repo, ['resume']);
    refusesWith(repo, APPROVE, /hewpin: approve-edit\b/);
  });
});
