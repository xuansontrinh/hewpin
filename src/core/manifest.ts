import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { crlfCheckouts } from './git.js';
import { inspect, inspectInstallFile } from './legacy.js';
import { isInstallFile, keyToAbs, manifestKey, RETIRED_TOOL, wiringFiles, type Targets } from './targets.js';

export interface Manifest {
  version: 1;
  mode: 'repo' | 'global';
  files: { path: string; sha256: string }[];
  config: { file: string; kind: 'claude-hooks' | 'codex-block' }[];
  /** Install options recorded at init/update, reused by update. */
  options?: { hook: boolean; symlink: boolean; profile?: string };
}

export function sha256(text: string | Buffer): string {
  return createHash('sha256').update(text).digest('hex');
}

// The manifest hashes installed bytes, before Git can convert a tracked file on checkout.
export function installedFileReader(manifest: Manifest | null, toAbs: (key: string) => string) {
  const paths = manifest?.mode === 'repo' ? manifest.files.map((f) => f.path) : [];
  let converted: Set<string> | undefined;
  return (key: string): string => {
    const text = readFileSync(toAbs(key), 'utf8');
    if (!text.includes('\r\n') || !paths.includes(key)) return text;
    converted ??= crlfCheckouts(toAbs('.'), paths);
    return converted.has(key) ? text.replaceAll('\r\n', '\n') : text;
  };
}

export function readManifest(path: string): Manifest | null {
  if (!existsSync(path)) return null;
  const m = JSON.parse(readFileSync(path, 'utf-8')) as Manifest;
  if (
    m?.version !== 1 ||
    !Array.isArray(m.files) ||
    (m.config !== undefined && !Array.isArray(m.config)) ||
    (m.options !== undefined && (typeof m.options?.hook !== 'boolean' || typeof m.options.symlink !== 'boolean'))
  )
    throw new Error(`Invalid manifest: ${path}`);
  return { ...m, config: m.config ?? [] };
}

export function installationRecord(t: Targets) {
  const settings = new Map<string, string>(wiringFiles(t));
  for (const file of settings.keys()) inspect(t.root, file);
  const local = !!inspect(t.root, t.manifestPath);
  const path = local ? t.manifestPath : t.mainManifestPath;
  if (!path) return { local, manifest: null };
  if (!local) inspect(t.configRoot, path);
  const manifest = readManifest(path);
  if (!manifest) return { local, manifest };
  if (manifest.mode !== t.mode) throw new Error(`Wrong installation mode in ${path}`);

  // Recognize the retired wiring record without ever editing those settings.
  settings.set(join(t.root, `.${RETIRED_TOOL}/config.json`), `${RETIRED_TOOL}-hooks`);
  for (const c of manifest.config) {
    if (![...settings].some(([file, kind]) => c?.file === manifestKey(t, file) && c.kind === kind))
      throw new Error(`Unsafe manifest setting: ${c?.file}`);
  }

  // Even an inherited record describes files in the current checkout, not the checkout it came from.
  const seen = new Set<string>();
  for (const entry of manifest.files) {
    const key = entry?.path;
    if (typeof key !== 'string' || typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(entry.sha256))
      throw new Error(`Invalid file entry in ${path}`);
    const file = keyToAbs(t, key);
    if (seen.has(key) || key !== manifestKey(t, file) || !isInstallFile(t, file))
      throw new Error(`Unsafe manifest path: ${key}`);
    seen.add(key);
    inspectInstallFile(t, file);
  }
  return { local, manifest };
}

export function writeManifest(path: string, m: Manifest): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(m, null, 2) + '\n', 'utf-8');
}
