import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { context, contextTask } from './context-fixtures.js';
import { finding, hp, logRound, nextRound, roundMark, saveFindings, savingTask } from './hp-save-helpers.js';
import { layoutTask, startedTask } from './task-file-fixtures.js';

/** The stage skills named above the first section: the ones a new session is sent to. */
const nextSkills = (repo: string) => [
  ...new Set(
    context(repo, 'main')
      .split('\n## ')[0]!
      .match(/hewpin-(plan|test|build|review|done)\b/g),
  ),
];

const report = (repo: string) => hp(repo, ['save', 'report'], 'Changes: the widget\n');

const passRound = (repo: string, ...scope: string[]) => {
  hp(repo, ['add', 'round', ...scope], 'pass — 0 blocking, 0 undecided, 0 dropped — x\n');
  hp(repo, ['verdict', 'pass', '--round', '1']);
};

describe('next step of a new session', () => {
  it('is Review once the implementer has reported', () => {
    const { repo } = startedTask(layoutTask());
    hp(repo, ['stage', 'build']);
    expect(nextSkills(repo)).toEqual(['hewpin-build']);
    report(repo);
    expect(nextSkills(repo)).toEqual(['hewpin-review']);
  });

  it('is the fix round after a failed review, with the findings to fix', () => {
    const { repo } = savingTask();
    report(repo);
    hp(repo, ['stage', 'review']);
    saveFindings(repo, [finding('src/a.ts:3', 'earlier')]);
    logRound(repo);
    hp(repo, ['verdict', 'fail', '--round', '1']);
    expect(nextSkills(repo)).toEqual(['hewpin-build']);
    expect(context(repo, 'main')).toContain('expects-earlier');
  });

  it('is a change review with the earlier findings once a fix round has reported', () => {
    const { repo } = savingTask();
    report(repo);
    saveFindings(repo, [finding('src/a.ts:3', 'earlier')]);
    nextRound(repo);
    expect(nextSkills(repo)).toEqual(['hewpin-build']);
    report(repo);
    expect(nextSkills(repo)).toEqual(['hewpin-review']);
    expect(JSON.parse(hp(repo, ['brief', 'reviewer'])).reviewed).toEqual({ round: 1 });
    expect(context(repo, 'reviewer', '--pass', 'change')).toContain('expects-earlier');
    expect(hp(repo, ['saved', 'findings'])).toMatch(roundMark(1));
  });

  it('is Done after a passing review of a task without slices, and Review again once the code changes', () => {
    const { repo } = startedTask(layoutTask());
    hp(repo, ['stage', 'build']);
    hp(repo, ['stage', 'review']);
    passRound(repo);
    expect(nextSkills(repo)).toEqual(['hewpin-done']);
    writeFileSync(join(repo, 'a.txt'), 'changed after the review\n');
    expect(nextSkills(repo)).toEqual(['hewpin-review']);
  });

  it("is the next slice's Test once a reviewed slice is marked passed, then that slice's Build", () => {
    const { repo } = contextTask('review');
    passRound(repo, '--scope', 'S2');
    expect(nextSkills(repo)).toEqual(['hewpin-review']);
    hp(repo, ['mark', 'S2', 'passed']);
    expect(nextSkills(repo)).toEqual(['hewpin-test']);
    hp(repo, ['stage', 'test']);
    hp(repo, ['mark', 'S3', 'tested']);
    expect(nextSkills(repo)).toEqual(['hewpin-build']);
  });

  it("is Build once a slice's tests are written, but Test for a tested slice sent back to Test", () => {
    const { repo } = contextTask('test');
    hp(repo, ['mark', 'S2', 'tested']);
    expect(nextSkills(repo)).toEqual(['hewpin-build']);
    hp(repo, ['stage', 'build']);
    hp(repo, ['reopen', 'test', 'a locked test is wrong', '--slice', 'S2']);
    expect(nextSkills(repo)).toEqual(['hewpin-test']);
  });

  it('is the whole-branch review after the last slice, and Done after that review', () => {
    const { repo } = savingTask();
    hp(repo, ['stage', 'review']);
    passRound(repo, '--scope', 'S2');
    hp(repo, ['mark', 'S2', 'passed']);
    expect(nextSkills(repo)).toEqual(['hewpin-review']);
    passRound(repo, '--scope', 'whole');
    expect(nextSkills(repo)).toEqual(['hewpin-done']);
  });
});
