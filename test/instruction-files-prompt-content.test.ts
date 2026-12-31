import { describe, expect, it } from 'vitest';
import { lines, readContent, readSkill } from './helpers.js';
import { itemsOf, sectionOf } from './skill-text.js';

const POINTER = '{{HEWPIN_HOME}}/prompts/instruction-files.md';
const sharedPrompt = () => readContent('prompts/instruction-files.md');
const oneLine = (text: string) => text.replace(/\s+/g, ' ');

describe('the shared prompt for instruction files', () => {
  it('asks four questions in order, and the first yes decides', () => {
    const questions = itemsOf(sharedPrompt()).filter((item) => /^\d\. /.test(item));
    expect(questions.slice(0, 4).map(oneLine)).toEqual([
      expect.stringMatching(/^1\. .*\bcode\b.*\b(leave it out|link)\b/i),
      expect.stringMatching(/^2\. .*\bevery time\b.*\btest\b.*\blint rule\b.*\bhook\b/i),
      expect.stringMatching(/^3\. .*\b(area|situation)\b.*<topic>\.md.*\bRead\b.*\bwhen\b/i),
      expect.stringMatching(/^4\. .*\bentry\b.*`AGENTS\.md`.*\breason\b/i),
    ]);
    expect(sharedPrompt()).toMatch(/\bfirst yes decides\b/i);
  });

  it('takes a lesson only from a mistake that cost real work or was corrected before', () => {
    expect(oneLine(sharedPrompt())).toMatch(/\bcost real work\b[^.]*\bcorrected before\b/i);
  });

  it('fits a lesson in by extending or replacing an entry, using the topic doc, or adding a line', () => {
    expect(oneLine(sharedPrompt())).toMatch(
      /\bextend\b[^.]*\bentry\b[^.]*\breplace\b[^.]*\bdoc\b[^.]*\btopic\b[^.]*\badd\b[^.]*\bline\b/i,
    );
  });

  it('gives every entry in a cleanup one of five outcomes with a reason', () => {
    expect(
      lines(sharedPrompt(), /\bkeep\b/i, /\bmove\b/i, /\binto a check\b/i, /\bmerge\b/i, /\bdelete\b/i, /\breason\b/i),
    ).not.toEqual([]);
  });

  it('changes single entries after approval and never rewrites the whole file', () => {
    expect(sharedPrompt()).toMatch(/\bsingle entries\b/i);
    expect(sharedPrompt()).toMatch(/\bnever rewrites? the whole file\b/i);
    expect(lines(sharedPrompt(), /\bapprove[sd]?\b/i, /\bbefore\b|\bonly\b/i)).not.toEqual([]);
  });

  it('only offers a cleanup when Hewpin did not write the file', () => {
    expect(lines(sharedPrompt(), /\bhewpin did not write\b/i, /\bonly offers?\b/i)).not.toEqual([]);
  });
});

describe('the skills that use the shared prompt', () => {
  it('Done points to it where it proposes knowledge', () => {
    expect(sectionOf(readSkill('done'), '1. Knowledge (AGENTS.md)')).toContain(POINTER);
  });

  it('flow points to it where it writes the notes for Done', () => {
    expect(lines(readSkill('flow'), 'section "Notes for Done" --append', POINTER)).toHaveLength(1);
  });

  it('hewpin-tidy points to it', () => {
    expect(readSkill('tidy')).toContain(POINTER);
  });

  it.each(['done', 'flow', 'tidy'])('%s does not copy its text', (name) => {
    const sentences = sharedPrompt()
      .split(/(?<=[.:;?!])\s+|\n/)
      .filter((sentence) => sentence.split(/\s+/).length >= 8);
    expect(sentences).not.toEqual([]);
    const skill = readSkill(name);
    expect(sentences.filter((sentence) => skill.includes(sentence))).toEqual([]);
    expect(skill).not.toContain('<topic>.md');
  });
});
