import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lines, readContent, readSkill, repoPath } from './helpers.js';

const skills = readdirSync(repoPath('content/skills'));

/**
 * What Claude Code replaces in a skill started with extra words (string substitutions,
 * https://code.claude.com/docs/en/skills); a backslash in front does not count as safe.
 */
const REPLACED = /\$(?:\d|ARGUMENTS)/g;

describe('a skill started with extra words', () => {
  it('keeps its text: no skill holds $ followed by a digit, or $ARGUMENTS', () => {
    expect(skills).toContain('hewpin-review');
    const replaced = skills.flatMap((skill) =>
      (readContent(`skills/${skill}/SKILL.md`).match(REPLACED) ?? []).map((found) => `${skill}: ${found}`),
    );
    expect(replaced).toEqual([]);
  });
});

it('Review finds the picked minor findings with one state tool command and no shell filter', () => {
  const [step, ...others] = lines(readSkill('review'), /^\s*\*\*Picked minor findings\.\*\*/);
  expect(others).toEqual([]);
  const logCommands = [...step!.matchAll(/`([^`]*)`/g)]
    .map((span) => span[1]!)
    .filter((code) => /hewpin\.mjs"? log\b/.test(code));
  expect(logCommands).toEqual(['node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" log from-answer']);
});
