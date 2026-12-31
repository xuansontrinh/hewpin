import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sha256 } from '../src/core/manifest.js';
import { readJson } from './helpers.js';
import { filesIn, MODES, piTarget, restartLines } from './pi-install-helpers.js';

/** An install whose manifest also lists a file in a subfolder of the pi extension, which this version does not ship. */
function withOldSubfolderFile(mode: (typeof MODES)[number]) {
  const target = piTarget(mode);
  target.run(['init']);
  const file = join(target.extension, 'lib/old.mjs');
  mkdirSync(join(target.extension, 'lib'));
  writeFileSync(file, '// old\n');
  const manifestPath =
    mode === 'repo' ? join(target.repo, '.hewpin/manifest.json') : join(target.home, '.config/hewpin/manifest.json');
  const manifest = readJson(manifestPath);
  const path = mode === 'repo' ? relative(target.repo, file).replaceAll('\\', '/') : file;
  manifest.files.push({ path, sha256: sha256(readFileSync(file, 'utf8')) });
  writeFileSync(manifestPath, JSON.stringify(manifest));
  return target;
}

describe.each(MODES)('the restart warning of a %s install', (mode) => {
  it('comes when update removes a file in a subfolder of the pi extension', () => {
    expect(restartLines(withOldSubfolderFile(mode).run(['update']))).toHaveLength(1);
  });

  it('comes when uninstall removes only a file in a subfolder of the pi extension', () => {
    const { run, extension } = withOldSubfolderFile(mode);
    // Edited files are kept, which leaves the one in the subfolder as the only file of the extension to remove.
    for (const name of Object.keys(filesIn(extension)))
      if (!name.includes('/')) writeFileSync(join(extension, name), '// edited\n');
    expect(restartLines(run(['uninstall']))).toHaveLength(1);
  });

  // A repo cannot tell this from a linked worktree that never had the extension.
  it(`${mode === 'global' ? 'comes' : 'stays away'} when update restores a pi extension folder deleted as a whole`, () => {
    const { run, extension } = piTarget(mode);
    run(['init']);
    rmSync(extension, { recursive: true });
    expect(restartLines(run(['update']))).toHaveLength(mode === 'global' ? 1 : 0);
  });
});
