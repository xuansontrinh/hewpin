import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { CommandOptions } from '../core/options.js';
import type { Targets } from '../core/targets.js';
import type { HewpinConfig, Role } from '../core/config.js';
import type { InstallWriter } from '../core/writer.js';
import { listContent, readContent, renderTemplate } from '../core/content.js';
import { inspectInstallFile } from '../core/legacy.js';
import { scaffoldHewpinDir } from './hewpin-dir.js';
import { parseAgentSource, renderClaudeAgent, renderCodexAgent, renderPiAgent } from '../generate/agents.js';
import { hookCommand, hookSpecs } from './hook-wiring.js';
import { mergeClaudeHooks } from './claude-settings.js';
import { renderCodexHookBlock, upsertCodexBlock } from './codex-config.js';
import { applyLink, SymlinkUnavailableError, type LinkAction } from './symlink.js';
import { pruneEmptyDirs, pruneStops } from '../utils/fs.js';
import { log } from '../utils/log.js';

export interface WiringPlan {
  file: string;
  kind: 'claude-hooks' | 'codex-block';
  cur: string;
  out: string;
}

/** Compute hook wiring results without writing. Throws SettingsParseError on malformed files. */
export function planWiring(targets: Targets, opts: CommandOptions): WiringPlan[] {
  const read = (f: string): string => (existsSync(f) ? readFileSync(f, 'utf8') : '');
  const plans: WiringPlan[] = [];
  if (opts.hook) {
    const cs = read(targets.claudeSettingsPath);
    const cc = read(targets.codexConfigPath);
    plans.push(
      {
        file: targets.claudeSettingsPath,
        kind: 'claude-hooks',
        cur: cs,
        out: mergeClaudeHooks(
          cs,
          hookSpecs('claude'),
          (s) => hookCommand('claude', targets, s.script),
          targets.claudeSettingsPath,
        ),
      },
      {
        file: targets.codexConfigPath,
        kind: 'codex-block',
        cur: cc,
        out: upsertCodexBlock(
          cc,
          renderCodexHookBlock(hookSpecs('codex'), (s) => hookCommand('codex', targets, s.script)),
        ),
      },
    );
  }
  return plans;
}

/** `to` as a file in the folder `from` names it, on every system. */
const relativeTo = (from: string, to: string): string => relative(from, to).replaceAll(sep, '/');

export const restartPiWarning = (extension: 'old' | 'removed', verb: 'replace' | 'unload'): string =>
  `If pi is running, quit it and start it again: it still runs the ${extension} Hewpin extension, and \`/new\` and \`/reload\` do not ${verb} it.`;

export const inPiExtension = (targets: Targets, abs: string): boolean => abs.startsWith(targets.piExtensionDir + sep);

/**
 * Install every file under content/ plus agents and hook wiring. Returns whether anything changed, and whether files of
 * an already installed pi extension did.
 */
