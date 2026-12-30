import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { crlfCheckouts } from './git.js';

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
  try {
    const m = JSON.parse(readFileSync(path, 'utf-8')) as Manifest;
    if (m && m.version === 1 && Array.isArray(m.files)) {
      return { ...m, config: Array.isArray(m.config) ? m.config : [] };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeManifest(path: string, m: Manifest): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(m, null, 2) + '\n', 'utf-8');
}
