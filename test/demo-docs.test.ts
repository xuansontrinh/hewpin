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

function copyDemoScripts() {
  const cwd = mkdtempSync(join(tmpdir(), 'hewpin-demo-'));
  cpSync(repoPath('scripts'), join(cwd, 'scripts'), { recursive: true });
  return cwd;
}

it('gives the standalone story preview its own tab title and keeps the fictional story footer', () => {
  const cwd = copyDemoScripts();
  execFileSync(process.execPath, ['scripts/demo-preview.mjs'], { cwd });
  const html = readFileSync(join(cwd, 'research/hewpin-demo.html'), 'utf8');
  expect(html).toContain('<title>Hewpin — Story preview</title>');
  expect(html).toContain('<footer><b>“I quit” · A fictional illustration, not a recording.</b>');
});

it.each([
  {
    project: [],
    github: 'https://github.com/xuansontrinh/hewpin',
    install: '../README.md#quick-start',
    label: 'Quick start',
  },
  {
    project: ['owner/project'],
    github: 'https://github.com/owner/project',
    install: 'https://github.com/owner/project#quick-start',
    label: 'Install Hewpin',
  },
])(
  'builds a standalone interactive demo with its tab title, favicon, transcript and links to $github and $install',
  ({ project, github, install, label }) => {
    const cwd = copyDemoScripts();
    execFileSync(process.execPath, ['scripts/demo-pages.mjs', ...project], { cwd });
    expect(readdirSync(cwd).sort()).toEqual(['demo-site', 'scripts']);
    expect(readdirSync(join(cwd, 'demo-site'))).toEqual(['index.html']);
    const html = readFileSync(join(cwd, 'demo-site/index.html'), 'utf8');
    expect(html).toContain('<title>Hewpin — Interactive demo</title>');
    const logo = Buffer.from(readRepoFile('scripts/demo/hitch.svg')).toString('base64');
    expect(html).toContain(`<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${logo}">`);
    const text = html.match(/<pre>([\s\S]*?)<\/pre>/)?.[1];
    expect(text?.replaceAll('&lt;', '<').replaceAll('&amp;', '&')).toBe(readRepoFile('docs/assets/demo-session.txt'));
    expect(html).toContain(`href="${github}">GitHub</a>`);
    expect(html).toContain(`href="${install}">${label}</a>`);
  },
);
