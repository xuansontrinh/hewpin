import { describe, expect, it } from 'vitest';
import { readContent } from './helpers.js';
import { itemsOf } from './skill-text.js';

const rules = itemsOf(readContent('prompts/pi-sessions.md'))
  .filter((item) => item.includes('helpers-unprotected'))
  .join('\n');

describe('helper files that load no protections, in the pi rules', () => {
  it('need an answer from the user before the first helper, like the other unprotected cases', () => {
    expect(rules).toMatch(/\bbefore the first helper, ask the user\b[^\n]*\bunprotected helpers\b/i);
  });

  it('are named to the user', () => {
    expect(rules).toMatch(/\b(?:name|list|tell|say|show)\b(?: \w+){0,5} files?\b/i);
  });

  it('are fixed by an install with the hooks, or by listing the protection in a file of the user', () => {
    expect(rules).toContain('`hewpin init`');
    expect(rules).toContain('--no-hook');
    expect(rules).toMatch(/\b(?:add|list|put)\b[^\n]*`extensions`/i);
  });
});
