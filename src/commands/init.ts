import type { CommandOptions } from '../core/options.js';
import { keyToAbs, manifestKey, NotAGitRepoError, resolveTargets, type Targets } from '../core/targets.js';
import { readConfig } from '../core/config.js';
import { refuseLegacy } from '../core/legacy.js';
import { readManifest, writeManifest, type Manifest } from '../core/manifest.js';
import { InstallWriter } from '../core/writer.js';
import { installAll, planWiring, restartPiWarning } from '../install/install.js';
import { planLink } from '../install/symlink.js';
import { scaffoldHewpinDir } from '../install/hewpin-dir.js';
import { SettingsParseError } from '../install/claude-settings.js';
import { confirm } from '../utils/prompt.js';
import { log } from '../utils/log.js';

function makeWriter(targets: Targets, opts: CommandOptions, manifest: Manifest | null): InstallWriter {
  return new InstallWriter({
    manifest,
    dryRun: opts.dryRun,
    force: opts.force,
    confirm: (q) => confirm(q, false),
    toKey: (abs) => manifestKey(targets, abs),
    toAbs: (key) => keyToAbs(targets, key),
    mode: targets.mode,
  });
}

export function runInit(opts: CommandOptions): Promise<number> {
  return runInstall(opts, 'installed', true);
}

/** For update: reuse the hook/symlink options recorded in the manifest unless the flag was passed explicitly. */
export function withRecordedOptions(opts: CommandOptions, recorded: Manifest['options']): CommandOptions {
  if (!recorded) return opts;
  return {
    ...opts,
    hook: opts.explicit?.hook ? opts.hook : recorded.hook,
    symlink: opts.explicit?.symlink ? opts.symlink : recorded.symlink,
    profile: opts.explicit?.profile ? opts.profile : recorded.profile,
  };
}

/** Shared install flow for `init` and `update`. */
export async function runInstall(opts: CommandOptions, doneVerb: string, isInit = false): Promise<number> {
  let targets: Targets;
  let prior: Manifest | null;
  try {
    targets = resolveTargets(opts);
    refuseLegacy(opts, targets);
    prior = readManifest(targets.manifestPath);
    // A new worktree can already contain the main checkout's committed install.
    if (!prior && targets.mainManifestPath) prior = readManifest(targets.mainManifestPath);
    if (!isInit) {
      opts = withRecordedOptions(opts, prior?.options);
      targets = resolveTargets(opts);
    }
  } catch (e) {
    if (e instanceof NotAGitRepoError) {
      console.error('hewpin: not a git repository (run inside a repo, or use --global)');
      return 1;
    }
    throw e;
  }
  try {
    planWiring(targets, opts); // pre-flight: abort before writing anything if settings are malformed
    // Pre-flight: resolve the .claude/skills conflict (and any prompt) before writing anything.
    const link =
      targets.claudeSkillsMode === 'symlink'
        ? await planLink({ root: targets.root, dryRun: opts.dryRun, force: opts.force })
        : 'skip';
    if (link === 'abort') {
      console.error('hewpin: aborted; nothing was written.');
      return 1;
    }
    if (!opts.dryRun && targets.stateDir) scaffoldHewpinDir(targets.stateDir, targets.configPath);
    const config = readConfig(targets.configPath, opts.profile);

    if (targets.mode === 'global' && !opts.dryRun && !opts.force) {
      log.info('The following changes would be made to your user configuration:');
      const preview = { ...opts, dryRun: true };
      const { changed: any } = await installAll(targets, makeWriter(targets, preview, prior), config, preview);
      if (!any) log.dim('  (no changes)');
      if (!(await confirm('Apply these changes to your user configuration?', false))) {
        log.dim('No changes made.');
        return 0;
      }
    }

    const writer = makeWriter(targets, opts, prior);
    const { changed, piReplaced } = await installAll(targets, writer, config, opts, link);
    if (!opts.dryRun)
      writeManifest(targets.manifestPath, {
        ...writer.result(),
        options: {
          hook: opts.hook,
          symlink: opts.symlink,
          ...(opts.profile ? { profile: opts.profile } : {}),
        },
      });

    if (!changed) log.success('Hewpin is already up to date.');
    else if (!opts.dryRun) log.success(`Hewpin ${doneVerb}.`);
    if (targets.mode === 'repo' && opts.hook)
      log.info('Codex: trust this project and approve Hewpin hooks via /hooks.');
    log.info(
      `pi: start the workflow with /skill:hewpin-flow. The helper agents need an extension that starts them. Hewpin is tested with TaskCrew (https://github.com/xuansontrinh/pi-extensions/tree/main/taskcrew); another one works too when it loads the \`extensions\` an agent file lists and confirms this in answer to the \`subagents:capabilities\` event.${targets.mode === 'repo' ? " Start pi in the repo's top folder and trust the project." : ''}`,
    );
    if (opts.profile)
      log.info(
        `Effort profile: ${opts.profile}. Claude Code, Codex and pi can also set it per task at Plan; run \`hewpin update\` after changing it.`,
      );
    if (piReplaced && !opts.dryRun) log.warn(restartPiWarning('old', 'replace'));
    return 0;
  } catch (e) {
    if (e instanceof SettingsParseError) {
      console.error(e.message);
      return 1;
    }
    throw e;
  }
}
