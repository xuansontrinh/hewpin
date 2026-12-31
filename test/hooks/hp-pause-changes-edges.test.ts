import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { copiedTask } from './copied-task.js';
import { commitAll } from './fingerprint-submodule-helpers.js';
import { git, nestedRepo, runHp } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import { LOCKED } from './pause-fixtures.js';
import {
  changeableTask,
  folderState,
  pauseWithStash,
  resumeTask,
  stashes,
  statusOf,
  write,
} from './pause-change-fixtures.js';
import { refusesWith } from './refusal-helpers.js';
import { TASK, buildTaskAs, claude, state, hp as sessionHp, stubNoSession } from './session-fixtures.js';
import { status } from './stop-gate-helpers.js';

it('refuses --stash together with --keep-changes and changes nothing', () => {
  const repo = changeableTask();
  write(repo, 'changed.txt', 'two\n');
  const before = folderState(repo);

  refusesWith(repo, ['pause', 'later', '--stash', '--keep-changes'], /unused --keep-changes/);

  expect(folderState(repo)).toEqual(before);
});

it("refuses --stash for uncommitted files of Hewpin's own install, which --keep-changes leaves in place", () => {
  const repo = changeableTask();
  const own = '.agents/hewpin/hooks/hewpin.mjs';
  write(repo, own, 'tool\n');
  write(repo, '.hewpin/manifest.json', JSON.stringify({ version: 1, files: [{ path: own }] }));
  write(repo, 'changed.txt', 'two\n');
  const before = folderState(repo);

  refusesWith(repo, ['pause', 'later', '--stash'], /Hewpin's own files.*commit them or use --keep-changes/);

  expect(folderState(repo)).toEqual(before);
  hp(repo, ['pause', 'later', '--keep-changes']);
  expect(folderState(repo)).toEqual(before);
});

it('pauses a clean folder where git shows the number of stashes in its status', () => {
  const repo = changeableTask();
  git(repo, ['config', 'status.showStash', 'true']);
  write(repo, 'changed.txt', 'two\n');
  git(repo, ['stash', 'push', '-q']);

  hp(repo, ['pause', 'later']);

  expect(statusOf(repo)).toBe('');
});

describe('pause --stash with something a stash cannot hold where git would put a tracked file back', () => {
  it.each([
    [
      'an ignored file in a folder that replaced the file',
      'changed.txt/user.log',
      (repo: string) => {
        rmSync(join(repo, 'changed.txt'));
        write(repo, 'changed.txt/user.log', 'notes of the user\n');
      },
    ],
    [
      'an ignored file in a folder that replaced a removed file',
      'changed.txt/user.log',
      (repo: string) => {
        git(repo, ['rm', '-q', 'changed.txt']);
        write(repo, 'changed.txt/user.log', 'notes of the user\n');
      },
    ],
    [
      'a nested git repo in a folder that replaced the file',
      'changed.txt/vendored/',
      (repo: string) => {
        rmSync(join(repo, 'changed.txt'));
        mkdirSync(join(repo, 'changed.txt'));
        nestedRepo(join(repo, 'changed.txt/vendored'), 'inner.txt');
      },
    ],
    [
      'an ignored file that replaced a folder',
      'dir',
      (repo: string) => {
        commitFile(repo, 'dir/file', 'one\n');
        rmSync(join(repo, 'dir'), { recursive: true });
        write(repo, '.git/info/exclude', 'dir\n');
        write(repo, 'dir', 'notes of the user\n');
      },
    ],
  ])('refuses on %s, names it and changes nothing', (_name, named, make) => {
    const repo = changeableTask();
    make(repo);
    const before = folderState(repo);

    refusesWith(repo, ['pause', 'later', '--stash'], new RegExp(`would delete files[^\\n]*\\n${named}$`, 'm'));

    expect(folderState(repo)).toEqual(before);
    expect(existsSync(join(repo, named))).toBe(true);
  });

  it('stashes next to ignored files and a file removed from the index only, which stay', () => {
    const repo = changeableTask();
    write(repo, 'zzdir/untracked.txt', 'work of the task\n');
    write(repo, 'zzdir/user.log', 'notes of the user\n');
    git(repo, ['rm', '-q', '--cached', 'changed.txt']);
    write(repo, '.git/info/exclude', 'changed.txt\n');

    pauseWithStash(repo);

    expect(textOf(repo, 'zzdir/user.log')).toBe('notes of the user\n');
    expect(textOf(repo, 'changed.txt')).toBe('one\n');
  });
});

describe('continue with a stash and a sparse checkout set during the pause', () => {
  const leaveOut = (repo: string) => git(repo, ['sparse-checkout', 'set', '--no-cone', '/*', '!/dir/']);

  it.each([
    ['changes', 'dir/file', (repo: string) => write(repo, 'dir/file', 'work of the task\n')],
    ['deletes', 'dir/file', (repo: string) => rmSync(join(repo, 'dir/file'))],
    [
      'adds',
      'dir/added',
      (repo: string) => {
        write(repo, 'dir/added', 'work of the task\n');
        git(repo, ['add', 'dir/added']);
      },
    ],
    [
      'only stages a change of',
      'dir/file',
      (repo: string) => {
        write(repo, 'dir/file', 'staged\n');
        git(repo, ['add', 'dir/file']);
        write(repo, 'dir/file', 'one\n');
      },
    ],
  ])('keeps the stash when it %s a file that is left out', (_name, file, make) => {
    const repo = changeableTask();
    commitFile(repo, 'dir/file', 'one\n');
    write(repo, 'changed.txt', 'two\n');
    make(repo);
    const worked = folderState(repo);
    const { stash } = pauseWithStash(repo);
    leaveOut(repo);
    const before = folderState(repo);

    const r = runHp(repo, ['continue', 'tasks/t.md']);

    expect(r.code, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout).stash).toEqual({ kept: stash });
    expect(r.stderr).toMatch(new RegExp(`the sparse checkout leaves out[^\\n]*\\n${file}$`, 'm'));
    expect(folderState(repo)).toEqual(before);
    git(repo, ['sparse-checkout', 'disable']);
    git(repo, ['stash', 'apply', '-q', '--index']);
    expect(folderState(repo)).toEqual({ ...worked, stashes: [stash] });
  });

  it('puts the stash back when the sparse checkout leaves out none of its files', () => {
    const repo = changeableTask();
    commitFile(repo, 'dir/file', 'one\n');
    write(repo, 'changed.txt', 'two\n');
    pauseWithStash(repo);
    leaveOut(repo);

    expect(resumeTask(repo).stash).toBe('applied');
    expect(textOf(repo, 'changed.txt')).toBe('two\n');
    expect(statusOf(repo)).toBe(' M changed.txt');
  });
});

