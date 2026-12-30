import { describe, expect, it } from 'vitest';
import { CLAUDE_AND_PI_SETTING, description, frontmatter, install, INSTALLS } from './skill-start-helpers.js';
import { itemsWith, sentencesWith, skill } from './triage-text.js';

describe('hewpin-triage', () => {
  it('says in its description to use it only when the user names it', () => {
    expect(description(skill())).toMatch(/\bonly when the user names\b/i);
    expect(description(skill())).not.toMatch(/\bhewpin skill\b/i);
  });

  it.each(INSTALLS)('is installed by init %s for claude code, codex and pi', (_where, forUser) => {
    const installed = install(forUser);

    // Claude Code reads .claude/skills; Codex and pi read .agents/skills.
    for (const base of ['.claude/skills', '.agents/skills']) {
      const text = installed(`${base}/hewpin-triage/SKILL.md`);
      expect(frontmatter(text), base).toMatch(CLAUDE_AND_PI_SETTING);
      expect(text, base).not.toContain('{{');
    }
  });
});

describe('the source question of hewpin-triage', () => {
  it('is one question that offers own tasks, GitHub issues and another tracker', () => {
    expect(
      itemsWith(/\bone question\b/i, /\bown\b[^,;.]*\btasks\b/i, /\bGitHub issues\b/, /\banother tracker\b/i),
    ).not.toEqual([]);
  });

  it('is skipped when a hint makes the source clear', () => {
    expect(
      sentencesWith(/\bhint\b/i, /\bclear\b/i, /\bskips?\b|\bunless\b|\bno question\b|\b(do not|don't|without) ask/i),
    ).not.toEqual([]);
  });

  it('is still asked when a hint does not name the source', () => {
    expect(
      sentencesWith(
        /\bhint\b/i,
        /\bsource\b/i,
        /\bask|\bquestion\b/i,
        /\bunless\b|\bdoes(n't| not)\b|\bstill\b|\bonly (when|if)\b|\bwithout\b/i,
      ),
    ).not.toEqual([]);
  });

  it('leaves any other limit in the hint to narrow the list', () => {
    expect(itemsWith(/\bhint\b/i, /\bonly bugs\b/i, /\bnarrow|\blimit|\bfilter/i)).not.toEqual([]);
  });
});
