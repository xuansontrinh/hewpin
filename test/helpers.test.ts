import { describe, it, expect, vi, afterEach } from 'vitest';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const spawned = vi.hoisted(() => ({ envs: [] as Array<Record<string, string | undefined>> }));
vi.mock('node:child_process', async (orig) => {
  const actual = await orig<typeof import('node:child_process')>();
  return {
    ...actual,
    spawnSync: ((cmd: string, args: readonly string[], options: any) => {
      spawned.envs.push(options?.env ?? {});
      return actual.spawnSync(cmd, args as string[], options);
    }) as typeof actual.spawnSync,
  };
});

import { createTempGitRepo, docPages, runCli } from './helpers.js';
import { makeBareRepo, runHp } from './hooks/helpers.js';

const last = () => spawned.envs[spawned.envs.length - 1];

it('the doc pages the wording scans read include those in docs/agents/', () => {
  expect(docPages().filter((page) => page.startsWith('docs/agents/'))).not.toEqual([]);
});

describe('test helpers home isolation', () => {
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('runCli sets HOME and USERPROFILE to the same isolated home', () => {
    const repo = createTempGitRepo('hp-h-');
    const realish = mkdtempSync(join(tmpdir(), 'hp-real-'));
    process.env.HOME = realish;
    process.env.USERPROFILE = realish;
    runCli(repo, ['--help']);
    const env = last();
    expect(env.HOME).toBeTruthy();
    expect(env.USERPROFILE).toBe(env.HOME);
    expect(env.HOME).not.toBe(realish);
  });

  it('runCli honors opts.home for both variables', () => {
    const repo = createTempGitRepo('hp-h-');
    const home = mkdtempSync(join(tmpdir(), 'hp-given-'));
    runCli(repo, ['--help'], { home });
    expect(last().HOME).toBe(home);
    expect(last().USERPROFILE).toBe(home);
  });

  it('init --global leaves the real home untouched', () => {
    const repo = createTempGitRepo('hp-h-');
    const realish = mkdtempSync(join(tmpdir(), 'hp-real-'));
    process.env.HOME = realish;
    process.env.USERPROFILE = realish;
    runCli(repo, ['init', '--global']);
    expect(readdirSync(realish)).toEqual([]);
    expect(last().USERPROFILE).not.toBe(realish);
  });

  it('runHp without env gets an isolated HOME and USERPROFILE', () => {
    const repo = makeBareRepo();
    const realish = mkdtempSync(join(tmpdir(), 'hp-real-'));
    process.env.HOME = realish;
    process.env.USERPROFILE = realish;
    runHp(repo, ['status']);
    const env = last();
    expect(env.HOME).toBeTruthy();
    expect(env.USERPROFILE).toBe(env.HOME);
    expect(env.HOME).not.toBe(realish);
  });

  it('runHp keeps explicitly passed env values', () => {
    const repo = makeBareRepo();
    const home = mkdtempSync(join(tmpdir(), 'hp-given-'));
    runHp(repo, ['status'], undefined, { HOME: home, USERPROFILE: home });
    expect(last().HOME).toBe(home);
    expect(last().USERPROFILE).toBe(home);
  });
});
