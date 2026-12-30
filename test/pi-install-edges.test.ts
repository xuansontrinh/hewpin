import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, parse, relative, sep } from 'node:path';
import { expect, it } from 'vitest';
import { inspectInstallFile } from '../src/core/legacy.js';
import { resolveTargets } from '../src/core/targets.js';
import { parseAgentSource, renderPiAgent } from '../src/generate/agents.js';
import { runCli } from './helpers.js';
import { snapshot } from './hewpin-migrate-fixtures.js';
import { buildTask } from './hooks/stop-gate-helpers.js';
import { expectLockedTestBlocked, filesIn, MODES, piFields, piTarget, piTools } from './pi-install-helpers.js';

it('installs, updates and removes a working global extension through a linked ~/.pi', async () => {
  const { run, repo, home, extension, agentPath } = piTarget('global', buildTask());
  const elsewhere = join(realpathSync.native(mkdtempSync(join(tmpdir(), 'hp-pi-dotfiles-'))), 'deeper/pi');
  mkdirSync(elsewhere, { recursive: true });
  const link = join(home, '.pi');
  symlinkSync(elsewhere, link, 'junction');
  const entry = join(extension, 'index.js');
  expect(run(['init', '--dry-run'])).toContain(`Would create ${entry}`);
  expect(filesIn(elsewhere)).toEqual({});
  run(['init']);
  rmSync(entry);
  run(['update']);
  await expectLockedTestBlocked(repo, entry);
  expect(existsSync(agentPath('tester'))).toBe(true);
  run(['uninstall']);
  expect(realpathSync.native(link)).toBe(elsewhere);
  expect(filesIn(elsewhere)).toEqual({});
});

it('accepts a global pi link to the drive root without normalizing untrusted keys', () => {
  const { home, repo } = piTarget('global');
  const targets = resolveTargets({
    mode: 'global',
    home,
    cwd: repo,
    dryRun: true,
    force: false,
    hook: true,
    symlink: true,
  });
  const { root } = parse(home);
  const link = join(home, '.pi');
  symlinkSync(root, link, 'junction');
  const path = join(link, relative(root, home));
  expect(inspectInstallFile(targets, path)?.isDirectory()).toBe(true);
  expect(() => inspectInstallFile(targets, `${path}${sep}..${sep}other`)).toThrow('Unsafe path');
});

it.each(MODES)('rejects links at the %s pi agent root before writing', (mode) => {
  const { repo, home, dir, run } = piTarget(mode);
  const elsewhere = mkdtempSync(join(tmpdir(), 'hp-pi-dotfiles-'));
  if (mode === 'global') symlinkSync(elsewhere, join(home, '.pi'), 'junction');
  run(['init']);
  const moved = join(elsewhere, 'moved');
  renameSync(dir, moved);
  symlinkSync(moved, dir, 'junction');
  const before = snapshot(repo, home, elsewhere);
  for (const command of ['init', 'update', 'uninstall']) {
    const result = runCli(repo, [command, '--force', ...(mode === 'global' ? ['--global'] : [])], { home });
    expect(result.exitCode, result.stdout).toBe(1);
    expect(result.stderr).toContain('Unsafe link');
    expect(snapshot(repo, home, elsewhere)).toEqual(before);
  }
});

it('a global extension works in a home folder with a space, a quote and a $', async () => {
  const repo = buildTask();
  const home = join(realpathSync.native(mkdtempSync(join(tmpdir(), 'hp-pi-odd-'))), "o'brien $& home");
  mkdirSync(home);
  expect(runCli(repo, ['init', '--global', '--force'], { home }).exitCode).toBe(0);
  await expectLockedTestBlocked(repo, join(home, '.pi/agent/extensions/hewpin/index.js'));
});

it('init --no-hook does not take an edited file that an uninstall kept for an installed protection', () => {
  const { run, dir, agent, extension } = piTarget('repo');
  run(['init']);
  writeFileSync(join(extension, 'tester.js'), 'mine\n');
  run(['uninstall']);
  run(['init', '--no-hook']);
  expect(filesIn(join(dir, 'extensions'))).toEqual({ 'hewpin/tester.js': 'mine\n' });
  expect(piFields(agent('tester'))).not.toHaveProperty('extensions');
});

it('update --no-hook restores a deleted file of installed protections, which import each other', () => {
  const { run, dir, extension } = piTarget('repo');
  run(['init']);
  const installed = filesIn(dir);
  rmSync(join(extension, 'protections.mjs'));
  run(['update', '--no-hook']);
  expect(filesIn(dir)).toEqual(installed);
});

it('a pi agent file leaves out tools pi does not have', () => {
  const src = (tools: string) => parseAgentSource('r', `---\nname: n\ndescription: d\ntools: ${tools}\n---\nbody\n`);
  expect(piTools(renderPiAgent(src('Glob, WebSearch, Edit, MultiEdit')))).toEqual(['find', 'edit']);
  expect(piFields(renderPiAgent(src('WebFetch')))).not.toHaveProperty('tools');
});

it('the install summary names pi among the tools that set the effort profile per task', () => {
  const summary = piTarget('repo').run(['init', '--profile', 'lean']);
  expect(summary).toMatch(/Effort profile: lean\. Claude Code, Codex and pi can also set it per task/);
});
