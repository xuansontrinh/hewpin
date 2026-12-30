import { existsSync, lstatSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { pruneEmptyDirs, pruneStops, sameLinkTarget, symlinkTarget } from '../utils/fs.js';
import { dirname, resolve } from 'node:path';
import type { CommandOptions } from '../core/options.js';
import { inWorktree, keyToAbs, NotAGitRepoError, resolveTargets, type Targets } from '../core/targets.js';
import { installedFileReader, readManifest, sha256, type Manifest } from '../core/manifest.js';
import { removeClaudeHooks, SettingsParseError } from '../install/claude-settings.js';
import { hookCommand } from '../install/hook-wiring.js';
import { removeCodexBlock } from '../install/codex-config.js';
import { inPiExtension, restartPiWarning } from '../install/install.js';
import { confirm } from '../utils/prompt.js';
import { log } from '../utils/log.js';

export async function runUninstall(opts: CommandOptions): Promise<number> {
  let targets: Targets;
  try {
    targets = resolveTargets(opts);
  } catch (e) {
    if (e instanceof NotAGitRepoError) {
      console.error('hewpin: not a git repository (run inside a repo, or use --global)');
      return 1;
    }
    throw e;
  }
  // A linked worktree can inherit committed files, but never owns the main manifest.
  const local = existsSync(targets.manifestPath);
  const path = local ? targets.manifestPath : targets.mainManifestPath;
  const manifest = path && readManifest(path);
  if (!manifest) {
    console.log('hewpin: nothing to uninstall (no manifest found)');
    return 0;
  }
  if (targets.mode === 'global' && !opts.dryRun && !opts.force) {
    if (!(await confirm('Remove Hewpin from your user configuration?', false))) {
      log.dim('No changes made.');
      return 0;
    }
  }

  const dry = opts.dryRun;
  const would = dry ? 'Would remove' : 'Removed';
  const abs = (k: string): string => keyToAbs(targets, k);
  const readInstalled = installedFileReader(manifest, abs);
  const installedFile = (file: string) =>
    existsSync(file) && (local || (lstatSync(file).isFile() && inWorktree(targets, dirname(file))));
  const dirsToPrune = new Set<string>();
  let removedPi = false;

  for (const f of manifest.files) {
    const p = abs(f.path);
    if (!installedFile(p)) continue;
    if (sha256(readInstalled(f.path)) !== f.sha256) {
      log.warn(`kept modified file ${p}`);
      continue;
    }
    log.dim(`  ${would} ${p}`);
    if (!dry) unlinkSync(p);
    dirsToPrune.add(dirname(p));
    if (inPiExtension(targets, p)) removedPi = true;
  }

  // Also check the default paths in case the manifest lost a wiring record.
  let cleanedWiring = false;
  const configs = new Map<string, Manifest['config'][number]['kind']>();
  for (const c of manifest.config) {
    // An earlier version's manifest can record a wiring kind this one has no cleanup for.
    if (c.kind === 'claude-hooks' || c.kind === 'codex-block') configs.set(resolve(abs(c.file)), c.kind);
  }
  configs.set(resolve(targets.claudeSettingsPath), 'claude-hooks');
  configs.set(resolve(targets.codexConfigPath), 'codex-block');
  for (const [file, kind] of configs) {
    if (!installedFile(file)) continue;
    const cur = readFileSync(file, 'utf-8');
    let out: string;
    try {
      if (kind === 'claude-hooks') out = removeClaudeHooks(cur, (s) => hookCommand('claude', targets, s.script), file);
      else out = removeCodexBlock(cur);
    } catch (e) {
      if (e instanceof SettingsParseError) {
        log.warn(`left ${file} untouched: ${e.message}`);
        continue;
      }
      throw e;
    }
    if (out === cur) continue;
    cleanedWiring = true;
    log.dim(`  ${dry ? 'Would update' : 'Updated'} ${file}`);
    if (dry) continue;
    writeFileSync(file, kind !== 'codex-block' && out.trim() === '{}' ? '{}\n' : out, 'utf-8');
  }

  if (!local && dirsToPrune.size === 0 && !cleanedWiring) {
    console.log('hewpin: nothing to uninstall (no matching files in this worktree)');
    return 0;
  }

  const link = targets.claudeSkillsDir;
  if (
    (local || (dirsToPrune.size > 0 && inWorktree(targets, dirname(link)))) &&
    lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() &&
    sameLinkTarget(symlinkTarget(link), '../.agents/skills')
  ) {
    log.dim(`  ${would} ${link}`);
    if (!dry) {
      unlinkSync(link);
      dirsToPrune.add(dirname(link));
    }
  }

  if (local) {
    if (dry) log.dim(`  Would remove ${targets.manifestPath}`);
    else rmSync(targets.manifestPath, { force: true });
    dirsToPrune.add(dirname(targets.manifestPath));
  }
  if (!dry) {
    const stops = pruneStops(targets.root);
    // .hewpin (repo state) is never removed: it holds config/state/tasks.
    if (targets.stateDir) stops.add(resolve(targets.stateDir));
    for (const d of dirsToPrune) pruneEmptyDirs(d, stops);
    log.success('Hewpin uninstalled.');
    if (removedPi) log.warn(restartPiWarning('removed', 'unload'));
  }
  return 0;
}
