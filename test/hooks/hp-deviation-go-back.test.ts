import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lines, readSkill } from '../helpers.js';
import { itemsOf, sectionOf } from '../skill-text.js';
import { context, expectParts, nextStep } from './context-fixtures.js';
import { hp } from './hp-save-helpers.js';
import { write } from './hp-write-helpers.js';
import { addFixItem, reviewRound } from './minor-fixes-fixtures.js';
import { sessionCopy, trailSession } from './progress-trail-fixtures.js';

const REASON = 'the empty name must be refused instead';

const build = readSkill('build');
const step = itemsOf(sectionOf(build, 'Steps')).find((i) => i.includes('"deviations in build"'))!;
const reopen = /hewpin\.mjs" (resume && node "[^"]*hewpin\.mjs" )?reopen <plan\|test>/.exec(step)!;
const before = step.slice(0, reopen.index);
const recordAt = before.lastIndexOf('add decision');

function askedAboutDeviation() {
  return sessionCopy('an open deviation in Build', () => {
    const s = trailSession();
    s.hp('stage', 'test');
    s.hp('lock', 'a.txt');
    s.hp('stage', 'build');
    hp(s.repo, ['save', 'report'], 'Deviations: the empty name is allowed\n');
    s.hp('await-user', 'deviations in build');
    return s;
  });
}

it('routes directly to deviation handling only for an open wait, and reads the current report first otherwise', () => {
  const setup = sectionOf(build, 'Setup');
  const [wait] = lines(setup, 'go straight to step 4 of Steps');
  const condition = wait?.split(' → ')[0];
  expect(condition).toContain('`Waiting on the user: deviations in build`');
  expect(condition).not.toMatch(/\bor\b/);
  const [report] = lines(setup, "implementer's report is saved");
  expect(report).toMatch(/go straight to step 3.*recorded answers for that report's deviations/);
});

it('keeps an accepted deviation as a decision without treating it as unfinished work in the next fix round', () => {
  const s = askedAboutDeviation();
  const decision = 'The empty name is allowed';
  const work = 'Sort the output by name';
  write(s.repo, ['add', 'decision', '--tag', 'asked', '--from', 'Implementer'], `${decision}\n`);
  expect(nextStep(s.repo)).toMatch(/^Waiting on the user: deviations in build/);

  s.hp('resume');
  expect(nextStep(s.repo)).toContain("The implementer's report is saved");
  expect(context(s.repo, 'main')).toContain(decision);

  reviewRound(s, 'fail', 1);
  s.hp('stage', 'build');
  addFixItem(s, `${work} [src/widget.ts]`);
  expect(nextStep(s.repo)).toBe('Continue /hewpin-build; locked tests must not be edited.');
  expectParts(context(s.repo, 'main'), [decision, work], ['Waiting on the user:', "The implementer's report is saved"]);
});

describe('a go-back chosen for a deviation in Build', () => {
  it('is recorded with its target before the skill runs `resume` and `reopen`', () => {
    expect(recordAt, 'a decision recorded before the go-back').toBeGreaterThan(-1);
    expect(before.slice(Math.max(0, recordAt - 300))).toMatch(/\bPlan\b.{0,12}\bTest\b/i);
  });

  it.each(['Plan', 'Test'])("to %s stays an open question until it runs, and counts as the user's choice", (target) => {
    const s = askedAboutDeviation();
    const decision = `The task goes back to ${target}: ${REASON}`;
    if (recordAt > -1) write(s.repo, ['add', 'decision', '--tag', 'asked', '--from', 'Implementer'], `${decision}\n`);
    if (!reopen[1]) s.hp('resume');
    expect(nextStep(s.repo)).toMatch(/^Waiting on the user: deviations in build/);
    expect(context(s.repo, 'main')).toContain(decision);

    s.hp('resume');
    s.hp('reopen', target.toLowerCase(), REASON);
    expect(nextStep(s.repo)).toMatch(new RegExp(`^Continue /hewpin-${target.toLowerCase()}\\b`));

    s.hp('stage', 'test');
    writeFileSync(join(s.repo, 'a.txt'), 'rewritten\n');
    s.hp('lock', 'a.txt');
    s.hp('stage', 'build');
    const locks = JSON.parse(hp(s.repo, ['check-locks']));
    expect(locks.relockedAfterReopen).toEqual([{ path: 'a.txt', reason: REASON }]);
    expect(locks.lockedAfterBuild).toEqual([]);
  });
});
