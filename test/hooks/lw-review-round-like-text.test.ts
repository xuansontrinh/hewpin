import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TAG_ICONS, refused, write } from './lw-write-helpers.js';
import { label, sectionLines, unreviewedTask } from './origin-label-fixtures.js';

const ORDINARY = ['R2 bucket uploads are retried', 'R5 parse the input'];

const TYPED = [
  'R2',
  'R2: fix the timeout',
  'R2. fix',
  'R2) fix',
  'R2, fix',
  'R2; fix',
  'S2 R5: fix',
  'whole R1: fix',
  'R5 U1: fix',
  'R5 S2: fix',
];

const LONG = { timeout: 60_000 };
const PLANNED = label('Planner', 'first plan');

function expectLabelsRefused(repo: string, args: string[]): void {
  for (const text of TYPED) refused(repo, args, /typed label/, `${text}\n`);
}

describe('text that starts with R and a number', () => {
  it('is accepted by add before an ordinary word, and refused as a typed round label', LONG, () => {
    const repo = unreviewedTask();
    const args = ['add', 'decision', '--tag', 'asked'];
    expectLabelsRefused(repo, args);
    for (const text of ORDINARY) {
      write(repo, args, `${text}\n`);
      expect(sectionLines(repo, 'Decisions').at(-1)).toMatch(
        new RegExp(`^- D\\d+ ${TAG_ICONS.asked} \\[asked\\] .*first plan\\] ${text}$`),
      );
    }
  });

  it('is accepted by edit before an ordinary word, and refused as a typed round label', LONG, () => {
    const repo = unreviewedTask();
    write(repo, ['add', 'work-item', '--slice', 'S2'], 'first wording\n');
    expectLabelsRefused(repo, ['edit', 'W1']);
    for (const text of ORDINARY) {
      write(repo, ['edit', 'W1'], `${text}\n`);
      expect(sectionLines(repo, 'Slices').at(-1)).toBe(`  - W1 ${TAG_ICONS.todo} ${PLANNED} ${text}`);
    }
  });

  it('is accepted by park before an ordinary word, and refused as a typed round label', LONG, () => {
    const repo = unreviewedTask();
    const tasks = () => readdirSync(join(repo, '.hewpin/tasks'));
    const before = tasks();
    for (const title of TYPED) refused(repo, ['park', title], /typed label/);
    expect(tasks()).toEqual(before);
    for (const title of ORDINARY) {
      write(repo, ['park', title]);
      expect(sectionLines(repo, 'Follow-ups').at(-1)).toContain(`${title} — `);
    }
  });
});
