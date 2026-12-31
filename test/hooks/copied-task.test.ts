import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { copiedTask } from './copied-task.js';
import { git, makeRepo, runHp } from './helpers.js';
import { hp } from './hp-save-helpers.js';

/** A task in stage test with a locked test, built with the real commands. A note in the task file names the repo. */
function sampleTask(): string {
  const repo = makeRepo();
  writeFileSync(
    join(repo, '.hewpin/tasks/t.md'),
    `# T\n\nstatus: active\nstage: plan\nprofile: balanced\n\n## Goal\n\nx\n\n## Notes\n\n${join(repo, 'a.test.js')}\n`,
  );
  hp(repo, ['start', 'tasks/t.md']);
  hp(repo, ['stage', 'test']);
  writeFileSync(join(repo, 'a.test.js'), 'one\n');
  hp(repo, ['lock', 'a.test.js']);
  return repo;
}

const status = (repo: string) => JSON.parse(hp(repo, ['status', '--history']));
const lockCheck = (repo: string) => JSON.parse(runHp(repo, ['check-locks']).stdout);
const taskFile = (repo: string) => readFileSync(join(repo, '.hewpin/tasks/t.md'), 'utf8');
const commits = (repo: string) => git(repo, ['rev-list', '--count', 'HEAD']).trim();

describe('copied sample task', () => {
  it('gives the state tool the same task, stage, history and locked tests as the built one', () => {
    let built = '';
    let builtStatus: Record<string, unknown> = {};
    const copy = copiedTask('same-state', () => {
      built = sampleTask();
      builtStatus = status(built);
      return built;
    });
    expect(copy).not.toBe(built);

    const copyStatus = status(copy);
    expect(realpathSync.native(copyStatus.worktree)).toBe(realpathSync.native(copy));
    expect({ ...copyStatus, worktree: builtStatus['worktree'] }).toEqual(builtStatus);
    expect(lockCheck(copy)).toMatchObject({ ok: true, changed: [], missing: [] });

    writeFileSync(join(copy, 'a.test.js'), 'two\n');
    expect(lockCheck(copy)).toMatchObject({ ok: false, changed: ['a.test.js'] });
  });

  it('has no file that names the folder it was built in', () => {
    let built = '';
    const copy = copiedTask('no-old-folder', () => (built = sampleTask()));
    const files = readdirSync(copy, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
    expect(files.length).toBeGreaterThan(0);
    // The folder name is unique, so it stands for the path however a file spells the separators.
    const naming = files
      .map((entry) => join(entry.parentPath, entry.name))
      .filter((file) => readFileSync(file, 'utf8').includes(basename(built)));
    expect(naming).toEqual([]);
    expect(taskFile(copy)).toContain('a.test.js');
  });

  it('builds once per key', () => {
    const built: string[] = [];
    const copy = (key: string) =>
      copiedTask(key, () => {
        built.push(key);
        return sampleTask();
      });
    const folders = [copy('first'), copy('first'), copy('second'), copy('first'), copy('second')];
    expect(built).toEqual(['first', 'second']);
    expect(new Set(folders).size).toBe(folders.length);
  });

  it('keeps a change to one copy away from the other copies and the next one', () => {
    const copy = () => copiedTask('separate', sampleTask);
    const changed = copy();
    const other = copy();
    const before = taskFile(other).replaceAll(other, 'REPO');

    hp(changed, ['stage', 'build']);
    writeFileSync(join(changed, 'a.test.js'), 'two\n');
    git(changed, ['add', 'a.test.js']);
    git(changed, ['commit', '-q', '-m', 'change']);

    for (const untouched of [other, copy()]) {
      expect(status(untouched).stage).toBe('test');
      expect(lockCheck(untouched)).toMatchObject({ ok: true });
      expect(commits(untouched)).toBe('1');
      expect(taskFile(untouched).replaceAll(untouched, 'REPO')).toBe(before);
    }
  });
});
