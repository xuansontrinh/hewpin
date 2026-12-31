import { expect, it } from 'vitest';
import { context, contextTask } from './context-fixtures.js';
import { hp } from './hp-save-helpers.js';
import { refusesWith } from './refusal-helpers.js';
import { decide, show } from './task-folder-fixtures.js';

it('a stage command for the current stage leaves a one-time step in the main starting context', () => {
  const { repo } = contextTask('build');
  decide(repo, 'one-time-choice\n', '--once');
  hp(repo, ['stage', 'build']);
  expect(context(repo, 'main')).toContain('one-time-choice');
});

it('a one-time step stays over when the task comes back to its stage', () => {
  const { repo } = contextTask('build');
  decide(repo, 'one-time-choice\n', '--once');
  hp(repo, ['stage', 'test']);
  hp(repo, ['stage', 'build']);
  expect(context(repo, 'main')).not.toContain('one-time-choice');
});

it('labeling a decision a second time counts from then on', () => {
  const { repo } = contextTask('build');
  const id = decide(repo, 'one-time-choice\n', '--once');
  hp(repo, ['stage', 'review']);
  hp(repo, ['edit', id, '--once']);
  expect(context(repo, 'main')).toContain('one-time-choice');
  expect(show(repo, id).match(/once:/g)).toHaveLength(1);
});

it.each([
  [['edit', 'A1', '--once'], /edit A1 does not take --once/],
  [['add', 'question', '--once'], /add question does not take --once/],
])('%s is refused', (args, message) => {
  refusesWith(contextTask('build').repo, args, message, 'text\n');
});
