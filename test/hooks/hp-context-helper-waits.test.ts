import { describe, expect, it } from 'vitest';
import { lines } from '../helpers.js';
import { TOLD_TO_WAIT, opening } from './answered-question-fixtures.js';
import { contextTask } from './context-fixtures.js';
import { hp } from './hp-save-helpers.js';
import { waitingTask } from './set-aside-fixtures.js';

/** The lines that send a new session to look at the cause itself and say how the wait ends. */
const toldToCheck = (repo: string) => lines(opening(repo), /\bcheck\b/i, /\bfixed\b/i, /\bresume\b/);

describe.each(['unprotected helpers', 'a helper could not start'])('a task that waits because of "%s"', (reason) => {
  it.each([
    ['set beside a question', ['--aside']],
    ['of its own', []],
  ])('and a wait %s has a new session check the cause instead of waiting for an answer', (_how, flags) => {
    const { repo } = contextTask('build');
    hp(repo, ['await-user', ...flags, reason]);
    expect(toldToCheck(repo)).not.toEqual([]);
    expect(opening(repo)).not.toContain(TOLD_TO_WAIT);
  });

  it('has a new session check the cause also while another question is open', () => {
    const repo = waitingTask('build');
    hp(repo, ['await-user', '--aside', reason]);
    expect(toldToCheck(repo)).not.toEqual([]);
  });

  it('goes on as before once the wait has ended', () => {
    const { repo } = contextTask('build');
    const before = opening(repo);
    hp(repo, ['await-user', '--aside', reason]);
    hp(repo, ['resume']);
    expect(opening(repo)).toBe(before);
  });
});
