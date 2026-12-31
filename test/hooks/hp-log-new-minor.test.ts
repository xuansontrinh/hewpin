import { describe, expect, it } from 'vitest';
import { copiedTask } from './copied-task.js';
import { hp } from './hp-save-helpers.js';
import { write } from './hp-write-helpers.js';
import { NONE_PICKED, ONE_PICKED, writeMinorAnswer } from './minor-fixes-fixtures.js';
import { largeSession } from './progress-trail-fixtures.js';

function round(repo: string, result: 'pass' | 'fail', scope: string, ...minor: string[]) {
  write(repo, ['add', 'round', '--scope', scope], `${result} — reviewed\n`);
  for (const text of minor) write(repo, ['add', 'minor'], `${text}\n`);
}

/** A large task with minor findings from a failed and a passed slice round. */
const reviewedSlices = () =>
  copiedTask('reviewed slices', () => {
    const { repo } = largeSession();
    round(repo, 'fail', 'S1', 'src/a.ts:1 — failed-slice-minor');
    round(repo, 'pass', 'S1', 'src/a.ts:2 — passed-slice-minor');
    return repo;
  });

const printed = (repo: string, part: string) =>
  hp(repo, ['log', part])
    .split('\n')
    .filter(Boolean)
    .map((l) => l.replace(/^.*(src\/\S+) — /, ''));

describe('log new-minor', () => {
  it('prints every minor finding before the user has answered, as log minor does', () => {
    const repo = reviewedSlices();
    const all = hp(repo, ['log', 'new-minor']);
    expect(printed(repo, 'new-minor')).toEqual(['failed-slice-minor', 'passed-slice-minor']);
    expect(all).toBe(hp(repo, ['log', 'minor']));
  });

  it('prints only the minor findings of the rounds since the latest answer, failed rounds included', () => {
    const repo = reviewedSlices();
    writeMinorAnswer(repo, ONE_PICKED);
    round(repo, 'fail', 'S2', 'src/b.ts:1 — later-slice-minor');
    round(repo, 'fail', 'whole', 'src/c.ts:1 — whole-failed-minor');
    round(repo, 'pass', 'whole', 'src/c.ts:2 — whole-passed-minor');

    const since = ['later-slice-minor', 'whole-failed-minor', 'whole-passed-minor'];
    expect(printed(repo, 'new-minor')).toEqual(since);
    expect(hp(repo, ['log', 'minor'])).toContain(hp(repo, ['log', 'new-minor']));
    expect(printed(repo, 'minor')).toEqual(['failed-slice-minor', 'passed-slice-minor', ...since]);

    writeMinorAnswer(repo, NONE_PICKED);
    round(repo, 'pass', 'whole', 'src/c.ts:3 — newest-minor');
    expect(printed(repo, 'new-minor')).toEqual(['newest-minor']);
  });

  it('prints nothing when no minor finding came after the answer', () => {
    const repo = reviewedSlices();
    writeMinorAnswer(repo, NONE_PICKED);
    round(repo, 'pass', 'S2');
    expect(hp(repo, ['log', 'new-minor'])).toBe('');
  });
});
