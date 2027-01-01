import { expect } from 'vitest';
import { readSkill } from './helpers.js';
import { sectionOf } from './skill-text.js';

export const freshSessionOffer = sectionOf(readSkill('flow'), 'Fresh session offer');

export function expectFreshSessionWait(): void {
  expect(freshSessionOffer).toMatch(
    /await-user "fresh session offer"[\s\S]*end the turn[\s\S]*do not enter the next stage or start a helper/i,
  );
}
