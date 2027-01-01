import { expect, it } from 'vitest';
import { TOLD_TO_WAIT } from './answered-question-fixtures.js';
import { MESSAGE, changeFiles, pauseAndContinueWithCommit, useWorkingBranch } from './commit-branch-helpers.js';
import { context, expectParts } from './context-fixtures.js';
import { copiedTask } from './copied-task.js';
import { hp } from './hp-save-helpers.js';
import { layoutTask, startedTask } from './task-file-fixtures.js';

it('continues a partly written approved plan after a pause commit without keeping the completed commit answer', () => {
  const criterion = 'Exports load in source order';
  const iface = 'src/imports.ts, loadImports';
  const test = 'test/imports.test.ts';
  const approval = [
    'Confirm and continue in a fresh session',
    'tier: standard; profile: balanced; fix-round cap: 2; checks: npm test',
    `Acceptance criteria: ${criterion}; interface: ${iface}; test: ${test}`,
    'Work item: Keep insertion order [src/imports.ts]',
  ].join('\n');
  const repo = copiedTask('partly written proposal ready for a pause commit', () => {
    const { repo } = startedTask(layoutTask({ settings: { plan: 'draft' } }));
    hp(repo, ['await-user', 'the plan proposal']);
    hp(repo, ['save', 'answer'], approval);
    hp(repo, ['add', 'ac', '--interface', iface, '--test', test], criterion);
    useWorkingBranch(repo);
    changeFiles(repo);
    return repo;
  });
  const commitAnswer = `Commit to the working branch before pausing\n\n${MESSAGE.trimEnd()}`;
  pauseAndContinueWithCommit(repo, commitAnswer, [approval, commitAnswer]);

  const saved = hp(repo, ['saved', 'answers']);
  const restored = context(repo, 'main');
  expect.soft(saved).toContain(approval);
  expect(saved).not.toContain(commitAnswer);
  expect.soft(restored).toContain(approval);
  expect.soft(restored).toMatch(/\/hewpin-plan[^\n]*\bConfirm\b[^\n]*(?:do not|without) ask(?:ing)? again/i);
  expectParts(restored, [], [commitAnswer, TOLD_TO_WAIT]);
});