export async function installAll(
  targets: Targets,
  writer: InstallWriter,
  config: HewpinConfig,
  opts: CommandOptions,
  link: LinkAction = 'skip',
): Promise<{ changed: boolean; piReplaced: boolean }> {
  const wiring = planWiring(targets, opts);
  let changed = false;

  // All or none, since the files import each other; without hooks only an install that has them keeps them.
  const shippedPi = listContent('pi');
  const guardPi = opts.hook || shippedPi.some((f) => writer.isInstalled(join(targets.piExtensionDir, f)));
  const piFiles = guardPi ? shippedPi : [];
  // Asked before any write. A repo goes by the disk alone: a clone has no manifest, a new worktree the main checkout's.
  const piPresent = shippedPi.some((f) => {
    const abs = join(targets.piExtensionDir, f);
    return existsSync(abs) || (targets.mode === 'global' && writer.isRecorded(abs));
  });

  const files = renderFiles(targets, config, piFiles);
  for (const file of files.keys()) inspectInstallFile(targets, file);
  if (!opts.dryRun && targets.stateDir) scaffoldHewpinDir(targets.stateDir, targets.configPath);

  let piWritten = false;
  for (const [abs, content] of files) {
    const outcome = await writer.writeFile(abs, content);
    if (outcome === 'created' || outcome === 'updated') {
      changed = true;
      if (inPiExtension(targets, abs)) piWritten = true;
      log.dim(`  ${opts.dryRun ? 'Would ' : ''}${outcome === 'created' ? 'create' : 'update'} ${abs}`);
    }
    if (outcome === 'kept') log.warn(`Kept your modified ${abs}`);
  }

  const stale = await writer.removeStale();
  for (const p of stale.removed) log.dim(`  ${opts.dryRun ? 'Would remove' : 'Removed'} ${p}`);
  for (const p of stale.kept) log.warn(`Kept your modified ${p}; this version no longer ships it`);
  if (stale.removed.length) {
    changed = true;
    if (!opts.dryRun) for (const p of stale.removed) pruneEmptyDirs(dirname(p), pruneStops(targets.root));
  }

  if (targets.claudeSkillsMode === 'symlink') {
    try {
      if (applyLink(targets.root, link, opts.dryRun)) changed = true;
    } catch (e) {
      if (!(e instanceof SymlinkUnavailableError)) throw e;
      log.warn(`${e.message}; leaving .claude/skills as-is (enable Developer Mode or run elevated on Windows)`);
    }
  }

  if (!opts.hook) writer.carryPriorConfig(['claude-hooks', 'codex-block']);
  for (const w of wiring) {
    writer.recordConfig({ file: w.file, kind: w.kind });
    if (w.out === w.cur) continue;
    changed = true;
    log.dim(`  ${opts.dryRun ? 'Would update' : 'Updated'} ${w.file}`);
    if (opts.dryRun) continue;
    mkdirSync(dirname(w.file), { recursive: true });
    writeFileSync(w.file, w.out, 'utf8');
  }
  const piReplaced = (piPresent && piWritten) || stale.removed.some((p) => inPiExtension(targets, p));
  return { changed, piReplaced };
}

export function renderFiles(targets: Targets, config: HewpinConfig, piFiles: string[]) {
  const vars = { HEWPIN_HOME: targets.hewpinHomeRef };
  const files = new Map<string, string>();
  for (const f of listContent('skills')) {
    const text = renderTemplate(readContent(`skills/${f}`), vars);
    files.set(join(targets.skillsDir, f), text);
    if (targets.claudeSkillsMode === 'copy') files.set(join(targets.claudeSkillsDir, f), text);
  }

  for (const f of listContent('agents')) {
    if (!f.endsWith('.md')) continue;
    const role = basename(f, '.md') as Role;
    const src = parseAgentSource(role, renderTemplate(readContent(`agents/${f}`), vars));
    files.set(
      join(targets.claudeAgentsDir, `${src.name}.md`),
      renderClaudeAgent(src, config.models.claude[role] ?? 'inherit', config.models.claude.effort?.[role]),
    );
    files.set(join(targets.codexAgentsDir, `${src.name}.toml`), renderCodexAgent(src));
    files.set(
      join(targets.piAgentsDir, `${src.name}.md`),
      renderPiAgent(
        src,
        config.models.pi.effort?.[role],
        piFiles.includes(`${role}.js`)
          ? relativeTo(targets.piAgentsDir, join(targets.piExtensionDir, `${role}.js`))
          : undefined,
      ),
    );
  }

  // Relative in a repo, which can be checked out anywhere; absolute in the home folder, where ~/.pi may be a link.
  const hooks = join(targets.hewpinHome, 'hooks');
  const piHooks = targets.mode === 'repo' ? relativeTo(targets.piExtensionDir, hooks) : pathToFileURL(hooks).href;
  for (const f of piFiles) {
    const text = readContent(`pi/${f}`).replace("'../hooks/'", () => JSON.stringify(`${piHooks}/`));
    files.set(join(targets.piExtensionDir, f), text);
  }

  for (const sub of ['hooks', 'prompts', 'schemas']) {
    for (const f of listContent(sub)) {
      const raw = readContent(`${sub}/${f}`);
      files.set(join(targets.hewpinHome, sub, f), sub === 'hooks' ? raw : renderTemplate(raw, vars));
    }
  }
  return files;
}
