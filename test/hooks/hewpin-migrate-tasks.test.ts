import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { repoPath } from '../helpers.js';
import { config, legacyInstall, migrate } from '../hewpin-migrate-fixtures.js';
import { inject, recover } from '../hewpin-migrate-runs.js';
import { contextTask, expectParts } from './context-fixtures.js';
import { copiedTask } from './copied-task.js';
import { blockReason, git, loadFixture } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import { taskText } from './hp-write-helpers.js';
import { pauseWithStash, stashes, write } from './pause-change-fixtures.js';
import { lockedTask, LOCKED } from './pause-fixtures.js';
import { GOAL, TASK } from './session-fixtures.js';
import { decide, DECISION_IDS, DETAILS } from './task-folder-fixtures.js';

function restart(repo: string, interrupted = false) {
  const { home } = legacyInstall('repo', repo);
  if (interrupted) {
    const path = join(repo, '.hewpin', TASK);
    expect(inject({ repo, home }, { action: 'kill', path }).exitCode).not.toBe(0);
    recover({ repo, home }, join(repo, '.loopwright', TASK), (message) =>
      expect(existsSync(path), message).toBe(false),
    );
  } else migrate(repo, home);
  const run = (script: string, args: string[], input?: string) => {
    const path = join(repo, '.agents/hewpin/hooks', `${script}.mjs`);
    const result = spawnSync(process.execPath, [path, ...args], {
      cwd: repo,
      encoding: 'utf8',
      input,
      env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, '.codex'), HEWPIN_HOOKS: undefined },
    });
    expect(result.status, result.stderr).toBe(0);
    return { code: result.status, stdout: result.stdout, stderr: result.stderr };
  };
  const state = (...args: string[]) => run('hewpin', args).stdout;
  const protections = () => {
    expect(JSON.parse(state('check-locks')).ok).toBe(true);
    const edit = loadFixture(repoPath('test/fixtures/hooks/claude-pretooluse.json'), repo);
    const guard = run('guard-locked-tests', ['--tool', 'claude'], JSON.stringify(edit));
    expect(blockReason(guard)).toContain(`${LOCKED} is a locked acceptance test`);
    const stop = loadFixture(repoPath('test/fixtures/hooks/claude-stop.json'), repo);
    expect(blockReason(run('stop-gate', ['--tool', 'claude'], JSON.stringify(stop)))).toContain('hewpin-review');
  };
  return { state, protections };
}

const answer = 'Keep loopwright, .loopwright/ and lw.mjs in the example.';
const note = 'One offline check still needs the cache.';
const wait = 'blocked check cannot run';

it.each(['migration', 'interrupted migration'])(
  'resumes a single-file task in Build with its saved answer, review history, handoff note and locked test after %s',
  (scenario) => {
    const repo = copiedTask('waiting in Build', () => {
      const { repo } = contextTask('test');
      write(repo, LOCKED, 'expect(offline).toBe(true);\n');
      hp(repo, ['lock', LOCKED]);
      hp(repo, ['stage', 'build']);
      hp(repo, ['save', 'note'], note);
      hp(repo, ['await-user', wait]);
      hp(repo, ['save', 'answer'], answer);
      return repo;
    });
    const { lockedTests, baseCommit, history } = JSON.parse(hp(repo, ['status', '--history']));
    const log = hp(repo, ['log']);
    expect(log).toContain('first-finding-reason');
    const choices = hp(repo, ['show', ...DECISION_IDS]);
    const { state, protections } = restart(repo, scenario === 'interrupted migration');
    const status = JSON.parse(state('status', '--history'));
    expect(status).toMatchObject({ task: TASK, stage: 'build', lockedTests, baseCommit, awaitingUser: wait });
    expect(status.history.slice(0, history.length)).toEqual(history);
    expect(JSON.parse(state('config'))).toMatchObject(config);
    expect(state('log')).toBe(log);
    expect(state('show', ...DECISION_IDS)).toBe(choices);
    expect(state('saved', 'answers')).toContain(answer);
    expect(state('saved', 'note')).toContain(note);
    expectParts(state('context', 'main'), [answer, 'second-slice-choice', 'second-open-item']);
    state('resume');
    expect(JSON.parse(state('status', '--history'))).toMatchObject({ task: TASK, stage: 'build', lockedTests });
    expect(taskText(repo).match(/<!-- (?:loopwright|hewpin) progress:/g)).toHaveLength(1);
    protections();
  },
);

it('lists parked and paused tasks, keeps completed records and continues the paused folder task with its own stash', () => {
  const repo = copiedTask('paused alongside finished work', () => {
    const repo = lockedTask();
    // Git for Windows would restore the stashed file with CRLF line endings.
    git(repo, ['config', 'core.autocrlf', 'false']);
    write(repo, 'work.txt', 'unfinished work\n');
    pauseWithStash(repo);
    hp(repo, ['start', 'tasks/shipped.md'], 'Shipped feature\n');
    decide(repo, 'Keep the compatibility sample\nreason: readers still use loopwright\n');
    hp(repo, ['park', 'Document the next release']);
    hp(repo, ['set', 'status', 'done']);
    hp(repo, ['done']);
    return repo;
  });
  const before = JSON.parse(hp(repo, ['tasks']));
  expect(before.paused).toHaveLength(1);
  expect(before.proposed).toHaveLength(1);
  const stash = stashes(repo);
  expect(stash).toHaveLength(1);
  const finished = 'tasks/completed/shipped';
  const details = taskText(repo, `${finished}/decisions.md`);
  const { state, protections } = restart(repo);
  expect(JSON.parse(state('tasks'))).toEqual(before);
  expect(taskText(repo, `${finished}.md`)).toContain('Shipped feature');
  expect(taskText(repo, `${finished}/decisions.md`)).toBe(details);
  expect(stashes(repo)).toEqual(stash);
  expect(JSON.parse(state('continue', TASK))).toMatchObject({ task: TASK, stage: 'build', stash: 'applied' });
  expect(readFileSync(join(repo, 'work.txt'), 'utf8')).toBe('unfinished work\n');
  expect(stashes(repo)).toEqual([]);
  expectParts(state('context', 'main'), [GOAL, 'kept-choice', 'hewpin-build']);
  expectParts(state('show', ...DECISION_IDS), ['old-reason', 'kept-reason', 'new-reason']);
  expect(taskText(repo, DETAILS)).toContain('kept-reason');
  expect(existsSync(join(repo, '.loopwright', TASK))).toBe(false);
  protections();
});
