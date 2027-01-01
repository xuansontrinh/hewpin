import { describe, expect, it } from 'vitest';
import { lines, readRepoFile, readSkill, sentences } from './helpers.js';

const OFFER = /fresh (session|context)/i;
const flow = readSkill('flow');
const offer = flow.split(/\n(?=## )/).find((s) => s.includes('hewpin.mjs" save note')) ?? '';
const section = (text: string, heading: RegExp) =>
  text.split(/\n(?=## )/).find((s) => heading.test(s.split('\n')[0]!))!;
const workflow = readRepoFile('docs/workflow.md');

describe('the shared fresh session offer after a stage', () => {
  it('covers the handoff from Plan, Test, Build and Review', () => {
    expect(offer).toMatch(/handoff from Plan, Test, Build or Review/);
  });

  it('records and reuses the proposal’s session choice only at the handoff immediately out of Plan', () => {
    const [flags] = sentences(offer).filter((sentence) => sentence.includes('`--handoff here` or `--handoff fresh`'));
    expect(flags).toMatch(
      /handoff immediately out of Plan.*proposal already chose.*`--handoff here` or `--handoff fresh`/,
    );
    const [reuse] = sentences(offer).filter((sentence) => /reuse its answer below/.test(sentence));
    expect(reuse).toMatch(/handoff immediately out of Plan.*proposal already asked.*reuse its answer below/);
  });

  it('asks at a later handoff when its own size check says to, even if Plan already asked', () => {
    expect(
      lines(offer, /when `ask` is true and no choice was reused/i, 'await-user "fresh session offer"'),
    ).toHaveLength(1);
  });

  it('saves the handoff note before it waits for the answer', () => {
    expect(offer.indexOf('hewpin.mjs" save note')).toBeGreaterThan(-1);
    expect(offer.indexOf('hewpin.mjs" save note')).toBeLessThan(offer.indexOf('hewpin.mjs" stage '));
  });

  it('records the wait with the stage move and does not repeat either command after reopening Test', () => {
    expect(offer).toContain('hewpin.mjs" stage <test|build|review|done> --handoff check');
    expect(offer).toMatch(/`resume && reopen`[^.]*`--handoff check` for Test/);
    expect(offer).toMatch(/reopen test` already moved the stage, use its output instead of running `stage` again/);
    expect(offer).toMatch(/await-user "fresh session offer"`\. Do not repeat that command/);
  });

  it.each([
    ['flow', 1],
    ['build', 2],
    ['review', 3],
    ['done', 1],
  ])('passes --handoff check whenever %s reopens Test', (skill, count) => {
    const commands = lines(readSkill(skill), /hewpin\.mjs" reopen (?:test|<plan\|test>) /);
    expect(commands).toHaveLength(count);
    for (const command of commands) {
      expect(command).toMatch(
        /reopen (?:test [^`]* --handoff check\b[^`]*`|<plan\|test> [^`]*`[^.]*`--handoff check` for Test only\b)/,
      );
    }
  });

  it.each(['test', 'build', 'review'])('is made when the %s stage ends', (name) => {
    expect(readSkill(name)).toMatch(/fresh session/i);
  });

  it('is also made after the last slice and the whole-branch review', () => {
    expect(readSkill('review')).not.toMatch(/not asked after the last slice/i);
  });
});

describe('fresh session offer in the gate lists and docs', () => {
  it('is listed among the flow gates', () => {
    expect(lines(section(flow, /^## Gates/), OFFER, /before Test, Build or Review/, /`ask: true`/)).not.toEqual([]);
  });

  it('is listed where the workflow docs say Hewpin stops', () => {
    expect(lines(section(workflow, /stops and waits for you/), OFFER, /before Test, Build or Review/)).not.toEqual([]);
  });

  it('is explained in the workflow docs for every task size', () => {
    const fresh = section(workflow, /^## .*fresh (session|context)/i);
    expect(lines(fresh, /on any tier/, /before starting the next helper/)).not.toEqual([]);
  });

  it('is checked in the dogfood checklist', () => {
    expect(
      lines(readRepoFile('docs/dogfood-checklist.md'), OFFER, /any tier/i, /no helper starts before you answer/i),
    ).not.toEqual([]);
  });

  it('has a row in the benchmark answer sheet', () => {
    const rows = lines(readRepoFile('docs/benchmarking.md'), /^\|/, OFFER, /\bstage\b/i);
    expect(rows.filter((row) => !row.startsWith('| Plan confirmation'))).not.toEqual([]);
  });
});
