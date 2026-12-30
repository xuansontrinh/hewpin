import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isSymlink } from '../utils/fs.js';
import type { CommandOptions } from './options.js';
import { gitTopLevel, mainWorktreeRoot, WORKTREE_INSTALL } from './git.js';

export class NotAGitRepoError extends Error {
  constructor(cwd: string) {
    super(`Not inside a git repository: ${cwd}`);
    this.name = 'NotAGitRepoError';
  }
}

export const REPO_HOME = '.agents/hewpin';

export interface Targets {
  mode: 'repo' | 'global';
  root: string;
  skillsDir: string;
  claudeSkillsDir: string;
  claudeSkillsMode: 'symlink' | 'copy' | 'none';
  claudeAgentsDir: string;
  codexAgentsDir: string;
  /** https://github.com/xuansontrinh/pi-extensions/blob/main/taskcrew/README.md (Agent profiles: repo and global) */
  piAgentsDir: string;
  /** https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/extensions.md (Extension Locations: repo and global) */
  piExtensionDir: string;
  hewpinHome: string;
  hewpinHomeRef: string;
  claudeSettingsPath: string;
  codexConfigPath: string;
  manifestPath: string;
  mainManifestPath?: string;
  configPath: string;
  stateDir: string | null;
}

/** Manifest keys are relative to the root in repo mode and absolute in global mode. */
export function manifestKey(targets: Targets, file: string): string {
  return targets.mode === 'repo' ? relative(targets.root, file).replaceAll(sep, '/') : file;
}

export function keyToAbs(targets: Targets, key: string): string {
  return isAbsolute(key) ? key : join(targets.root, key);
}

// A committed path can point into a different checkout through a symlink.
export function inWorktree(targets: Targets, path: string): boolean {
  const file = resolve(path);
  if (!file.startsWith(targets.root + sep)) return false;
  for (let p = file; p !== targets.root; p = dirname(p)) if (isSymlink(p)) return false;
  return true;
}

export function resolveTargets(opts: CommandOptions): Targets {
  if (opts.mode === 'global') {
    const h = opts.home;
    const hewpinHome = join(h, '.config/hewpin');
    return {
      mode: 'global',
      root: h,
      skillsDir: join(h, '.agents/skills'),
      claudeSkillsDir: join(h, '.claude/skills'),
      claudeSkillsMode: 'copy',
      claudeAgentsDir: join(h, '.claude/agents'),
      codexAgentsDir: join(h, '.codex/agents'),
      piAgentsDir: join(h, '.pi/agent/agents'),
      piExtensionDir: join(h, '.pi/agent/extensions/hewpin'),
      hewpinHome,
      hewpinHomeRef: hewpinHome,
      claudeSettingsPath: join(h, '.claude/settings.json'),
      codexConfigPath: join(h, '.codex/config.toml'),
      manifestPath: join(hewpinHome, 'manifest.json'),
      configPath: join(hewpinHome, 'config.json'),
      stateDir: null,
    };
  }
  let root: string;
  let main: string;
  try {
    root = gitTopLevel(opts.cwd);
    main = mainWorktreeRoot(opts.cwd);
  } catch {
    throw new NotAGitRepoError(opts.cwd);
  }
  const stateDir = join(root, '.hewpin');
  const linked = root !== main;
  return {
    mode: 'repo',
    root,
    skillsDir: join(root, '.agents/skills'),
    claudeSkillsDir: join(root, '.claude/skills'),
    claudeSkillsMode: opts.symlink ? 'symlink' : 'none',
    claudeAgentsDir: join(root, '.claude/agents'),
    codexAgentsDir: join(root, '.codex/agents'),
    piAgentsDir: join(root, '.pi/agents'),
    piExtensionDir: join(root, '.pi/extensions/hewpin'),
    hewpinHome: join(root, REPO_HOME),
    hewpinHomeRef: REPO_HOME,
    claudeSettingsPath: join(root, '.claude/settings.json'),
    codexConfigPath: join(root, '.codex/config.toml'),
    manifestPath: join(stateDir, linked ? WORKTREE_INSTALL : 'manifest.json'),
    mainManifestPath: linked ? join(main, '.hewpin/manifest.json') : undefined,
    configPath: join(main, '.hewpin/config.json'),
    stateDir,
  };
}
