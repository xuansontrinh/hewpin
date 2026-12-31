import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { addWorktree } from './checkout-name-helpers.js';
import { readJson, readRepoFile, runCli } from './helpers.js';
import { git, makeBareRepo } from './hooks/helpers.js';
import { MODES, piTarget } from './pi-install-helpers.js';

const skill = '.agents/skills/hewpin-flow/SKILL.md';
const tool = 'hooks/hewpin.mjs';

it('ships only the hewpin executable and needs no runtime dependencies', () => {
  const pkg = JSON.parse(readRepoFile('package.json'));
  const lock = JSON.parse(readRepoFile('package-lock.json'));
  expect(pkg.name).toBe('hewpin');
  expect(pkg.bin).toEqual({ hewpin: './dist/cli.js' });
  expect(pkg.repository.url).toMatch(/github\.com[/:]xuansontrinh\/hewpin(?:\.git)?$/);
  expect(pkg.dependencies ?? {}).toEqual({});
  expect(pkg.optionalDependencies ?? {}).toEqual({});
  expect(lock.name).toBe(pkg.name);
  expect(lock.packages['']).toMatchObject({ name: pkg.name, version: pkg.version });
  expect(lock.packages[''].bin).toEqual({ hewpin: 'dist/cli.js' });
  const help = runCli(makeBareRepo(), ['--help']);
  expect(help.exitCode, help.stderr).toBe(0);
  expect(help.stdout).toContain('hewpin init');
  expect(help.stdout).not.toMatch(/\bloopwright (init|update|uninstall)\b/);
});

it.each(MODES)('a %s install previews Hewpin paths without writing to the checkout or home', (mode) => {
  const { repo, home, run } = piTarget(mode, makeBareRepo());
  const before = readdirSync(repo);
  const preview = run(['init', '--dry-run']);
  const tools = mode === 'repo' ? join(repo, '.agents/hewpin') : join(home, '.config/hewpin');
  for (const path of [join(tools, tool), join(mode === 'repo' ? repo : home, skill)])
    expect(preview.includes(path), path).toBe(true);
  expect(readdirSync(repo)).toEqual(before);
  expect(readdirSync(home)).toEqual([]);
});

it.each(MODES)('repeat %s updates and uninstall keep user settings and remove only installed files', (mode) => {
  const { repo, home, run, dir } = piTarget(mode, makeBareRepo());
  const local = mode === 'repo';
  const root = local ? repo : home;
  const tools = join(root, local ? '.agents/hewpin' : '.config/hewpin');
  const manifest = join(root, local ? '.hewpin' : '.config/hewpin', 'manifest.json');
  const claude = join(root, '.claude/settings.json');
  const codex = join(root, '.codex/config.toml');
  const settings = { model: 'mine', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } };
  const toml = '# my settings\nmodel = "mine"\n';
  mkdirSync(join(root, '.claude'));
  mkdirSync(join(root, '.codex'));
  writeFileSync(claude, JSON.stringify(settings));
  writeFileSync(codex, toml);
  run(['init', '--profile', 'deep']);
  expect(existsSync(manifest), manifest).toBe(true);
  const installed = join(root, skill);
  const original = readFileSync(installed, 'utf8');
  const link = join(root, '.claude/skills');
  expect(lstatSync(link).isSymbolicLink()).toBe(local);
  expect(readFileSync(join(link, 'hewpin-flow/SKILL.md'), 'utf8')).toBe(original);
  expect(existsSync(join(tools, 'config.json'))).toBe(false);
  const stateTool = join(tools, tool);
  unlinkSync(stateTool);
  run(['update', '--dry-run']);
  expect(existsSync(stateTool)).toBe(false);
  for (const args of [['update'], ['update'], ['uninstall', '--dry-run']]) {
    run(args);
    expect(readJson(manifest).options.profile).toBe('deep');
    expect(readFileSync(join(root, '.claude/agents/hewpin-implementer.md'), 'utf8')).toMatch(/^effort: xhigh$/m);
    expect(readFileSync(installed, 'utf8')).toBe(original);
    expect(readJson(claude).hooks.Stop).toContainEqual(settings.hooks.Stop[0]);
    expect(readFileSync(codex, 'utf8')).toContain(toml);
    expect(existsSync(stateTool)).toBe(true);
    expect(existsSync(join(dir, 'extensions/hewpin/index.js'))).toBe(true);
  }
  expect(
    readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((p) => /loopwright|\blw\.mjs/i.test(p)),
  ).toEqual([]);
  run(['uninstall']);
  for (const path of [manifest, installed, link, stateTool, join(dir, 'extensions/hewpin/index.js')])
    expect(lstatSync(path, { throwIfNoEntry: false }), path).toBeUndefined();
  expect(readJson(claude)).toEqual(settings);
  expect(readFileSync(codex, 'utf8')).toBe(toml);
  if (local) expect(readdirSync(home)).toEqual([]);
  else expect(git(repo, ['status', '--porcelain', '--ignored'])).toBe('');
});

