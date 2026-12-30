import { describe, expect, it } from 'vitest';
import { readRepoFile, readSkill } from './helpers.js';

describe('headless Claude cross-agent review', () => {
  it('starts with the hooks on', () => {
    expect(readSkill('review')).not.toContain('HEWPIN_HOOKS=off');
  });

  it('is described that way in the enforcement docs', () => {
    const sentences = readRepoFile('docs/enforcement.md').split(/(?<=\.)\s+/);
    const onReview = sentences.filter((s) => /cross-agent review/i.test(s) && /`claude -p`|HEWPIN_/.test(s));
    expect(onReview.join('\n')).toContain('HEWPIN_ROLE=reviewer');
    expect(onReview.filter((s) => !s.includes('HEWPIN_ROLE=reviewer'))).toEqual([]);
  });
});
