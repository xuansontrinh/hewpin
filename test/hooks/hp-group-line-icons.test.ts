import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lines } from '../helpers.js';
import { TASK, taskText } from './hp-write-helpers.js';
import {
  ONE_PICKED,
  addFixItem,
  answerMinor,
  expectLeftOut,
  firstPick,
  passedSlices,
  reviewRound,
} from './minor-fixes-fixtures.js';
import { sessionCopy } from './progress-trail-fixtures.js';
import { folderOf } from './task-folder-fixtures.js';
import { pieceText } from './finished-work-fixtures.js';

const groupLine = (name: string) => new RegExp(`^- (?:\\S+ )?${name}$`);
const groupLines = (text: string, name: string) => lines(text, groupLine(name));

/** The indented lines under the one group line. */
function under(text: string, name: string): string {
  expect(groupLines(text, name)).toHaveLength(1);
  const all = text.split('\n');
  const start = all.findIndex((l) => groupLine(name).test(l)) + 1;
  const end = all.findIndex((l, i) => i >= start && !l.startsWith('  '));
  return all.slice(start, end === -1 ? undefined : end).join('\n');
}

/** Takes the icons off the group lines of the task and its folder: the files as an older version wrote them. */
function asOlder(repo: string, file = TASK): void {
  const folder = folderOf(TASK);
  const inFolder = existsSync(join(repo, '.hewpin', folder))
    ? readdirSync(join(repo, '.hewpin', folder)).map((name) => `${folder}/${name}`)
    : [];
  for (const rel of [TASK, ...inFolder]) {
    const path = join(repo, '.hewpin', rel);
    writeFileSync(path, readFileSync(path, 'utf8').replace(/^- (?:⬜|✅) (Minor fixes|Whole branch)$/gm, '- $1'));
  }
  expect(taskText(repo, file)).toMatch(/^- (Minor fixes|Whole branch)$/m);
}

const SIZES = [
  ['a task without slices', false],
  ['a large task', true],
] as const;

const minorFixes = (large: boolean) => {
  const session = sessionCopy(`minor fixes ${large}`, () => {
    const s = firstPick(large);
    addFixItem(s, 'first-fix-item');
    return s;
  });
  return { ...session, scope: large ? ('whole' as const) : undefined };
};

const wholeBranch = () => {
  const session = sessionCopy('whole branch fixes', () => {
    const s = passedSlices();
    reviewRound(s, 'fail', 1, 'whole');
    addFixItem({ ...s, scope: 'whole' }, 'first-fix-item');
    return s;
  });
  return { ...session, scope: 'whole' as const };
};

const GROUPS = [
  ['Minor fixes', 'a task without slices', () => minorFixes(false)],
  ['Minor fixes', 'a large task', () => minorFixes(true)],
  ['Whole branch', 'a large task', wholeBranch],
] as const;

describe.each(GROUPS)('the "%s" line of %s', (name, _size, started) => {
  it('has the open icon once its first work item is added', () => {
    expect(groupLines(taskText(started().repo), name)).toEqual([`- ⬜ ${name}`]);
  });

  it('takes a new work item under it when an older version wrote it without an icon', () => {
    const s = started();
    asOlder(s.repo);
    addFixItem(s, 'second-fix-item');
    expect(under(taskText(s.repo), name)).toMatch(/first-fix-item[\s\S]*second-fix-item/);
  });

  it('gets its icon at the next write when an older version wrote it without one', () => {
    const s = started();
    asOlder(s.repo);
    s.hp('stage', 'build');
    expect(groupLines(taskText(s.repo), name)).toEqual([`- ⬜ ${name}`]);
  });
});

describe.each(SIZES)('the minor fixes of %s', (_size, large) => {
  it('keep the open icon after a failed review and show the result with its link after the pass', () => {
    const s = minorFixes(large);
    s.hp('stage', 'build');
    reviewRound(s, 'fail', 2, s.scope);
    expect(groupLines(taskText(s.repo), 'Minor fixes')).toEqual(['- ⬜ Minor fixes']);
    s.hp('stage', 'build');
    reviewRound(s, 'pass', 3, s.scope);
    expect(groupLines(taskText(s.repo), 'Minor fixes')).toEqual([]);
    expect(lines(taskText(s.repo), /^- ✅ Minor fixes — .*\[minor-fixes\.md\]\(/)).toHaveLength(1);
  });

  it('count a work item under a line without an icon as work for Build', () => {
    const goBack = (s: ReturnType<typeof firstPick>) => {
      s.hp('reopen', 'test', 'the picked finding sits in a locked test');
      s.hp('stage', 'test');
      s.hp('stage', 'build');
      return s;
    };
    const s = minorFixes(large);
    asOlder(s.repo);
    expectLeftOut(goBack(s), goBack(firstPick(large)));
  });

  it('keep every work item of two picks under one line when the first ones left under a line without an icon', () => {
    const s = minorFixes(large);
    s.hp('stage', 'build');
    s.hp('mark', 'W1', 'done');
    reviewRound(s, 'pass', 2, s.scope);
    asOlder(s.repo, `${folderOf(TASK)}/minor-fixes.md`);

    answerMinor(s, ONE_PICKED);
    addFixItem(s, 'second-fix-item');
    expect(under(taskText(s.repo), 'Minor fixes')).toContain('second-fix-item');

    s.hp('stage', 'build');
    s.hp('mark', 'W2', 'done');
    reviewRound(s, 'pass', 3, s.scope);
    expect(under(pieceText(s.repo, 'minor-fixes.md'), 'Minor fixes')).toMatch(/first-fix-item/);
    expect(under(pieceText(s.repo, 'minor-fixes.md'), 'Minor fixes')).toMatch(/second-fix-item/);
    expect(lines(taskText(s.repo), /^- ✅ Minor fixes — /)).toHaveLength(1);
  });
});

it('finished whole-branch work under a line without an icon comes back on a go-back and takes new work items', () => {
  const s = wholeBranch();
  s.hp('stage', 'build');
  asOlder(s.repo);
  reviewRound(s, 'pass', 2, 'whole');
  asOlder(s.repo, `${folderOf(TASK)}/whole-branch.md`);

  s.hp('await-user', 'a locked test is wrong');
  s.hp('resume');
  s.hp('reopen', 'test', 'a locked test is wrong');
  expect(under(taskText(s.repo), 'Whole branch')).toContain('first-fix-item');
  addFixItem(s, 'second-fix-item');
  expect(under(taskText(s.repo), 'Whole branch')).toMatch(/first-fix-item[\s\S]*second-fix-item/);

  s.hp('stage', 'build');
  reviewRound(s, 'pass', 3, 'whole');
  expect(groupLines(taskText(s.repo), 'Whole branch')).toEqual([]);
  const moved = under(pieceText(s.repo, 'whole-branch.md'), 'Whole branch');
  expect(moved).toMatch(/first-fix-item[\s\S]*second-fix-item/);
});
