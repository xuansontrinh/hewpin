import { expect, it } from 'vitest';
import { TOLD_TO_WAIT } from './answered-question-fixtures.js';
import { MESSAGE, changeFiles, pauseAndContinueWithCommit, useWorkingBranch } from './commit-branch-helpers.js';
import { expectParts } from './context-fixtures.js';
import { freshSession, piShellAt } from './conversation-fixtures.js';
import { copiedTask } from './copied-task.js';
import { hp } from './session-fixtures.js';
import { layoutTask, startedTask } from './task-file-fixtures.js';

const OFFER = 'fresh session offer';
const env = piShellAt(350_000);
const commitApproval = 'Commit the changes before pausing';

it.each(['Continue here', 'Fresh session'])(
  'restores the saved "%s" choice, not the finished pause commit answer',
  (choice) => {
    const repo = copiedTask('Review handoff before a pause commit', () => {
      const { repo } = startedTask(layoutTask());
      useWorkingBranch(repo);
      changeFiles(repo);
      expect(freshSession(repo, 'review', env)).toMatchObject({ ask: true });
      hp(repo, ['await-user', OFFER], env);
      return repo;
    });
    hp(repo, ['save', 'answer'], env, choice);
    pauseAndContinueWithCommit(repo, `${commitApproval}\n\n${MESSAGE}`, [choice, commitApproval], env);

    const saved = hp(repo, ['saved', 'answers'], env).stdout;
    const restored = hp(repo, ['context', 'main'], env).stdout;
    expect.soft(saved).toContain(choice);
    expect.soft(restored).toMatch(/saved answer/i);
    expect.soft(restored).toContain(choice);
    expectParts(saved, [], [commitApproval, MESSAGE.trim()]);
    expectParts(restored, [], [commitApproval, MESSAGE.trim(), TOLD_TO_WAIT]);
  },
);
