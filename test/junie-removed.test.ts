import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeFiles } from './check-cost-helpers.js';
import { createTempGitRepo, readJson, runCli } from './helpers.js';

const newHome = () => mkdtempSync(join(tmpdir(), 'hp-home-'));
const filesIn = (dir: string) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((path) => !/^\.git(?:$|[\\/])/.test(path))
    .sort();

describe('a new install', () => {
  it.each([
    ['in a repository', [], '.hewpin'],
    ['with --global', ['--global'], '.config/hewpin'],
  ])('%s creates no .junie folder or file and records none', (_name, flags, hewpin) => {
    const repo = createTempGitRepo();
    const home = newHome();
    const r = runCli(repo, ['init', ...flags], { home, input: 'y\n' });
    expect(r.exitCode, r.stderr).toBe(0);
    expect([...filesIn(repo), ...filesIn(home)].filter((path) => path.includes('.junie'))).toEqual([]);
    const manifest = readJson(join(flags.length ? home : repo, hewpin, 'manifest.json'));
    expect(manifest.files.length).toBeGreaterThan(0);
    expect(JSON.stringify(manifest)).not.toContain('.junie');
  });
});

describe('update over an install that has the Junie agent files and hooks', () => {
  const AGENTS = ['scout', 'tester', 'implementer', 'reviewer'].map((role) => `.junie/agents/hewpin-${role}.md`);
  const AGENT_TEXT = 'an agent file of an earlier version\n';
  // Compact and without a final newline, so any rewrite changes the bytes.
  const JUNIE_CONFIG = JSON.stringify({
    mine: 1,
    hooks: {
      Stop: [{ hooks: [{ type: 'command', command: 'node "/x/.agents/hewpin/hooks/stop-gate.mjs"' }] }],
    },
  });

  function olderInstall(): string {
    const repo = createTempGitRepo();
    const r = runCli(repo, ['init']);
    expect(r.exitCode, r.stderr).toBe(0);
    writeFiles(repo, {
      ...Object.fromEntries(AGENTS.map((path) => [path, AGENT_TEXT])),
      '.junie/config.json': JUNIE_CONFIG,
    });

    const manifestPath = join(repo, '.hewpin/manifest.json');
    const manifest = readJson(manifestPath);
    const sha256 = createHash('sha256').update(AGENT_TEXT).digest('hex');
    const notJunie = (path: string) => !path.startsWith('.junie/');
    manifest.files = [
      ...manifest.files.filter((f: { path: string }) => notJunie(f.path)),
      ...AGENTS.map((path) => ({ path, sha256 })),
    ];
    manifest.config = [
      ...manifest.config.filter((c: { file: string }) => notJunie(c.file)),
      { file: '.junie/config.json', kind: 'junie-hooks' },
    ];
    manifest.options.experimental = ['junie-hooks'];
    writeFileSync(manifestPath, JSON.stringify(manifest));

    const configPath = join(repo, '.hewpin/config.json');
    const config = readJson(configPath);
    config.models.junie = { scout: 'opus', tester: 'sonnet', implementer: 'sonnet', reviewer: 'gpt' };
    writeFileSync(configPath, JSON.stringify(config));
    return repo;
  }

  it('deletes the agent files, keeps the Junie config.json byte for byte and drops the experimental list', () => {
    const repo = olderInstall();
    const r = runCli(repo, ['update'], { input: '' });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(AGENTS.filter((path) => existsSync(join(repo, path)))).toEqual([]);
    expect(readFileSync(join(repo, '.junie/config.json'), 'utf8')).toBe(JUNIE_CONFIG);
    expect(readJson(join(repo, '.hewpin/manifest.json')).options).not.toHaveProperty('experimental');
  });

  it('keeps an edited agent and its ownership record across repeated declined deletions', () => {
    const repo = olderInstall();
    const file = join(repo, AGENTS[0]!);
    writeFileSync(file, 'my instructions');
    for (let i = 0; i < 2; i++) {
      const result = runCli(repo, ['update'], { input: 'n\n' });
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.stdout).toContain(`${file} is no longer shipped`);
      expect(readFileSync(file, 'utf8')).toBe('my instructions');
    }
  });

  it('prints no error or warning about Junie, junie-hooks or models.junie', () => {
    const r = runCli(olderInstall(), ['update'], { input: '' });
    expect(r.exitCode, r.stderr).toBe(0);
    const problems = [...r.stderr.split('\n'), ...r.stdout.split('\n').filter((line) => /^[⚠✖]/.test(line))];
    expect(problems.filter((line) => /junie|experimental/i.test(line))).toEqual([]);
  });
});

describe('the removed --experimental option', () => {
  const VALUES = ['junie-hooks', 'all', ''];
  const refused = (repo: string, home: string, args: string[]) => {
    const r = runCli(repo, args, { home });
    expect(r.exitCode).toBe(1);
    expect(r.stderr).toContain("Unknown option '--experimental'");
  };

  it.each(VALUES)('init with --experimental "%s" is an unknown option and writes nothing', (value) => {
    const repo = createTempGitRepo();
    const home = newHome();
    refused(repo, home, ['init', '--experimental', value]);
    expect(filesIn(repo)).toEqual([]);
    expect(filesIn(home)).toEqual([]);
  });

  it.each(VALUES)('update with --experimental "%s" is an unknown option and writes nothing', (value) => {
    const repo = createTempGitRepo();
    expect(runCli(repo, ['init']).exitCode).toBe(0);
    // A file that an accepted update would write again.
    rmSync(join(repo, '.agents/skills/hewpin-flow/SKILL.md'));
    const manifestPath = join(repo, '.hewpin/manifest.json');
    const before = [filesIn(repo), readFileSync(manifestPath, 'utf8')];
    refused(repo, newHome(), ['update', '--experimental', value]);
    expect([filesIn(repo), readFileSync(manifestPath, 'utf8')]).toEqual(before);
  });

  it('is not listed by --help', () => {
    const r = runCli(createTempGitRepo(), ['--help']);
    expect(r.exitCode, r.stderr).toBe(0);
    expect(r.stdout).toContain('--profile');
    expect(r.stdout).not.toContain('--experimental');
  });
});
