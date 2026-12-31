import { describe, expect, it } from 'vitest';
import { lines, readSkill } from './helpers.js';
import { sectionOf } from './skill-text.js';

const IN_TOKENS = /\bin (thousands of )?tokens\b/i;

describe('the fresh session offer in the flow skill', () => {
  const offer = sectionOf(readSkill('flow'), 'Fresh session offer');
  const sizes = ['`currentTokensUsed`', '`expectedTokensUsed`', '`compactsAt`'];

  it('gives the size now, the expected size and the compaction point in the question of a large task', () => {
    expect(lines(offer, 'await-user "fresh session offer"', ...sizes)).not.toEqual([]);
  });

  it('gives the same three sizes in the line that recommends switching when the conversation is long', () => {
    expect(lines(offer, /safe to switch/i, /recommend/i, /`long` is true/, ...sizes)).not.toEqual([]);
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
