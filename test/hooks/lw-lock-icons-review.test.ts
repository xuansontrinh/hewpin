import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { WIDGET, testLines, widgetLockedSession } from './lock-icon-fixtures.js';
import { taskText, write } from './lw-write-helpers.js';
import { layoutTask } from './task-file-fixtures.js';

function lockedInBuild() {
  const s = widgetLockedSession();
  s.lw('stage', 'build');
  return s;
}

it('the lock icons are back when a Review follows a go-back to Test without a Build', () => {
  const s = lockedInBuild();
  s.lw('stage', 'review');
  s.lw('reopen', 'test', 'a pull changed a locked test');
  expect(testLines(taskText(s.repo))).toEqual([`- test: ${WIDGET}`]);
  s.lw('stage', 'test');
  s.lw('stage', 'review');
  expect(testLines(taskText(s.repo))).toEqual([`- test: 🔒 ${WIDGET}`]);
});

it('the lock icons stay away after a go-back to Plan until a file is locked again', () => {
  const s = lockedInBuild();
  s.lw('reopen', 'plan', 'the widget needs a second name');
  expect(testLines(taskText(s.repo))).toEqual([`- test: ${WIDGET}`]);
  s.lw('stage', 'test');
  expect(testLines(taskText(s.repo))).toEqual([`- test: ${WIDGET}`]);
  s.lw('lock', WIDGET);
  expect(testLines(taskText(s.repo))).toEqual([`- test: 🔒 ${WIDGET}`]);
});

it('a lock icon typed with a test path is not stored in a task that is not the active one', () => {
  const { repo } = widgetLockedSession();
  const other = 'tasks/other.md';
  writeFileSync(join(repo, '.hewpin', other), layoutTask());
  const typed = `🔒 ${WIDGET}, 🔒 test/other.test.ts`;
  const stored = `- test: ${WIDGET}, test/other.test.ts`;
  const edited = write(repo, ['edit', 'AC1', '--test', typed, '--file', other], undefined, other);
  expect(testLines(edited)).toEqual([stored]);
  const added = write(repo, ['add', 'ac', '--test', typed, '--file', other], 'the gadget ships\n', other);
  expect(testLines(added)).toEqual([stored, stored]);
});
