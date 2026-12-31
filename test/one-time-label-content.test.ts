import { describe, expect, it } from 'vitest';
import { lines, readContent } from './helpers.js';
import { itemsOf } from './skill-text.js';

const rules = readContent('prompts/decision-labels.md');
const [rule = ''] = itemsOf(rules).filter((item) => item.startsWith('- ') && item.includes('`--once`'));

describe('the label for a one-time step in the decision label rules', () => {
  it('is for a step that means nothing once it is done', () => {
    expect(rule).toMatch(/\bone-time step\b/);
    expect(rule).toMatch(/\b(once|after|when) (it|the step) is done\b/i);
  });

  it('is left off when unsure', () => {
    expect(rule).toMatch(/\bunsure\b[^.]*→ no label/);
  });

  it('is given to a new decision and to a recorded one', () => {
    const [how = ''] = lines(rules, 'hewpin.mjs" add decision`', '`edit D<n>');
    expect(how).toContain('--once');
    expect(rules).toMatch(/`edit D<n>[^`]*--once[^`]*<\/dev\/null`/);
  });
});
