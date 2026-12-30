import { describe, expect, it } from 'vitest';
import { lines, readSkill } from './helpers.js';
import { sectionOf } from './skill-text.js';

const knowledge = sectionOf(readSkill('done'), '1. Knowledge (AGENTS.md)');

describe('the knowledge step of the Done skill', () => {
  it('compares a lesson with the existing entries and the linked docs before it proposes anything', () => {
    const [beforeProposing, proposing] = knowledge.split(/\bPropose each\b/);
    expect(proposing).toBeDefined();
    expect(lines(beforeProposing!, /\bcompare\b/i, /\bexisting entries\b/i, /\blinked docs\b/i)).not.toEqual([]);
  });

  it('runs the size report', () => {
    expect(knowledge).toContain('node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" instructions');
  });

  it('offers hewpin-tidy when a limit is passed', () => {
    expect(lines(knowledge, 'hewpin-tidy', /\boffer\b/i, /limitsPassed|\blimit\b/)).not.toEqual([]);
  });
});
