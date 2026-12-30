import { describe, expect, it } from 'vitest';
import { readRepoFile } from './helpers.js';

const workflow = readRepoFile('docs/workflow.md');

describe('fresh session docs', () => {
  it('has a heading about fresh session', () => {
    expect(workflow.split('\n').some((l) => /^#+ .*fresh session/i.test(l))).toBe(true);
  });

  it('says what to type and names both places it is offered', () => {
    expect(workflow).toContain('`/clear`, then `/hewpin-flow`');
    expect(workflow).toMatch(/question about the proposal/i);
    expect(workflow).toMatch(/slice/i);
  });
});