describe('a pause from a session that does not work on the task, with a question open', () => {
  const OPEN = 'implementer deviation';
  const taskWithQuestion = () => {
    stubNoSession();
    return copiedTask('task with a question', () => {
      const repo = buildTaskAs(claude('a'));
      git(repo, ['config', 'user.name', 't']);
      git(repo, ['config', 'user.email', 't@t']);
      commitAll(repo, 'work');
      sessionHp(repo, ['await-user', OPEN], claude('a'));
      write(repo, 'changed.txt', 'work of the task\n');
      return repo;
    });
  };
  const refusedPause = (repo: string, env: Record<string, string>) =>
    expect(runHp(repo, ['pause', 'later'], undefined, env).stderr).toContain('uncommitted changes');

  // The commands of the flow skill for each choice of its question how to shelve the changes.
  it.each<[string, [args: string[], input?: string][]]>([
    [
      'a commit to a working branch',
      [
        [['commit', '--check']],
        [['save', 'answer'], 'commit them'],
        [['resume']],
        [['branch', 'work/later']],
        [['commit', '--prepare']],
        [['commit'], 'Work so far\n'],
        [['pause', 'later']],
      ],
    ],
    ['a stash', [[['resume']], [['pause', 'later', '--stash']]]],
    ['leaving them in the folder', [[['resume']], [['pause', 'later', '--keep-changes']]]],
    ['a new worktree instead of pausing', [[['resume']]]],
  ])('keeps the question unanswered through %s', (choice, commands) => {
    const repo = taskWithQuestion();
    const b = { CLAUDE_CODE_SESSION_ID: 'b' };

    refusedPause(repo, b);
    sessionHp(repo, ['await-user', '--aside', 'uncommitted changes before a pause'], b);
    for (const [args, input] of commands) sessionHp(repo, args, b, input);
    if (!choice.startsWith('a new worktree')) sessionHp(repo, ['continue', TASK], claude('c'));

    expect(state(repo)).toMatchObject({ awaitingUser: OPEN });
    expect(state(repo).answered).toBeUndefined();
  });

  it('a refused pause without a session id keeps the record of the working sessions', () => {
    const repo = taskWithQuestion();

    refusedPause(repo, {});

    expect(state(repo).sessions).toEqual(['a']);
  });
});

