import { describe, expect, it } from 'vitest';
import { lines, readRepoFile, readSkill, sentences } from './helpers.js';
import { sectionOf } from './skill-text.js';

const STOP_LIST = 'Where Hewpin stops and waits for you';
const readme = readRepoFile('README.md');
const workflow = readRepoFile('docs/workflow.md');
const installation = readRepoFile('docs/installation.md');
const enforcement = readRepoFile('docs/enforcement.md');

describe('hewpin-triage docs', () => {
  it('the README commands table has a row for it', () => {
    expect(lines(readme, /^\|\s*`\/hewpin-triage`\s*\|\s*\S/)).toHaveLength(1);
  });

  it('the installation doc lists it with the installed skills and their codex setting', () => {
    expect(installation).toMatch(/hewpin-\{[^}]*\btriage\b[^}]*\}/);
    expect(/\([^()]*agents\/openai\.yaml[^()]*\)/.exec(installation)?.[0]).toMatch(/`triage`/);
  });

  it('the workflow doc has a section about it', () => {
    const sections = workflow.split(/^## /m).slice(1);
    expect(
      sections.filter((section) => !section.startsWith(STOP_LIST) && section.includes('`/hewpin-triage`')),
    ).not.toEqual([]);
  });

  it('the enforcement doc names it', () => {
    expect(enforcement).toContain('/hewpin-triage');
  });

  it.each([
    ['README', readme],
    ['the enforcement doc', enforcement],
  ])('%s counts it among the skills that only the user starts', (_name, text) => {
    const [who] = sentences(text).filter((s) => /\bstart only when you (type|name)\b/i.test(s));
    expect(who).toMatch(/`(\/?hewpin-)?triage`/);
  });

  it('the dogfood checklist has a check for it', () => {
    expect(lines(readRepoFile('docs/dogfood-checklist.md'), /^- \[ \] /, '/hewpin-triage')).not.toEqual([]);
  });

  it('the flow skill names it next to the other skills outside the loop', () => {
    expect(sectionOf(readSkill('flow'), 'Run')).toContain('/hewpin-triage');
  });
});

describe.each([
  ['the gates of the flow skill', () => sectionOf(readSkill('flow'), 'Gates: stop and wait for the user')],
  ['the stop list of the workflow doc', () => sectionOf(workflow, STOP_LIST)],
])('%s', (_name, list) => {
  it('names the source question of hewpin-triage', () => {
    expect(lines(list(), /^- /, 'hewpin-triage', /\bwhich issues\b|\bsource\b|\btracker\b/i)).not.toEqual([]);
  });

  it('names the pick question of hewpin-triage', () => {
    expect(lines(list(), /^- /, 'hewpin-triage', /\bsuggest/i)).not.toEqual([]);
  });
});
