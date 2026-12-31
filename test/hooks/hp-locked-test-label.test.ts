import { describe, expect, it } from 'vitest';
import { lines } from '../helpers.js';
import { refused, write } from './hp-write-helpers.js';
import { firstPick } from './minor-fixes-fixtures.js';
import { sessionCopy } from './progress-trail-fixtures.js';

const TEXT = 'fix-the-name [test/widget.test.ts]';

describe.each([
  ['a task without slices', false, 'R1'],
  ['a large task', true, 'whole R1'],
])('the locked-test label of a work item on %s', (_name, large, round) => {
  const wholeBranch = large ? ['--slice', 'whole'] : [];
  const origin = `[from Reviewer, after ${round}]`;
  const add = ['add', 'work-item', '--from', 'Reviewer', '--round', round, ...wholeBranch];
  const addLabeled = [...add, '--tag', 'locked-test'];
  const itemLine = (mark: string, text = TEXT) => `  - W1 ${mark} 🔒 [locked-test] ${origin} ${text}`;
  const firstItem = (text: string) => lines(text, /^ *- W1 /);

  const withItem = (args: string[]) =>
    sessionCopy(`item ${large} ${args.join(' ')}`, () => {
      const s = firstPick(large);
      write(s.repo, args, `${TEXT}\n`);
      return s;
    });

  it('stands before the origin label of an item added under the Minor fixes line', () => {
    const all = write(firstPick(large).repo, addLabeled, `${TEXT}\n`).split('\n');
    expect(all).toContain(itemLine('⬜'));
    expect(all[all.indexOf(itemLine('⬜')) - 1]).toMatch(/^- (?:⬜ )?Minor fixes$/);
  });

  it('can be set on a work item that has none', () => {
    const text = write(withItem(add).repo, ['edit', 'W1', '--tag', 'locked-test']);
    expect(firstItem(text)).toEqual([itemLine('⬜')]);
  });

  it('stays when the item is marked done and open again', () => {
    const { repo } = withItem(addLabeled);
    expect(firstItem(write(repo, ['mark', 'W1', 'done']))).toEqual([itemLine('✅')]);
    expect(firstItem(write(repo, ['mark', 'W1', 'todo']))).toEqual([itemLine('⬜')]);
  });

  it('stays when the text is edited', () => {
    const text = write(withItem(addLabeled).repo, ['edit', 'W1'], 'fix-the-title\n');
    expect(firstItem(text)).toEqual([itemLine('⬜', 'fix-the-title')]);
  });

  it('stays outside the struck-through text of a replaced item', () => {
    const text = write(
      withItem(addLabeled).repo,
      ['add', 'work-item', '--from', 'User', '--replaces', 'W1'],
      'drop-the-name\n',
    );
    const [replaced] = firstItem(text);
    expect(replaced).toMatch(/^ {2}- W1 ❌ (?:🔒 )?\[locked-test\] \[from Reviewer, /);
    expect(replaced).toContain(`${origin} ~~${TEXT}~~ (replaced by W2)`);
  });

  it('is the only tag add work-item takes', () => {
    refused(firstPick(large).repo, [...add, '--tag', 'asked'], /locked-test/, `${TEXT}\n`);
  });

  it('is the only tag edit takes for a work item', () => {
    refused(withItem(add).repo, ['edit', 'W1', '--tag', 'asked'], /locked-test/);
  });
});