describe('a submodule that moved or is gone', () => {
  it.each([
    [
      'at another commit',
      (repo: string) => {
        write(repo, 'sub/a.txt', 'two\n');
        commitAll(join(repo, 'sub'), 'work inside');
      },
    ],
    ['deleted', (repo: string) => rm(join(repo, 'sub'), { recursive: true, force: true })],
  ])('counts as an uncommitted change that --stash refuses: %s', async (_name, make) => {
    const repo = changeableTask();
    await make(repo);

    refusesWith(repo, ['pause', 'later'], /^sub$/m);
    refusesWith(repo, ['pause', 'later', '--stash'], /submodule/);
  });
});

describe('continue with a stash', () => {
  it('stages again what was staged', () => {
    const repo = changeableTask();
    write(repo, 'changed.txt', 'staged\n');
    git(repo, ['add', 'changed.txt']);
    write(repo, 'changed.txt', 'staged, then changed\n');
    const before = folderState(repo);
    pauseWithStash(repo);

    resumeTask(repo);

    expect(folderState(repo)).toEqual(before);
  });

  it('keeps a staged change of the user as it was when the stash conflicts with it', () => {
    const repo = changeableTask();
    write(repo, 'changed.txt', 'work of the task\n');
    write(repo, 'doomed.txt', 'work of the task\n');
    const { stash } = pauseWithStash(repo);
    write(repo, 'changed.txt', 'staged work of the user\n');
    git(repo, ['add', 'changed.txt']);
    const before = folderState(repo);

    const printed = resumeTask(repo);

    expect(printed.stash).toEqual({ kept: stash });
    expect(folderState(repo)).toEqual(before);
    expect(readFileSync(join(repo, 'changed.txt'), 'utf8')).toBe('staged work of the user\n');
  });

  it.each([
    [
      'staged and edited again',
      (repo: string) => {
        write(repo, 'doomed.txt', 'staged by the user\n');
        git(repo, ['add', 'doomed.txt']);
        write(repo, 'doomed.txt', 'staged, then edited by the user\n');
      },
    ],
    [
      'staged and deleted',
      (repo: string) => {
        write(repo, 'doomed.txt', 'staged by the user\n');
        git(repo, ['add', 'doomed.txt']);
        rmSync(join(repo, 'doomed.txt'));
      },
    ],
    ['deleted where the stash writes', (repo: string) => rmSync(join(repo, 'changed.txt'))],
  ])('keeps a file of the user that is %s when git cannot apply the stash', (_name, make) => {
    const repo = changeableTask();
    write(repo, 'changed.txt', 'work of the task\n');
    // A staged change in the stash makes git unstage everything before it tries to apply.
    write(repo, 'added.txt', 'work of the task\n');
    git(repo, ['add', 'added.txt']);
    const { stash } = pauseWithStash(repo);
    commitFile(repo, 'changed.txt', 'conflicting\n');
    make(repo);
    const before = folderState(repo);

    const printed = resumeTask(repo);

    expect(printed.stash).toEqual({ kept: stash });
    expect(folderState(repo)).toEqual(before);
  });

  it.each([
    ['a file the stash changes was deleted', (repo: string) => rmSync(join(repo, 'changed.txt'))],
    [
      'a commit has a file where the stash holds an untracked one',
      (repo: string) => commitFile(repo, 'zzdir/untracked.txt', 'committed\n'),
    ],
    [
      'a commit has a file where the stash needs a folder for an untracked one',
      (repo: string) => commitFile(repo, 'zzdir', 'committed\n'),
    ],
  ])('keeps the stash and leaves the folder as it was when %s', (_name, make) => {
    const repo = changeableTask();
    write(repo, 'changed.txt', 'work of the task\n');
    write(repo, 'zzdir/untracked.txt', 'work of the task\n');
    const { stash } = pauseWithStash(repo);
    make(repo);
    const before = folderState(repo);

    const printed = resumeTask(repo);

    expect(printed.stash).toEqual({ kept: stash });
    expect(folderState(repo)).toEqual(before);
  });

  // The fake git is a shell script, which Windows does not start as `git`.
  it.skipIf(process.platform === 'win32')('keeps the stash with a git too old to work out the result', () => {
    const repo = changeableTask();
    write(repo, 'changed.txt', 'two\n');
    const { stash } = pauseWithStash(repo);
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    // Before 2.38, git prints its usage and exits 129 for `merge-tree --write-tree`.
    write(repo, '.git/old/git', `#!/bin/sh\n[ "$1" = merge-tree ] && exit 129\nexec "${real}" "$@"\n`);
    chmodSync(join(repo, '.git/old/git'), 0o755);

    const path = `${join(repo, '.git/old')}${delimiter}${process.env['PATH']}`;
    const r = runHp(repo, ['continue', 'tasks/t.md'], undefined, { PATH: path });

    expect(r.code, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout).stash).toEqual({ kept: stash });
    expect(r.stderr).toContain(`needs git 2.38 or later, so it is kept; apply it by hand with: git stash apply`);
    expect(statusOf(repo)).toBe('');
    expect(stashes(repo)).toEqual([stash]);
  });

  it('keeps the stash and says so when git cannot write the result', () => {
    const repo = changeableTask();
    write(repo, 'changed.txt', 'work of the task\n');
    const { stash } = pauseWithStash(repo);
    write(repo, '.git/info/attributes', 'changed.txt filter=broken\n');
    git(repo, ['config', 'filter.broken.clean', 'cat']);
    git(repo, ['config', 'filter.broken.smudge', 'false']);
    git(repo, ['config', 'filter.broken.required', 'true']);

    const r = runHp(repo, ['continue', 'tasks/t.md']);

    expect(r.code, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout).stash).toEqual({ kept: stash });
    expect(r.stderr).toMatch(/writing the stash of the pause failed and nothing is undone \(.+broken/s);
    expect(stashes(repo)).toEqual([stash]);
  });

  it('continues the task and puts nothing back when the stash was dropped by hand', () => {
    const repo = changeableTask();
    write(repo, 'changed.txt', 'two\n');
    pauseWithStash(repo);
    git(repo, ['stash', 'drop', '-q']);

    const r = runHp(repo, ['continue', 'tasks/t.md']);

    expect(r.code, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout).stash).toBeUndefined();
    expect(r.stderr).toContain('no longer in git stash list');
    expect(statusOf(repo)).toBe('');
    expect(status(repo).task).toBe('tasks/t.md');
    expect(stashes(repo)).toEqual([]);
  });
});

