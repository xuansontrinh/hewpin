import { expect, it } from 'vitest';
import { readSkill } from './helpers.js';
import { itemsOf, sectionOf } from './skill-text.js';

it('Done measures the instruction files again after the approved changes and the import, and offers the cleanup by that result', () => {
  const steps = itemsOf(sectionOf(readSkill('done'), '1. Knowledge (AGENTS.md)'));
  const at = (...needles: string[]) => steps.findIndex((step) => needles.every((needle) => step.includes(needle)));
  const REPORT = 'hooks/hewpin.mjs" instructions`';
  const order = [
    at(REPORT, 'files to compare with'),
    at('Apply only approved changes'),
    at('no line `@AGENTS.md`'),
    at(REPORT, 'again', '`limitsPassed`', 'offer to run `hewpin-tidy`'),
  ];
  expect(order).not.toContain(-1);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(steps.filter((step) => step.includes('hewpin-tidy'))).toHaveLength(1);
});
