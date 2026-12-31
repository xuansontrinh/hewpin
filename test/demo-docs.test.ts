import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { readRepoFile, repoPath } from './helpers.js';

it('gives the animated demo a text alternative without internal task labels or commands', () => {
  expect(readRepoFile('README.md')).toMatch(/!\[[^\]]*\w[^\]]*\]\(docs\/assets\/demo\.gif\)/);
  expect(readRepoFile('docs/assets/demo-session.txt')).not.toMatch(/\b(?:AC|D|W|S|R|U)\d+\b|hewpin\.mjs/);
});

it('builds just one standalone Pages file with the same transcript and links to the deployment repository', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'hewpin-pages-'));
  cpSync(repoPath('scripts'), join(cwd, 'scripts'), { recursive: true });
  execFileSync(process.execPath, ['scripts/demo-pages.mjs', 'owner/project'], { cwd });
  expect(readdirSync(cwd).sort()).toEqual(['demo-site', 'scripts']);
  expect(readdirSync(join(cwd, 'demo-site'))).toEqual(['index.html']);
  const html = readFileSync(join(cwd, 'demo-site/index.html'), 'utf8');
  const text = html.match(/<pre>([\s\S]*?)<\/pre>/)?.[1];
  expect(text?.replaceAll('&lt;', '<').replaceAll('&amp;', '&')).toBe(readRepoFile('docs/assets/demo-session.txt'));
  for (const suffix of ['', '#quick-start']) expect(html).toContain(`href="https://github.com/owner/project${suffix}"`);
});
