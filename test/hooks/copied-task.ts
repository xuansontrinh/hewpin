import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { statePath, worktreeId } = await import(pathToFileURL(resolve(__dirname, '../../content/hooks/lib.mjs')).href);

const built = new Map<string, string>();

/** A copy of the folder `build` returns, where `build` runs once per `key` in a test file. That folder holds all of
 * the sample task and has a name nothing else in it has, as `mkdtemp` makes one. */
export function copiedTask(key: string, build: () => string): string {
  let from = built.get(key);
  if (!from) built.set(key, (from = build()));
  const to = realpathSync.native(mkdtempSync(join(dirname(from), 'hp-copy-')));
  cpSync(from, to, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true });

  // The folder's name is the same in every spelling of its path.
  const renamed = (text: string) => text.replaceAll(basename(from), basename(to));
  // Not `recursive: true`, which follows a link to a folder, also out of the copy.
  const rename = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) rename(path);
      else if (entry.isSymbolicLink()) {
        const target = readlinkSync(path);
        if (renamed(target) === target) continue;
        unlinkSync(path);
        symlinkSync(renamed(target), path);
      } else if (entry.isFile()) {
        // latin1 keeps every byte of a binary file.
        const text = readFileSync(path, 'latin1');
        if (renamed(text) !== text) writeFileSync(path, renamed(text), 'latin1');
      }
    }
  };
  rename(to);
  // The state file is named after the path of its repository.
  const state = statePath(join(to, '.hewpin'), worktreeId(from));
  if (existsSync(state)) renameSync(state, statePath(join(to, '.hewpin'), worktreeId(to)));
  return to;
}
