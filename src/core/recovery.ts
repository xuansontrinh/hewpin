import { randomUUID } from 'node:crypto';
import {
  accessSync,
  chmodSync,
  constants,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { inspect, legacyPath, skillAndAgentDirs } from './legacy.js';
import type { Targets } from './targets.js';
import { sha256 } from './manifest.js';
import {
  current,
  identity,
  matches,
  readEntry,
  version,
  type Change,
  type Step,
  type Tree,
  type Version,
} from './migration.js';

export function checkIdle(pending: string) {
  const lock = `${pending}.lock`;
  const info = lstatSync(lock, { throwIfNoEntry: false });
  if (!info) return;
  if (!info.isDirectory()) throw new Error(`Unsafe migration lock: ${lock}`);
  const owners = readdirSync(lock);
  if (!owners.length) return;
  const owner = owners[0]!;
  const pid = Number(/^(\d+)-[a-f0-9-]{36}$/.exec(owner)?.[1]);
  if (owners.length !== 1 || !pid) throw new Error(`Unknown migration lock owner: ${lock}`);
  // This run holds no lock yet, so its own id here is a stopped run's id that the system reused. Windows does so quickly.
  if (pid === process.pid) return owner;
  try {
    process.kill(pid, 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return owner;
  }
  throw new Error(`Another migration or recovery is running or cannot be ruled out (process ${pid}).`);
}

export function lockMigration(pending: string) {
  const lock = `${pending}.lock`;
  const stale = checkIdle(pending);
  // Only remove the exact dead owner's marker. A new owner's nonempty directory cannot be replaced.
  if (stale) rmdirSync(join(lock, stale));
  if (lstatSync(lock, { throwIfNoEntry: false })) rmdirSync(lock);
  const temp = mkdtempSync(`${lock}-`);
  const owner = `${process.pid}-${randomUUID()}`;
  mkdirSync(join(temp, owner));
  try {
    renameSync(temp, lock);
  } catch (error) {
    rmdirSync(join(temp, owner));
    rmdirSync(temp);
    throw new Error(`Could not acquire migration lock: ${error}`);
  }
  return () => {
    rmdirSync(join(lock, owner));
    rmdirSync(lock);
  };
}

interface RecordEntry extends Version {
  path: string;
  area?: string;
}

interface RecordPlan {
  root: string;
  before: RecordEntry[];
  after: RecordEntry[];
}

function checkPublication(parent: string, area: string) {
  const probe = mkdtempSync(join(parent, '.hewpin-check-'));
  const source = join(area, randomUUID());
  const destination = join(probe, 'link');
  const moved = `${source}.moved`;
  try {
    saveCopy(source, Buffer.from('probe'));
    const id = identity(source);
    linkSync(source, destination);
    if (identity(destination) !== id || lstatSync(source).nlink !== 2) throw new Error('Unstable file identity');
    try {
      linkSync(source, destination);
      throw new Error('Hard links can overwrite an existing file');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    renameSync(destination, moved);
    if (identity(moved) !== id) throw new Error('Unstable identity after rename');
  } catch (error) {
    throw new Error(`Unsupported ownership or no-overwrite publication at ${parent}: ${error}`);
  } finally {
    rmSync(probe, { recursive: true });
    rmSync(source, { force: true });
    rmSync(moved, { force: true });
  }
}

export function checkRecovery(steps: Step[]) {
  const checked = new Set<string>();
  for (const { root, base } of steps) {
    const area = dirname(base);
    const parent = lstatSync(root).dev === lstatSync(area).dev ? root : dirname(area);
    if (!checked.has(parent)) checkPublication(parent, area);
    checked.add(parent);
  }
}

function stepsFor(journal: RecordPlan[], pending: string): Step[] {
  return journal.flatMap(({ root, before, after }, index) => {
    const originals = new Map(before.map((entry) => [entry.path, entry]));
    const changes = new Map(after.map((entry) => [entry.path, entry]));
    const paths = new Set([...changes.keys(), ...[...originals.keys()].reverse()]);
    return [...paths].map((path, n) => {
      const old = originals.get(path);
      const next = changes.get(path);
      const area = (next ?? old)!.area ?? pending;
      return { root, path, base: join(area, `${index}-${n}`), before: old, after: next };
    });
  });
}

function saveCopy(copy: string, bytes: Buffer) {
  writeFileSync(copy, bytes, { flag: 'wx', mode: 0o600 });
  if (!readFileSync(copy).equals(bytes)) throw new Error(`Could not verify recovery copy: ${copy}`);
}

export function saveOriginals(plans: Change[], pending: string) {
  // Only a complete, verified copy may appear at the path a retry looks for.
  const backup = mkdtempSync(`${pending}-`);
  const external: string[] = [];
  try {
    const journal = plans.map(({ root, before, after }, index) => {
      const areas = new Map<number, string | undefined>();
      function records(tree: Tree): RecordEntry[] {
        return [...tree].map(([path, entry]) => {
          let parent = dirname(path);
          while (before.has(parent) || after.has(parent)) parent = dirname(parent);
          const dev = lstatSync(parent).dev;
          if (before.has(path) && lstatSync(path).dev !== dev) throw new Error(`Unsupported mount at ${path}`);
          if (!areas.has(dev)) {
            const folder = lstatSync(root).dev === dev ? root : parent;
            const area = dev === lstatSync(backup).dev ? undefined : mkdtempSync(join(folder, '.hewpin-recovery-'));
            if (area) {
              external.push(area);
              // A worktree on another device cannot keep its displaced files under the common Git directory.
              saveCopy(join(area, '.gitignore'), Buffer.from('*\n'));
            }
            checkPublication(folder, area ?? backup);
            areas.set(dev, area);
          }
          return { path, area: areas.get(dev), ...version(entry) };
        });
      }
      const plan = { root, before: records(before), after: records(after) };
      for (const [file, { bytes }] of before) {
        const copy = join(backup, String(index), relative(root, file));
        mkdirSync(bytes ? dirname(copy) : copy, { recursive: true });
        if (bytes) saveCopy(copy, bytes);
      }
      return plan;
    });
    const files = new Map(plans.flatMap((plan) => [...plan.after]));
    for (const { path, after, base } of stepsFor(journal, backup)) {
      if (!after) continue;
      delete after.id;
      if (after.hash === null) {
        if (process.platform === 'win32') after.mode = 0o666; // Node reports every writable Windows folder as 0o666.
        continue;
      }
      const file = `${base}.new`;
      saveCopy(file, files.get(path)!.bytes!);
      chmodSync(file, after.mode);
      after.mode = lstatSync(file).mode & 0o777;
      after.id = identity(file);
    }
    const bytes = Buffer.from(JSON.stringify(journal, null, 2));
    saveCopy(join(backup, 'journal.json'), bytes);
    mkdirSync(join(backup, sha256(bytes)));
    renameSync(backup, pending);
    return stepsFor(journal, pending);
  } catch (error) {
    if (lstatSync(backup, { throwIfNoEntry: false })) {
      for (const dir of [backup, ...external]) rmSync(dir, { recursive: true });
    }
    throw error;
  }
}

export function retainCopy(pending: string) {
  const backup = `${pending}-${randomUUID()}`;
  renameSync(pending, backup);
  console.log(`Recovery copy (keep until you choose to remove it): ${backup}`);
}

function recoveryPath(t: Targets, path: string, directory: boolean) {
  if (path === t.claudeSettingsPath || path === t.codexConfigPath) return !directory;
  const dirs = skillAndAgentDirs(t);
  for (const dir of dirs) {
    if (path.startsWith(dir + sep + 'hewpin-') || path.startsWith(dir + sep + 'loopwright-')) return true;
  }
  for (const dir of [t.stateDir, t.hewpinHome, t.piExtensionDir]) {
    if (!dir) continue;
    for (const home of [dir, legacyPath(t, dir)]) if (path === home || path.startsWith(home + sep)) return true;
    dirs.push(dir);
  }
  return directory && dirs.some((dir) => dir === path || dir.startsWith(path + sep));
}

export function interrupted(pending: string, targets: Targets[], command: string) {
  const info = lstatSync(pending, { throwIfNoEntry: false });
  if (!info) return;
  const file = join(pending, 'journal.json');
  if (!info.isDirectory() || !inspect(pending, file)?.isFile()) throw new Error(`Unsafe recovery path: ${pending}`);
  const bytes = readFileSync(file);
  if (!inspect(pending, join(pending, sha256(bytes)))?.isDirectory())
    throw new Error(`Unsafe recovery path or damaged journal: ${file}`);
  const journal: RecordPlan[] = JSON.parse(bytes.toString());
  const plans: Change[] = journal.map(({ root, before, after }, index) => {
    const target = targets.find((t) => t.root === root);
    if (!target) throw new Error(`Missing recovery worktree: ${root}`);
    const originals: Tree = new Map();
    for (const { path, hash, area } of [...before, ...after]) {
      if (!recoveryPath(target, path, hash === null)) throw new Error(`Unsafe recovery path: ${path}`);
      if (area && (!/^\.hewpin-recovery-\w+$/.test(basename(area)) || !inspect(root, area)?.isDirectory()))
        throw new Error(`Unsafe recovery path: ${area}`);
    }
    for (const old of before) {
      const copy = join(pending, String(index), relative(root, old.path));
      const saved = readEntry(pending, copy);
      if (!saved || version(saved).hash !== old.hash) throw new Error(`Damaged recovery copy: ${copy}`);
      originals.set(old.path, { ...saved, mode: old.mode });
    }
    return { root, before: new Map(), after: originals };
  });
  const steps = stepsFor(journal, pending);
  const paths = new Set(steps.map((step) => step.path));
  for (const step of steps) {
    const { root, path, before, after, base } = step;
    const { entry, alias } = current(step);
    // A stop after rename or link can strand an editor save under either private name.
    const old = `${base}.old`;
    const undo = `${base}.undo`;
    const displacedAt = (file: string) => (alias === file ? entry : readEntry(dirname(base), file));
    const saved = displacedAt(old);
    for (const [file, displaced, expected] of [
      [old, saved, before],
      [undo, displacedAt(undo), after],
    ] as const) {
      if (!displaced || matches(step, displaced, expected)) continue;
      if (!displaced.bytes || (entry && alias !== file))
        throw new Error(
          `Conflict at ${path}. Compare ${file} with the live file and originals in ${pending}. Move competing saves aside and run \`${command}\` again.`,
        );
      step.competing = { file, entry: displaced };
    }
    if (step.competing) continue;
    const original = matches(step, entry, before);
    const changed = entry && !original && !matches(step, entry, after);
    if (changed && !entry.bytes && (before?.hash === null || after?.hash === null) && !readdirSync(path).length)
      throw new Error(
        `Cannot verify ownership of this folder after interruption: ${path}. Check for files and subfolders, including hidden ones. Only if it is empty, move it aside to an unused path outside the installation and task folders. Keep the recovery copy at ${pending} and run \`${command}\` again to restore the originals.`,
      );
    const needsCopy = !changed && !original && before?.hash && !saved;
    if (
      changed ||
      (entry && needsCopy) ||
      (entry && !entry.bytes && !before && readdirSync(path).some((name) => !paths.has(join(path, name))))
    )
      throw new Error(
        `Changed after interruption: ${path}. Compare with the originals in ${pending} and any displaced files at ${old} or ${undo}. Move competing saves aside before retrying.`,
      );
    const plan = plans.find((plan) => plan.root === root)!;
    if (entry) plan.before.set(path, entry);
    else if (needsCopy) step.restoreBytes = plan.after.get(path)!.bytes;
    if (entry || before) {
      let parent = dirname(path);
      while (parent !== root && !inspect(root, parent)) parent = dirname(parent);
      accessSync(parent, constants.W_OK | constants.X_OK);
    }
  }
  return { plans, steps };
}
