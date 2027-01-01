import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { installHook, MESSAGE, useWorkingBranch } from './commit-branch-helpers.js';
import { commitAll } from './fingerprint-submodule-helpers.js';
import { passed, reviewed, runIn } from './finished-work-fixtures.js';
import { git } from './helpers.js';
import { cloneOfNewOrigin } from './origin-helpers.js';
import { inBuild, sessionCopy } from './progress-trail-fixtures.js';
import { briefSlice, fourSliceSession, marksOf } from './reopen-slice-fixtures.js';

const LOCKED_TEST = 'widget.test.ts';
const PULL = 'Use the upstream correction to the widget test';

it('repeats Review of the slice reopened by a pull after a commit hook rewrites it, then advances', () => {
  const task = sessionCopy('first slice passed and second tested before a pull', () => {
    const task = fourSliceSession();
    const { repo } = task;
    writeFileSync(join(repo, LOCKED_TEST), 'original\n');
    commitAll(repo, 'add the widget test');
    useWorkingBranch(repo);
    task.hp('stage', 'test');
    task.hp('lock', LOCKED_TEST);
    const first = briefSlice(repo, 'tester');
    task.hp('mark', first, 'tested');
    task.hp('stage', 'build');
    passed(runIn(repo), first);
    inBuild(task, 2);
    task.hp('stage', 'review');
    return task;
  });
  const { repo } = task;
  const run = runIn(repo);
  const nextSlice = briefSlice(repo, 'reviewer');
  const upstream = cloneOfNewOrigin(repo, 'work');
  writeFileSync(join(upstream, LOCKED_TEST), 'upstream correction\n');
  commitAll(upstream, 'correct the widget test');
  git(upstream, ['push', '-q']);
  git(repo, ['pull', '--ff-only', '-q']);
  task.hp('keep-base', '--pulled', '--reason', PULL);
  expect(JSON.parse(run(['brief', 'reviewer'])).pulledLocks).toEqual([LOCKED_TEST]);

  const reopenedSlice = marksOf(task.file)
    .find((mark) => mark.endsWith(' passed'))!
    .split(' ')[0]!;
  task.hp('reopen', 'test', '--slice', reopenedSlice, PULL);
  task.hp('lock', LOCKED_TEST);
  task.hp('accept-locks', '--reason', PULL, LOCKED_TEST);
  writeFileSync(join(repo, 'widget.js'), 'export const widget="corrected";\n');
  task.hp('stage', 'review');
  expect(briefSlice(repo, 'reviewer')).toBe(reopenedSlice);
  reviewed(run, 'pass', reopenedSlice);
  expect.soft(briefSlice(repo, 'reviewer'), 'scope while the commit outcome is pending').toBe(reopenedSlice);

  installHook(repo, `echo 'export const widget = "corrected";' > widget.js\ngit add widget.js`);
  task.hp('commit', '--prepare');
  const commit = run(['commit'], MESSAGE);
  expect(commit).toMatch(/rewr/i);
  expect(commit).toContain('widget.js');
  expect(git(repo, ['show', 'HEAD:widget.js'])).toBe('export const widget = "corrected";');

  task.hp('stage', 'review');
  expect(briefSlice(repo, 'reviewer'), 'scope of the repeat review after the rewrite').toBe(reopenedSlice);
  passed(run, reopenedSlice);
  task.hp('stage', 'build');
  expect(briefSlice(repo, 'implementer')).toBe(nextSlice);
});
