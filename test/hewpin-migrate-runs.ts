import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { addWorktree } from './checkout-name-helpers.js';
import { repoPath, runCli } from './helpers.js';
import { legacyInstall, migrate, newTask, oldTask, text } from './hewpin-migrate-fixtures.js';
import { write } from './hooks/pause-change-fixtures.js';

const oldTool = '.agents/loopwright/hooks/lw.mjs';
const newTool = '.agents/hewpin/hooks/hewpin.mjs';
export const settings = '.claude/settings.json';

export function checkouts() {
  const { repo, home } = legacyInstall();
  const linked = addWorktree(repo, 'other work', 'other');
  write(repo, oldTask, text);
  write(linked, oldTask, `${text}In the linked worktree.\n`);
  const originals = [
    oldTask,
    oldTool,
    '.loopwright/config.json',
    '.loopwright/manifest.json',
    settings,
    '.codex/config.toml',
  ].map((file) => join(repo, file));
  originals.push(join(linked, oldTask));
  const saved = new Map(originals.map((path) => [path, readFileSync(path)]));
  const restored = () => {
    for (const [path, bytes] of saved) expect(readFileSync(path).equals(bytes), path).toBe(true);
    for (const path of [
      join(repo, newTool),
      join(repo, newTask),
      join(linked, newTask),
      join(repo, '.hewpin/manifest.json'),
    ])
      expect(existsSync(path), path).toBe(false);
  };
  const migrated = () => {
    for (const root of [repo, linked]) {
      expect(readFileSync(join(root, newTask))).toEqual(saved.get(join(root, oldTask)));
      expect(existsSync(join(root, oldTask))).toBe(false);
    }
    expect(existsSync(join(repo, newTool))).toBe(true);
    expect(existsSync(join(repo, oldTool))).toBe(false);
    expect(readFileSync(join(repo, settings), 'utf8')).toContain('hewpin/hooks/guard-locked-tests.mjs');
  };
  const retry = () => {
    recover({ repo, home }, join(repo, oldTask), restored);
    migrated();
  };
  return { repo, linked, home, saved, restored, migrated, retry };
}

export function recoveryCopies({ repo, linked, home, saved }: ReturnType<typeof checkouts>) {
  const candidates = [repo, linked, home].flatMap((root) =>
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name)),
  );
  const live = new Set([join(repo, newTask), join(linked, newTask), join(repo, '.hewpin/config.json')]);
  return (bytes: Buffer) =>
    candidates.filter(
      (path) =>
        !live.has(path) &&
        !saved.has(path) &&
        lstatSync(path).size === bytes.length &&
        readFileSync(path).equals(bytes),
    );
}

type Fault =
  | { action: 'save' | 'occupy' | 'edit'; path: string; contents: string }
  | { action: 'pause'; path: string; release: string; restoring: boolean }
  | { action: 'unsupported'; path: string; originals: string[] }
  | { action: 'short write'; contents: string }
  | { action: 'partial' | 'full' | 'kill' | 'interrupt' | 'fail' | 'kill during restore'; path: string };

export function faultEnv(...faults: Fault[]) {
  return {
    NODE_OPTIONS: `--import=${pathToFileURL(repoPath('test/fixtures/migration-race.mjs')).href}`,
    MIGRATION_EVENTS: JSON.stringify(faults),
  };
}

export function inject({ repo, home }: { repo: string; home: string }, ...faults: Fault[]) {
  const result = runCli(repo, ['migrate'], { home, input: 'y\n', env: faultEnv(...faults) });
  for (const { action } of faults) {
    const marker = `Injected ${action}\n`;
    expect(result.stderr).toContain(marker);
    result.stderr = result.stderr.replaceAll(marker, '');
  }
  return result;
}

export function recover(
  { repo, home }: { repo: string; home: string },
  original: string,
  restored: (message: string) => void,
) {
  const result = runCli(repo, ['migrate'], { home, input: 'y\n' });
  if (existsSync(original)) {
    restored(result.stderr);
    migrate(repo, home);
  } else expect(result.exitCode, result.stderr).toBe(0);
}
