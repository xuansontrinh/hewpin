import { describe, expect, it } from 'vitest';
import { hp } from './hp-save-helpers.js';
import { write } from './hp-write-helpers.js';
import {
  ONE_PICKED,
  addFixItem,
  answerMinor,
  finalReview,
  nothingToBuild,
  reviewRound,
  secondPick,
} from './minor-fixes-fixtures.js';
import { nowOf } from './progress-trail-fixtures.js';

const LATER = 'src/widget.ts:9 — a long name is cut off; proof';

describe('Build of a second round of picked minor findings', () => {
  it('counts only the work items of the latest fixes', () => {
    const s = secondPick(false);
    addFixItem(s, 'second-fix-item [src/widget.ts]');

    expect(nowOf(s.hp('stage', 'build'))).toContain('0 of 1 work items done');
  });
});

describe('the starting context after a second pick', () => {
  it.each([false, true])('lists open work items without the marker line (slices: %s)', (large) => {
    const s = secondPick(large);
    addFixItem(s, 'second-fix-item [src/widget.ts]');

    for (const role of ['main', 'implementer', 'reviewer']) {
      const context = hp(s.repo, ['context', role]);
      expect(context).toContain('second-fix-item');
      expect(context).not.toContain('<!--');
    }
  });
});

describe('a second pick after the first fixes needed a fix round', () => {
  it('has nothing to build when its finding is inside a locked test', () => {
    const s = finalReview(false, 'pass');
    const fix = (round: string) => {
      const { id } = JSON.parse(
        hp(s.repo, ['add', 'work-item', '--from', 'Reviewer', '--round', round], 'fix-item [src/widget.ts]\n'),
      );
      s.hp('stage', 'build');
      write(s.repo, ['mark', id, 'done']);
    };
    answerMinor(s, ONE_PICKED);
    fix('R1');
    reviewRound(s, 'fail', 2);
    fix('R2');
    reviewRound(s, 'pass', 3);
    write(s.repo, ['add', 'minor'], `${LATER}\n`);
    answerMinor(s, `1 to fix\n${LATER}\n`);
    s.hp('reopen', 'test', 'the picked finding sits in a locked test');
    s.hp('stage', 'build');

    expect(nothingToBuild(s, 'implementer')).toBe(true);
  });
});
