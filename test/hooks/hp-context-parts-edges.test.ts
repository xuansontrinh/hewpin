import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contextTask } from './context-fixtures.js';
import { MANY_DECISIONS, contextParts, expectPartsFit } from './context-parts.js';
import { isolatedEnv } from './helpers.js';
import { finding, hp, saveFindings } from './hp-save-helpers.js';
import { refusesWith } from './refusal-helpers.js';

const longTask = () => contextTask('build', { extraDecisions: MANY_DECISIONS.flat() }).repo;

// https://github.com/earendil-works/pi/blob/main/packages/coding-agent/src/core/tools/truncate.ts (DEFAULT_MAX_LINES, DEFAULT_MAX_BYTES)
const PI_BYTES = 50 * 1024;
const PI_LINES = 2000;

describe('a part of a starting context also fits what pi shows', () => {
  it.each<[string, string[]]>([
    ['three bytes', Array.from({ length: 120 }, (_, i) => `目標${i}${'字'.repeat(200)}`)],
    ['four bytes', [`🙂`.repeat(40_000)]],
  ])('in a script with characters of %s', (_size, goal) => {
    const { repo } = contextTask('build', { goal: goal.join('\n') });
    const parts = contextParts(repo, 'implementer');
    expect(parts.length).toBeGreaterThan(1);
    expectPartsFit(parts);
    expect(parts.filter((part) => Buffer.byteLength(part) > PI_BYTES)).toEqual([]);
    const count = (text: string) => text.split(/[字🙂]/u).length;
    expect(count(parts.join(''))).toBe(count(goal.join('\n')));
  });

  it('with many short lines', () => {
    const { repo } = contextTask('build', { goal: Array.from({ length: 5000 }, (_, i) => `${i}`).join('\n') });
    const parts = contextParts(repo, 'main');
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.filter((part) => part.split('\n').length > PI_LINES)).toEqual([]);
  });
});

it('keeps each review finding in one part', () => {
  const { repo } = contextTask('build');
  const findings = Array.from({ length: 60 }, (_, i) => finding(`src/${i}.ts:3`, `alpha-${i} ${'long '.repeat(100)}`));
  saveFindings(repo, findings);
  const parts = contextParts(repo, 'main').map((part) => part.replace(/^ +/gm, ''));
  expect(parts.length).toBeGreaterThan(1);
  for (const found of findings) {
    const lines = JSON.stringify(found, null, 1).replace(/^ +/gm, '');
    expect(parts.filter((part) => part.includes(lines))).toHaveLength(1);
  }
});

it('keeps a heading with its first entry', () => {
  const { repo } = contextTask('build', { goal: 'x'.repeat(29_500) });
  const parts = contextParts(repo, 'main');
  expect(parts[0]).not.toContain('Goal');
  expect(parts[1]).toMatch(/## [^\n]*Goal\n\nx/);
});

it('says how many parts there are, which one each is, and that the last one ends it', () => {
  const parts = contextParts(longTask(), 'tester');
  const total = parts.length;
  expect(parts[1]).toMatch(new RegExp(`^hewpin: starting context for the tester, .*, part 2 of ${total}\n`));
  expect(parts.at(-1)).toMatch(new RegExp(`This is the last of ${total} parts of the starting context\\.\n$`));
});

it('names the next part with the path relative to the repo when the state tool is installed in it', () => {
  const repo = longTask();
  mkdirSync(join(repo, '.agents'));
  cpSync(resolve(__dirname, '../../content'), join(repo, '.agents/hewpin'), { recursive: true });
  const typed = '.agents/hewpin/hooks/hewpin.mjs';
  const r = spawnSync('node', [typed, 'context', 'reviewer'], { cwd: repo, encoding: 'utf8', env: isolatedEnv() });
  expect(r.stdout).toContain(`: node "${typed}" context reviewer --pass blind --part 2\n`);
});

it('prints everything at once with --whole, which takes no part', () => {
  const repo = longTask();
  const whole = hp(repo, ['context', 'main', '--whole']);
  for (const lines of MANY_DECISIONS) expect(whole).toContain(lines.join('\n'));
  expect(whole).not.toContain('--part');
  refusesWith(repo, ['context', 'main', '--whole', '--part', '2'], /context: unused --part/);
});
