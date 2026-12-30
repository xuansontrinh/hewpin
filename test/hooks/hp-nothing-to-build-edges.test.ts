import { describe, expect, it } from 'vitest';
import { write } from './hp-write-helpers.js';
import { ONE_PICKED, answerMinor, finalReview, nothingToBuild } from './minor-fixes-fixtures.js';
import { sessionCopy } from './progress-trail-fixtures.js';

/** The final review passed, one minor finding was picked, and the task went back to `target`. */
const wentBack = (target: 'plan' | 'test') =>
  sessionCopy(`went back to ${target}`, () => {
    const s = finalReview(false, 'pass');
    answerMinor(s, ONE_PICKED);
    s.hp('reopen', target, 'the picked finding');
    return s;
  });

describe('nothingToBuild in brief', () => {
  it('is printed in Build only, not in the Test before it or the Review after it', () => {
    const s = wentBack('test');
    expect(nothingToBuild(s, 'implementer')).toBeUndefined();
    s.hp('stage', 'build');
    expect(nothingToBuild(s, 'implementer')).toBe(true);
    s.hp('stage', 'review');
    expect(nothingToBuild(s, 'implementer')).toBeUndefined();
  });

  it('is left out after a go-back to Plan', () => {
    const s = wentBack('plan');
    s.hp('stage', 'build');
    expect(nothingToBuild(s, 'implementer')).toBeUndefined();
  });

  it('stays left out once the work item of a finding outside locked tests is done', () => {
    const s = wentBack('test');
    write(s.repo, ['add', 'work-item', '--from', 'Reviewer'], 'Show an empty name once [src/widget.ts]\n');
    s.hp('stage', 'build');
    s.hp('mark', 'W1', 'done');
    expect(nothingToBuild(s, 'implementer')).toBeUndefined();
  });

  it('waits for an open work item of the plan, but not for a replaced one', () => {
    const s = finalReview(false, 'pass');
    write(s.repo, ['add', 'work-item', '--from', 'User'], 'Trim the name [src/widget.ts]\n');
    write(s.repo, ['add', 'work-item', '--from', 'User', '--replaces', 'W1'], 'Keep the name [src/widget.ts]\n');
    answerMinor(s, ONE_PICKED);
    s.hp('reopen', 'test', 'the picked finding');
    s.hp('stage', 'build');
    expect(nothingToBuild(s, 'implementer')).toBeUndefined();
    s.hp('mark', 'W2', 'done');
    expect(nothingToBuild(s, 'implementer')).toBe(true);
  });
});
