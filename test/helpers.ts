import { mkdtempSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readContent } from '../src/core/content.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export function createTempGitRepo(prefix = 'lw-'): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  execFileSync('git', ['init'], { cwd: dir, stdio: 'pipe' });
  return dir;
}

export function runCli(
  cwd: string,
  args: string[],
  opts: { home?: string; input?: string; env?: Record<string, string> } = {},
): { stdout: string; stderr: string; exitCode: number } {
  const home = opts.home ?? mkdtempSync(join(tmpdir(), 'lw-home-'));
  const r = spawnSync('node', [join(root, 'dist', 'cli.js'), ...args], {
    cwd,
    input: opts.input,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1', HOME: home, USERPROFILE: home, ...opts.env },
  });
  return { stdout: r.stdout ?? '', stderr: r.stderr ?? '', exitCode: r.status ?? 1 };
}

export { readContent };

export const readSkill = (name: string): string => readContent(`skills/hewpin-${name}/SKILL.md`);

export const repoPath = (rel: string): string => join(root, rel);

export const readRepoFile = (rel: string): string => readFileSync(repoPath(rel), 'utf8');

/** The pages of docs/ and docs/agents/ by their path from the repo root; docs/superpowers/ holds old plans. */
export const docPages = (): string[] =>
  ['docs', 'docs/agents'].flatMap((dir) =>
    readdirSync(join(root, dir))
      .filter((name) => name.endsWith('.md'))
      .map((name) => `${dir}/${name}`),
  );

export function readJson(path: string): any {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export const sentences = (text: string) => text.split(/(?<=\.)\s+|\n/);

/** Sentences, also split where a semicolon ends a part of one. */
export const clauses = (text: string) => text.split(/(?<=[.;])\s+|\n/);

export const lines = (text: string, ...needles: (string | RegExp)[]) =>
  text.split('\n').filter((l) => needles.every((n) => (typeof n === 'string' ? l.includes(n) : n.test(l))));
