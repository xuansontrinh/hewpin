import { describe, expect, it } from 'vitest';
import { lines, readSkill } from './helpers.js';

const plan = readSkill('plan');
/** Everything from the low-impact batch to the fix rules: the proposal and the question about it. */
const proposal = plan.split('## 5.')[1]!.split('## Fix tasks')[0]!;

describe('the plan skill question about the proposal', () => {
  it('is one question that also confirms the plan', () => {
    expect(lines(plan, /\b(one|single) question\b/i, /\bproposal\b/i, /\bconfirm/i)).not.toEqual([]);
  });

  it('offers to continue here, to continue in a fresh session, or to change something', () => {
    expect(lines(proposal, /continue here/i, /fresh session/i, /change something/i)).not.toEqual([]);
    expect(lines(proposal, /fresh session/i, /standard/i, /large/i, /reopened/i)).not.toEqual([]);
  });

  it.each([
    ['the short summary', /short summary/i],
    ['the agent-decided decisions', /`agent-decided`/],
    ['how full the conversation is', /hewpin\.mjs" conversation/],
  ])('comes with %s before anything of the plan is written', (_what, needle) => {
    const written = proposal.indexOf('hewpin.mjs" add work-item');
    expect(written).toBeGreaterThan(-1);
    expect(proposal.search(needle)).toBeGreaterThan(-1);
    expect(proposal.search(needle)).toBeLessThan(written);
  });

  it('is asked again after a change, with what is different', () => {
    expect(lines(plan, /\bchang/i, /\bdifferen/i, /\bsame question\b/i)).not.toEqual([]);
  });

  it('writes the plan into the task file after the yes', () => {
    expect(lines(plan, /\b(after|once|on)\b[^.;]{0,30}\byes\b/i, /\btask file\b/i)).not.toEqual([]);
  });

  it('comes after the handoff note of a large task that was not reopened', () => {
    const note = proposal.search(/save the handoff note before/i);
    expect(note).toBeGreaterThan(-1);
    expect(note).toBeLessThan(proposal.indexOf('hewpin.mjs" add work-item'));
  });
});

describe.each(['plan', 'flow', 'fix'])('the %s skill', (skill) => {
  it('asks for no second confirmation of the plan', () => {
    const text = readSkill(skill);
    expect(text).not.toMatch(/final (plan )?confirmation/i);
    expect(text).not.toMatch(/proposal, and [^.;]*confirmation/i);
    expect(text).not.toMatch(/ask for explicit confirmation/i);
  });
});
