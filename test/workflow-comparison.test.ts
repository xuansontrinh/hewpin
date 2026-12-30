import { expect, it } from 'vitest';
import { docSection, tableRows } from './docs-text.js';
import { readRepoFile } from './helpers.js';

const products = [/\bHewpin\b/i, /\bSuperpowers\b/i, /\bSpec Kit\b/i, /\bOpenSpec\b/i, /\bGSD\b|Get Shit Done/i];

it('keeps the comparison in the README short and points to the full matrix', () => {
  const intro = docSection('README.md', 'How it compares');
  expect(intro).toMatch(/\]\(docs\/comparison\.md(?:#[^)]+)?\)/);
  expect(intro).toMatch(/Hewpin/);
  expect(intro).toMatch(/test|decision|plan|review/i);
  expect(tableRows(intro)).toEqual([]);
});

it('compares all five workflows on the same practical questions', () => {
  const page = readRepoFile('docs/comparison.md');
  const tables = page
    .split(/\n\s*\n/)
    .map(tableRows)
    .filter((rows) => rows.length > 1);
  const orientations = tables.flatMap((rows) => [
    rows,
    rows[0]!.map((_, index) => rows.map((row) => row[index] ?? '')),
  ]);
  const matrix = orientations.find((rows) => products.every((name) => rows.some(([label]) => name.test(label!))));
  expect(matrix, 'five-workflow table').toBeDefined();
  const [header, ...body] = matrix!;
  const topics = header!.slice(1);
  for (const topic of [
    /ambigu|assum|clarif|unclear|question/i,
    /test/i,
    /protect|guard|lock|edit/i,
    /context|resum|recover|session/i,
    /progress|track|status/i,
    /spec/i,
    /plan/i,
  ]) {
    expect(topics).toContainEqual(expect.stringMatching(topic));
  }
  for (const name of products) {
    const cells = body.find(([label]) => name.test(label!))?.slice(1);
    expect(cells, String(name)).toHaveLength(topics.length);
    for (const cell of cells!) expect(cell, String(name)).toMatch(/\w/);
  }
  const hewpin = body.find(([label]) => /\bHewpin\b/i.test(label!))!.join(' ');
  expect(hewpin).toMatch(/tester|separate.*test|test.*separate/i);
  expect(hewpin).toMatch(/lock|guard/i);
  expect(hewpin).toMatch(/task file|\.hewpin\/|task record/i);
});

it('dates the comparison and links readers to primary material for each alternative', () => {
  const page = readRepoFile('docs/comparison.md');
  const links = [...page.matchAll(/https:\/\/[^\s)>]+/g)].map((match) => match[0]);
  expect(page.replace(/https?:\/\/\S+/g, '')).toMatch(
    /\b20\d\d-\d\d-\d\d\b|\b[A-Z][a-z]+ \d{1,2},? 20\d\d\b|\b\d{1,2} [A-Z][a-z]+ 20\d\d\b/,
  );
  for (const source of [
    /^https:\/\/github\.com\/obra\/superpowers\b/i,
    /^https:\/\/(?:github\.com\/github\/spec-kit|github\.github\.io\/spec-kit)\b/i,
    /^https:\/\/(?:github\.com\/Fission-AI\/OpenSpec\b|(?:docs\.)?openspec\.dev\/)/i,
    /^https:\/\/(?:github\.com\/(?:gsd-build|glittercowboy)\/(?:get-shit-done|gsd-2)\b|(?:docs\.)?gsd\.build\/)/i,
  ])
    expect(links).toContainEqual(expect.stringMatching(source));
});

it('distinguishes defaults from optional additions and gives examples of overlap and trade-offs', () => {
  const page = readRepoFile('docs/comparison.md').replace(/\]\([^)]+\)/g, ']');
  const prose = page.replace(/^\|.*\|$/gm, '');
  expect(page).toMatch(/default|out of the box|built.in/i);
  expect(page).toMatch(/optional|extension|add.on|plug.in/i);
  expect(prose).toMatch(/example|suppose|imagine|say you|for instance|scenario/i);
  expect(page).toMatch(/(?:existing|already|bring|your own|reuse|import)[^\n]{0,80}plan/i);
  expect(prose).toMatch(/overlap|also|both|share|in common/i);
  expect(prose).toMatch(/trade.off|tradeoff|instead|prefer|better fit|cost|worth/i);
  expect(page).not.toMatch(/only Hewpin|Hewpin (?:alone|is the only)|no other (?:tool|workflow)/i);
});