describe('continue with a stash where the folder changed in a way git does not list', () => {
  it.each([
    ['an empty folder', 'zzdir/untracked.txt'],
    ['a folder of empty folders', 'zzdir/untracked.txt/inner'],
  ])('keeps the stash and changes nothing with %s where it has an untracked file', (_name, folder) => {
    const repo = changeableTask();
    write(repo, 'changed.txt', 'work of the task\n');
    write(repo, 'zzdir/untracked.txt', 'work of the task\n');
    const { stash } = pauseWithStash(repo);
    mkdirSync(join(repo, folder), { recursive: true });
    const before = folderState(repo);

    const r = runHp(repo, ['continue', 'tasks/t.md']);

    expect(JSON.parse(r.stdout).stash).toEqual({ kept: stash });
    expect(r.stderr).toMatch(/where an empty folder is[^\n]*\nzzdir\/untracked\.txt$/m);
    expect(folderState(repo)).toEqual(before);
    expect(existsSync(join(repo, folder))).toBe(true);
  });

  it('puts back a folder that replaced a file whose removal is staged', () => {
    const repo = changeableTask();
    rmSync(join(repo, 'changed.txt'));
    write(repo, 'changed.txt/inner.txt', 'work of the task\n');
    git(repo, ['rm', '-q', '--cached', 'changed.txt']);
    const before = folderState(repo);
    pauseWithStash(repo);

    expect(resumeTask(repo).stash).toBe('applied');
    expect(folderState(repo)).toEqual({ ...before, stashes: [] });
  });

  it('puts back an untracked file that replaced a tracked folder', () => {
    const repo = changeableTask();
    commitFile(repo, 'dir/file', 'one\n');
    rmSync(join(repo, 'dir'), { recursive: true });
    write(repo, 'dir', 'work of the task\n');
    const before = folderState(repo);
    pauseWithStash(repo);

    expect(resumeTask(repo).stash).toBe('applied');
    expect(folderState(repo)).toEqual({ ...before, stashes: [] });
  });
});

