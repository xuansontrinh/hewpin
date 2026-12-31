import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runHp } from './helpers.js';
import { nowLine, progressOf } from './task-file-fixtures.js';
import { flatTask, slicedTask } from './work-items-fixtures.js';

/** Runs a state tool command and returns the Now line it leaves in the task file. */
function nowAfter(session: { repo: string; file: string }) {
  return (args: string[], input?: string) => {
    const r = runHp(session.repo, args, input);
    expect(r.code, r.stderr).toBe(0);
    return nowLine(progressOf(readFileSync(session.file, 'utf8')));
  };
}

const FLAT_ITEMS = ['- W1 ✅ first', '- W2 ⬜ second', '- W3 ⬜ third'];

describe('Now line in a task without slices', () => {
  it('counts the done work items in Build', () => {
    const hp = nowAfter(flatTask(FLAT_ITEMS));
    hp(['stage', 'test']);
    const now = hp(['stage', 'build']);
    expect(now).toContain(' · 1 of 3 work items done');
    expect(now).not.toContain('in this slice');
  });

  it('follows a mark and an added work item', () => {
    const hp = nowAfter(flatTask(FLAT_ITEMS));
    hp(['stage', 'build']);
    expect(hp(['mark', 'W2', 'done'])).toContain(' · 2 of 3 work items done');
    expect(hp(['add', 'work-item'], 'fourth\n')).toContain(' · 2 of 4 work items done');
    expect(hp(['mark', 'W1', 'todo'])).toContain(' · 1 of 4 work items done');
  });

  it('shows the count only in Build', () => {
    const hp = nowAfter(flatTask(FLAT_ITEMS));
    expect(hp(['await-user', 'a question'])).not.toContain('work items');
    expect(hp(['stage', 'test'])).not.toContain('work items');
    expect(hp(['stage', 'build'])).toContain(' · 1 of 3 work items done');
    expect(hp(['stage', 'review'])).not.toContain('work items');
  });

  it('shows no count in Build until the task has a work item', () => {
    const hp = nowAfter(flatTask());
    expect(hp(['stage', 'build'])).not.toContain('work items');
    expect(hp(['add', 'work-item'], 'first\n')).toContain(' · 0 of 1 work items done');
  });
});

describe('Now line in a task with slices', () => {
  const SLICES = [
    ['- S1 ✅ [passed] first — AC1', '- W1 ✅ a', '- W2 ✅ b'],
    ['- S2 🧪 [tested] second — AC1', '- W3 ✅ c', '- W4 ⬜ d', '- W5 ⬜ e'],
  ] as [string, ...string[]][];

  it('counts only the work items of the slice being built', () => {
    const hp = nowAfter(slicedTask(SLICES));
    expect(hp(['stage', 'test'])).not.toContain('work items');
    const now = hp(['stage', 'build']);
    expect(now).toContain(' · 1 of 3 work items done in this slice');
    expect(hp(['mark', 'W4', 'done'])).toContain(' · 2 of 3 work items done in this slice');
    expect(hp(['mark', 'W1', 'todo'])).toContain(' · 2 of 3 work items done in this slice');
  });
});
