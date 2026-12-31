import { describe, expect, it } from 'vitest';
import { lines, readContent, readRepoFile, readSkill } from './helpers.js';

const OFFER = /fresh session/i;
const LONG = /\blong\b|`ask`/i;
const flow = readSkill('flow');
const plan = readSkill('plan');
const review = readSkill('review');
const workflow = readRepoFile('docs/workflow.md');

const section = (text: string, heading: RegExp) =>
  text.split(/\n(?=## )/).find((s) => heading.test(s.split('\n')[0]!))!;
const offer = section(flow, /^## Fresh session offer/);

describe('the fresh session offer in the flow skill', () => {
  it('reads the answer the stage command prints', () => {
    expect(offer).toContain('freshSession');
  });

  it('goes on with one line that switching is safe when that answer says not to ask', () => {
    expect(lines(offer, /`ask`/, /\b(false|not|otherwise)\b/i, /safe to switch/i)).not.toEqual([]);
  });

  it('recommends switching in that line when the conversation is long', () => {
    expect(lines(offer, /`long`/, /recommend/i)).not.toEqual([]);
  });

  it('says it could not read the size when it asks without knowing it', () => {
    expect(lines(offer, /`reason`|`long`[^.]*`?null`?|unknown/i, /\b(say|tell)/i)).not.toEqual([]);
  });

  it('saves the notes and the handoff note of a large task whether it asks or not', () => {
    expect(lines(offer, /\bnotes?\b/i, /whether (or not )?(it|hewpin) asks|asks? or not/i)).not.toEqual([]);
    expect(offer.indexOf('hewpin.mjs" save note')).toBeLessThan(offer.indexOf('hewpin.mjs" await-user'));
  });

  it('is listed among the gates as asked only when the answer says so', () => {
    expect(lines(section(flow, /^## Gates/), OFFER, /\blarge\b/i, LONG)).not.toEqual([]);
  });
});

describe('the plan confirmation', () => {
  const confirm = section(plan, /^## 6\. Proposal/);

  it('reads how full the conversation is', () => {
    expect(confirm).toContain('hewpin.mjs" conversation');
  });

  it('says how full the conversation is, when that is known', () => {
    expect(lines(confirm, /how full/i, /\b(known|unknown)\b/i)).not.toEqual([]);
  });
});

describe('after a review passes on a large task', () => {
  const after = section(review, /^## After a pass/);

  it('asks about a fresh session only when the printed answer says so', () => {
    expect(lines(after, /Large, after marking/, /`ask`/)).not.toEqual([]);
    expect(after).not.toMatch(/which asks whether to continue here/i);
  });
});

describe('the pi rules', () => {
  it('cover how Hewpin knows how full a pi conversation is', () => {
    expect(lines(readContent('prompts/pi-sessions.md'), /how full|size of the conversation/i)).not.toEqual([]);
  });
});

describe('the workflow docs', () => {
  const fresh = section(workflow, /^## .*fresh session/i);

  it('say that a large task asks from 70% of the limit, with the expected growth counted', () => {
    expect(fresh).toMatch(/\b70%/);
    expect(fresh).toMatch(/grow(th|s)?\b[\s\S]*\b70%|\b70%[\s\S]*\bgrow(th|s)?\b/i);
  });

  it('say that it asks when the size cannot be read, as in Codex', () => {
    expect(lines(fresh, /Codex/, /unknown|cannot|can't/i)).not.toEqual([]);
  });

  it('say that it no longer stops once only the minor fixes and Done are left', () => {
    expect(lines(fresh, /minor/i, /\bDone\b/, /\b(no|not|never|without)\b/i)).not.toEqual([]);
  });

  it('list the offer among the stops only when the conversation is long or its size unknown', () => {
    expect(lines(section(workflow, /stops and waits for you/), OFFER, /\blarge\b/i, LONG)).not.toEqual([]);
  });
});

describe('the other pages about the fresh session offer', () => {
  it('check in the dogfood checklist that only a long conversation is asked about', () => {
    expect(lines(readRepoFile('docs/dogfood-checklist.md'), OFFER, /\blarge\b/i, LONG)).not.toEqual([]);
  });

  it('check in the dogfood checklist that the minor fixes are not interrupted', () => {
    expect(lines(readRepoFile('docs/dogfood-checklist.md'), /^- \[ \]/, OFFER, /minor/i)).not.toEqual([]);
  });

  it('answer it in the benchmark only when Hewpin asks', () => {
    const rows = lines(readRepoFile('docs/benchmarking.md'), /^\|/, OFFER, /\bstage\b/i);
    expect(rows.filter((row) => /only (when|if)|when (it|hewpin) asks|`ask`/i.test(row))).not.toEqual([]);
  });

  it('say in the enforcement docs how the size is read in Claude Code and pi', () => {
    const enforcement = readRepoFile('docs/enforcement.md');
    expect(lines(enforcement, /session file/i, /Claude Code/)).not.toEqual([]);
    expect(lines(enforcement, /\bpi\b/, /how full|size of the conversation/i)).not.toEqual([]);
  });
});
