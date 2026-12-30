import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { WIDGET, writeTestFiles } from './lock-icon-fixtures.js';
import { addPickedItem } from './locked-pick-fixtures.js';
import { hp } from './hp-save-helpers.js';
import { addFixItem, reviewRound, writeMinorAnswer } from './minor-fixes-fixtures.js';
import { largeSession, sessionCopy, trailSession } from './progress-trail-fixtures.js';
import { passSlice } from './reopen-slice-fixtures.js';

const OLD = 'test/old.test.ts';
const NEW = 'test/new.test.ts';
const UNCHANGED = 'test/unchanged.test.ts';
const SOURCE = 'src/widget.ts';
const PICK_IN_TEST = 'test/widget.test.ts:1 — the name is checked too loosely; compare the whole name';
const PICK_IN_SOURCE = 'src/widget.ts:1 — an empty name is shown twice; open it with no name';

const reviewed = (repo: string) => JSON.parse(hp(repo, ['brief', 'reviewer'])).reviewed;

const changedSinceReview = (repo: string) =>
  hp(repo, ['review-diff', '--stat'])
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split('\t')[2])
    .sort();

/** A task whose final review failed in round 1 and passed in round 2, with two locked tests in the reviewed code. */
const passedReview = (large: boolean) => {
  const scope = large ? ('whole' as const) : undefined;
  const session = sessionCopy(`passed review ${large}`, () => {
    const s = large ? largeSession() : trailSession();
    writeTestFiles(s.repo, WIDGET, OLD, UNCHANGED);
    mkdirSync(join(s.repo, 'src'));
    writeFileSync(join(s.repo, SOURCE), 'export const name = 1;\n');
    s.hp('stage', 'test');
    s.hp('lock', WIDGET, OLD);
    if (large) {
      passSlice(s, 1);
      passSlice(s, 2);
    } else s.hp('stage', 'build');
    reviewRound(s, 'fail', 1, scope);
    s.hp('stage', 'build');
    reviewRound(s, 'pass', 2, scope);
    return s;
  });
  return { ...session, scope };
};

type Session = ReturnType<typeof passedReview>;

/** As Review does it: the answer and the work items are recorded while the task still waits, then one go-back. */
function pickAndGoBack(s: Session, item: string, ...picks: string[]) {
  s.hp('await-user', 'minor findings');
  writeMinorAnswer(s.repo, [`${picks.length} to fix`, ...picks, ''].join('\n'));
  const inTest = addPickedItem(s, item);
  const outsideLock = picks.includes(PICK_IN_SOURCE)
    ? addFixItem(s, 'Show an empty name once [src/widget.ts]')
    : undefined;
  s.hp('resume');
  s.hp('reopen', 'test', 'compare the whole name in the widget test');
  return { inTest, outsideLock };
}

/** Test and Build of the picked fixes: one locked test changed, one removed, one added. */
function fixInTest(s: Session, item: string) {
  s.hp('stage', 'test');
  writeFileSync(join(s.repo, WIDGET), 'expects the whole name\n');
  s.hp('unlock', OLD);
  rmSync(join(s.repo, OLD));
  writeTestFiles(s.repo, NEW);
  s.hp('lock', WIDGET, NEW);
  s.hp('mark', item, 'done');
  s.hp('stage', 'build');
}

function fixedPick(large: boolean, ...picks: string[]) {
  const s = passedReview(large);
  const { inTest, outsideLock } = pickAndGoBack(s, 'Compare the whole name', ...picks);
  fixInTest(s, inTest);
  return { ...s, outsideLock };
}

describe.each([
  ['a task without slices', false],
  ['a large task after its whole-branch review', true],
])('the review after picked minor findings go back to Test, on %s', (_name, large) => {
  beforeAll(() => {
    passedReview(large);
  }, 30_000);

  it('looks only at what changed since the passing review when every pick is inside a locked test', () => {
    const s = fixedPick(large, PICK_IN_TEST);
    s.hp('stage', 'review');

    expect(reviewed(s.repo)).toEqual({ round: 2 });
    expect(changedSinceReview(s.repo)).toEqual([NEW, OLD, WIDGET]);
    const diff = hp(s.repo, ['review-diff']);
    expect(diff).toContain('+expects the whole name');
    expect(diff).toContain('deleted file mode');
    expect(diff).toContain('new file mode');
  });

  it('does so too when only some of the picks are inside a locked test', () => {
    const s = fixedPick(large, PICK_IN_TEST, PICK_IN_SOURCE);
    writeFileSync(join(s.repo, SOURCE), 'export const name = 2;\n');
    s.hp('mark', s.outsideLock!, 'done');
    s.hp('stage', 'review');

    expect(reviewed(s.repo)).toEqual({ round: 2 });
    expect(changedSinceReview(s.repo)).toEqual([SOURCE, NEW, OLD, WIDGET]);
  });

  it('starts from the latest passing review on a second pick, after an earlier go-back to Test', () => {
    const s = fixedPick(large, PICK_IN_TEST);
    reviewRound(s, 'pass', 3, s.scope);

    const { inTest } = pickAndGoBack(
      s,
      'Check a long name',
      'test/new.test.ts:1 — a long name is not checked; check it',
    );
    s.hp('stage', 'test');
    writeFileSync(join(s.repo, NEW), 'expects a long name\n');
    s.hp('lock', NEW);
    s.hp('mark', inTest, 'done');
    s.hp('stage', 'build');
    s.hp('stage', 'review');

    expect(reviewed(s.repo)).toEqual({ round: 3 });
    expect(changedSinceReview(s.repo)).toEqual([NEW]);
    expect(hp(s.repo, ['review-diff'])).toContain('+expects a long name');
  });
});
