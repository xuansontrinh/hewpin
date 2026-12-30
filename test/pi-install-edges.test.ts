import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { parseAgentSource, renderPiAgent } from '../src/generate/agents.js';
import { runCli } from './helpers.js';
import { buildTask } from './hooks/stop-gate-helpers.js';
import { expectLockedTestBlocked, filesIn, piFields, piTarget, piTools } from './pi-install-helpers.js';

it('a global extension works when ~/.pi is a link to another folder', async () => {
  const { run, repo, home, extension } = piTarget('global', buildTask());
  run(['init']);
  const elsewhere = join(realpathSync.native(mkdtempSync(join(tmpdir(), 'hp-pi-dotfiles-'))), 'deeper/pi');
  mkdirSync(join(elsewhere, '..'));
  renameSync(join(home, '.pi'), elsewhere);
  symlinkSync(elsewhere, join(home, '.pi'), 'junction');
  await expectLockedTestBlocked(repo, join(extension, 'index.js'));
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
