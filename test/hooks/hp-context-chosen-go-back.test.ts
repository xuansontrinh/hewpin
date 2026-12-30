import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nextStep } from './context-fixtures.js';
import { write } from './hp-write-helpers.js';
import { finalReview, reviewRound } from './minor-fixes-fixtures.js';
import { failedReview, inBuild, largeSession } from './progress-trail-fixtures.js';

type Session = ReturnType<typeof finalReview>;

const TASK_SIZES = [
  ['a task without slices', false],
  ['a large task', true],
] as const;

function chooseGoBack(s: Pick<Session, 'repo' | 'hp'>, question: string, scopeChange: string) {
  s.hp('await-user', question);
  s.hp('resume');
  write(s.repo, ['add', 'scope-change'], `${scopeChange}\n`);
}

const includeSiblings = (s: Session) => chooseGoBack(s, 'siblings of the fixed bug', 'siblings included');

const backAfterFail = (s: Pick<Session, 'repo' | 'hp'>) =>
  chooseGoBack(s, 'go back to Plan or patch', 'blocking findings show the approach is wrong');

function expectGoBackNext(repo: string) {
  const next = nextStep(repo);
  expect(next).toMatch(/\/hewpin-review\b/);
  expect(next).toMatch(/go(-| )back to Plan|reopen plan/i);
  expect(next).toMatch(/\b(no|not|without|never|before)\b[^.]{0,40}\breview\b/i);
  expect(next).not.toMatch(/hewpin-(done|build)/);
}

/** Versions before the origin labels logged a go-back that ran as the bare scope-change line. */
function asOlderVersionLogged(file: string) {
  const text = readFileSync(file, 'utf8');
  const older = text.replace(/^(- Scope change: .*?) — back to .*$/m, '$1');
  expect(older).not.toBe(text);
  writeFileSync(file, older);
}

function goBackForSiblings(s: Session) {
  includeSiblings(s);
  s.hp('reopen', 'plan', 'include siblings in the fix');
}

function buildAgain(s: Session) {
  s.hp('stage', 'test');
  s.hp('stage', 'build');
}

describe.each(TASK_SIZES)('next step of a chosen go-back to Plan on %s', (_name, large) => {
  it('is that go-back when the user included the siblings after a passed review', () => {
    const s = finalReview(large, 'pass');
    includeSiblings(s);
    expectGoBackNext(s.repo);
  });

  it('is that go-back when the user chose it after a failed review', () => {
    const s = finalReview(large, 'fail');
    backAfterFail(s);
    expectGoBackNext(s.repo);
  });

  it('is no longer named once the go-back has run', () => {
    const s = finalReview(large, 'pass');
    goBackForSiblings(s);
    expect(nextStep(s.repo)).toMatch(/^Continue \/hewpin-plan\b/);

    buildAgain(s);
    reviewRound(s, 'fail', 2, s.scope);
    expect(nextStep(s.repo)).toMatch(/^Continue \/hewpin-build\b/);

    s.hp('stage', 'build');
    reviewRound(s, 'pass', 3, s.scope);
    expect(nextStep(s.repo)).toBe('Run /hewpin-done.');
  });
});

describe.each(TASK_SIZES)('next step around a go-back at Done or an older Review log on %s', (_name, large) => {
  const atDone = () => {
    const s = finalReview(large, 'pass');
    s.hp('stage', 'done');
    return s;
  };

  it('is the go-back the user chose at Done, before anything else in Done', () => {
    const s = atDone();
    chooseGoBack(s, 'go back from done', 'the empty name must be refused instead');
    const next = nextStep(s.repo);
    expect(next).toMatch(/\/hewpin-done\b/);
    expect(next).toMatch(/go(-| )back[^.]*\bchose|\bchose[^.]*go(-| )back/i);
    expect(next).toMatch(/\bplan\b.{0,20}\btest\b/i);
    expect(next).toMatch(/\b(before|first)\b/i);
  });

  it('is Review alone when an older version logged a go-back that already ran', () => {
    const s = finalReview(large, 'pass');
    goBackForSiblings(s);
    buildAgain(s);
    asOlderVersionLogged(s.file);
    s.hp('stage', 'review');
    expect(nextStep(s.repo)).toBe('Continue /hewpin-review.');
  });

  it('is Done when the user chose no go-back', () => {
    expect(nextStep(atDone().repo)).toBe('Run /hewpin-done.');
  });

  it.each([
    ['this version', () => {}],
    ['an older version', asOlderVersionLogged],
  ])('is Done after a go-back that %s logged has run and a later review passed', (_version, relog) => {
    const s = finalReview(large, 'pass');
    goBackForSiblings(s);
    buildAgain(s);
    relog(s.file);
    reviewRound(s, 'pass', 2, s.scope);
    s.hp('stage', 'done');
    expect(nextStep(s.repo)).toBe('Run /hewpin-done.');
  });
});

describe('next step of a chosen go-back to Plan on a large task', () => {
  it('is that go-back after a failed slice review too', () => {
    const s = largeSession();
    inBuild(s);
    failedReview(s, 1);
    backAfterFail(s);
    expectGoBackNext(s.repo);
  });
});
