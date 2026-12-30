import { accessSync, constants, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { git } from '../../content/hooks/lib.mjs';
import type { CommandOptions } from './options.js';
import { resolveTargets, type Targets } from './targets.js';

export const legacyPath = (t: Targets, path: string) =>
  join(t.root, relative(t.root, path).replaceAll('hewpin.mjs', 'lw.mjs').replaceAll('hewpin', 'loopwright'));

export function migrationScope(opts: CommandOptions, current: Targets) {
  if (opts.mode === 'global') return { targets: [current], pending: join(opts.home, '.hewpin-migration') };
  const commonDir = (root: string) => resolve(git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']));
  const common = commonDir(current.root);
  // -z keeps tabs, line breaks and non-ASCII names literal, including missing worktrees.
  const list = git(current.root, ['worktree', 'list', '--porcelain', '-z']);
  const targets = list
    .split('\0\0')
    .filter(Boolean)
    .map((record, _, records) => {
      const root = resolve(record.split('\0')[0]!.slice('worktree '.length));
      // A submodule or separate git directory can be listed by its storage path instead of its checkout.
      if (records.length === 1 && root === common) return current;
      if (!lstatSync(root, { throwIfNoEntry: false })?.isDirectory())
        throw new Error(`Missing or unsafe worktree: ${root}`);
      if (root === current.root) return current;
      const t = resolveTargets({ ...opts, cwd: root });
      if (t.root !== root || realpathSync.native(commonDir(root)) !== realpathSync.native(common))
        throw new Error(`Unexpected worktree: ${root}`);
      return t;
    });
  if (!targets.includes(current)) throw new Error(`Missing worktree: ${current.root}`);
  return { targets, pending: join(common, 'hewpin-migration') };
}

/** Never follow a link, including a dangling one or a junction in a parent folder. */
export function inspect(root: string, path: string, maxLinks = 1) {
  if (!path.startsWith(root.endsWith(sep) ? root : root + sep) || path === root || resolve(path) !== path)
    throw new Error(`Unsafe path: ${path}`);
  let at = root;
  for (const part of relative(root, path).split(sep)) {
    at = join(at, part);
    const info = lstatSync(at, { throwIfNoEntry: false });
    if (!info) return;
    if (info.isSymbolicLink() || !(info.isDirectory() || (at === path && info.isFile() && info.nlink <= maxLinks)))
      throw new Error(`Unsafe link or file: ${at}`);
    if (at === path) return info;
    accessSync(at, constants.X_OK);
  }
}

export function skillAndAgentDirs(t: Targets) {
  const dirs = [t.skillsDir, t.claudeAgentsDir, t.codexAgentsDir, t.piAgentsDir];
  if (t.mode === 'global') dirs.push(t.claudeSkillsDir);
  return dirs;
}

export function legacyEntries(t: Targets, strict: boolean) {
  const entries: string[] = [];
  const stat = (path: string) => (strict ? inspect(t.root, path) : lstatSync(path, { throwIfNoEntry: false }));
  for (const path of [t.stateDir, t.hewpinHome, t.piExtensionDir]) {
    if (path && stat(legacyPath(t, path))) entries.push(legacyPath(t, path));
  }
  for (const dir of skillAndAgentDirs(t)) {
    if (!stat(dir)?.isDirectory()) continue;
    for (const name of readdirSync(dir)) if (name.startsWith('loopwright-')) entries.push(join(dir, name));
  }
  for (const file of [t.claudeSettingsPath, t.codexConfigPath]) {
    if (stat(file)?.isFile() && /loopwright\/hooks\/|^# (?:BEGIN|END) loopwright/m.test(readFileSync(file, 'utf8')))
      entries.push(file);
  }
  return entries;
}

export function refuseLegacy(opts: CommandOptions, current: Targets) {
  const { targets, pending } = migrationScope(opts, current);
  if (lstatSync(pending, { throwIfNoEntry: false }) || targets.some((t) => legacyEntries(t, false).length)) {
    const command = `hewpin migrate${opts.mode === 'global' ? ' --global' : ''}`;
    throw new Error(`Found loopwright files or an unfinished migration. Run \`${command}\` first.`);
  }
}
