import { expect, it } from 'vitest';
import { lines } from '../helpers.js';
import { sectionOf } from '../skill-text.js';
import { context } from './context-fixtures.js';
import { copiedTask } from './copied-task.js';
import { hp } from './hp-save-helpers.js';
import { layoutTask, startedTask } from './task-file-fixtures.js';

it('lists written slices and open work items once in their own sections alongside the approved proposal', () => {
  const slice = 'Load workspace settings';
  const item = 'Validate build timeout';
  const approval = [
    'Confirm and continue in a fresh session',
    'Slices: Load workspace settings; Report config errors',
    'Work items: Validate build timeout; Explain missing config',
  ].join('\n');
  const repo = copiedTask('partly written approved proposal with slices', () => {
    const { repo } = startedTask(layoutTask({ settings: { tier: 'large', plan: 'draft' } }));
    hp(repo, ['await-user', 'the plan proposal']);
    hp(repo, ['save', 'answer'], approval);
    const { id } = JSON.parse(hp(repo, ['add', 'slice'], slice));
    hp(repo, ['add', 'work-item', '--slice', id], `${item} [src/settings.ts]`);
    return repo;
  });

  const restored = context(repo, 'main');
  for (const [heading, text] of [
    ['Slices', slice],
    ['Open work items', item],
  ] as const) {
    expect.soft(lines(sectionOf(restored, heading), /^\s*- /, text), heading).toHaveLength(1);
    expect.soft(lines(restored, /^\s*- /, text), `all rows for ${text}`).toHaveLength(1);
  }
  expect(sectionOf(restored, 'Saved answers')).toContain(approval);
});
