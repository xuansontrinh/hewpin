import { randomUUID } from 'node:crypto';
import {
  accessSync,
  chmodSync,
  constants,
  copyFileSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { inspect } from './legacy.js';
import { sha256 } from './manifest.js';

export interface Entry {
  mode: number;
  bytes?: Buffer;
  id?: string;
}

export function identity(path: string) {
  const { dev, ino, birthtimeNs } = lstatSync(path, { bigint: true });
  if (!ino || !birthtimeNs) throw new Error(`Unsupported file ownership information at ${path}`);
  return `${dev}-${ino}-${birthtimeNs}`;
}

export type Tree = Map<string, Entry>;

export function readEntry(root: string, path: string, maxLinks = 1): Entry | undefined {
  const info = inspect(root, path, maxLinks);
  if (!info) return;
  const mode = info.mode & 0o777;
  const id = identity(path);
  return info.isDirectory() ? { mode, id } : { mode, id, bytes: readFileSync(path) };
}

export interface Version {
  mode: number;
  id?: string;
  hash: string | null;
}

export function version({ mode, id, bytes }: Entry): Version {
  return { mode, id, hash: bytes ? sha256(bytes) : null };
}

export interface Change {
  root: string;
  before: Tree;
  after: Tree;
}

export interface Step {
  root: string;
  path: string;
  base: string;
  before?: Version;
  after?: Version;
  restoreBytes?: Buffer;
  competing?: { file: string; entry: Entry };
}

const restoreDir = (base: string, id: string) => `${base}.restore-${id}`;

export function matches(step: Step, entry?: Entry, expected?: Version) {
  if (!entry || !expected) return !entry && !expected;
  const { id, hash, mode } = version(entry);
  if (hash !== expected.hash || mode !== expected.mode) return false;
  if (id === expected.id) return true;
  if (hash !== null && expected !== step.before) return false;
  const marker = hash === null ? `${step.base}.dir-${id}` : restoreDir(step.base, id!);
  return !!lstatSync(marker, { throwIfNoEntry: false })?.isDirectory();
}

// A stop between link and unlink leaves two names for the same verified file.
export function current({ root, path, base }: Step) {
  const entry = readEntry(root, path, 2);
  if (entry?.bytes && lstatSync(path).nlink === 2) {
    const alias = [`${base}.new`, `${base}.old`, `${base}.undo`, join(restoreDir(base, entry.id!), 'file')].find(
      (file) => inspect(dirname(base), file, 2)?.isFile() && identity(file) === entry.id,
    );
    if (!alias) throw new Error(`Conflict: unknown hard link at ${path}`);
    return { entry, alias };
  }
  return { entry };
}

function check(step: Step, expected?: Version) {
  if (!matches(step, current(step).entry, expected)) throw new Error(`Conflict at ${step.path}`);
}

function publish(step: Step, source: string, expected: Version) {
  const { path, base } = step;
  check(step);
  if (expected.hash === null) {
    mkdirSync(path, { mode: expected.mode });
    // Rollback still knows this directory if there is no space to record its identity.
    expected.id = identity(path);
    chmodSync(path, expected.mode);
    mkdirSync(`${base}.dir-${expected.id}`);
  } else {
    if (!matches(step, readEntry(dirname(base), source), expected)) throw new Error(`Conflict at ${source}`);
    linkSync(source, path);
    unlinkSync(source);
  }
  check(step, expected);
}

function displace(step: Step, expected: Version, destination: string) {
  const { path, base } = step;
  check(step, expected);
  if (expected.hash === null) {
    rmdirSync(path);
    return;
  }
  if (lstatSync(destination, { throwIfNoEntry: false })) throw new Error(`Conflict at ${destination}`);
  // The name can change after the check. Inspect what actually moved, not another read of the live path.
  renameSync(path, destination);
  if (!matches(step, readEntry(dirname(base), destination), expected)) putBack(step, destination);
}

export function putBack(step: Step, file: string): never {
  const { path } = step;
  if (current(step).alias !== file) linkSync(file, path);
  const saved = `${file}.conflict-${randomUUID()}`;
  copyFileSync(file, saved, constants.COPYFILE_EXCL);
  unlinkSync(file);
  throw new Error(
    `Conflict at ${path}. A competing save was put back and copied to ${saved}. Move competing saves aside before retrying.`,
  );
}

function restoreCopy(step: Step, bytes: Buffer, before: Version) {
  const temp = mkdtempSync(`${step.base}.restore-`);
  const file = join(temp, 'file');
  writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 });
  chmodSync(file, before.mode);
  // Record the new identity before publication so a retry can distinguish it from an identical editor save.
  const dir = restoreDir(step.base, identity(file));
  renameSync(temp, dir);
  publish(step, join(dir, 'file'), before);
}

export function rollback(steps: Step[]) {
  const failures = [];
  for (const step of [...steps].reverse()) {
    const { path, base, before, after } = step;
    try {
      if (step.restoreBytes) {
        restoreCopy(step, step.restoreBytes, before!);
        continue;
      }
      const { entry, alias } = current(step);
      const original = matches(step, entry, before);
      if (entry && !original && !matches(step, entry, after)) throw new Error(`Conflict at ${path}`);
      if (alias) unlinkSync(alias);
      if (original) continue;
      if (entry) displace(step, after!, `${base}.undo`);
      if (before) publish(step, `${base}.old`, before);
    } catch (error) {
      // A changed file in one checkout must not prevent restoring the others.
      failures.push(`${path}: ${error}`);
    }
  }
  if (failures.length) throw new Error(failures.join('\n'));
  for (const step of steps) check(step, step.before);
}

export function applyMigration(steps: Step[]) {
  for (const step of steps) check(step, step.before);
  for (const step of steps) {
    const { base, before, after } = step;
    if (before) displace(step, before, `${base}.old`);
    if (after) publish(step, `${base}.new`, after);
    else check(step);
  }
  for (const step of steps) {
    check(step, step.after);
    if (step.before?.hash && !matches(step, readEntry(dirname(step.base), `${step.base}.old`), step.before))
      throw new Error(`Conflict at ${step.path}. Check ${step.base}.old`);
  }
}

export class Migration {
  readonly before: Tree = new Map();
  readonly after: Tree = new Map();

  constructor(readonly root: string) {}

  capture(path: string) {
    const entry = readEntry(this.root, path);
    if (!entry) throw new Error(`Missing file: ${path}`);
    accessSync(dirname(path), constants.W_OK | constants.X_OK);
    this.before.set(path, entry);
    if (!entry.bytes) for (const name of readdirSync(path)) this.capture(join(path, name));
  }

  create(path: string, entry: Entry) {
    if (this.after.has(path) || inspect(this.root, path)) throw new Error(`Conflict: ${path} already exists`);
    const parent = dirname(path);
    if (parent !== this.root && !this.after.has(parent) && !inspect(this.root, parent)) {
      this.create(parent, { mode: 0o755 });
    } else if (!this.after.has(parent)) accessSync(parent, constants.W_OK | constants.X_OK);
    this.after.set(path, entry);
  }
}
