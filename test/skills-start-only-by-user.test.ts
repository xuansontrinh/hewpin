import { describe, expect, it } from 'vitest';
import { listContent } from '../src/core/content.js';
import { readContent, readSkill } from './helpers.js';
import { CLAUDE_AND_PI_SETTING, description, frontmatter, install, INSTALLS } from './skill-start-helpers.js';

const USER_ONLY = ['flow', 'fix', 'explore', 'triage'];
const CALLABLE = ['plan', 'test', 'build', 'review', 'done', 'park', 'tidy'];
const ROLES = ['scout', 'tester', 'implementer', 'reviewer'];

const CODEX_SETTING = /^policy:\n(?:[ \t]+.*\n)*?[ \t]+allow_implicit_invocation: false$/m;
const codexFile = (skill: string) => `hewpin-${skill}/agents/openai.yaml`;

describe.each(USER_ONLY)('the %s skill', (skill) => {
  it('can be started only by the user in claude code and pi', () => {
    expect(frontmatter(readSkill(skill))).toMatch(CLAUDE_AND_PI_SETTING);
  });

  it('can be started only by the user in codex', () => {
    expect(listContent('skills')).toContain(codexFile(skill));
    expect(readContent(`skills/${codexFile(skill)}`)).toMatch(CODEX_SETTING);
  });
});

describe.each(CALLABLE)('the %s skill', (skill) => {
  it('stays callable by a Hewpin skill and says it is only for hewpin', () => {
    const text = readSkill(skill);
    expect(frontmatter(text)).not.toContain('disable-model-invocation');
    expect(listContent('skills')).not.toContain(codexFile(skill));
    expect(description(text)).toMatch(/\bonly when\b/i);
    expect(description(text)).toMatch(/\bthe user names\b/i);
    expect(description(text)).toMatch(/\bhewpin skill\b/i);
  });
});

it.each(ROLES)('the %s helper is described as only for Hewpin skills', (role) => {
  expect(description(readContent(`agents/${role}.md`))).toMatch(/(?<![-\w])only\b[^.]*\bhewpin(['’]s)? skills?\b/i);
});

describe('an install', () => {
  it.each(INSTALLS)('%s keeps the settings that leave starting to the user', (_where, forUser) => {
    const installed = install(forUser);

    for (const skill of USER_ONLY) {
      expect(frontmatter(installed(`.claude/skills/hewpin-${skill}/SKILL.md`))).toMatch(CLAUDE_AND_PI_SETTING);
      expect(installed(`.agents/skills/${codexFile(skill)}`)).toMatch(CODEX_SETTING);
    }
  });
});
