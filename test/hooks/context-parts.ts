import { spawnSync } from 'node:child_process';
import { expect } from 'vitest';
import { context } from './context-fixtures.js';
import { isolatedEnv } from './helpers.js';

export const PART_LIMIT = 30_000;

/** The command `text` names for part `n`, as it stands there. */
const commandFor = (text: string, n: number) =>
  new RegExp(`node "[^"\\n]*hewpin\\.mjs" context [a-z][a-z -]* --part ${n}\\b`).exec(text)?.[0];

/** All parts of a starting context, each after the first printed by the command the part before it names. */
export function contextParts(repo: string, ...args: string[]): string[] {
  const parts = [context(repo, ...args)];
  for (let next; (next = commandFor(parts.at(-1)!, parts.length + 1));) {
    const r = spawnSync(next, { cwd: repo, encoding: 'utf8', env: isolatedEnv(), shell: true });
    expect(r.status, `${next}: ${r.stderr}`).toBe(0);
    parts.push(r.stdout);
  }
  return parts;
}

export const expectPartsFit = (parts: string[]) =>
  expect(parts.map((part) => part.length).filter((length) => length >= PART_LIMIT)).toEqual([]);

/** More decisions than fit in one part, each with a line of its own below it. */
export const MANY_DECISIONS = Array.from({ length: 300 }, (_, i) => [
  `- D${i + 100} 🙋 [asked] choice-${i} ${'holds for every reader of the widget '.repeat(5)}end-${i}`,
  `  - where: in every view, ${i}`,
]);
