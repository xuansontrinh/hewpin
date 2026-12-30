import { readdirSync, statSync } from 'node:fs';
import { posix } from 'node:path';
import { expect, it } from 'vitest';
import { docSection, headingsOf } from './docs-text.js';
import { readRepoFile, repoPath } from './helpers.js';

// https://github.com/Flet/github-slugger (how GitHub makes a heading's anchor)
const anchorOf = (heading: string) =>
  heading
    .replace(/^#+ /, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replaceAll(' ', '-');

const leadsSomewhere = (page: string, target: string): boolean => {
  const [path, anchor] = target.split('#');
  const file = path ? posix.join(posix.dirname(page), path) : page;
  const isFile = statSync(repoPath(file), { throwIfNoEntry: false })?.isFile() ?? false;
  return isFile && (!anchor || headingsOf(readRepoFile(file)).map(anchorOf).includes(anchor));
};

const pages = [
  'README.md',
  ...readdirSync(repoPath('docs'), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.md'))
    .map((name) => `docs/${name.replaceAll('\\', '/')}`),
];

it('every relative link and image of the README and the docs pages leads to a file and heading that exist', () => {
  const broken = pages.flatMap((page) =>
    [...readRepoFile(page).matchAll(/(?:\]\(|(?:src|href)=")([^)"\s]+)/g)]
      .map(([, target]) => target!)
      .filter((target) => !/^[a-z]+:/i.test(target) && !leadsSomewhere(page, target))
      .map((target) => `${page}: ${target}`),
  );
  expect(broken).toEqual([]);
});

it('guides using state tool commands show or link the Node setup for both installs', () => {
  const setup = docSection('docs/installation.md', 'Run the state tool');
  expect(setup).toContain('worktree root');
  expect(setup).toContain('node "$HEWPIN" tasks');
  for (const text of [setup, readRepoFile('docs/headless-launch.md')]) {
    expect(text).toContain('HEWPIN=".agents/hewpin/hooks/hewpin.mjs"');
    expect(text).toContain('HEWPIN="$HOME/.config/hewpin/hooks/hewpin.mjs"');
  }
  for (const guide of ['configuration', 'workflow', 'enforcement', 'benchmarking', 'dogfood-checklist']) {
    expect(readRepoFile(`docs/${guide}.md`), guide).toContain('](installation.md#run-the-state-tool)');
  }
});

it.each([
  ['docs/workflow.md', '../README.md#how-it-works'],
  ['docs/installation.md', '../README.md#quick-start'],
])('the link from %s to %s still finds its heading', (page, target) => {
  expect(readRepoFile(page)).toContain(`](${target})`);
  expect(leadsSomewhere(page, target)).toBe(true);
});
