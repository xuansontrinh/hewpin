import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'vitest';
import { createTempGitRepo, runCli } from './helpers.js';

export const frontmatter = (text: string) => /^---\n([\s\S]*?)\n---/.exec(text)![1]!;
export const description = (text: string) => /^description: (.*)$/m.exec(frontmatter(text))![1]!;
export const CLAUDE_AND_PI_SETTING = /^disable-model-invocation: true$/m;

/** `it.each` rows: the name of an install and whether it is for the user. */
export const INSTALLS = [
  ['in a repository', false],
  ['for the user', true],
] as const;

/** Runs `init` from a new repository and returns a reader of the installed files. */
export function install(forUser: boolean) {
  const repo = createTempGitRepo();
  const home = mkdtempSync(join(tmpdir(), 'hp-home-'));
  const r = runCli(repo, ['init', ...(forUser ? ['--global', '--force'] : [])], { home });
  expect(r.exitCode, r.stderr).toBe(0);
  return (rel: string) => readFileSync(join(forUser ? home : repo, rel), 'utf8');
}