describe('continue with a stash and locked tests it does not put back as files', () => {
  const lockedLines = (): string =>
    copiedTask('locked test with lines', () => {
      const repo = changeableTask();
      hp(repo, ['stage', 'test']);
      write(repo, LOCKED, 'one\ntwo\n');
      hp(repo, ['lock', LOCKED]);
      hp(repo, ['stage', 'build']);
      commitAll(repo, 'a test with lines');
      return repo;
    });

  it('keeps other line endings the user gave a locked test the stash does not hold', () => {
    const repo = lockedLines();
    write(repo, 'changed.txt', 'two\n');
    pauseWithStash(repo);
    write(repo, LOCKED, 'one\r\ntwo\r\n');

    expect(resumeTask(repo).stash).toBe('applied');
    expect(textOf(repo, LOCKED)).toBe('one\r\ntwo\r\n');
  });

  it('puts the stash back next to a locked test the user replaced by a folder', () => {
    const repo = lockedLines();
    write(repo, 'changed.txt', 'two\n');
    pauseWithStash(repo);
    rmSync(join(repo, LOCKED));
    write(repo, `${LOCKED}/notes.txt`, 'notes of the user\n');

    expect(resumeTask(repo).stash).toBe('applied');
    expect(stashes(repo)).toEqual([]);
  });

  it('puts back a locked test that the stash replaces by a folder', () => {
    const repo = lockedLines();
    // git leaves the removal out of a stash when it is not staged.
    git(repo, ['rm', '-q', LOCKED]);
    write(repo, `${LOCKED}/inner.txt`, 'work of the task\n');
    git(repo, ['add', LOCKED]);
    pauseWithStash(repo);

    expect(resumeTask(repo).stash).toBe('applied');
    expect(textOf(repo, `${LOCKED}/inner.txt`)).toBe('work of the task\n');
    expect(stashes(repo)).toEqual([]);
  });

  it('puts back a file that replaces the folder of a locked test', () => {
    const repo = lockedLines();
    rmSync(join(repo, 'test'), { recursive: true });
    write(repo, 'test', 'work of the task\n');
    const before = folderState(repo);
    pauseWithStash(repo);

    expect(resumeTask(repo).stash).toBe('applied');
    expect(folderState(repo)).toEqual({ ...before, stashes: [] });
  });

  // Windows lets only some accounts make a symlink.
  it.skipIf(process.platform === 'win32')('leaves a copy alone that a symlink in the stash leads to', () => {
    const repo = lockedLines();
    commitFile(repo, 'copy/t.test.ts', 'one\r\ntwo\r\n');
    git(repo, ['rm', '-rq', 'test']);
    symlinkSync('copy', join(repo, 'test'));
    git(repo, ['add', 'test']);
    // Built by hand: `git stash push` refuses a folder that a symlink replaced.
    const tree = git(repo, ['write-tree']);
    const index = git(repo, ['commit-tree', tree, '-p', 'HEAD', '-m', 'index']);
    const stash = git(repo, ['commit-tree', tree, '-p', 'HEAD', '-p', index, '-m', 'work']);
    git(repo, ['stash', 'store', stash]);
    git(repo, ['reset', '-q', '--hard']);
    hp(repo, ['pause', 'later']);
    editSaved(repo, (paused) => (paused.stash = stash));

    expect(resumeTask(repo).stash).toBe('applied');
    expect(textOf(repo, 'copy/t.test.ts')).toBe('one\r\ntwo\r\n');
  });

  it('restores the line endings of a locked test whose lock path is lower-cased, as on Windows', () => {
    const repo = changeableTask();
    const test = 'test/Widget.test.ts';
    hp(repo, ['stage', 'test']);
    write(repo, test, 'one\ntwo\n');
    hp(repo, ['lock', test]);
    hp(repo, ['stage', 'build']);
    pauseWithStash(repo);
    git(repo, ['config', 'core.autocrlf', 'true']);
    editSaved(repo, (paused) => {
      for (const lock of paused.lockedTests) lock.path = lock.path.toLowerCase();
    });

    const windows = "--import=data:text/javascript,Object.defineProperty(process,'platform',{value:'win32'})";
    const r = runHp(repo, ['continue', 'tasks/t.md'], undefined, { NODE_OPTIONS: windows });

    expect(r.code, r.stderr).toBe(0);
    expect(textOf(repo, test)).toBe('one\ntwo\n');
  });
});

