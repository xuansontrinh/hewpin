import { accessSync, constants, lstatSync, readlinkSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { readConfig } from '../core/config.js';
import { listContent } from '../core/content.js';
import { hasWiring, inspect, legacyEntries, legacyPath } from '../core/legacy.js';
import { installedFileReader, sha256, type Manifest } from '../core/manifest.js';
import { Migration } from '../core/migration.js';
import { keyToAbs, manifestKey, wiringFiles, type Targets } from '../core/targets.js';
import { sameLinkTarget } from '../utils/fs.js';
import { migrateClaudeHooks } from './claude-settings.js';
import { renderCodexHookBlock } from './codex-config.js';
import { hookCommand, hookSpecs, type HookSpec } from './hook-wiring.js';
import { renderFiles } from './install.js';

function wiring(t: Targets, file: string, text: string) {
  const tool = file === t.claudeSettingsPath ? 'claude' : 'codex';
  const next = (s: HookSpec) => hookCommand(tool, t, s.script);
  const old = (s: HookSpec) => next(s).replace(`hewpin/hooks/${s.script}`, `loopwright/hooks/${s.script}`);
  if (hasWiring(text, 'hewpin')) throw new Error(`Conflicting hook wiring in ${file}`);
  let out: string;
  if (tool === 'claude') out = migrateClaudeHooks(text, file, old, next);
  else {
    const block = renderCodexHookBlock(hookSpecs(tool), old).replace(/^# (BEGIN|END) hewpin/gm, '# $1 loopwright');
    const match = /^# BEGIN loopwright\r?\n[\s\S]*?^# END loopwright(?:\r?\n|$)/m;
    if (text.match(match)?.[0].replaceAll('\r\n', '\n').trimEnd() !== block.trimEnd())
      throw new Error(`Missing or edited loopwright block in ${file}`);
    out = text.replace(match, () => renderCodexHookBlock(hookSpecs(tool), next));
  }
  if (hasWiring(out)) throw new Error(`Unrecognized loopwright hook in ${file}`);
  return Buffer.from(out);
}

function ownershipError(t: Targets, reason: string) {
  const command = `hewpin migrate${t.mode === 'global' ? ' --global' : ''} --dry-run`;
  return new Error(
    `${reason}. Back up local edits and tasks. Move unrelated files aside only if you recognize them, including the folder if it is unrelated. For an installation, restore the originals and matching manifest from backup. Never invent a manifest. Retry \`${command}\`.`,
  );
}

function manifestAt(t: Targets, plan: Migration) {
  const file = legacyPath(t, t.manifestPath);
  const entry = plan.before.get(file);
  if (!entry) return;
  if (!entry.bytes) throw ownershipError(t, `Expected a manifest file: ${file}`);
  const m: Required<Manifest> = JSON.parse(entry.bytes.toString());
  if (
    m.version !== 1 ||
    m.mode !== t.mode ||
    !Array.isArray(m.files) ||
    !Array.isArray(m.config) ||
    typeof m.options?.hook !== 'boolean' ||
    typeof m.options.symlink !== 'boolean'
  )
    throw ownershipError(t, `Invalid manifest: ${file}`);
  return m;
}

function planInstall(t: Targets, plan: Migration, manifest: Required<Manifest>, config: string) {
  const key = (file: string) => manifestKey(t, file);
  const state = t.stateDir && legacyPath(t, t.stateDir);
  const pi = manifest.options.hook || plan.before.has(legacyPath(t, t.piExtensionDir));
  const files = renderFiles(t, readConfig(config, manifest.options.profile), pi ? listContent('pi') : []);
  // Match keys against the installer output before ever interpreting one as a path.
  const allowed = new Set([...files.keys()].map((path) => key(legacyPath(t, path))));
  const dirs = new Set<string>();
  for (const path of files.keys()) {
    for (let dir = dirname(path); dir !== t.root; dir = dirname(dir)) {
      const old = legacyPath(t, dir);
      if (dir === old || dirs.has(old)) break;
      dirs.add(old);
      if (inspect(t.root, dir)) throw new Error(`Conflict: ${dir} already exists`);
    }
  }
  const recorded = new Map<string, string>();
  for (const f of manifest.files) {
    if (!allowed.has(f.path) || recorded.has(f.path)) throw new Error(`Unsafe or unknown manifest path: ${f.path}`);
    recorded.set(f.path, f.sha256);
  }
  const settings = wiringFiles(t);
  for (const c of manifest.config) {
    if (![...settings].some(([file, kind]) => c.file === key(file) && c.kind === kind))
      throw new Error(`Unsafe manifest setting: ${c.file}`);
  }
  const result: Manifest = { ...manifest, files: [], config: [] };
  const read = installedFileReader(manifest, (path) => keyToAbs(t, path));
  for (const [file, entry] of plan.before) {
    if (state && (file === state || file.startsWith(state + sep))) continue;
    if (file === config || file === legacyPath(t, t.manifestPath)) continue;
    const kind = settings.get(file);
    if (kind) {
      if (!manifest.config.some((c) => c.kind === kind)) throw ownershipError(t, `Uncertain ownership: ${file}`);
      plan.after.set(file, { mode: entry.mode, bytes: wiring(t, file, entry.bytes!.toString()) });
      result.config.push({ file: key(file), kind });
    } else {
      const name = key(file);
      if (entry.bytes ? !recorded.has(name) || sha256(read(name)) !== recorded.get(name) : !dirs.has(file))
        throw ownershipError(t, `Modified file or uncertain ownership: ${file}`);
    }
  }
  if ((manifest.options.hook || manifest.config.length) && result.config.length !== settings.size)
    throw ownershipError(t, `Missing or edited hook settings in ${t.root}`);
  if (t.mode === 'repo') {
    const link = t.claudeSkillsDir;
    inspect(t.root, dirname(link));
    if (
      lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() &&
      !sameLinkTarget(readlinkSync(link), '../.agents/skills')
    )
      throw new Error(`Unsafe skills link: ${link}`);
  }
  for (const path of [...files.keys()].sort()) {
    const text = files.get(path)!;
    plan.create(path, { mode: 0o644, bytes: Buffer.from(text) });
    result.files.push({ path: key(path), sha256: sha256(text) });
  }
  plan.create(t.manifestPath, { mode: 0o600, bytes: Buffer.from(JSON.stringify(result, null, 2) + '\n') });
}

export function planMigration(targets: Targets[], pending: string) {
  const plans: Migration[] = [];
  const main = targets[0]!;
  let shared: Required<Manifest> | undefined;
  for (const t of targets) {
    const entries = legacyEntries(t, true);
    if (!entries.length) continue;
    const plan = new Migration(t.root);
    for (const path of entries) plan.capture(path);
    const local = manifestAt(t, plan);
    if (t === main) shared = local;
    const config = legacyPath(t.mainManifestPath ? main : t, t.configPath);
    const state = t.stateDir && legacyPath(t, t.stateDir);
    const installed =
      entries.some((file) => file !== state && file !== dirname(config)) || (t.mode === 'global' && !!local);
    const destination = t.stateDir ?? t.hewpinHome;
    if (inspect(t.root, destination)) throw new Error(`Conflict: ${destination} already exists`);
    if (state && plan.before.has(state)) {
      if (plan.before.get(state)!.bytes) throw new Error(`Expected a task directory at ${state}`);
      if (
        !local &&
        !plan.before.has(config) &&
        !['tasks', 'state'].some((dir) => inspect(state, join(state, dir))?.isDirectory())
      )
        throw ownershipError(t, `Uncertain ownership: no loopwright tasks or settings in ${state}`);
      if (
        t.mainManifestPath &&
        (plan.before.has(join(state, 'config.json')) || plan.before.has(join(state, 'manifest.json')))
      )
        throw new Error(`Conflicting shared settings in ${state}`);
      for (const [file, entry] of plan.before) {
        if (file !== state && !file.startsWith(state + sep)) continue;
        if (file !== legacyPath(t, t.manifestPath)) plan.create(join(t.stateDir!, relative(state, file)), entry);
      }
    } else if (t.mode === 'global') {
      const settings = plan.before.get(config);
      if (
        !installed &&
        (!settings?.bytes || [...plan.before.keys()].some((p) => p !== config && p !== dirname(config)))
      )
        throw ownershipError(t, `Uncertain installation ownership in ${t.root}`);
      if (settings) plan.create(t.configPath, settings);
    }
    if (t.stateDir && !plan.after.has(join(t.stateDir, '.gitignore')))
      plan.create(join(t.stateDir, '.gitignore'), { mode: 0o644, bytes: Buffer.from('*\n') });
    if (installed) {
      const manifest = local ?? (t.mainManifestPath ? shared : undefined);
      if (!manifest) {
        const path = t.mainManifestPath ? legacyPath(main, t.mainManifestPath) : legacyPath(t, t.manifestPath);
        throw ownershipError(t, `Cannot establish ownership in ${t.root} without a loopwright manifest at ${path}`);
      }
      planInstall(t, plan, manifest, config);
    } else if (local) {
      // Older installers recorded a linked checkout's install only in the main manifest.
      if (!targets.some((other) => other.mainManifestPath === t.manifestPath))
        throw ownershipError(t, `Uncertain installation ownership in ${t.root}`);
      plan.create(t.manifestPath, {
        mode: 0o600,
        bytes: Buffer.from(JSON.stringify({ ...local, files: [], config: [] }, null, 2) + '\n'),
      });
    }
    plans.push(plan);
  }
  if (plans.length) accessSync(dirname(pending), constants.W_OK | constants.X_OK);
  return plans;
}
