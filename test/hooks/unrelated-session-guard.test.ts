import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blockReason, git, makeRepo } from './helpers.js';
import { buildTaskAs, claude, edit, LOCKED, hp, SILENT } from './session-fixtures.js';

const REFUSED = 'locked acceptance test';

/** A main checkout and a linked worktree whose task, started by session one, locks a test there. */
function taskInLinkedWorktree() {
  const repo = makeRepo();
  const wt = join(realpathSync.native(mkdtempSync(join(tmpdir(), 'hp-wt-'))), 'wt');
  git(repo, ['worktree', 'add', '-q', '-b', 'feat', wt]);
  buildTaskAs(claude('one'), wt);
  return { repo, wt, file: join(wt, LOCKED) };
}

describe('an edit of a locked test during build', () => {
  it('is allowed without output to another session, and refused to the working one', () => {
    const repo = buildTaskAs(claude('one'));

    expect(edit(repo, 'two')).toEqual(SILENT);
    expect(blockReason(edit(repo, 'one'))).toContain(REFUSED);
  });

  it('from another worktree is allowed to another session, and refused to the working one', () => {
    const { repo, wt, file } = taskInLinkedWorktree();

    expect(edit(repo, 'two', { file })).toEqual(SILENT);
    expect(edit(wt, 'two')).toEqual(SILENT);
    expect(blockReason(edit(repo, 'one', { file }))).toContain(REFUSED);
  });

  it('is allowed to a session that works on the task of another worktree', () => {
    const { repo, file } = taskInLinkedWorktree();
    hp(repo, ['start', 'tasks/own.md'], claude('two'));

    expect(edit(repo, 'two', { file })).toEqual(SILENT);
  });
});
