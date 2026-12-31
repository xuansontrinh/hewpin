import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../src/core/config.js';
import { git, makeBareRepo, runHp } from './helpers.js';
import { readContent } from '../helpers.js';

const TASK = 'tasks/2026-11-08-x.md';
const emptyHome = () => realpathSync(mkdtempSync(join(tmpdir(), 'hp-home-')));
const homeEnv = (h: string) => ({ HOME: h, USERPROFILE: h });

describe('hewpin.mjs lazy .hewpin creation', () => {
  it('content/hooks/default-config.json equals DEFAULT_CONFIG', () => {
    const json = JSON.parse(readContent('hooks/default-config.json'));
    expect(json).toEqual(DEFAULT_CONFIG);
  });

  it('dir prints null when .hewpin is absent', () => {
    const repo = makeBareRepo();
    const r = runHp(repo, ['dir']);
    expect(r.code).toBe(0);
    expect(r.stdout.trim()).toBe('null');
    expect(existsSync(join(repo, '.hewpin'))).toBe(false);
  });

  it('status without .hewpin inside git reports no active task', () => {
    const repo = makeBareRepo();
    const r = runHp(repo, ['status']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('no active task');
    expect(existsSync(join(repo, '.hewpin'))).toBe(false);
  });

  it('start scaffolds .hewpin with self-ignoring .gitignore, tasks/, state/ and default config', () => {
    const repo = makeBareRepo();
    const r = runHp(repo, ['start', TASK], undefined, homeEnv(emptyHome()));
    expect(r.code, r.stderr).toBe(0);
    const hp = join(repo, '.hewpin');
    expect(readFileSync(join(hp, '.gitignore'), 'utf8')).toBe('*\n');
    expect(statSync(join(hp, 'tasks')).isDirectory()).toBe(true);
    expect(statSync(join(hp, 'state')).isDirectory()).toBe(true);
    expect(JSON.parse(readFileSync(join(hp, 'config.json'), 'utf8'))).toEqual(DEFAULT_CONFIG);
    expect(git(repo, ['status', '--porcelain'])).toBe('');
    expect(runHp(repo, ['dir']).stdout.trim()).toBe(hp);
  });

  it('start seeds config.json from ~/.config/hewpin/config.json when present', () => {
    const repo = makeBareRepo();
    const home = emptyHome();
    mkdirSync(join(home, '.config/hewpin'), { recursive: true });
    const mine = '{ "maxFixRounds": 7 }\n';
    writeFileSync(join(home, '.config/hewpin/config.json'), mine);
    expect(runHp(repo, ['start', TASK], undefined, homeEnv(home)).code).toBe(0);
    expect(readFileSync(join(repo, '.hewpin/config.json'), 'utf8')).toBe(mine);
  });

  it('start from a linked worktree scaffolds its own .hewpin without a config', () => {
    const repo = makeBareRepo();
    const wt = join(realpathSync(mkdtempSync(join(tmpdir(), 'hp-wt-'))), 'wt');
    git(repo, ['worktree', 'add', '-q', '-b', 'feat', wt]);
    expect(runHp(wt, ['start', TASK], undefined, homeEnv(emptyHome())).code).toBe(0);
    expect(existsSync(join(wt, '.hewpin/.gitignore'))).toBe(true);
    expect(existsSync(join(wt, '.hewpin/config.json'))).toBe(false);
    expect(existsSync(join(repo, '.hewpin'))).toBe(false);
  });
});