/** Commits `text` as the whole content of `file`, leaving every other change in the folder. */
function commitFile(repo: string, file: string, text: string): void {
  write(repo, file, text);
  git(repo, ['add', file]);
  git(repo, ['commit', '-q', '-m', 'work in the meantime']);
}

const textOf = (repo: string, file: string) => readFileSync(join(repo, file), 'utf8');

function editSaved(repo: string, edit: (paused: any) => void): void {
  const saved = join(repo, '.hewpin/saved/t/state.json');
  const paused = JSON.parse(readFileSync(saved, 'utf8'));
  edit(paused);
  writeFileSync(saved, JSON.stringify(paused));
}

describe('continue with a stash and ignored files', () => {
  it('keeps a file that the stash makes visible when git cannot apply it', () => {
    const repo = changeableTask();
    write(repo, '.gitignore', '# no rules\n');
    write(repo, 'changed.txt', 'work of the task\n');
    const { stash } = pauseWithStash(repo);
    write(repo, 'user.log', 'notes of the user\n');
    commitFile(repo, 'changed.txt', 'conflicting\n');

    const printed = resumeTask(repo);

    expect(printed.stash).toEqual({ kept: stash });
    expect(textOf(repo, 'user.log')).toBe('notes of the user\n');
    expect(statusOf(repo)).toBe('');
  });

  it.each([
    ['at the same path', 'new.log', 'new.log'],
    ['in a folder where the stash puts a file', 'new.log', 'new.log/user.log'],
    ['where the stash needs a folder', 'dir/new.txt', 'dir'],
  ])('keeps the stash rather than overwrite an ignored file %s', (_name, stashed, ignored) => {
    const repo = changeableTask();
    write(repo, stashed, 'work of the task\n');
    git(repo, ['add', '-f', stashed]);
    const { stash } = pauseWithStash(repo);
    rmSync(join(repo, 'dir'), { recursive: true, force: true });
    write(repo, '.git/info/exclude', 'dir\n');
    write(repo, ignored, 'notes of the user\n');

    const r = runHp(repo, ['continue', 'tasks/t.md']);

    expect(r.code, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout).stash).toEqual({ kept: stash });
    expect(r.stderr).toContain(`git stash apply --index ${stash}`);
    expect(r.stderr).toContain(ignored);
    expect(textOf(repo, ignored)).toBe('notes of the user\n');
    expect(stashes(repo)).toEqual([stash]);
  });

  it('lists a file where the stash holds an untracked one', () => {
    const repo = changeableTask();
    write(repo, 'zzdir/untracked.txt', 'work of the task\n');
    const { stash } = pauseWithStash(repo);
    write(repo, 'zzdir/untracked.txt', 'notes of the user\n');

    const r = runHp(repo, ['continue', 'tasks/t.md']);

    expect(JSON.parse(r.stdout).stash).toEqual({ kept: stash });
    expect(r.stderr).toMatch(/files that git does not track[^\n]*\nzzdir\/untracked\.txt$/m);
    expect(textOf(repo, 'zzdir/untracked.txt')).toBe('notes of the user\n');
  });

  it('puts the stash back next to ignored and intent-to-add files it does not touch', () => {
    const repo = changeableTask();
    write(repo, 'changed.txt', 'two\n');
    pauseWithStash(repo);
    write(repo, 'user.log', 'notes of the user\n');
    write(repo, 'planned.txt', 'work of the user\n');
    git(repo, ['add', '--intent-to-add', 'planned.txt']);

    expect(resumeTask(repo).stash).toBe('applied');
    expect(textOf(repo, 'changed.txt')).toBe('two\n');
    expect(statusOf(repo)).toBe(' M changed.txt\n A planned.txt');
  });
});
