import { describe, expect, it } from 'vitest';
import { copiedTask } from './copied-task.js';
import { FLAT_BODY, pickMinor, plannedTask, reviewed, runIn } from './finished-work-fixtures.js';
import { refused } from './lw-write-helpers.js';
import { lw } from './lw-save-helpers.js';

const SIBLING = 'src/two.ts:1 — sibling-finding';
const EARLIER = 'src/one.ts:3 — earlier-pick; proof';
const LATER = 'src/one.ts:9 — later-pick; proof';

describe('a second answer with the same first line as one that moved to the task folder', () => {
  /** The first answer included a sibling too, and the review of the new plan passed, so it left the main file. */
  function answeredTwice(second: string) {
    const repo = copiedTask('first review with a sibling', () => {
      const built = plannedTask(FLAT_BODY);
      const first = runIn(built);
      for (const stage of ['test', 'build']) first(['stage', stage]);
      reviewed(first, 'pass', undefined, ['minor', EARLIER], ['sibling', SIBLING]);
      return built;
    });
    const run = runIn(repo);
    pickMinor(run, second && EARLIER);
    run(['add', 'scope-change'], 'include the sibling\n');
    run(['reopen', 'plan', 'include the sibling']);
    for (const stage of ['test', 'build']) run(['stage', stage]);
    reviewed(run, 'pass', undefined, ['minor', LATER]);
    pickMinor(run, second);
    return repo;
  }

  it('is the latest answer, with its own picked finding', () => {
    const repo = answeredTwice(LATER);
    const latest = lw(repo, ['log', 'answer']);
    expect(latest).toContain('later-pick');
    expect(latest).not.toContain('earlier-pick');
    expect(lw(repo, ['context', 'main'])).not.toContain('Run /hewpin-done.');
  });

  it('leaves no finding to ask about when both picked none', () => {
    const repo = answeredTwice('');
    expect(lw(repo, ['log', 'new-minor'])).toBe('');
    refused(repo, ['add', 'minor-answer', '--none'], /add minor-answer/, 'none to fix\n');
  });
});
