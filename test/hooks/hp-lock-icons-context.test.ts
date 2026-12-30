import { describe, expect, it } from 'vitest';
import { context } from './context-fixtures.js';
import { runIn } from './finished-work-fixtures.js';
import { WIDGET, passedSliceTask, testLines, widgetLockedSession } from './lock-icon-fixtures.js';
import { taskText, write } from './hp-write-helpers.js';

const ICONED = `- test: 🔒 ${WIDGET}`;

describe('the lock icon of a test line', () => {
  it.each(['tester', 'implementer', 'reviewer --pass blind', 'reviewer --pass change', 'main'])(
    'is left out of the starting context for %s',
    (role) => {
      const { repo } = widgetLockedSession();
      expect(testLines(taskText(repo))).toEqual([ICONED]);
      expect(testLines(context(repo, ...role.split(' ')))).toEqual([`- test: ${WIDGET}`]);
    },
  );

  it('is left out of a shown criterion, also one in the task folder', () => {
    const { repo } = widgetLockedSession();
    expect(testLines(taskText(repo))).toEqual([ICONED]);
    expect(testLines(runIn(repo)(['show', 'AC1']))).toEqual([`- test: ${WIDGET}`]);

    const folder = passedSliceTask('test/one.test.ts');
    expect(testLines(runIn(folder)(['show', 'AC1']))).toEqual(['- test: test/one.test.ts']);
  });

  it('typed with a path given to edit is not stored as part of the path', () => {
    const { repo } = widgetLockedSession();
    const other = 'test/other.test.ts';
    const text = write(repo, ['edit', 'AC1', '--test', `🔒 ${WIDGET}, 🔒 ${other}`]);
    expect(testLines(text)).toEqual([`${ICONED}, ${other}`]);
    expect(testLines(write(repo, ['unlock', WIDGET]))).toEqual([`- test: ${WIDGET}, ${other}`]);
  });
});
