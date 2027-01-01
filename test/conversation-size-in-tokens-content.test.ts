import { describe, expect, it } from 'vitest';
import { lines, readSkill } from './helpers.js';
import { sectionOf } from './skill-text.js';

const IN_TOKENS = /\bin (thousands of )?tokens\b/i;

describe('the fresh session offer in the flow skill', () => {
  const offer = sectionOf(readSkill('flow'), 'Fresh session offer');
  const sizes = ['`currentTokensUsed`', '`expectedTokensUsed`', '`compactsAt`'];

  it('gives all three sizes when it recommends switching in the question', () => {
    expect(lines(offer, 'await-user "fresh session offer"', /`long` is true, recommend/, ...sizes)).not.toEqual([]);
  });

  it('gives the sizes in tokens', () => {
    expect(offer).toMatch(IN_TOKENS);
  });

  it.each(['`percent`', '`limit`'])('does not name %s', (name) => {
    expect(offer).not.toContain(name);
  });
});

describe('the plan skill before the question about the proposal', () => {
  const proposal = sectionOf(readSkill('plan'), '6. Proposal');

  it('gives the size now and the compaction point in tokens', () => {
    expect(lines(proposal, 'hewpin.mjs" conversation', '`currentTokensUsed`', '`compactsAt`', IN_TOKENS)).not.toEqual(
      [],
    );
  });

  it('does not name `percent`', () => {
    expect(proposal).not.toContain('`percent`');
  });
});
