import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { readJson, runCli } from './helpers.js';
import { makeBareRepo } from './hooks/helpers.js';
import { write } from './hooks/pause-change-fixtures.js';
import { piTarget } from './pi-install-helpers.js';

const legacy = (text: string) =>
  text
    .replaceAll('hewpin.mjs', 'lw.mjs')
    .replaceAll('hewpin', 'loopwright')
    .replaceAll('Hewpin', 'loopwright')
    .replaceAll('HEWPIN_', 'LOOPWRIGHT_');

function entries(dir: string, visit: (path: string) => void, include = (name: string) => name !== '.git') {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!include(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) entries(path, visit);
    visit(path);
  }
}

const digest = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

// The hashes must match the old spellings or a clean installation looks user-edited.
function asLoopwright(root: string, global: boolean) {
  // The host path is not part of the installed name, even in settings or file URLs.
  const rootForms = [pathToFileURL(root).href, JSON.stringify(root).slice(1, -1), root];
  const rootPattern = new RegExp(`(${rootForms.map((form) => form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`);
  for (const name of ['.agents', '.claude', '.codex', '.pi', global ? '.config' : '.hewpin']) {
    const dir = join(root, name);
    if (!existsSync(dir)) continue;
    entries(dir, (path) => {
      if (lstatSync(path).isFile()) {
        const parts = readFileSync(path, 'utf8').split(rootPattern);
        writeFileSync(path, parts.map((part, i) => (i % 2 ? part : legacy(part))).join(''));
      }
      const target = join(dirname(path), legacy(basename(path)));
      if (path !== target) renameSync(path, target);
    });
    if (name === '.hewpin') renameSync(dir, join(root, '.loopwright'));
  }
  const path = join(root, global ? '.config/loopwright' : '.loopwright', 'manifest.json');
  const manifest = readJson(path);
  for (const file of manifest.files) file.sha256 = digest(resolve(root, file.path));
  writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n');
}

export const userHook = { hooks: [{ type: 'command', command: 'echo loopwright is my project' }] };
export const userToml = '# personal settings\nmodel = "mine"\n';
export const config = { maxFixRounds: 7, models: { claude: { reviewer: 'sonnet' } } };

export function legacyInstall(scope: 'repo' | 'global' | 'both' = 'repo', repo = makeBareRepo()) {
  const { home } = piTarget('repo', repo);
  const roots = scope === 'both' ? [repo, home] : [scope === 'global' ? home : repo];
  for (const root of roots) {
    write(root, '.claude/settings.json', JSON.stringify({ model: 'mine', hooks: { Stop: [userHook] } }));
    write(root, '.codex/config.toml', userToml);
    const args = ['init', '--profile', 'deep', ...(root === home ? ['--global'] : [])];
    const result = runCli(repo, args, { home, input: 'y\n' });
    expect(result.exitCode, result.stderr).toBe(0);
  }
  for (const root of roots) {
    asLoopwright(root, root === home);
    write(root, '.agents/skills/personal/SKILL.md', 'Use loopwright and lw.mjs as literal examples.\n');
  }
  if (scope !== 'global') write(repo, '.loopwright/config.json', JSON.stringify(config));
  return { repo, home };
}

export const task = 'tasks/notes.md';
export const oldTask = `.loopwright/${task}`;
export const newTask = `.hewpin/${task}`;
export const text =
  '# Notes\n\nstatus: proposed\nstage: plan\n\n## Goal\n\nKeep `.loopwright/` and `lw.mjs` in my examples.\n';

function fileState(path: string) {
  const info = lstatSync(path);
  const content = info.isSymbolicLink() ? readlinkSync(path) : info.isFile() ? digest(path) : 'directory';
  return `${info.mode}:${info.mtimeMs}:${content}`;
}

export function snapshot(...roots: string[]) {
  const files: Record<string, string> = {};
  for (const root of roots) entries(root, (path) => (files[path] = fileState(path)));
  return files;
}

export function snapshotWithRecovery(...roots: string[]) {
  const files = snapshot(...roots);
  for (const root of roots) {
    const common = join(root, '.git');
    if (lstatSync(common, { throwIfNoEntry: false })?.isDirectory())
      entries(
        common,
        (path) => (files[path] = fileState(path)),
        (name) => name.startsWith('hewpin-migration'),
      );
  }
  return files;
}

export function migrate(repo: string, home: string, ...args: string[]) {
  const result = runCli(repo, ['migrate', ...args], { home, input: 'y\n' });
  expect(result.exitCode, result.stderr).toBe(0);
  return result.stdout + result.stderr;
}
