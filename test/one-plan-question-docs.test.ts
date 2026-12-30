import { describe, expect, it } from 'vitest';
import { lines, readRepoFile, readSkill } from './helpers.js';
import { sectionOf } from './skill-text.js';

const workflow = readRepoFile('docs/workflow.md');
const benchmarking = readRepoFile('docs/benchmarking.md');
const gates = sectionOf(readSkill('flow'), 'Gates: stop and wait for the user');
const stops = sectionOf(workflow, 'Where Hewpin stops and waits for you');

const PAGES: [string, string][] = [
  ['docs/workflow.md', workflow],
  ...['docs/enforcement.md', 'docs/dogfood-checklist.md', 'GLOSSARY.md', 'content/prompts/glossary.md'].map(
    (file): [string, string] => [file, readRepoFile(file)],
  ),
  ['docs/benchmarking.md', benchmarking],
  ['the flow skill', readSkill('flow')],
];

describe.each(PAGES)('%s', (_page, text) => {
  it('does not say the user is asked about minor findings once per task', () => {
    expect(
      lines(text, /minor/i, /once per task|see them all(,)? once|not asked a second time|asked about once/i),
    ).toEqual([]);
  });

  it('names no second question that confirms the plan', () => {
    expect(text).not.toMatch(/final (plan )?confirmation/i);
  });
});

describe('the question about new minor findings', () => {
  it.each([
    ['the flow skill Gates list', gates, /^- /],
    ['the workflow doc stop list', stops, /^- /],
    ['the dogfood checklist', readRepoFile('docs/dogfood-checklist.md'), /^- \[ \]/],
    ['the glossary', readRepoFile('GLOSSARY.md'), /^- \*\*minor finding\*\*/],
    ['the installed glossary', readRepoFile('content/prompts/glossary.md'), /^- \*\*minor finding\*\*/],
  ])('comes after every final review with new ones, says %s', (_where, text, bullet) => {
    expect(lines(text, bullet, /minor finding/i, /\b(every|each)\b/i, /\bnew\b/i)).not.toEqual([]);
  });
});

describe('the one question about the plan', () => {
  it.each([
    ['the flow skill Gates list', gates],
    ['the workflow doc stop list', stops],
  ])('covers proposal and confirmation on %s', (_where, text) => {
    expect(lines(text, /^- /, /\b(one|single) question\b/i, /proposal/i, /confirm/i)).not.toEqual([]);
  });

  it('has one row on the benchmark answer sheet, with the fresh session answer on the second run', () => {
    const sheet = sectionOf(benchmarking, 'Answer sheet');
    const rows = lines(sheet, /^\|[^|]*(proposal\b|plan confirmation|plan question)/i);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/second run/i);
    expect(rows[0]).toMatch(/fresh session/i);
  });

  it('is told apart from the two questions behind earlier benchmark results', () => {
    expect(lines(benchmarking, /\btwo questions\b/i, /earlier|recorded|older/i, /plan|proposal|confirm/i)).not.toEqual(
      [],
    );
  });
});
