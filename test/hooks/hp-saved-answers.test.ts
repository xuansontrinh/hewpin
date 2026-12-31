import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TOLD_TO_WAIT, opening } from './answered-question-fixtures.js';
import { buildingRepo } from './approved-edit-fixtures.js';
import { MESSAGE, changeFiles, taskRepoOn } from './commit-branch-helpers.js';
import { context, contextTask, expectParts } from './context-fixtures.js';
import { filesHolding, finding, logRound, hp, saveFindings, savingTask } from './hp-save-helpers.js';
import { refusesWith } from './refusal-helpers.js';
import { status } from './set-aside-fixtures.js';

const DISMISSED = 'src/a.ts:3: dismissed — rare enough';
const FIX = 'src/b.ts:7: fix — readers see it';
const FINDINGS_WAIT = 'an undecided finding';

const saveAnswer = (repo: string, answer: string) => hp(repo, ['save', 'answer'], `${answer}\n`);

function expectNoAnswerLeft(repo: string, answer: string) {
  expect(hp(repo, ['saved', 'answers'])).toMatch(/^no saved answer/);
  expect(context(repo, 'main')).not.toContain(answer);
}

/** A slice review with three undecided findings, waiting for the user's answers. */
function askedAboutFindings(): string {
  const { repo } = savingTask();
  hp(repo, ['stage', 'review']);
  saveFindings(
    repo,
    [],
    [finding('src/a.ts:3', 'alpha'), finding('src/b.ts:7', 'bravo'), finding('src/c.ts:9', 'charlie')],
  );
  hp(repo, ['await-user', FINDINGS_WAIT]);
  return repo;
}

describe('answers to some of several review findings', () => {
  it('reach the next session with the saved findings, before and after `resume`', () => {
    const repo = askedAboutFindings();
    saveAnswer(repo, DISMISSED);
    saveAnswer(repo, FIX);
    expect(status(repo).awaitingUser).toBe(FINDINGS_WAIT);
    expectParts(context(repo, 'main'), [DISMISSED, FIX, 'proof-charlie']);
    hp(repo, ['resume']);
    expectParts(context(repo, 'main'), [DISMISSED, FIX, 'proof-charlie']);
  });

  it('are kept together when each finding has a wait of its own', () => {
    const repo = askedAboutFindings();
    saveAnswer(repo, DISMISSED);
    hp(repo, ['resume']);
    hp(repo, ['await-user', FINDINGS_WAIT]);
    saveAnswer(repo, FIX);
    expectParts(hp(repo, ['saved', 'answers']), [DISMISSED, FIX]);
  });

  it('are gone once the round and its verdict are recorded', () => {
    const repo = askedAboutFindings();
    saveAnswer(repo, FIX);
    hp(repo, ['resume']);
    logRound(repo);
    hp(repo, ['verdict', 'fail', '--round', '1']);
    expectNoAnswerLeft(repo, FIX);
  });
});

describe('a saved answer without a place in the task file', () => {
  it.each([
    ['a check that cannot run in Test', 'test', 'blocked check cannot run', 'go on without it'],
    ['a deviation to be fixed', 'build', 'deviations in build', 'fix the renamed export'],
    ['a blocked check in Build', 'build', 'blocked check cannot run', 'go on without it'],
    ['the slice commit', 'review', 'commit the slice', `commit these files\n\n${MESSAGE.trimEnd()}`],
    ['the commit at Done', 'done', 'commit the work', 'no commit'],
  ] as const)('is what the next session acts on for %s', (_name, stage, wait, answer) => {
    const { repo } = contextTask(stage === 'done' ? 'review' : stage);
    if (stage === 'done') hp(repo, ['stage', 'done']);
    hp(repo, ['await-user', wait]);
    saveAnswer(repo, answer);
    expect(context(repo, 'main')).toContain(answer);
    expect(opening(repo)).not.toContain(`Waiting on the user: ${wait} — ${TOLD_TO_WAIT}`);
    expect(opening(repo)).toMatch(/\bsaved\b[^.]*\banswer|\banswer[^.]*\bsaved\b/i);

    hp(repo, ['resume']);
    expect(context(repo, 'main')).toContain(answer);
  });

  it.each(['test', 'build', 'review', 'done'] as const)('survives `stage %s` run again in that stage', (stage) => {
    const { repo } = contextTask(stage === 'done' ? 'review' : stage);
    if (stage === 'done') hp(repo, ['stage', 'done']);
    hp(repo, ['await-user', 'blocked check cannot run']);
    saveAnswer(repo, 'go on without it');
    hp(repo, ['stage', stage]);
    expect(hp(repo, ['saved', 'answers'])).toContain('go on without it');
    expect(context(repo, 'main')).toContain('go on without it');
  });

  it('does not hide a question opened later', () => {
    const repo = askedAboutFindings();
    saveAnswer(repo, FIX);
    hp(repo, ['resume']);
    hp(repo, ['await-user', 'commit the slice']);
    expect(opening(repo)).toContain(`Waiting on the user: commit the slice — ${TOLD_TO_WAIT}`);
  });

  it('is printed word for word', () => {
    const { repo } = savingTask();
    const answer = `commit these files\n\nAdd the "widget"\n\n- \`code\` with $HOME and \\n\n## not a heading`;
    saveAnswer(repo, answer);
    expect(hp(repo, ['saved', 'answers'])).toContain(answer);
  });

  it("leaves the go-back after `resume` counted as the user's choice", () => {
    const repo = buildingRepo();
    hp(repo, ['await-user', 'deviations in build']);
    saveAnswer(repo, 'go back to Test');
    hp(repo, ['resume']);
    hp(repo, ['reopen', 'test', 'the test is wrong']);
    writeFileSync(join(repo, 'a.txt'), 'rewritten\n');
    hp(repo, ['lock', 'a.txt']);
    hp(repo, ['stage', 'build']);
    expect(JSON.parse(hp(repo, ['check-locks'])).lockedAfterBuild).toEqual([]);
  });
});

describe('a saved answer that was acted on', () => {
  const COMMIT = 'commit these files';

  it('stays through `commit --prepare` and is gone after the commit', () => {
    const repo = taskRepoOn('work');
    changeFiles(repo);
    hp(repo, ['await-user', 'commit the work']);
    saveAnswer(repo, COMMIT);
    hp(repo, ['resume']);
    hp(repo, ['commit', '--prepare']);
    expect(hp(repo, ['saved', 'answers'])).toContain(COMMIT);
    hp(repo, ['commit'], MESSAGE);
    expectNoAnswerLeft(repo, COMMIT);
  });

  it('is gone when the task moves to another stage', () => {
    const repo = askedAboutFindings();
    saveAnswer(repo, 'no commit');
    hp(repo, ['resume']);
    hp(repo, ['stage', 'test']);
    expectNoAnswerLeft(repo, 'no commit');
  });

  it('leaves no file behind when the task is done', () => {
    const { repo } = savingTask();
    saveAnswer(repo, FIX);
    expect(filesHolding(repo, FIX)).not.toEqual([]);
    hp(repo, ['done']);
    expect(filesHolding(repo, FIX)).toEqual([]);
  });
});

describe('save answer', () => {
  it('refuses an empty answer', () => {
    refusesWith(savingTask().repo, ['save', 'answer'], /save answer takes its text on stdin/, ' \n');
  });
});
