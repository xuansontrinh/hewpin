import { describe, expect, it } from 'vitest';
import { nextStep } from './context-fixtures.js';
import { hp } from './hp-save-helpers.js';
import { layoutTask, startedTask } from './task-file-fixtures.js';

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
