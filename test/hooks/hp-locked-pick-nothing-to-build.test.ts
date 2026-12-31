import { describe, expect, it } from 'vitest';
import { WIDGET, writeTestFiles } from './lock-icon-fixtures.js';
import { addPickedItem } from './locked-pick-fixtures.js';
import { write } from './hp-write-helpers.js';
import { addFixItem, expectLeftOut, firstPick, nothingToBuild } from './minor-fixes-fixtures.js';
import { sessionCopy, trailSession } from './progress-trail-fixtures.js';

type Session = ReturnType<typeof sessionCopy>;

describe.each([
  ['a task without slices', false],
  ['a large task', true],
])('nothingToBuild in brief with work items for picks inside locked tests on %s', (_name, large) => {
  /** Build after the go-back to Test for the picks, with W1 labeled and done, then what `more` adds. */
  const inBuildAfterTest = (key: string, more: (s: Session & { scope?: 'whole' }) => void) =>
    sessionCopy(`picks ${large} ${key}`, () => {
      const s = firstPick(large);
      addPickedItem(s, 'first-fix');
      more(s);
      s.hp('reopen', 'test', 'the picked findings sit in a locked test');
      s.hp('stage', 'test');
      s.hp('mark', 'W1', 'done');
      s.hp('stage', 'build');
      return s;
    });
  const allDone = () => inBuildAfterTest('all labeled', () => {});

  it('is true once the tester marked every labeled work item done, also when Build starts again', () => {
    const s = allDone();
    expect(nothingToBuild(s, 'implementer')).toBe(true);
    s.hp('stage', 'build');
    expect(nothingToBuild(s, 'implementer')).toBe(true);
  });

  it('is left out while a labeled work item is open', () => {
    const s = inBuildAfterTest('second labeled open', (s) => addPickedItem(s, 'second-fix'));
    expectLeftOut(s, allDone());
    s.hp('mark', 'W2', 'done');
    expect(nothingToBuild(s, 'implementer')).toBe(true);
  });

  it('is left out when a work item of the pick has no label, open or done', () => {
    const s = inBuildAfterTest('second unlabeled', (s) => addFixItem(s, 'Trim the name [src/widget.ts]'));
    expectLeftOut(s, allDone());
    s.hp('mark', 'W2', 'done');
    expectLeftOut(s, allDone());
  });
});

describe('nothingToBuild in brief after a go-back to Test from Build with labeled work items', () => {
  /** A task whose work items, one per entry of `tags`, were all done in the Build that went back. */
  const corrected = (tags: string[][]) =>
    sessionCopy(`corrected ${JSON.stringify(tags)}`, () => {
      const s = trailSession();
      for (const tag of tags) write(s.repo, ['add', 'work-item', '--from', 'User', ...tag], 'Trim it [src/w.ts]\n');
      writeTestFiles(s.repo, WIDGET);
      s.hp('stage', 'test');
      s.hp('lock', WIDGET);
      s.hp('stage', 'build');
      tags.forEach((_, i) => s.hp('mark', `W${i + 1}`, 'done'));
      s.hp('await-user', 'a locked test is wrong');
      s.hp('resume');
      s.hp('reopen', 'test', 'the locked test expects the wrong name');
      s.hp('stage', 'test');
      s.hp('lock', WIDGET);
      s.hp('stage', 'build');
      return s;
    });
  const LABELED = ['--tag', 'locked-test'];

  it('is left out when every work item is labeled, since none shows that code was written', () => {
    expectLeftOut(corrected([LABELED]), corrected([[]]));
  });

  it('is true when a done work item without the label is among them', () => {
    expect(nothingToBuild(corrected([[], LABELED]), 'implementer')).toBe(true);
  });
});
