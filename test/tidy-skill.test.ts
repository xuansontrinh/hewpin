import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createTempGitRepo, lines, readSkill, runCli } from './helpers.js';

const skill = () => readSkill('tidy');
const afterSetup = () =>
  skill()
    .split('\n## Setup\n')[1]!
    .split(/\n(?=## )/)
    .slice(1)
    .join('\n');

describe('hewpin-tidy', () => {
  it('is installed by init, with the shared prompt it points to', () => {
    const repo = createTempGitRepo('lw-tidy-');
    const r = runCli(repo, ['init']);
    expect(r.exitCode, r.stderr).toBe(0);
    for (const base of ['.agents/skills', '.claude/skills']) {
      const path = join(repo, base, 'hewpin-tidy/SKILL.md');
      expect(existsSync(path), path).toBe(true);
      const text = readFileSync(path, 'utf8');
      expect(text).toMatch(/^name: hewpin-tidy$/m);
      expect(text).not.toContain('{{');
      expect(text).toContain('.agents/hewpin/prompts/instruction-files.md');
    }
    expect(existsSync(join(repo, '.agents/hewpin/prompts/instruction-files.md'))).toBe(true);
  });

  it('runs without a task and starts none', () => {
    expect(skill()).toMatch(/\bwithout (a|an active) task\b/i);
    expect(skill()).not.toMatch(/hewpin\.mjs" (start|stage)\b/);
  });

  it('runs the checks that need no model before it asks the four questions', () => {
    const report = afterSetup().indexOf('node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" instructions');
    expect(report).toBeGreaterThan(-1);
    expect(afterSetup().search(/\bfour questions\b/i)).toBeGreaterThan(report);
    expect(afterSetup()).toContain('`candidates`');
  });

  it('shows one list that keeps, moves, turns into a check, merges or deletes entries, each with a reason', () => {
    expect(
      lines(
        afterSetup(),
        /\bone\b.*\blist\b/i,
        /\bkeep\b/i,
        /\bmove\b/i,
        /\binto a check\b/i,
        /\bmerge\b/i,
        /\bdelete\b/i,
        /\breason\b/i,
      ),
    ).not.toEqual([]);
  });

  it('changes only the entries the user approved, after showing the list', () => {
    const list = afterSetup().search(/\bone\b[^\n]*\blist\b/i);
    expect(list).toBeGreaterThan(-1);
    expect(afterSetup().slice(list)).toMatch(/\bonly\b[^\n]*\bapproved\b/i);
  });

  it('never rewrites the whole file', () => {
    expect(afterSetup()).toMatch(/\bnever rewrites? the whole file\b/i);
  });
});
