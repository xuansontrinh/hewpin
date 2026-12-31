import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { write } from './hp-write-helpers.js';
import { expectLeftOut, nothingToBuild, passedSlices, reviewRound } from './minor-fixes-fixtures.js';
import { inBuild, largeSession, sessionCopy, trailSession } from './progress-trail-fixtures.js';

type Session = ReturnType<typeof sessionCopy>;

const LOCKED = 'test/widget.test.ts';

function lockTest(s: Session, content: string) {
  mkdirSync(join(s.repo, 'test'), { recursive: true });
  writeFileSync(join(s.repo, LOCKED), content);
  s.hp('lock', LOCKED);
}

const addWorkItem = (s: Session, slice?: string, from = 'User') =>
  write(s.repo, ['add', 'work-item', '--from', from, ...(slice ? ['--slice', slice] : [])], 'Trim it [src/w.ts]\n');

/** A task without slices in Build, its test locked in Test, with the work items it had when Build began all done. */
const built = (items: number) =>
  sessionCopy(`built with ${items} work items`, () => {
    const s = trailSession();
    for (let i = 0; i < items; i++) addWorkItem(s);
    s.hp('stage', 'test');
    lockTest(s, 'expects the wrong name\n');
    s.hp('stage', 'build');
    for (let i = 1; i <= items; i++) s.hp('mark', `W${i}`, 'done');
    return s;
  });

function goBack(s: Session, target: 'test' | 'plan' = 'test') {
  s.hp('await-user', 'a locked test is wrong');
  s.hp('resume');
  s.hp('reopen', target, 'the locked test expects the wrong name');
  s.hp('stage', 'test');
}

function correctAndBuild(s: Session) {
  lockTest(s, 'expects the right name\n');
  s.hp('stage', 'build');
}

/** `s` after a go-back to Test in which the tester corrected the locked test, in Build again. */
function corrected(s: Session) {
  goBack(s);
  correctAndBuild(s);
  return s;
}

const correctedTask = () => sessionCopy('corrected', () => corrected(built(1)));

/** A large task in the Build of slice 1, with a work item in each of `slices`; those of slice 1 are done. */
const largeInBuild = (slices: string[]) =>
  sessionCopy(`large in build ${slices}`, () => {
    const s = largeSession();
    for (const slice of slices) addWorkItem(s, slice);
    s.hp('stage', 'test');
    lockTest(s, 'expects the wrong name\n');
    inBuild(s);
    slices.forEach((slice, i) => slice === 'S1' && s.hp('mark', `W${i + 1}`, 'done'));
    return s;
  });

/** A large task in the whole-branch fix round, with the given work item of the whole branch or of a slice done. */
const wholeBranchInBuild = (slice: 'whole' | 'S2') =>
  sessionCopy(`whole branch in build ${slice}`, () => {
    const s = passedSlices();
    s.hp('stage', 'test');
    lockTest(s, 'expects the wrong name\n');
    reviewRound(s, 'fail', 1, 'whole');
    addWorkItem(s, slice);
    s.hp('stage', 'build');
    s.hp('mark', 'W1', 'done');
    return s;
  });

describe('nothingToBuild in brief after a go-back to Test from Build', () => {
  it('is true once the locked test is corrected, also when Build starts again', () => {
    const s = correctedTask();
    expect(nothingToBuild(s, 'implementer')).toBe(true);
    s.hp('stage', 'build');
    expect(nothingToBuild(s, 'implementer')).toBe(true);
  });

  it('is true once the tester deleted a locked test and unlocked it', () => {
    const s = built(1);
    goBack(s);
    rmSync(join(s.repo, LOCKED));
    s.hp('unlock', LOCKED);
    s.hp('stage', 'build');
    expect(nothingToBuild(s, 'implementer')).toBe(true);
  });

  it('is true also when a criterion was added during the go-back', () => {
    const s = built(1);
    goBack(s);
    write(s.repo, ['add', 'ac'], 'A blank name is refused\n');
    correctAndBuild(s);
    expect(nothingToBuild(s, 'implementer')).toBe(true);
  });

  it('is true in one slice of a large task while a work item of a later slice is open', () => {
    expect(nothingToBuild(corrected(largeInBuild(['S1', 'S2'])), 'implementer')).toBe(true);
  });

  it('is true for whole-branch work with its work items done', () => {
    expect(nothingToBuild(corrected(wholeBranchInBuild('whole')), 'implementer')).toBe(true);
  });
});

describe('nothingToBuild in brief is left out after a go-back to Test', () => {
  it('that started in Review', () => {
    const s = built(1);
    s.hp('stage', 'review');
    expectLeftOut(corrected(s), correctedTask());
  });

  it('that started in Done', () => {
    const s = built(1);
    reviewRound(s, 'pass', 1);
    s.hp('stage', 'done');
    expectLeftOut(corrected(s), correctedTask());
  });

  it('when the go-back was to Plan instead', () => {
    const s = built(1);
    goBack(s, 'plan');
    correctAndBuild(s);
    expectLeftOut(s, correctedTask());
  });

  it('with no test file locked or unlocked since it', () => {
    const s = built(1);
    goBack(s);
    s.hp('stage', 'build');
    expectLeftOut(s, correctedTask());
  });

  it('with no test file locked or unlocked since the latest of two go-backs', () => {
    const s = correctedTask();
    goBack(s);
    s.hp('stage', 'build');
    expectLeftOut(s, correctedTask());
  });

  it('while a work item is open', () => {
    const s = built(1);
    addWorkItem(s);
    expectLeftOut(corrected(s), correctedTask());
  });

  it('once a work item is added for a failed check', () => {
    const s = correctedTask();
    addWorkItem(s, undefined, 'Main thread');
    expectLeftOut(s, correctedTask());
  });

  it('on a task without work items', () => {
    expectLeftOut(corrected(built(0)), correctedTask());
  });

  it('in a slice whose only finished work item is in another slice', () => {
    const s = largeInBuild(['S2']);
    s.hp('mark', 'W1', 'done');
    expectLeftOut(corrected(s), corrected(largeInBuild(['S1', 'S2'])));
  });

  it('in whole-branch work whose only finished work item is in a slice', () => {
    expectLeftOut(corrected(wholeBranchInBuild('S2')), corrected(wholeBranchInBuild('whole')));
  });

  it.each(['pending', 'npm test'])('when the checks line is %s, without a command in backticks', (checks) => {
    const s = correctedTask();
    s.hp('set', 'checks', checks);
    expectLeftOut(s, correctedTask());
  });
});
