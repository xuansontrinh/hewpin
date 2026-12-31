import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentRoot } from '../src/core/content.js';
import { readSkill } from './helpers.js';

const skillsDir = join(contentRoot(), 'skills');
const allSkills = readdirSync(skillsDir).map((d) => ({
  name: d,
  text: readSkill(d.replace('hewpin-', '')),
}));
const setupOf = (name: string) => readSkill(name).split('## Setup')[1]!.split('\n## ')[0]!;

describe('stage skills read their state with one brief call', () => {
  it.each(['test', 'build', 'review', 'done'])('%s setup calls brief once and not dir, status or config', (stage) => {
    const setup = setupOf(stage);
    expect(setup.split('hewpin.mjs" brief').length - 1).toBe(1);
    expect(setup).not.toMatch(/hewpin\.mjs" (dir|status|config)\b/);
  });

  it.each([
    ['test', 'tester'],
    ['build', 'implementer'],
    ['review', 'reviewer'],
  ])('%s setup passes its own role to brief', (stage, role) => {
    expect(setupOf(stage)).toContain(`hewpin.mjs" brief ${role}`);
  });
});

describe('stage skills leave the task header stage to hewpin.mjs', () => {
  it.each(allSkills)('$name does not tell the agent to set the stage line by hand', ({ text }) => {
    expect(text).not.toMatch(/set `stage: [^`]*`/);
    expect(text).not.toContain('`stage: <plan|test>`');
    expect(text).not.toMatch(/for plan also `plan: draft`/);
  });

  it.each(['test', 'build', 'review', 'done'])(
    '%s tells the agent what to do when the header was not updated',
    (stage) => {
      expect(readSkill(stage)).toContain('"header": false');
    },
  );
});

describe('subagent spawns take effort from brief', () => {
  it('build, test and review no longer call the effort command for their spawn', () => {
    expect(readSkill('build')).not.toMatch(/hewpin\.mjs" effort implementer/);
    expect(readSkill('test')).not.toMatch(/hewpin\.mjs" effort tester/);
    const spawn = readSkill('review')
      .split('\n')
      .find((l) => l.includes('Blind pass.**'))!;
    expect(spawn).toContain('`effort`');
    expect(spawn).not.toMatch(/hewpin\.mjs" effort reviewer/);
  });

  it('build, test and review still fall back to spawning without effort', () => {
    for (const s of ['build', 'test', 'review']) expect(readSkill(s)).toMatch(/spawn rejects `effort`/);
  });
});
