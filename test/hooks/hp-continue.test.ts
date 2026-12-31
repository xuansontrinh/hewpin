import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { QUESTION } from './context-fixtures.js';
import { copiedTask } from './copied-task.js';
import { makeRepo } from './helpers.js';
import { commitAll } from './fingerprint-submodule-helpers.js';
import { finding, hp, verdictWith } from './hp-save-helpers.js';
import { settingsOf, taskText } from './hp-write-helpers.js';
import { LOCKED, has, lockedTask } from './pause-fixtures.js';
import { refusesWith } from './refusal-helpers.js';
import { ask, claude, hp as sessionHp, state } from './session-fixtures.js';
import { status } from './stop-gate-helpers.js';
import { progressOf } from './task-file-fixtures.js';

const SAVED = ['report', 'findings', 'note'];

/** A task in Review with a locked test, a failed verdict, an open question and saved texts, all of session `a`. */
const reviewedTask = () =>
  copiedTask('reviewed task', () => {
    const repo = makeRepo();
    const run = (args: string[], input?: string) => sessionHp(repo, args, claude('a'), input);
    run(['start', 'tasks/t.md'], 'Title\n');
    run(['add', 'decision', '--tag', 'asked'], 'first choice\nreason: first reason\n');
    run(['stage', 'test']);
    mkdirSync(join(repo, 'test'));
    writeFileSync(join(repo, LOCKED), 'x');
    run(['lock', LOCKED]);
    commitAll(repo, 'work');
    run(['stage', 'build']);
    run(['stage', 'review']);
    run(['verdict', 'fail', '--round', '1']);
    run(['save', 'report'], 'Changes: saved-report\n');
    run(['save', 'findings'], JSON.stringify(verdictWith([finding('src/a.ts:3', 'saved-findings')])));
    run(['save', 'note'], 'Half done: saved-note\n');
    run(['await-user', 'go back to Test or patch']);
    ask(repo, 'a', QUESTION);
    return repo;
  });

const RESTORED = [
  'task',
  'stage',
  'baseCommit',
  'worktree',
  'branch',
  'lockedTests',
  'verdict',
  'reviewed',
  'awaitingUser',
  'question',
];

const restored = (repo: string) => Object.fromEntries(RESTORED.map((key) => [key, state(repo)[key]]));
const savedTexts = (repo: string) => SAVED.map((kind) => sessionHp(repo, ['saved', kind], claude('a')).stdout);

describe.each(['tasks/paused/t.md', 'tasks/t.md'])('continue %s', (path) => {
  it('moves the task back to tasks/ and prints it with its stage', () => {
    const repo = reviewedTask();
    sessionHp(repo, ['pause', 'later'], claude('a'));

    const printed = JSON.parse(sessionHp(repo, ['continue', path], claude('b')).stdout);

    expect(printed).toMatchObject({ task: 'tasks/t.md', stage: 'review' });
    expect(has(repo, 'tasks/t.md')).toBe(true);
    expect(has(repo, 'tasks/t/decisions.md')).toBe(true);
    expect(has(repo, 'tasks/paused/t.md')).toBe(false);
    expect(has(repo, 'tasks/paused/t')).toBe(false);
    const text = taskText(repo);
    const settings = settingsOf(text).join('\n');
    expect(settings).toMatch(/^(\S+ )?status: active$/m);
    expect(settings).not.toMatch(/paused/);
    expect(progressOf(text)[0]).not.toMatch(/paused/i);
  });
});

describe('a continued task', () => {
  it('is as it was at the pause, with only the continuing session working on it', () => {
    const repo = reviewedTask();
    const before = restored(repo);
    const { history } = state(repo);
    const texts = savedTexts(repo);
    for (const key of ['verdict', 'reviewed', 'awaitingUser', 'question']) expect(before[key], key).toBeTruthy();
    sessionHp(repo, ['pause', 'later'], claude('a'));

    sessionHp(repo, ['continue', 'tasks/t.md'], claude('b'));

    expect(restored(repo)).toEqual(before);
    expect(state(repo).history.slice(0, history.length)).toEqual(history);
    expect(state(repo).sessions).toEqual(['b']);
    expect(savedTexts(repo)).toEqual(texts);
  });
});

function pausedTask(): string {
  const repo = lockedTask();
  hp(repo, ['pause', 'later']);
  return repo;
}

describe('continue refuses and changes nothing', () => {
  it('while another task is active in the folder', () => {
    const repo = pausedTask();
    hp(repo, ['start', 'tasks/next.md'], 'Next thing\n');

    refusesWith(repo, ['continue', 'tasks/t.md'], /\bactive\b/);
    expect(status(repo).task).toBe('tasks/next.md');
  });

  it('for a finished task', () => {
    const repo = lockedTask();
    hp(repo, ['set', 'status', 'done']);
    hp(repo, ['done']);

    refusesWith(repo, ['continue', 'tasks/t.md'], /paused/i);
  });

  it('for a parked stub', () => {
    const repo = makeRepo();
    const { stub } = JSON.parse(hp(repo, ['park', 'Some idea']));

    refusesWith(repo, ['continue', stub], /paused/i);
  });

  it.each([
    ['missing', (file: string) => rmSync(file)],
    ['damaged', (file: string) => writeFileSync(file, '{ not json')],
  ])('when the saved state is %s', (_name, breaks) => {
    const repo = pausedTask();
    expect(has(repo, 'saved/t/state.json')).toBe(true);
    breaks(join(repo, '.hewpin/saved/t/state.json'));

    refusesWith(repo, ['continue', 'tasks/t.md'], /\bstate\b/i);
  });
});

describe('start on a paused task', () => {
  it.each([
    ['tasks/paused/t.md', []],
    ['tasks/t.md', []],
    ['tasks/paused/t.md', ['--force']],
    ['tasks/t.md', ['--force']],
  ])('refuses and names continue: %s %s', (path, flags) => {
    refusesWith(pausedTask(), ['start', path, ...flags], /\bcontinue\b/);
  });
});
