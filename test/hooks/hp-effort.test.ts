import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROFILES } from '../../src/core/profiles.js';
import { DEFAULT_CONFIG } from '../../src/core/config.js';
import { makeRepo, runHp } from './helpers.js';
import { readContent } from '../helpers.js';

const TASK = 'tasks/2026-11-09-x.md';
const ROLES = ['scout', 'tester', 'implementer', 'reviewer'] as const;

function setup(opts: { config?: object; header?: string; manifestProfile?: string }): string {
  const repo = makeRepo();
  if (opts.manifestProfile) {
    const mp = join(repo, '.hewpin/manifest.json');
    const m = existsSync(mp) ? JSON.parse(readFileSync(mp, 'utf8')) : { files: {} };
    m.options = { ...(m.options ?? {}), hook: true, symlink: true, profile: opts.manifestProfile };
    writeFileSync(mp, JSON.stringify(m));
  }
  if (opts.config) writeFileSync(join(repo, '.hewpin/config.json'), JSON.stringify(opts.config));
  writeFileSync(
    join(repo, '.hewpin', TASK),
    `# T\n\nstatus: active\nstage: plan\n${opts.header ? opts.header + '\n' : ''}\n## Goal\n\nx\n`,
  );
  expect(runHp(repo, ['start', TASK]).code).toBe(0);
  return repo;
}

describe('hewpin.mjs effort', () => {
  it('task profile header wins over the manifest profile', () => {
    const repo = setup({ manifestProfile: 'lean', header: 'profile: deep' });
    for (const r of ROLES) expect(runHp(repo, ['effort', r]).stdout.trim()).toBe((PROFILES as any).deep[r]);
  });
  it('falls back to the manifest recorded profile', () => {
    const repo = setup({ manifestProfile: 'thorough' });
    expect(runHp(repo, ['effort', 'scout']).stdout.trim()).toBe('high');
    expect(runHp(repo, ['effort', 'reviewer']).stdout.trim()).toBe('high');
  });
  it('a config.json profile key is ignored', () => {
    const repo = setup({ config: { profile: 'deep' } });
    expect(runHp(repo, ['effort', 'scout']).stdout.trim()).toBe('medium');
  });
  it('no header and no manifest profile is balanced', () => {
    const repo = setup({ config: {} });
    expect(runHp(repo, ['effort', 'tester']).stdout.trim()).toBe('medium');
    expect(runHp(repo, ['effort', 'reviewer']).stdout.trim()).toBe('high');
  });
  it('mirrored table in content/hooks equals PROFILES', async () => {
    const mod: any = await import(resolve(__dirname, '../../content/hooks/lib.mjs')).catch(() => ({}));
    const mirrored =
      mod.PROFILES ?? (await import(resolve(__dirname, '../../content/hooks/hewpin.mjs')).catch(() => ({}))).PROFILES;
    expect(mirrored).toEqual(PROFILES);
  });
  it('default-config.json has no effort maps', () => {
    const j = JSON.parse(readContent('hooks/default-config.json'));
    for (const t of ['claude', 'codex', 'crossAgentReviewer']) expect(j.models[t].effort).toBeUndefined();
  });
  it('scaffolded config.json (hewpin.mjs start) carries no effort maps and effort still resolves to balanced', () => {
    const repo = setup({});
    const j = JSON.parse(readFileSync(join(repo, '.hewpin/config.json'), 'utf8'));
    for (const t of ['claude', 'codex', 'crossAgentReviewer']) expect(j.models?.[t]?.effort).toBeUndefined();
    expect(runHp(repo, ['effort', 'scout']).stdout.trim()).toBe('medium');
  });
  it('default-config.json equals DEFAULT_CONFIG', () => {
    expect(JSON.parse(readContent('hooks/default-config.json'))).toEqual(DEFAULT_CONFIG);
  });
});
