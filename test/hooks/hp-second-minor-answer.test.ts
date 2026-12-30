import { describe, expect, it } from 'vitest';
import { hp } from './hp-save-helpers.js';
import { refused, write } from './hp-write-helpers.js';
import { NONE_PICKED, minorAnswer, writeMinorAnswer } from './minor-fixes-fixtures.js';
import { layoutTask, startedTask } from './task-file-fixtures.js';

const FIRST = '1 to fix\nsrc/widget.ts:3 — first-pick\n';
const SECOND = '1 to fix\nsrc/widget.ts:9 — second-pick\n';

function reviewedTask(): string {
  const { repo } = startedTask(layoutTask());
  addRound(repo);
  return repo;
}

const addRound = (repo: string) => write(repo, ['add', 'round'], 'pass — reviewed\n');

describe('a further answer about the minor findings', () => {
  it.each([
    ['picked a finding', FIRST],
    ['picked none', NONE_PICKED],
  ])('is accepted once per review round after an answer that %s', (_how, first) => {
    const repo = reviewedTask();
    writeMinorAnswer(repo, first);
    addRound(repo);
    expect(writeMinorAnswer(repo, SECOND)).toContain('second-pick');
    refused(repo, minorAnswer(SECOND), /add minor-answer/, SECOND);
    refused(repo, minorAnswer(NONE_PICKED), /add minor-answer/, NONE_PICKED);
  });

  it('is the only one the answer log prints', () => {
    const repo = reviewedTask();
    writeMinorAnswer(repo, FIRST);
    addRound(repo);
    writeMinorAnswer(repo, SECOND);

    const latest = hp(repo, ['log', 'answer']).trimEnd().split('\n');
    expect(latest).toHaveLength(2);
    expect(latest[0]).toContain('Minor findings answered: 1 to fix');
    expect(latest[1]).toContain('second-pick');

    addRound(repo);
    writeMinorAnswer(repo, NONE_PICKED);
    expect(hp(repo, ['log', 'answer'])).toBe('- Minor findings answered: none to fix\n');
  });
});
