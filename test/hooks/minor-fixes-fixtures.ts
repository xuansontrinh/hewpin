import { expect } from 'vitest';
import { runHp } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import { taskText, write } from './hp-write-helpers.js';
import { largeSession, sessionCopy, trailOf, trailSession } from './progress-trail-fixtures.js';
import { passSlice } from './reopen-slice-fixtures.js';
import { progressOf } from './task-file-fixtures.js';

type Session = ReturnType<typeof trailSession>;

export const ONE_PICKED = '1 to fix\nsrc/widget.ts:3 — an empty name is shown twice; open it with no name\n';

export const NONE_PICKED = 'none to fix\n';

export const minorAnswer = (answer: string) => ['add', 'minor-answer', ...(answer === NONE_PICKED ? ['--none'] : [])];

export const writeMinorAnswer = (repo: string, answer: string) => write(repo, minorAnswer(answer), answer);

/** One review as the Review stage records it: its round line in the Review log, then the verdict. */
export function reviewRound(s: Session, result: 'pass' | 'fail', round: number, scope?: 'whole') {
  s.hp('stage', 'review');
  write(s.repo, ['add', 'round', ...(scope ? ['--scope', scope] : [])], `${result} — reviewed\n`);
  return s.hp('verdict', result, '--round', String(round));
}

export function answerMinor(s: Session, answer: string) {
  s.hp('await-user', 'minor findings');
  s.hp('resume');
  return progressOf(writeMinorAnswer(s.repo, answer));
}

export function nothingToBuild(s: Session, ...role: string[]) {
  const r = runHp(s.repo, ['brief', ...role]);
  expect(r.code, r.stderr).toBe(0);
  return JSON.parse(r.stdout).nothingToBuild;
}

/** Compared with a Build that has the field: a state tool that never prints it would otherwise pass. */
export function expectLeftOut(s: Session, comparedWith: Session) {
  expect(nothingToBuild(comparedWith, 'implementer')).toBe(true);
  expect(nothingToBuild(s, 'implementer')).toBeUndefined();
}

/** A large task with every slice passed, before the whole-branch review. */
export const passedSlices = () =>
  sessionCopy('passed slices', () => {
    const s = largeSession();
    passSlice(s, 1);
    passSlice(s, 2);
    return s;
  });

/** A task brought to its final review: the task review without slices, the whole-branch review on a large task. */
export function finalReview(large: boolean, result: 'pass' | 'fail') {
  const scope = large ? ('whole' as const) : undefined;
  const session = sessionCopy(`final review ${large} ${result}`, () => {
    const s = large ? passedSlices() : trailSession();
    if (!large) s.hp('stage', 'build');
    reviewRound(s, result, 1, scope);
    return s;
  });
  return { ...session, scope };
}

/** A task whose user has just picked a minor finding after its final passing review. */
export function firstPick(large: boolean) {
  const session = sessionCopy(`first pick ${large}`, () => {
    const s = finalReview(large, 'pass');
    answerMinor(s, ONE_PICKED);
    return s;
  });
  return { ...session, scope: large ? ('whole' as const) : undefined };
}

export const addFixItem = (s: Session & { scope?: 'whole' }, text: string): string =>
  JSON.parse(
    hp(s.repo, ['add', 'work-item', '--from', 'Reviewer', ...(s.scope ? ['--slice', s.scope] : [])], `${text}\n`),
  ).id;

/**
 * A task whose user has just picked a minor finding in a second answer, after the fixes of the first answer, if it
 * picked one, passed their review. `before` is the progress list from just before the second answer.
 */
export function secondPick(large: boolean, first = ONE_PICKED) {
  const scope = large ? ('whole' as const) : undefined;
  const session = sessionCopy(`second pick ${large} ${first}`, () => {
    const s = { ...finalReview(large, 'pass'), scope };
    answerMinor(s, first);
    if (first !== NONE_PICKED) {
      const item = addFixItem(s, 'first-fix-item [src/widget.ts]');
      s.hp('stage', 'build');
      write(s.repo, ['mark', item, 'done']);
    }
    // Also after an answer that picked nothing: a further review comes before the user is asked again.
    reviewRound(s, 'pass', 2, scope);
    write(s.repo, ['add', 'minor'], 'src/widget.ts:9 — a long name is cut off; proof\n');
    return s;
  });
  const s = { ...session, scope };
  const before = trailOf(progressOf(taskText(s.repo)));
  answerMinor(s, '1 to fix\nsrc/widget.ts:9 — a long name is cut off; wrap it\n');
  return { ...s, before };
}
