import { describe, expect, it } from 'vitest';
import { nextStep } from './context-fixtures.js';
import { refused, write, writerTask } from './lw-write-helpers.js';
import { finalReview } from './minor-fixes-fixtures.js';
import { sectionLines } from './origin-label-fixtures.js';

const ADD = ['add', 'minor-answer'];
const NONE = [...ADD, '--none'];
const PICKED = '1 to fix\nsrc/a.ts:3 — an empty name is shown twice; open it with no name\n';

describe('add minor-answer', () => {
  it.each(['none to fix\n', '1 to fix\n', 'fix none\n\n   \n'])(
    'refuses an answer without a finding line and names --none: %j',
    (input) => {
      refused(writerTask().repo, ADD, /--none/, input);
    },
  );

  it('with --none records the answer, which counts as answered with nothing picked', () => {
    const s = finalReview(false, 'pass');
    s.lw('await-user', 'minor findings');
    s.lw('resume');
    write(s.repo, NONE, 'none to fix\n');
    expect(sectionLines(s.repo, 'Review log')).toContain('- Minor findings answered: none to fix');
    expect(nextStep(s.repo)).toMatch(/hewpin-done/);
    refused(s.repo, ADD, /already holds one/, PICKED);
    refused(s.repo, NONE, /already holds one/, 'none to fix\n');
  });

  it('refuses --none after an answer that lists findings, because the task file already holds one', () => {
    const { repo } = writerTask();
    write(repo, ADD, PICKED);
    refused(repo, NONE, /already holds one/, 'none to fix\n');
  });

  it('refuses --none with a finding line', () => {
    refused(writerTask().repo, NONE, /add minor-answer\b.*--none/, PICKED);
  });
});

describe('--none on another entry type', () => {
  it.each([
    ['decision', '--tag', 'asked'],
    ['assumption', '--tag', 'confirmed'],
    ['question'],
    ['followup'],
    ['scope-change'],
    ['minor'],
  ])('is refused for %s', (...args) => {
    refused(writerTask().repo, ['add', ...args, '--none'], new RegExp(`add ${args[0]} does not take --none`), 'x\n');
  });
});
