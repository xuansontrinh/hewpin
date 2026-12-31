import { existsSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { docPages, lines, readRepoFile } from './helpers.js';

const root = join(__dirname, '..');

const filesUnder = (folder: string): string[] =>
  readdirSync(join(root, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)));

const mentions = (files: string[], wanted: RegExp) =>
  files.flatMap((file) => lines(readRepoFile(file), wanted).map((line) => `${file}: ${line}`));

describe('the repository without Junie support', () => {
  it('only the stale file allowlist mentions Junie and nothing advertises the --experimental option', () => {
    const files = [
      ...filesUnder('src'),
      ...filesUnder('content'),
      ...docPages(),
      'README.md',
      'CLAUDE.md',
      'package.json',
      '.prettierignore',
    ];
    expect(mentions(files, /junie|--experimental/i)).toEqual([
      `${join('src', 'core', 'targets.ts')}: export const RETIRED_TOOL = 'junie';`,
    ]);
  });

  it('the README and the configuration page have no section or link for experimental features', () => {
    expect(mentions(['README.md', 'docs/configuration.md'], /experimental features/i)).toEqual([]);
  });

  it('no shipped hook reads project_path', () => {
    expect(mentions(filesUnder('content/hooks'), /project_path/)).toEqual([]);
  });

  it('the pi topic page is docs/agents/pi.md, linked from CLAUDE.md, in place of pi-and-junie.md', () => {
    expect(existsSync(join(root, 'docs/agents/pi.md'))).toBe(true);
    expect(existsSync(join(root, 'docs/agents/pi-and-junie.md'))).toBe(false);
    expect(readRepoFile('CLAUDE.md')).toContain('docs/agents/pi.md');
  });
});
