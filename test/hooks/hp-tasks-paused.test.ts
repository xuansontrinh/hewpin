import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addWorktree } from '../checkout-name-helpers.js';
import { makeRepo } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import { taskText } from './hp-write-helpers.js';
import { lockedTask } from './pause-fixtures.js';

const list = (cwd: string) => JSON.parse(hp(cwd, ['tasks']));

/** A paused task in the main checkout and one in a linked worktree, which also has an open and a finished task. */
function pausedInTwoWorktrees() {
  const repo = lockedTask();
  hp(repo, ['pause', 'main reason']);
  const wt = addWorktree(repo, 'wt', 'feat');
  hp(wt, ['start', 'tasks/finished.md'], 'Finished one\n');
  hp(wt, ['set', 'status', 'done']);
  hp(wt, ['done']);
  hp(wt, ['start', 'tasks/w.md'], 'Worktree paused\n');
  hp(wt, ['section', 'Goal', '--set'], 'Worktree goal.\n');
  hp(wt, ['stage', 'test']);
  hp(wt, ['pause', 'worktree reason']);
  hp(wt, ['start', 'tasks/open.md'], 'Worktree open\n');
  return { repo, wt };
}

describe('tasks with paused tasks', () => {
  it('lists the paused tasks of every worktree under paused, with their folder and reason', () => {
    const { repo, wt } = pausedInTwoWorktrees();

    const { paused } = list(wt);

    expect(paused).toHaveLength(2);
    expect(paused).toContainEqual(
      expect.objectContaining({
        worktree: repo,
        branch: 'main',
        task: expect.stringMatching(/^tasks\/(paused\/)?t\.md$/),
        title: 'Title',
        stage: 'build',
        goal: expect.stringContaining('Ship the widget.'),
        current: false,
        reason: 'main reason',
      }),
    );
    expect(paused).toContainEqual(
      expect.objectContaining({
        worktree: wt,
        branch: 'feat',
        task: expect.stringMatching(/^tasks\/(paused\/)?w\.md$/),
        title: 'Worktree paused',
        stage: 'test',
        goal: expect.stringContaining('Worktree goal.'),
        current: true,
        reason: 'worktree reason',
      }),
    );
  });

  it('keeps paused tasks out of inProgress and completed tasks out of every group', () => {
    const { wt } = pausedInTwoWorktrees();

    const { paused, inProgress, ...others } = list(wt);

    expect(inProgress.map((t: { task: string }) => t.task)).toEqual(['tasks/open.md']);
    expect(paused.map((t: { title: string }) => t.title)).not.toContain('Finished one');
    expect(others).toEqual({ proposed: [], olderLayout: [], worktreeGone: [], unreadable: [] });
  });

  it('does not count a paused task whose header names a missing folder as worktree gone', () => {
    const repo = lockedTask();
    hp(repo, ['pause', 'later']);
    const rel = 'tasks/paused/t.md';
    const gone = `${repo}-before-the-move`;
    writeFileSync(join(repo, '.hewpin', rel), taskText(repo, rel).replace(`worktree: ${repo} `, `worktree: ${gone} `));
    expect(taskText(repo, rel)).toContain(gone);

    const listed = list(repo);

    expect(listed.paused).toHaveLength(1);
    expect(listed.worktreeGone).toEqual([]);
    expect(listed.inProgress).toEqual([]);
  });

  it('prints an empty paused group when nothing is paused', () => {
    expect(list(makeRepo()).paused).toEqual([]);
  });
});
