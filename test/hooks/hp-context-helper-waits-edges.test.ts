import { expect, it } from 'vitest';
import { opening } from './answered-question-fixtures.js';
import { contextTask } from './context-fixtures.js';
import { hp } from './hp-save-helpers.js';
import { OPEN_WAIT, PARK_WAIT, interrupt, waitingTask } from './set-aside-fixtures.js';

const WAIT = 'unprotected helpers';

it('a stop because of unprotected helpers still names the next step of the stage', () => {
  const { repo } = contextTask('build');
  hp(repo, ['await-user', '--aside', WAIT]);
  expect(opening(repo)).toContain('/hewpin-build');
});

it('a question it interrupted is still named, without a second way to end the stop', () => {
  const repo = waitingTask('build');
  hp(repo, ['await-user', '--aside', WAIT]);
  expect(opening(repo)).toContain(`Waiting on the user: ${OPEN_WAIT}`);
  expect(opening(repo)).not.toContain('Interrupted by');
});

it('an interruption after it ends first, and then the check follows', () => {
  const repo = waitingTask('build');
  hp(repo, ['await-user', '--aside', WAIT]);
  interrupt(repo);
  expect(opening(repo)).toMatch(new RegExp(`Interrupted by: ${PARK_WAIT}\\.[^\n]*check below`));
});

it('the check is for the main session only', () => {
  const { repo } = contextTask('build');
  hp(repo, ['await-user', WAIT]);
  expect(hp(repo, ['context', 'implementer'])).not.toContain('HEWPIN_PI');
});
