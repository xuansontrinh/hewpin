import { describe, expect, it } from 'vitest';
import { git, runHp } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import { settingsOf, taskText } from './hp-write-helpers.js';
import { headOf, resumeTask, write } from './pause-change-fixtures.js';
import { LOCKED, lockedTask } from './pause-fixtures.js';
import { status } from './stop-gate-helpers.js';
import { newTask } from './task-folder-fixtures.js';

it('continues the task when the commit of the pause was pruned, saying the new commits cannot be listed', () => {
  const repo = lockedTask();
  hp(repo, ['pause', 'later']);
  git(repo, ['commit', '-q', '--amend', '--allow-empty', '-m', 'rewritten']);
  git(repo, ['reflog', 'expire', '--expire=now', '--all']);
  git(repo, ['gc', '-q', '--prune=now']);

  const r = runHp(repo, ['continue', 'tasks/t.md']);

  expect(r.code, r.stderr).toBe(0);
  expect(r.stderr).toContain('the new commits cannot be listed');
  expect(JSON.parse(r.stdout).newCommits).toBeUndefined();
  expect(JSON.parse(r.stdout).canLeaveOut).toBeUndefined();
  expect(status(repo).task).toBe('tasks/t.md');
});

/** Commits one new file, leaving the task's uncommitted files in the folder. */
function commitOther(repo: string): void {
  write(repo, 'other.txt', 'x\n');
  git(repo, ['add', 'other.txt']);
  git(repo, ['commit', '-q', '-m', 'other work']);
}

/** `stage` of a task without commits of its own since its base commit. */
function uncommittedTask(stage: string): string {
  const repo = newTask();
  hp(repo, ['stage', stage]);
  return repo;
}

describe('whether the new work can be left out of the review', () => {
  it('can while the task has no commits of its own', () => {
    const repo = uncommittedTask('build');
    hp(repo, ['pause', 'later']);
    commitOther(repo);

    expect(resumeTask(repo).canLeaveOut).toBe(true);
  });

  it('is not printed when nothing changed', () => {
    const repo = uncommittedTask('build');
    hp(repo, ['pause', 'later']);

    expect(resumeTask(repo).canLeaveOut).toBeUndefined();
  });

  it('cannot once the task has committed, also from a branch without that commit', () => {
    const repo = lockedTask();
    const base = status(repo).baseCommit;
    hp(repo, ['pause', 'later']);
    commitOther(repo);
    expect(resumeTask(repo).canLeaveOut).toBeUndefined();

    hp(repo, ['pause', 'later']);
    git(repo, ['switch', '-q', '-c', 'other', base]);
    const printed = resumeTask(repo);

    expect(printed.branchChanged).toBeDefined();
    expect(printed.canLeaveOut).toBeUndefined();
  });
});

describe('leaving the new work out', () => {
  it('moves the base commit to HEAD and keeps the stage, the locks and the question open at the pause', () => {
    const repo = newTask();
    hp(repo, ['stage', 'test']);
    write(repo, LOCKED, 'x');
    hp(repo, ['lock', LOCKED]);
    hp(repo, ['stage', 'build']);
    hp(repo, ['await-user', 'a deviation']);
    const from = status(repo).baseCommit;
    hp(repo, ['pause', 'later', '--keep-changes']);
    commitOther(repo);

    resumeTask(repo);
    hp(repo, ['await-user', '--aside', 'after continue: other work']);
    hp(repo, ['save', 'answer'], 'leave it out\n');
    hp(repo, ['add', 'decision', '--tag', 'asked'], 'leave the other work out\nreason: not this task\n');
    hp(repo, ['resume']);
    const printed = JSON.parse(hp(repo, ['move-base', '--reason', 'not this task']));

    expect(printed).toEqual({
      task: 'tasks/t.md',
      stage: 'build',
      awaitingUser: 'a deviation',
      baseMoved: { from, to: headOf(repo) },
    });
    expect(status(repo).baseCommit).toBe(headOf(repo));
    expect(settingsOf(taskText(repo)).join('\n')).toContain(`base commit: ${headOf(repo)}`);
    expect(JSON.parse(hp(repo, ['check-locks']))).toMatchObject({ ok: true, forcedRestartAfterBuild: false });
  });

  it('keeps a task in Done, whose verdict still matches its unchanged work', () => {
    const repo = uncommittedTask('review');
    write(repo, 'mine.txt', 'work of the task\n');
    hp(repo, ['verdict', 'pass', '--round', '1']);
    hp(repo, ['stage', 'done']);
    commitOther(repo);

    hp(repo, ['move-base', '--reason', 'not this task']);

    const { stage, verdict } = status(repo);
    expect({ stage, fingerprint: verdict.fingerprint }).toEqual({
      stage: 'done',
      fingerprint: JSON.parse(hp(repo, ['fingerprint'])).fingerprint,
    });
    expect(settingsOf(taskText(repo)).join('\n')).toMatch(/stage: done$/m);
  });

  it('refuses without a reason', () => {
    const r = runHp(uncommittedTask('build'), ['move-base']);

    expect(r.code).toBe(1);
    expect(r.stderr).toContain('move-base requires --reason');
  });
});

/** The flow skill's question that interrupts the open one, up to the answer. */
function interrupt(repo: string, reason: string): void {
  hp(repo, ['await-user', '--aside', reason]);
  hp(repo, ['save', 'answer'], 'answer\n');
  hp(repo, ['resume']);
}

describe('the answer to a question open before a pause or continue', () => {
  const afterContinue = (command: string) => (repo: string) => {
    hp(repo, ['pause', 'later']);
    commitOther(repo);
    resumeTask(repo);
    interrupt(repo, 'after continue: other work');
    hp(repo, [command, '--reason', 'the answer']);
  };

  it.each([
    ['the new work is left out', afterContinue('move-base')],
    ['the new work is included', afterContinue('keep-base')],
    [
      'the uncommitted changes are committed to a new working branch before the pause',
      (repo: string) => {
        write(repo, 'mine.txt', 'work of the task\n');
        interrupt(repo, 'uncommitted changes before a pause');
        git(repo, ['config', 'user.name', 'Test']);
        git(repo, ['config', 'user.email', 't@example.com']);
        hp(repo, ['branch', 'work']);
        hp(repo, ['commit', '--prepare']);
        hp(repo, ['commit'], 'Work of the task\n');
        hp(repo, ['pause', 'later']);
        resumeTask(repo);
      },
    ],
  ])('still counts as the choice of the user when %s', (_name, sequence) => {
    const repo = lockedTask();
    hp(repo, ['await-user', 'a deviation']);
    sequence(repo);

    hp(repo, ['resume']);
    hp(repo, ['reopen', 'test', 'the criterion was wrong']);
    hp(repo, ['lock', LOCKED]);

    const locks = JSON.parse(hp(repo, ['check-locks']));
    expect(locks.lockedAfterBuild).toEqual([]);
    expect(locks.relockedAfterReopen.map((r: { path: string }) => r.path)).toEqual([LOCKED]);
  });
});
