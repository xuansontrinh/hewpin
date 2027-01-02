import { describe, expect, it } from 'vitest';
import { docSection } from './docs-text.js';
import { lines, readRepoFile } from './helpers.js';
import { itemsOf } from './skill-text.js';

const GUIDELINES = 'docs/writing-documentation-guidelines.md';

describe('writing guidelines', () => {
  const guidelines = readRepoFile(GUIDELINES);

  it('cite the two README guides in place of the dead link', () => {
    expect(guidelines).toContain(
      'https://www.daytona.io/dotfiles/how-to-write-4000-stars-github-readme-for-your-project',
    );
    expect(guidelines).toContain(
      'https://dev.to/ofershap/8-readme-mistakes-killing-your-github-stars-and-how-to-fix-them-ong',
    );
    expect(guidelines).not.toContain('art-of-readme');
  });

  it('list the README parts in the order the README has them', () => {
    const list = itemsOf(docSection(GUIDELINES, 'Structure of the README'))
      .filter((item) => /^\d+\. /.test(item))
      .join('\n');
    const parts = ['[Bb]adges', 'Support', '[Dd]emo', 'Why', 'Quick start', 'How it works', '[Cc]ompar', 'FAQ'];
    expect(list).toMatch(new RegExp(parts.join('[\\s\\S]*')));
  });

  it('give the command that records the demo again', () => {
    expect(guidelines).toContain('node scripts/record-demo.mjs');
  });
});

it('the docs entry for agents names the demo, the comparison and the FAQ', () => {
  const [entry] = lines(readRepoFile('docs/agents/wording-and-docs.md'), /^- Docs \(/);
  for (const part of [/\bdemo\b/i, /\bcomparison\b/i, /\bFAQ\b/]) expect(entry).toMatch(part);
});
