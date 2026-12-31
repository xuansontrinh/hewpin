import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROFILES, resolveProfile } from '../src/core/profiles.js';
import { DEFAULT_CONFIG, readConfig } from '../src/core/config.js';
import { readContent } from './helpers.js';

const cfg = (obj: unknown) => {
  const p = join(mkdtempSync(join(tmpdir(), 'hp-prof-')), 'config.json');
  writeFileSync(p, JSON.stringify(obj));
  return p;
};
const R = ['scout', 'tester', 'implementer', 'reviewer'] as const;
const E = (a: string, b: string, c: string, d: string) => ({ scout: a, tester: b, implementer: c, reviewer: d });
const MATRIX: Record<string, Record<string, string>> = {
  lean: E('low', 'low', 'low', 'medium'),
  balanced: E('medium', 'medium', 'medium', 'high'),
  thorough: E('high', 'high', 'high', 'high'),
  deep: E('xhigh', 'xhigh', 'xhigh', 'xhigh'),
};

describe('profiles table', () => {
  it('PROFILES holds the four matrices', () => {
    expect(Object.keys(PROFILES).sort()).toEqual(Object.keys(MATRIX).sort());
    for (const [n, m] of Object.entries(MATRIX)) {
      for (const r of R) expect((PROFILES as any)[n][r]).toBe(m[r]);
    }
  });
  it.each(Object.keys(MATRIX))('resolveProfile(%s) returns its efforts', (n) => {
    expect(resolveProfile(n)).toMatchObject(MATRIX[n]!);
  });
  it('resolveProfile throws on unknown name, listing allowed values', () => {
    expect(() => resolveProfile('bogus')).toThrow(/lean/);
    expect(() => resolveProfile('bogus')).toThrow(/deep/);
    expect(() => resolveProfile('bogus')).toThrow(/bogus/);
  });
});

describe('readConfig(path, profile)', () => {
  it.each(Object.keys(MATRIX))('profile %s applies to claude and cross-agent reviewer', (n) => {
    const c = readConfig(cfg({}), n) as any;
    expect(c.models.claude.effort).toEqual(MATRIX[n]);
    expect(c.models.crossAgentReviewer.effort.claude).toBe(MATRIX[n]!.reviewer);
  });
  it('per-role effort keys in the file are ignored, even invalid ones', () => {
    const file = {
      models: {
        claude: { effort: { scout: 'bogus' } },
        crossAgentReviewer: { effort: { claude: 'bogus' } },
      },
    };
    for (const prof of ['deep', 'lean', undefined]) {
      const c = readConfig(cfg(file), prof) as any;
      const want = MATRIX[prof ?? 'balanced']!;
      expect(c.models.claude.effort).toEqual(want);
      expect(c.models.crossAgentReviewer.effort).toEqual({ claude: want.reviewer });
    }
  });
  it('profile applies to a missing config file', () => {
    expect((readConfig('/nonexistent/config.json', 'lean') as any).models.claude.effort.reviewer).toBe('medium');
  });
  it('no profile equals today defaults (balanced)', () => {
    const c = readConfig(cfg({})) as any;
    expect(c.models.claude.effort).toEqual(MATRIX.balanced);
    expect(c.models.crossAgentReviewer.effort).toEqual({ claude: 'high' });
  });
  it('profile does not change codex models', () => {
    const c = readConfig(cfg({ models: { codex: { reviewer: 'gpt-x' } } }), 'thorough') as any;
    expect(c.models.codex.reviewer).toBe('gpt-x');
    expect(c.models.codex.scout).toBe(DEFAULT_CONFIG.models.codex.scout);
    expect((readConfig(cfg({}), 'deep') as any).models.codex.tester).toBe(DEFAULT_CONFIG.models.codex.tester);
  });
  it('unknown profile argument throws naming allowed values', () => {
    expect(() => readConfig(cfg({}), 'bogus')).toThrow(/bogus/);
    expect(() => readConfig(cfg({}), 'bogus')).toThrow(/thorough/);
  });
  it('a profile key in config.json is not read (no config key)', () => {
    const c = readConfig(cfg({ profile: 'deep' })) as any;
    expect(c.models.claude.effort).toEqual(MATRIX.balanced);
    expect(() => readConfig(cfg({ profile: 'bogus' }))).not.toThrow();
  });
  it('profile does not change models', () => {
    const c = readConfig(cfg({}), 'deep') as any;
    expect(c.models.claude.scout).toBe(DEFAULT_CONFIG.models.claude.scout);
    expect(c.models.codex.reviewer).toBe(DEFAULT_CONFIG.models.codex.reviewer);
  });
});

describe('defaults carry no efforts; config efforts are explicit', () => {
  const noEffort = (c: any) => {
    expect(c.models.claude.effort).toBeUndefined();
    expect(c.models.codex.effort).toBeUndefined();
    expect(c.models.crossAgentReviewer.effort).toBeUndefined();
  };
  it('DEFAULT_CONFIG has no per-role effort maps', () => {
    noEffort(DEFAULT_CONFIG);
  });
  it('default-config.json has no effort maps and equals DEFAULT_CONFIG', () => {
    const j = JSON.parse(readContent('hooks/default-config.json'));
    noEffort(j);
    expect(j).toEqual(DEFAULT_CONFIG);
  });
  it('readConfig with no profile yields balanced for claude and cross-agent reviewer', () => {
    for (const c of [readConfig(cfg({})), readConfig('/nonexistent/config.json')] as any[]) {
      expect(c.models.claude.effort).toEqual(MATRIX.balanced);
      expect(c.models.crossAgentReviewer.effort).toEqual({ claude: 'high' });
    }
  });
  it('a config effort equal to a default value does not change the profile result', () => {
    const c = readConfig(
      cfg({
        models: {
          claude: { effort: { scout: 'medium', reviewer: 'high' } },
          crossAgentReviewer: { effort: { claude: 'high' } },
        },
      }),
      'deep',
    ) as any;
    expect(c.models.claude.effort).toEqual(MATRIX.deep);
    expect(c.models.crossAgentReviewer.effort.claude).toBe('xhigh');
  });
});