it('declining a global install, profile update or uninstall leaves the home unchanged', () => {
  const { repo, home } = piTarget('global', makeBareRepo());
  const confirm = (answer: string, ...args: string[]) => {
    const result = runCli(repo, [...args, '--global'], { home, input: `${answer}\n` });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toMatch(/\[y\/N\]/i);
  };
  confirm('n', 'init');
  expect(readdirSync(home)).toEqual([]);
  confirm('y', 'init', '--profile', 'deep');
  const manifest = join(home, '.config/hewpin/manifest.json');
  expect(existsSync(manifest), manifest).toBe(true);
  const before = readFileSync(manifest, 'utf8');
  confirm('n', 'update', '--profile', 'lean');
  confirm('n', 'uninstall');
  expect(readFileSync(manifest, 'utf8')).toBe(before);
  expect(readFileSync(join(home, '.claude/agents/hewpin-scout.md'), 'utf8')).toMatch(/^effort: xhigh$/m);
});

it('keeps edited files, tasks and configuration when the user declines repeated overwrites and uninstalls', () => {
  const { repo, run } = piTarget('repo', makeBareRepo());
  run(['init']);
  const state = join(repo, '.hewpin');
  expect(existsSync(join(state, 'tasks'))).toBe(true);
  expect(readJson(join(state, 'config.json')).maxFixRounds).toBe(3);
  const mine = {
    [skill]: 'my edited skill\n',
    '.hewpin/tasks/ongoing.md': '# Keep this task\n',
    '.hewpin/config.json': '{ "maxFixRounds": 7 }\n',
  };
  for (const [file, text] of Object.entries(mine)) writeFileSync(join(repo, file), text);
  for (const command of ['update', 'update', 'uninstall']) {
    const output = run([command], 'n\n');
    if (command === 'update') expect(output).toContain('was modified');
    for (const [file, text] of Object.entries(mine)) expect(readFileSync(join(repo, file), 'utf8')).toBe(text);
  }
  expect(existsSync(join(state, 'manifest.json'))).toBe(false);
  expect(git(repo, ['status', '--porcelain'])).not.toContain('.hewpin');
});

it('a linked worktree reuses the main configuration and install choices but has separate task state', () => {
  const { repo, home, run } = piTarget('repo', makeBareRepo());
  run(['init', '--no-hook', '--no-symlink', '--profile', 'deep']);
  const manifest = join(repo, '.hewpin/manifest.json');
  expect(existsSync(manifest), manifest).toBe(true);
  const before = readFileSync(manifest, 'utf8');
  writeFileSync(join(repo, '.hewpin/config.json'), '{"models":{"claude":{"reviewer":"sonnet"}}}');
  const linked = addWorktree(repo, 'another checkout', 'feature');
  const result = runCli(linked, ['update'], { home });
  expect(result.exitCode, result.stderr).toBe(0);
  const reviewer = readFileSync(join(linked, '.claude/agents/hewpin-reviewer.md'), 'utf8');
  expect(reviewer).toMatch(/^model: sonnet$/m);
  expect(reviewer).toMatch(/^effort: xhigh$/m);
  for (const root of [repo, linked]) {
    expect(existsSync(join(root, skill))).toBe(true);
    for (const path of ['.claude/skills', '.claude/settings.json', '.codex/config.toml', '.pi/extensions/hewpin'])
      expect(existsSync(join(root, path)), path).toBe(false);
  }
  execFileSync(process.execPath, [join(linked, '.agents/hewpin', tool), 'start', 'tasks/linked.md'], {
    cwd: linked,
    env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, '.codex') },
    input: 'Linked task\n',
  });
  expect(existsSync(join(linked, '.hewpin/tasks/linked.md'))).toBe(true);
  expect(existsSync(join(repo, '.hewpin/tasks/linked.md'))).toBe(false);
  for (const file of ['config.json', 'manifest.json']) expect(existsSync(join(linked, '.hewpin', file))).toBe(false);
  expect(readFileSync(manifest, 'utf8')).toBe(before);
});
