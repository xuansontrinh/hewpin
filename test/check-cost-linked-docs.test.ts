import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CHECK_COST, commitFiles, measuredFiles, writeFiles } from './check-cost-helpers.js';
import { git, isolatedEnv, makeBareRepo } from './hooks/helpers.js';
import { lines } from './helpers.js';

// The script is plain .mjs without types, so load it untyped.
const { fileSizes, row }: any = await import(pathToFileURL(CHECK_COST).href);

// One run starts the state tool many times, and a program start is much slower on Windows.
const LIMIT = process.platform === 'win32' ? 300_000 : 60_000;
const FILES = measuredFiles("console.log('ok');\n");

/** Pages of docs/agents/ by name, each with its size in bytes; two bytes per character. */
type Pages = Record<string, number>;
const pageFiles = (pages: Pages) =>
  Object.fromEntries(Object.entries(pages).map(([name, bytes]) => [`docs/agents/${name}`, 'é'.repeat(bytes / 2)]));

describe('check:cost and the pages in docs/agents/', () => {
  it('fileSizes gives the bytes of each page by its path in the repository', () => {
    const version = mkdtempSync(join(tmpdir(), 'hp-cost-version-'));
    writeFiles(version, { ...FILES, ...pageFiles({ 'windows.md': 10, 'testing.md': 24 }) });
    expect(fileSizes(version)).toEqual({
      'CLAUDE.md': 2,
      'skills/a/SKILL.md': 2,
      'agents/a.md': 2,
      'prompts/a.md': 2,
      'docs/agents/windows.md': 10,
      'docs/agents/testing.md': 24,
    });
  });

  it.each<[string, Pages, Pages]>([
    ['the folder is on main and in the working files', { 'a.md': 10, 'b.md': 30 }, { 'a.md': 24, 'c.md': 8 }],
    ['only the working files have the folder', {}, { 'a.md': 10, 'b.md': 24 }],
    ['only main has the folder', { 'a.md': 10, 'b.md': 24 }, {}],
  ])(
    'prints the bytes of each page on main and now when %s',
    (_name, onMain, now) => {
      const repo = makeBareRepo();
      commitFiles(repo, { ...FILES, ...pageFiles(onMain) });
      git(repo, ['switch', '-q', '-c', 'work']);
      rmSync(join(repo, 'docs'), { recursive: true, force: true });
      writeFiles(repo, pageFiles(now));

      const r = spawnSync(process.execPath, [CHECK_COST], { cwd: repo, encoding: 'utf8', env: isolatedEnv() });

      expect(r.status, r.stderr).toBe(0);
      const names = Object.keys({ ...onMain, ...now }).sort();
      expect(lines(r.stdout, 'docs/agents/')).toEqual(
        names.map((name) => row(`docs/agents/${name}`, onMain[name], now[name])),
      );
    },
    LIMIT,
  );
});
