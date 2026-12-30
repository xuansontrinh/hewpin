import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import { lines } from '../helpers.js';
import { copiedTask } from './copied-task.js';
import { makeRepo } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import { sectionOf, taskText } from './hp-write-helpers.js';
import { label } from './origin-label-fixtures.js';
import { HEADING_ICONS, TASK, layoutTask, startedTask } from './task-file-fixtures.js';

export const PLANNED = label('Planner', 'first plan');

export const folderOf = (task: string) => task.replace(/\.md$/, '');

const FOLDER = folderOf(TASK);
export const DETAILS = `${FOLDER}/decisions.md`;

/** A task the state tool creates, so it has its folder from the start. */
export function newTask(): string {
  const repo = makeRepo();
  hp(repo, ['start', TASK], 'Title\n');
  return repo;
}

/** The same task as `newTask`, all in one file as older versions wrote it. */
function oneFileTask(): string {
  const pending = { tier: 'pending', profile: 'pending', 'fix-round cap': 'pending' };
  const sections = ['Goal', 'Decisions', 'Assumptions', 'Acceptance criteria', 'Review log', 'Open questions'];
  const { repo } = startedTask(
    layoutTask({
      settings: { plan: 'draft', ...pending, checks: 'pending' },
      body: sections.map((name) => `## ${HEADING_ICONS[name]} ${name}\n`).join('\n'),
    }),
  );
  const { worktree, branch, baseCommit } = JSON.parse(hp(repo, ['status']));
  hp(repo, ['set', 'worktree', `${worktree} (branch ${branch})`]);
  hp(repo, ['set', 'base commit', baseCommit]);
  return repo;
}

export const decide = (repo: string, input: string, ...flags: string[]): string =>
  JSON.parse(hp(repo, ['add', 'decision', '--tag', 'asked', ...flags], input)).id;

/** The sub-lines of the decisions `filled` adds, the first one replaced by the third. */
const DECISION_DETAILS = {
  D1: ['reason: old-reason', 'rejected: old-option, because it is slow'],
  D2: ['reason: kept-reason', 'rejected: kept-option, because it is slow'],
  D3: ['reason: new-reason', 'replaces: D1'],
  D4: ['reason: first-slice-reason', 'slice: S1'],
  D5: ['rejected: second-slice-option, because it is slow', 'slice: S2'],
  D6: [],
};
export const DECISION_IDS = Object.keys(DECISION_DETAILS);
export const DETAIL_LINES = Object.values(DECISION_DETAILS).flat();

/** Gives the active task a goal, two slices and the decisions above; `passed` writes both slices as passed. */
function filled(repo: string, passed: boolean): string {
  const slices = [
    '- S1 ⬜ [todo] first — AC1',
    '  - W1 ⬜ first-item',
    '- S2 ⬜ [todo] second — AC2',
    '  - W2 ⬜ second-item',
  ].join('\n');
  hp(repo, ['set', 'tier', 'large']);
  hp(repo, ['section', 'Goal', '--set'], 'Ship the widget.\n');
  hp(repo, ['section', 'Acceptance criteria', '--set'], '- AC1 first-behavior\n- AC2 second-behavior\n');
  hp(repo, ['section', 'Slices', '--set'], passed ? slices.replaceAll('⬜ [todo]', '✅ [passed]') : slices);
  decide(repo, 'old-choice\nreason: old-reason\nrejected: old-option, because it is slow\n');
  decide(repo, 'kept-choice\nreason: kept-reason\nrejected: kept-option, because it is slow\n');
  decide(repo, 'new-choice\nreason: new-reason\n', '--replaces', 'D1');
  decide(repo, 'first-slice-choice\nreason: first-slice-reason\n', '--slice', 'S1');
  decide(repo, 'second-slice-choice\nrejected: second-slice-option, because it is slow\n', '--slice', 'S2');
  decide(repo, 'plain-choice\n');
  return repo;
}

/** Leaves the files as a `command` that stopped after its last folder write, before the write of the main file. */
export function stopBeforeMain(repo: string, command: () => void): void {
  const file = join(repo, '.hewpin', TASK);
  const main = readFileSync(file);
  command();
  writeFileSync(file, main);
}

export const listed = (text: string, id: string) => lines(text, new RegExp(`^- ${id}\\b`));

/** The sub-lines in the Decisions section of the main file. */
export const mainDetails = (repo: string) => lines(sectionOf(taskText(repo), 'Decisions')!, /^\s+- /);

function expectDetailsInFolder(repo: string): void {
  expect(existsSync(join(repo, '.hewpin', DETAILS)), `${DETAILS} exists`).toBe(true);
  expect(mainDetails(repo)).toEqual([]);
  expect(listed(taskText(repo), 'D1')).toEqual([]);
}

export function folderTask({ passed = false } = {}): string {
  const repo = copiedTask(`folder task ${passed}`, () => filled(newTask(), passed));
  expectDetailsInFolder(repo);
  return repo;
}

/** One task twice: with its details in the folder, and all in one file. */
export const bothLayouts = ({ passed = false } = {}): [folder: string, oneFile: string] => [
  folderTask({ passed }),
  copiedTask(`one-file task ${passed}`, () => filled(oneFileTask(), passed)),
];

export const show = (repo: string, ...ids: string[]) => hp(repo, ['show', ...ids]);

/** The main file followed by every file of its folder. */
export const wholeTask = (repo: string): string =>
  [TASK, ...readdirSync(join(repo, '.hewpin', FOLDER)).map((name) => `${FOLDER}/${name}`)]
    .map((rel) => readFileSync(join(repo, '.hewpin', rel), 'utf8'))
    .join('\n');
