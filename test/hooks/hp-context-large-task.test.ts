import { beforeAll, describe, expect, it } from 'vitest';
import { lines, readRepoFile } from '../helpers.js';
import { contextParts, expectPartsFit } from './context-parts.js';
import { hp } from './hp-save-helpers.js';
import { layoutTask, startedTask } from './task-file-fixtures.js';

const SLICES = [1, 2, 3, 4];
const DECISIONS = 190;

/** Decisions of about 360 characters: one in ten names a slice, and two in ten are one-time steps without a label. */
const decisions = Array.from({ length: DECISIONS }, (_, i) => ({
  id: `D${i + 1}`,
  once: i % 5 === 0,
  slice: i % 10 === 9 ? `S${(i % 4) + 1}` : undefined,
  text: `choice-${i + 1} ${'the widget keeps what the reader typed, also when the network is gone; '.repeat(5)}end`,
}));
const steps = decisions.filter((d) => d.once);

const body = `## 🎯 Goal

> Ship the widget.

## ⚖️ Decisions

${decisions
  .flatMap(({ id, text, slice }) => [
    `- ${id} 🙋 [asked] ${text}`,
    `  - reason: reason of ${id}`,
    ...(slice ? [`  - slice: ${slice}`] : []),
  ])
  .join('\n')}

## 🧪 Acceptance criteria

${SLICES.flatMap((n) =>
  Array.from({ length: 8 }, (_, i) => {
    const id = (n - 1) * 8 + i + 1;
    return `- AC${id} behavior-${id} ${'seen by the reader '.repeat(8)}\n  - interface: src/part-${id}.ts\n  - test: test/part-${id}.test.ts`;
  }),
).join('\n')}

## 🧩 Slices

${SLICES.map(
  (n) =>
    `- S${n} ⬜ [todo] title-${n} — ${Array.from({ length: 8 }, (_, i) => `AC${(n - 1) * 8 + i + 1}`).join(', ')}\n  - W${n} ⬜ item-${n}`,
).join('\n')}

## 🔁 Review log

## ❓ Open questions
`;

const ROLES = [['main'], ['tester'], ['implementer'], ['reviewer', '--pass', 'blind']];

const sizeOf = (parts: string[]) => parts.join('').length;

describe('a large task of four slices with about 190 decisions', () => {
  const contexts = (repo: string) => ROLES.map((role) => contextParts(repo, ...role));
  let before: string[][];
  let after: string[][];

  beforeAll(() => {
    const { repo } = startedTask(layoutTask({ settings: { tier: 'large' }, body }));
    hp(repo, ['stage', 'test']);
    hp(repo, ['stage', 'build']);
    before = contexts(repo);
    for (const { id } of steps) hp(repo, ['edit', id, '--once']);
    // The main thread sees a one-time step until the next stage begins.
    hp(repo, ['stage', 'review']);
    after = contexts(repo);
  }, 120_000);

  it.each(ROLES.map(([role], i) => [role!, i] as const))('gives the %s only parts under the limit', (_role, i) => {
    expect(before[i]!.length).toBeGreaterThan(1);
    for (const parts of [before[i]!, after[i]!]) expectPartsFit(parts);
  });

  it.each(ROLES.map(([role], i) => [role!, i] as const))(
    'costs the %s less by at least the text of the one-time steps once they are labeled',
    (_role, i) => {
      const stepText = steps.reduce((sum, { text }) => sum + text.length, 0);
      expect(sizeOf(before[i]!) - sizeOf(after[i]!)).toBeGreaterThanOrEqual(stepText);
    },
  );
});

it('the benchmarking guide says how to measure the starting context of a real task', () => {
  const guide = readRepoFile('docs/benchmarking.md').split(/\n(?=##+ )/);
  const [section = ''] = guide.filter((text) => /^##+ [^\n]*starting context/i.test(text));
  expect(section).toMatch(/```bash\n[^`]*\bcontext\b[^`]*--part[^`]*```/);
  expect(section).toMatch(/30,000 characters/);
  for (const role of ['main', 'tester', 'implementer', 'reviewer']) expect(section).toContain(role);
  expect(lines(section, '--once')).not.toEqual([]);
});
