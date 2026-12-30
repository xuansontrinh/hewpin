import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lines } from '../helpers.js';
import { expectParts } from './context-fixtures.js';
import { copiedTask } from './copied-task.js';
import {
  FLAT_BODY,
  LARGE_BODY,
  type Run,
  pickMinor,
  pieceText,
  plannedTask,
  reviewed,
  runIn,
  summaryLine,
} from './finished-work-fixtures.js';
import { TASK, taskText } from './hp-write-helpers.js';
import { folderOf, stopBeforeMain, wholeTask } from './task-folder-fixtures.js';

const [ONE, TWO, THREE] = [1, 2, 3].map((n) => `src/shown.ts:${n} — picked-${n}; proof`) as [string, string, string];

describe.each([
  ['a task without slices', FLAT_BODY, undefined, 'task.md'],
  ['a large task', LARGE_BODY, 'whole', 'whole-branch.md'],
] as const)('the folder of %s with two answers about minor findings', (_name, body, scope, ownFile) => {
  const round = (n: number) => `- ${scope ? `${scope} ` : ''}R${n}: pass`;

  function fix(run: Run, item: string) {
    const slice = scope ? ['--slice', scope] : [];
    const { id } = JSON.parse(run(['add', 'work-item', ...slice], `${item}\n`));
    run(['stage', 'build']);
    run(['mark', id, 'done']);
  }

  /** The final review passed, one finding was picked, and its fix passed a review that found two more. */
  function firstFixesPassed() {
    const repo = copiedTask(`first minor fixes passed ${ownFile}`, () => {
      const repo = plannedTask(body);
      const run = runIn(repo);
      if (scope) for (const slice of ['S1', 'S2']) run(['mark', slice, 'passed']);
      for (const stage of ['test', 'build']) run(['stage', stage]);
      reviewed(run, 'pass', scope, ['minor', ONE]);
      pickMinor(run, ONE);
      fix(run, 'fix-one-item');
      reviewed(run, 'pass', scope, ['minor', TWO], ['minor', THREE]);
      return repo;
    });
    return { repo, run: runIn(repo) };
  }

  /** Each answer, picked finding and work item is stored once, in minor-fixes.md and no longer in the main file. */
  function expectMovedOnce(repo: string, answers: number, picked: string[], items: string[]) {
    expect(lines(wholeTask(repo), 'Minor findings answered')).toHaveLength(answers);
    const answered = picked.map((finding) => `- ${finding}`);
    for (const line of [...answered, ...items]) expect(lines(wholeTask(repo), line), line).toHaveLength(1);
    expectParts(pieceText(repo, 'minor-fixes.md'), [...answered, ...items]);
    expectParts(taskText(repo), [], ['Minor findings answered', ...items]);
  }

  it('keeps both rounds of fixes in minor-fixes.md and counts the findings of both answers', () => {
    const { repo, run } = firstFixesPassed();
    pickMinor(run, `${TWO}\n${THREE}`);
    fix(run, 'fix-two-item');
    reviewed(run, 'pass', scope);

    const fixes = ['fix-one-item', 'fix-two-item', round(2), round(3)];
    expectParts(pieceText(repo, 'minor-fixes.md'), [ONE, TWO, THREE, ...fixes]);
    expect(lines(pieceText(repo, 'minor-fixes.md'), 'Minor findings answered')).toHaveLength(2);
    expectParts(pieceText(repo, ownFile), [round(1)], fixes);
    expectParts(taskText(repo), [], [...fixes, 'Minor findings answered']);
    expect(summaryLine(repo, 'minor-fixes.md')).toMatch(/\b3 findings picked\b/);
  });

  it('loses no answer when the pass that moves both out stops before the main file is written', () => {
    const { repo, run } = firstFixesPassed();
    pickMinor(run, `${TWO}\n${THREE}`);
    fix(run, 'fix-two-item');
    run(['stage', 'review']);
    const { id } = JSON.parse(run(['add', 'round', ...(scope ? ['--scope', scope] : [])], 'pass — reviewed\n'));
    stopBeforeMain(repo, () => run(['verdict', 'pass', '--round', id.slice(1)]));
    run(['stage', 'done']);

    expectMovedOnce(repo, 2, [ONE, TWO, THREE], ['fix-one-item', 'fix-two-item']);
    expect(summaryLine(repo, 'minor-fixes.md')).toMatch(/\b3 findings picked\b/);
  });

  it('keeps each answer once when a third answer stops before the folder lets the earlier two go', () => {
    const { repo, run } = firstFixesPassed();
    pickMinor(run, `${TWO}\n${THREE}`);
    fix(run, 'fix-two-item');
    const four = 'src/shown.ts:4 — picked-4; proof';
    reviewed(run, 'pass', scope, ['minor', four]);

    const file = join(repo, '.hewpin', folderOf(TASK), 'minor-fixes.md');
    const stored = readFileSync(file, 'utf8');
    pickMinor(run, four);
    writeFileSync(file, stored);
    fix(run, 'fix-three-item');
    reviewed(run, 'pass', scope);

    expect(lines(pieceText(repo, 'minor-fixes.md'), 'Minor findings answered')).toHaveLength(3);
    expectMovedOnce(repo, 3, [ONE, TWO, THREE, four], ['fix-one-item', 'fix-two-item', 'fix-three-item']);
    expect(summaryLine(repo, 'minor-fixes.md')).toMatch(/\b4 findings picked\b/);
  });

  it('keeps the earlier fixes in minor-fixes.md when the second answer picks none', () => {
    const { repo, run } = firstFixesPassed();
    run(['add', 'minor-answer', '--none'], 'none to fix\n');

    const fixes = ['fix-one-item', round(2)];
    expectParts(pieceText(repo, 'minor-fixes.md'), [ONE, ...fixes]);
    expectParts(pieceText(repo, ownFile), [round(1)], fixes);
    expectParts(taskText(repo), [], fixes);
    expect(summaryLine(repo, 'minor-fixes.md')).toMatch(/\b1 finding picked\b/);
  });
});
