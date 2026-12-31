import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { git, makeRepo, runHp } from './helpers.js';

const TASK = 'tasks/t.md';

function pulledLocks(files: string[]): string[] | undefined {
  const repo = makeRepo();
  const commit = (content: string) => {
    for (const file of files) writeFileSync(join(repo, file), content);
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-q', '-m', 'edit']);
  };
  const hp = (...args: string[]) => {
    const r = runHp(repo, args);
    expect(r.code, r.stderr).toBe(0);
    return r.stdout;
  };
  commit('original\n');
  hp('start', TASK);
  hp('stage', 'test');
  hp('lock', ...files);
  hp('stage', 'build');
  commit('pulled\n');
  hp('start', TASK, '--force', '--base', 'HEAD');
  hp('stage', 'build');
  return JSON.parse(hp('brief', 'implementer')).pulledLocks?.sort();
}

// Windows does not allow these file names.
describe.skipIf(process.platform === 'win32')('brief pulledLocks with whitespace at the start of a path', () => {
  it.each([
    ['a line break', '\nx.txt'],
    ['a space', ' x.txt'],
    ['a tab', '\tx.txt'],
  ])('lists a pulled locked file whose path starts with %s', (_, file) => {
    expect(pulledLocks([file])).toEqual([file]);
  });

  it.each(['\nx.txt', ' x.txt', '\tx.txt'])('lists %j next to another pulled locked file', (file) => {
    expect(pulledLocks([file, 'b.txt'])).toEqual([file, 'b.txt']);
  });
});
