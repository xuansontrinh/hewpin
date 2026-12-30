import { describe, expect, it } from 'vitest';
import { pieceText, runIn } from './finished-work-fixtures.js';
import { WIDGET, passedSliceTask, testLines, writeTestFiles } from './lock-icon-fixtures.js';
import { taskText, write } from './hp-write-helpers.js';
import { sessionCopy, trailSession } from './progress-trail-fixtures.js';
import { DEFAULT_BODY } from './task-file-fixtures.js';

const GADGET = 'test/gadget.test.ts';
const EXTRA = 'test/extra.test.ts';

const BODY = DEFAULT_BODY.replace(
  '  - test: test/widget.test.ts\n',
  `$&- AC2 the gadget ships
  - test: ${GADGET}
- AC3 both ship
  - test: ${WIDGET}, ${EXTRA}
`,
);

const PLAIN = [`- test: ${WIDGET}`, `- test: ${GADGET}`, `- test: ${WIDGET}, ${EXTRA}`];
const BOTH_LOCKED = [`- test: 🔒 ${WIDGET}`, `- test: 🔒 ${GADGET}`, `- test: 🔒 ${WIDGET}, ${EXTRA}`];
const WIDGET_LOCKED = [`- test: 🔒 ${WIDGET}`, `- test: ${GADGET}`, `- test: 🔒 ${WIDGET}, ${EXTRA}`];
const GADGET_LOCKED = [`- test: ${WIDGET}`, `- test: 🔒 ${GADGET}`, `- test: ${WIDGET}, ${EXTRA}`];

const inTest = () =>
  sessionCopy('in test', () => {
    const s = trailSession({}, BODY);
    writeTestFiles(s.repo, WIDGET, GADGET, EXTRA);
    s.hp('stage', 'test');
    return s;
  });

/** A task in Build with the widget and gadget tests locked. */
const lockedInBuild = () =>
  sessionCopy('locked in build', () => {
    const s = inTest();
    s.hp('lock', WIDGET, GADGET);
    s.hp('stage', 'build');
    return s;
  });

const shown = (repo: string) => testLines(taskText(repo));

describe('the lock icon on a test line', () => {
  it('stands before the locked path at once, and before no other path', () => {
    expect(testLines(write(inTest().repo, ['lock', WIDGET]))).toEqual(WIDGET_LOCKED);
  });

  it('is shown for each path of a comma-separated list on its own', () => {
    const { repo } = inTest();
    write(repo, ['lock', EXTRA]);
    expect(shown(repo)).toEqual([...PLAIN.slice(0, 2), `- test: ${WIDGET}, 🔒 ${EXTRA}`]);
    write(repo, ['lock', WIDGET]);
    expect(shown(repo)[2]).toBe(`- test: 🔒 ${WIDGET}, 🔒 ${EXTRA}`);
  });

  it('shows at once on a criterion that is given a locked path', () => {
    const { repo } = inTest();
    write(repo, ['lock', GADGET]);
    write(repo, ['edit', 'AC1', '--test', GADGET]);
    expect(shown(repo)[0]).toBe(`- test: 🔒 ${GADGET}`);
  });

  it('goes away when the file is unlocked', () => {
    const { repo } = inTest();
    write(repo, ['lock', WIDGET, GADGET]);
    expect(shown(repo)).toEqual(BOTH_LOCKED);
    write(repo, ['unlock', WIDGET]);
    expect(shown(repo)).toEqual(GADGET_LOCKED);
  });

  it('is not shown on a replaced criterion', () => {
    const { repo } = inTest();
    write(repo, ['lock', WIDGET]);
    write(repo, ['add', 'ac', '--replaces', 'AC1', '--test', WIDGET], 'the widget ships twice\n');
    expect(shown(repo)).toEqual([PLAIN[0], ...WIDGET_LOCKED.slice(1), `- test: 🔒 ${WIDGET}`]);
  });

  it('follows the lock on a criterion that has moved to the task folder', () => {
    const repo = passedSliceTask();
    const run = runIn(repo);
    const moved = () => testLines(pieceText(repo, 'S1.md'));
    run(['lock', 'test/one.test.ts']);
    expect(moved()).toEqual(['- test: 🔒 test/one.test.ts']);
    expect(shown(repo)).toEqual(['- test: test/two.test.ts']);
    run(['unlock', 'test/one.test.ts']);
    expect(moved()).toEqual(['- test: test/one.test.ts']);
  });
});

describe('the lock icon when the protection of a file is lifted', () => {
  it('is gone from every path after a go-back to Test and returns file by file as they are locked again', () => {
    const s = lockedInBuild();
    expect(shown(s.repo)).toEqual(BOTH_LOCKED);
    s.hp('reopen', 'test', 'a locked test is wrong');
    expect(shown(s.repo)).toEqual(PLAIN);
    s.hp('stage', 'test');
    expect(shown(s.repo)).toEqual(PLAIN);
    s.hp('lock', WIDGET);
    expect(shown(s.repo)).toEqual(WIDGET_LOCKED);
  });

  it('is shown on every file that is still locked when Build starts after the go-back', () => {
    const s = lockedInBuild();
    s.hp('reopen', 'test', 'a locked test is wrong');
    expect(shown(s.repo)).toEqual(PLAIN);
    s.hp('stage', 'test');
    s.hp('stage', 'build');
    expect(shown(s.repo)).toEqual(BOTH_LOCKED);
  });

  it.each(['build', 'review'])(
    'is gone from only the file with an approved edit in %s until it is locked again',
    (stage) => {
      const s = lockedInBuild();
      s.hp('stage', stage);
      expect(shown(s.repo)).toEqual(BOTH_LOCKED);
      s.hp('await-user', 'a locked test is wrong');
      s.hp('resume');
      s.hp('approve-edit', WIDGET, '--reason', 'it expects the wrong name');
      expect(shown(s.repo)).toEqual(GADGET_LOCKED);
      write(s.repo, ['add', 'followup'], 'tidy the gadget\n');
      expect(shown(s.repo)).toEqual(GADGET_LOCKED);
      s.hp('lock', WIDGET);
      expect(shown(s.repo)).toEqual(BOTH_LOCKED);
    },
  );

  it('is gone from the main file and the task folder once the task is done', () => {
    const repo = passedSliceTask('test/one.test.ts', 'test/two.test.ts');
    expect(testLines(pieceText(repo, 'S1.md'))).toEqual(['- test: 🔒 test/one.test.ts']);
    expect(shown(repo)).toEqual(['- test: 🔒 test/two.test.ts']);
    runIn(repo)(['done']);
    const completed = (rel: string) => testLines(taskText(repo, `tasks/completed/${rel}`));
    expect(completed('t/S1.md')).toEqual(['- test: test/one.test.ts']);
    expect(completed('t.md')).toEqual(['- test: test/two.test.ts']);
  });
});
