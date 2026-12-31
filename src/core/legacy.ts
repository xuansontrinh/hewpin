import { accessSync, constants, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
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
  const pending = join(common, 'hewpin-migration');
  const records = list
    .split('\0\0')
    .filter(Boolean)
    .map((record) => record.split('\0'));
  if (
    basename(common) === '.git' &&
    records.some((fields) => fields.includes('bare')) &&
    !lstatSync(pending, { throwIfNoEntry: false })
  ) {
    // Older installs treated the bare directory's parent as the main checkout.
    const folder = basename(legacyPath(current, current.stateDir!));
    const shared = join(dirname(common), folder);
    if (['config.json', 'manifest.json'].some((name) => inspect(dirname(common), join(shared, name))))
      throw new Error(
        `Check legacy records beside bare Git storage at ${shared}. Back them up. Without overwriting files, copy config.json if present to ${folder} in each worktree and copy manifest.json only to worktrees with the matching installation. Move verified shared records aside and retry \`hewpin migrate --dry-run\`. Stop if ownership is uncertain.`,
      );
  }
  const targets = records
    .filter((fields) => !fields.includes('bare'))
    .map(([worktree], _, records) => {
      const root = resolve(worktree!.slice('worktree '.length));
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
  return { targets, pending };
}

const directoryPrefix = (root: string) => (root.endsWith(sep) ? root : root + sep);

/** Never follow a link, including a dangling one or a junction in a parent folder. */
export function inspect(root: string, path: string, maxLinks = 1) {
  if (!path.startsWith(directoryPrefix(root)) || path === root || resolve(path) !== path)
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

// Only the user-selected ~/.pi may be a link. Keep manifest keys under HOME and check every descendant.
export function inspectInstallFile(t: Targets, file: string) {
  const pi = join(t.root, '.pi');
  if (t.mode === 'global' && file.startsWith(pi + sep) && lstatSync(pi, { throwIfNoEntry: false })?.isSymbolicLink()) {
    const root = realpathSync.native(pi);
    if (!lstatSync(root).isDirectory()) throw new Error(`Unsafe link or file: ${pi}`);
    return inspect(root, directoryPrefix(root) + file.slice(pi.length + 1));
  }
  return inspect(t.root, file);
}

export function skillAndAgentDirs(t: Targets) {
  const dirs = [t.skillsDir, t.claudeAgentsDir, t.codexAgentsDir, t.piAgentsDir];
  if (t.mode === 'global') dirs.push(t.claudeSkillsDir);
  return dirs;
}

export function hasWiring(text: string, name: 'loopwright' | 'hewpin' = 'loopwright') {
  return new RegExp(String.raw`(?:^|[/\\\s"'])${name}/hooks/|^# (?:BEGIN|END) ${name}[ \t]*$`, 'm').test(text);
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
    if (stat(file)?.isFile() && hasWiring(readFileSync(file, 'utf8'))) entries.push(file);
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
