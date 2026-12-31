import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addWorktree } from './checkout-name-helpers.js';
import { makeBareRepo } from './hooks/helpers.js';
import { piTarget, restartLines } from './pi-install-helpers.js';

/** A checkout with the install committed: the files are there, the ignored `.hewpin/` with its manifest is not. */
function clone() {
  const target = piTarget('repo');
  target.run(['init']);
  rmSync(join(target.repo, '.hewpin'), { recursive: true });
  return target;
}

describe('the restart warning in a clone with the install committed', () => {
  it('comes when the run replaces a file of the pi extension', () => {
    const { run, extension } = clone();
    writeFileSync(join(extension, 'protections.mjs'), '// an earlier version\n');
    expect(restartLines(run(['update', '--force']))).toHaveLength(1);
  });

  it('comes when the run restores a missing file of the pi extension', () => {
    const { run, extension } = clone();
    rmSync(join(extension, 'protections.mjs'));
    expect(restartLines(run(['update']))).toHaveLength(1);
  });

  it('stays away when the extension is left as it was', () => {
    expect(restartLines(clone().run(['update']))).toEqual([]);
  });

  it('stays away from a run without hooks, which writes no file of the extension there', () => {
    const { run, extension } = clone();
    rmSync(join(extension, 'protections.mjs'));
    expect(restartLines(run(['update', '--no-hook']))).toEqual([]);
    expect(existsSync(join(extension, 'protections.mjs'))).toBe(false);
  });
});

it('stays away from the first install of the extension in a new linked worktree of an installed repo', () => {
  const { repo, run } = piTarget('repo', makeBareRepo());
  run(['init']);
  const worktree = addWorktree(repo, 'new', 'new');
  const target = piTarget('repo', worktree);
  expect(restartLines(target.run(['update']))).toEqual([]);
  expect(existsSync(join(target.extension, 'index.js'))).toBe(true);
});
