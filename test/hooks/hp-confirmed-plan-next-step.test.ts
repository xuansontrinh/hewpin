import { describe, expect, it } from 'vitest';
import { sectionOf } from '../skill-text.js';
import { context, expectParts, nextStep } from './context-fixtures.js';
import { hp } from './hp-save-helpers.js';
import { layoutTask, startedTask, TASK } from './task-file-fixtures.js';

const draftTask = (kind: string, tier: string) =>
  startedTask(layoutTask({ settings: { kind, tier, plan: 'draft' } })).repo;

describe.each([
  ['feature', 'small', 'build'],
  ['feature', 'standard', 'test'],
  ['feature', 'large', 'test'],
  ['fix', 'small', 'test'],
  ['fix', 'standard', 'test'],
  ['fix', 'large', 'test'],
])('next step of a %s of tier %s still in Plan', (kind, tier, stage) => {
  it(`is ${stage} once the plan is confirmed`, () => {
    const repo = draftTask(kind, tier);
    hp(repo, ['set', 'plan', 'confirmed']);
    expect(nextStep(repo)).toMatch(new RegExp(`/hewpin-${stage}\\b`));
    expect(nextStep(repo)).not.toContain('hewpin-plan');
  });

  it('is Plan while the plan is a draft', () => {
    expect(nextStep(draftTask(kind, tier))).toBe(
      'Continue /hewpin-plan: finish the assumption ledger and confirm the tier.',
    );
  });
});

it('finishes the handoff with the saved proposal choice after confirmation', () => {
  const repo = draftTask('fix', 'standard');
  hp(repo, ['await-user', 'the plan proposal']);
  hp(repo, ['save', 'answer'], 'Confirm and continue in a fresh session');
  hp(repo, ['set', 'plan', 'confirmed']);
  expect(nextStep(repo)).toMatch(/Continue \/hewpin-plan at Confirm.*do not ask again/);
  hp(repo, ['stage', 'test']);
  expect(nextStep(repo)).toBe('Continue /hewpin-test.');
});

it('keeps the approved plan and shows every written slice if Plan is restarted before its handoff', () => {
  const repo = draftTask('feature', 'large');
  hp(repo, ['await-user', 'the plan proposal']);
  const approval = 'Confirm and continue in a fresh session\nSlices: Load settings, Show warnings';
  hp(repo, ['save', 'answer'], approval);
  const { id: settings } = JSON.parse(hp(repo, ['add', 'slice'], 'Load settings\nRead the workspace file'));
  const { id: warnings } = JSON.parse(hp(repo, ['add', 'slice'], 'Show warnings'));
  const { id: done } = JSON.parse(hp(repo, ['add', 'work-item', '--slice', settings], 'Read defaults'));
  hp(repo, ['mark', done, 'done']);
  hp(repo, ['add', 'work-item', '--slice', warnings], 'Report invalid values');
  hp(repo, ['add', 'work-item', '--slice', 'whole'], 'Run the suite');
  hp(repo, ['set', 'plan', 'confirmed']);
  hp(repo, ['start', TASK, '--force']);

  const restored = context(repo, 'main');
  expectParts(restored, ['Continue /hewpin-plan at Confirm', approval]);
  expectParts(
    sectionOf(restored, 'Slices'),
    ['Load settings', 'Read the workspace file', 'Show warnings'],
    ['Read defaults', 'Report invalid values', 'Run the suite'],
  );
  const work = sectionOf(restored, 'Open work items');
  expectParts(work, ['Report invalid values', 'Run the suite'], ['Read defaults', 'Read the workspace file']);
  expect(work).toMatch(new RegExp(`^${warnings}:\\n  - .*Report invalid values`, 'm'));
});
