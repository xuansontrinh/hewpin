import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { git } from './hooks/helpers.js';

export const CHECK_COST = resolve(__dirname, '../scripts/check-cost.mjs');

export function writeFiles(root: string, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
}

/** The fewest files the cost check measures, with a state tool that runs only the code `lw`. */
export const measuredFiles = (lw: string): Record<string, string> => ({
  'CLAUDE.md': 'x\n',
  'content/skills/a/SKILL.md': 'x\n',
  'content/agents/a.md': 'x\n',
  'content/prompts/a.md': 'x\n',
  'content/hooks/hewpin.mjs': lw,
});

export function commitFiles(repo: string, files: Record<string, string>): void {
  writeFiles(repo, files);
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '-m', 'files']);
}
