import { describe, expect, it } from 'vitest';
import { lines } from '../helpers.js';
import { context } from './context-fixtures.js';
import { refused, sectionOf, write, writerTask } from './hp-write-helpers.js';
import { label, sectionLines } from './origin-label-fixtures.js';

const TAG = 'agent-decided';
const DECISION_TAGS_LISTED = /one of asked, batch-confirmed, overridden, agent-decided$/m;

describe('the agent-decided tag', () => {
  it('is added to a decision with its icon, and context main prints it', () => {
    const { repo } = writerTask();
    const text = write(repo, ['add', 'decision', '--tag', TAG], 'keep twenty entries\n');
    expect(sectionOf(text, 'Decisions')!.split('\n').at(-1)).toBe(
      `- D5 🤖 [agent-decided] ${label('Planner', 'after R1')} keep twenty entries`,
    );
    expect(lines(context(repo, 'main'), 'keep twenty entries')).toEqual([
      '- D5 🤖 [agent-decided] keep twenty entries',
    ]);
  });

  it('is given to a decision by edit, with its icon', () => {
    const { repo } = writerTask();
    write(repo, ['edit', 'D4', '--tag', TAG]);
    expect(sectionLines(repo, 'Decisions').at(-1)).toBe('- D4 🤖 [agent-decided] fourth');
  });

  it.each([
    ['add', ['add', 'decision', '--tag', 'guessed'], 'x\n'],
    ['edit', ['edit', 'D1', '--tag', 'guessed'], undefined],
  ])('is listed last when %s refuses an unknown decision tag', (_name, args, input) => {
    refused(writerTask().repo, args, DECISION_TAGS_LISTED, input);
  });

  it('is a tag of decisions and not of assumptions', () => {
    const { repo } = writerTask();
    write(repo, ['add', 'decision', '--tag', TAG], 'keep twenty entries\n');
    refused(
      repo,
      ['add', 'assumption', '--tag', TAG],
      /add assumption needs --tag, one of confirmed, batch-confirmed, overridden$/m,
      'a fact\n',
    );
    refused(repo, ['edit', 'A1', '--tag', TAG], /edit A1 --tag needs one of confirmed, batch-confirmed, overridden$/m);
  });
});
