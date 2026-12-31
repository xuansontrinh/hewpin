import { describe, expect, it } from 'vitest';
import { makeRepo, runHp } from './helpers.js';
import { commitAll } from './fingerprint-submodule-helpers.js';
import { hp } from './hp-save-helpers.js';
import { settingsOf, taskText } from './hp-write-helpers.js';
import { has, lockedTask } from './pause-fixtures.js';
import { refusesWith } from './refusal-helpers.js';
import {
  ID_QUESTION,
  SILENT,
  ask,
  buildTaskAs,
  claude,
  edit,
  hp as sessionHp,
  precompact,
  restore,
  stop,
} from './session-fixtures.js';
import { buildTask, status } from './stop-gate-helpers.js';
import { progressOf } from './task-file-fixtures.js';

const REASON = 'waiting for the new API';

describe('pause', () => {
  it('moves the task file and its folder to paused/ and prints where, at which stage and why', () => {
    const repo = lockedTask();

    const printed = JSON.parse(hp(repo, ['pause', REASON]));

    expect(printed).toMatchObject({ paused: 'tasks/paused/t.md', stage: 'build', reason: REASON });
    expect(has(repo, 'tasks/t.md')).toBe(false);
    expect(has(repo, 'tasks/t')).toBe(false);
    expect(has(repo, 'tasks/paused/t.md')).toBe(true);
    expect(has(repo, 'tasks/paused/t/decisions.md')).toBe(true);
  });

  it('writes the status and the reason into the header and shows the task as paused in the Now line', () => {
    const repo = lockedTask();

    hp(repo, ['pause', REASON]);

    const text = taskText(repo, 'tasks/paused/t.md');
    const settings = settingsOf(text).join('\n');
    expect(settings).toMatch(/^(\S+ )?status: paused$/m);
    expect(settings).toMatch(new RegExp(`^(\\S+ )?paused: ${REASON}$`, 'm'));
    expect(progressOf(text)[0]).toMatch(/paused/i);
  });

  it('frees the folder: no active task, and a new start works without --force', () => {
    const repo = lockedTask();
    hp(repo, ['pause', REASON]);
    const paused = taskText(repo, 'tasks/paused/t.md');

    const none = runHp(repo, ['status']);
    expect(none.code).toBe(1);
    expect(none.stderr).toContain('no active task');
    hp(repo, ['start', 'tasks/next.md'], 'Next thing\n');

    expect(status(repo)).toMatchObject({ task: 'tasks/next.md', lockedTests: [] });
    expect(taskText(repo, 'tasks/paused/t.md')).toBe(paused);
  });

  it('leaves every hook silent for the paused task', () => {
    const repo = buildTaskAs(claude('a'));
    commitAll(repo, 'work');
    const hooks = {
      stop: () => stop(repo, 'a'),
      guard: () => edit(repo, 'a'),
      restore: () => restore(repo, 'a'),
      precompact: () => precompact(repo, 'a'),
      questions: () => ask(repo, 'a', ID_QUESTION),
    };
    for (const [name, run] of Object.entries(hooks)) expect(run(), `${name} before the pause`).not.toEqual(SILENT);

    sessionHp(repo, ['pause', REASON], claude('a'));

    for (const [name, run] of Object.entries(hooks)) expect(run(), name).toEqual(SILENT);
  });
});

describe('pause refuses and changes nothing', () => {
  it.each([
    ['without a reason', []],
    ['with a blank reason', ['  ']],
  ])('%s', (_name, args) => {
    refusesWith(lockedTask(), ['pause', ...args], /pause\b[^\n|]*reason/i);
  });

  it('with words after the reason', () => {
    refusesWith(lockedTask(), ['pause', REASON, 'and', 'more'], /pause: unused and more/);
  });

  it('with no active task', () => {
    refusesWith(makeRepo(), ['pause', REASON], /no active task/);
  });

  it.each([
    ['while a background Codex review runs', []],
    ['while a background Codex review runs under an interruption', ['parking follow-up work']],
  ])('%s', (_name, interruptions) => {
    const repo = buildTask('review');
    commitAll(repo, 'work');
    hp(repo, ['await-user', 'codex review running']);
    for (const reason of interruptions) hp(repo, ['await-user', '--aside', reason]);

    refusesWith(repo, ['pause', REASON], /^(?!.*usage: hewpin\.mjs).*review/i);
  });
});
