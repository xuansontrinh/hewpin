import { describe, expect, it } from 'vitest';
import { copiedTask } from './copied-task.js';
import { FLAT_BODY, type Run, bothTasks, built, pickMinor, pieceText, reviewed } from './finished-work-fixtures.js';
import { hp } from './hp-save-helpers.js';

const [ONE, TWO, THREE] = [1, 2, 3].map((n) => `src/shown.ts:${n} — picked-${n}; proof`) as [string, string, string];

const LONG = { timeout: 60_000 };

let reviewedOnce: ReturnType<typeof bothTasks> | undefined;

function reviewedSource() {
  const tasks = bothTasks(FLAT_BODY);
  built(tasks.run);
  reviewed(tasks.run, 'pass', undefined, ['minor', ONE], ['minor', TWO]);
  return tasks;
}

function reviewedTasks() {
  const copy = (layout: 'folder' | 'oneFile') => copiedTask(layout, () => (reviewedOnce ??= reviewedSource())[layout]);
  return bothTasks(FLAT_BODY, [copy('folder'), copy('oneFile')]);
}

function fixAndReview(run: Run) {
  const { id } = JSON.parse(run(['add', 'work-item'], 'fix-item\n'));
  run(['stage', 'build']);
  run(['mark', id, 'done']);
  reviewed(run, 'pass', undefined, ['minor', THREE]);
}

function fromAnswer({ folder, same }: ReturnType<typeof bothTasks>): string[] {
  same('log from-answer', (repo) => hp(repo, ['log', 'from-answer']));
  return hp(folder, ['log', 'from-answer']).split('\n').slice(0, -1);
}

const answered = (picked: string) => ['- Minor findings answered: 1 to fix', `  - ${picked}`];

describe('log from-answer', () => {
  it('prints nothing while the minor findings have no answer', LONG, () => {
    expect(fromAnswer(reviewedTasks())).toEqual([]);
  });

  it('prints the answer, its picked findings and every review logged after it', LONG, () => {
    const tasks = reviewedTasks();
    pickMinor(tasks.run, ONE);
    expect(fromAnswer(tasks)).toEqual(answered(ONE));

    fixAndReview(tasks.run);
    pieceText(tasks.folder, 'minor-fixes.md');
    expect(fromAnswer(tasks)).toEqual([...answered(ONE), '- R2: pass — reviewed', `  - Minor ${THREE}`]);
  });

  it('starts at the latest of two answers', LONG, () => {
    const tasks = reviewedTasks();
    pickMinor(tasks.run, ONE);
    fixAndReview(tasks.run);
    pickMinor(tasks.run, THREE);
    expect(fromAnswer(tasks)).toEqual(answered(THREE));
  });

  it('prints a later line that is no review round', LONG, () => {
    const tasks = reviewedTasks();
    pickMinor(tasks.run, ONE);
    tasks.run(['add', 'scope-change'], 'include the sibling\n');
    expect(fromAnswer(tasks)).toEqual([...answered(ONE), '- Scope change: include the sibling']);
  });
});
