import { describe, expect, it } from 'vitest';
import { commitAll } from './fingerprint-submodule-helpers.js';
import { git } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import { settingsOf, taskText } from './hp-write-helpers.js';
import { cloneOfNewOrigin } from './origin-helpers.js';
import { headOf, resumeTask, write } from './pause-change-fixtures.js';
import { lockedTask } from './pause-fixtures.js';
import { status } from './stop-gate-helpers.js';
import { newTask } from './task-folder-fixtures.js';

const pause = (repo: string) => hp(repo, ['pause', 'later']);
const headerBase = (repo: string) => /base commit: (\S+)$/m.exec(settingsOf(taskText(repo)).join('\n'))?.[1];

function commit(repo: string, subject: string): void {
  write(repo, `${subject}.txt`, 'x\n');
  commitAll(repo, subject);
}

/** `printed` lists exactly the commits with `subjects`, each as its short id and subject. */
function expectCommits(repo: string, printed: string[] | undefined, subjects: string[]): void {
  expect(printed).toHaveLength(subjects.length);
  for (const subject of subjects) {
    const line = printed!.find((l) => l.endsWith(` ${subject}`));
    expect(line, subject).toMatch(new RegExp(`^[0-9a-f]{7,12} ${subject}$`));
    expect(git(repo, ['log', '-1', '--format=%s', line!.split(' ')[0]!])).toBe(subject);
  }
}

const NONE = { branchChanged: undefined, newCommits: undefined, baseMoved: undefined };

const reportOf = ({ branchChanged, newCommits, baseMoved }: Record<string, unknown>) => ({
  branchChanged,
  newCommits,
  baseMoved,
});

const inStage = (stage: string, repo = lockedTask()) => {
  hp(repo, ['stage', stage]);
  return repo;
};

describe('continue after new commits', () => {
  it('moves the base commit of a task in Plan that no Build has followed to HEAD', () => {
    const repo = newTask();
    const from = status(repo).baseCommit;
    pause(repo);
    commit(repo, 'other work');

    const printed = resumeTask(repo);

    expect(printed.baseMoved).toEqual({ from, to: headOf(repo) });
    expectCommits(repo, printed.newCommits, ['other work']);
    expect(printed.branchChanged).toBeUndefined();
    expect(status(repo).baseCommit).toBe(headOf(repo));
    expect(headerBase(repo)).toBe(headOf(repo));
  });

  it.each([
    ['in Test', () => inStage('test', newTask())],
    ['in Build', () => lockedTask()],
    ['in Review', () => inStage('review')],
    [
      'back in Plan after Build began',
      () => {
        const repo = lockedTask();
        hp(repo, ['reopen', 'plan', 'more scope']);
        return repo;
      },
    ],
  ])('leaves the base commit of a task %s as it was', (_name, task) => {
    const repo = task();
    const base = status(repo).baseCommit;
    pause(repo);
    commit(repo, 'other work');

    const printed = resumeTask(repo);

    expectCommits(repo, printed.newCommits, ['other work']);
    expect(printed.baseMoved).toBeUndefined();
    expect(status(repo).baseCommit).toBe(base);
    expect(headerBase(repo)).toBe(base);
  });

  it('lists the commits HEAD did not have at the pause, pulled and local ones', () => {
    const repo = lockedTask();
    const other = cloneOfNewOrigin(repo);
    pause(repo);
    commit(other, 'pulled work');
    git(other, ['push', '-q']);
    git(repo, ['pull', '-q', '--ff-only']);
    commit(repo, 'local work');

    expectCommits(repo, resumeTask(repo).newCommits, ['pulled work', 'local work']);
  });

  it('lists them for a task that a forced start paused', () => {
    const repo = lockedTask();
    hp(repo, ['start', '--force'], 'Next thing\n');
    hp(repo, ['done']);
    commit(repo, 'other work');

    expectCommits(repo, resumeTask(repo).newCommits, ['other work']);
  });
});

describe('continue on another branch', () => {
  it('names the branch of the pause and the one checked out, and nothing when nothing changed', () => {
    const repo = lockedTask();
    git(repo, ['switch', '-q', '-c', 'work']);
    pause(repo);

    expect(reportOf(resumeTask(repo))).toEqual(NONE);

    pause(repo);
    git(repo, ['switch', '-q', '-c', 'other']);
    commit(repo, 'other work');
    const moved = resumeTask(repo);
    expect(moved.branchChanged).toEqual({ from: 'work', to: 'other' });
    expectCommits(repo, moved.newCommits, ['other work']);

    pause(repo);
    git(repo, ['switch', '-q', 'work']);
    expect(reportOf(resumeTask(repo))).toEqual({ ...NONE, branchChanged: { from: 'other', to: 'work' } });
  });

  it('moves no base commit of a task in Plan when the newest commit is the same', () => {
    const repo = newTask();
    pause(repo);
    git(repo, ['switch', '-q', '-c', 'other']);

    expect(reportOf(resumeTask(repo))).toEqual({ ...NONE, branchChanged: { from: 'main', to: 'other' } });
  });
});
