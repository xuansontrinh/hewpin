import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HEADLESS, allows, sorted } from './headless-rules.js';
import { lines, readContent, readSkill } from './helpers.js';
import { sectionOf } from './skill-text.js';

const { claudeArgs } = await import(pathToFileURL(resolve(__dirname, '../content/hooks/claude-run.mjs')).href);

describe('the work items of the tester', () => {
  it('are marked done by the tester once it has fixed them, and the other work items are left alone', () => {
    const rule = lines(readContent('agents/tester.md'), 'mark W<n> done').join('\n');
    expect(rule).toMatch(/locked-test/);
    expect(rule).toMatch(/\bfix(ed)?\b/i);
    expect(rule).toMatch(/\bother\b[^.;]{0,40}\balone\b|\b(leave|never|not)\b[^.;]{0,60}\bother\b|\bonly\b/i);
  });

  it('send the tester back from the test skill while one is still open', () => {
    const steps = sectionOf(readSkill('test'), 'Steps');
    expect(
      lines(steps, /locked-test/, /work item/i, /\bopen\b|not (marked )?done|⬜/i, /tester/i, /\bagain\b|\bback\b/i),
    ).not.toEqual([]);
  });

  it('can be marked by a tester started through claude-run', () => {
    const hewpin = '/home/.config/hewpin/hooks/hewpin.mjs';
    const argv: string[] = claudeArgs('tester', { hewpin, checks: [], top: '/repo', locked: [] });
    const rules = argv.flatMap((arg) => /^Bash\((.*)\)$/.exec(arg)?.[1] ?? []);
    expect(allows(rules, `node "${hewpin}" mark W1 done`)).toBe(true);
    expect(allows(rules, `node ${hewpin} mark W1 done`)).toBe(true);
  });

  it('can be marked by a headless tester started by the rules of the docs page', () => {
    expect(sorted(HEADLESS.tester, ['mark W1 done']).allowed).toEqual(['mark W1 done']);
  });
});
