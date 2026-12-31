import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import { copiedTask } from './copied-task.js';
import { blockReason, makeRepo, runGuard, runHp } from './helpers.js';

export const REASON = 'the user wants the new error wording';

/** A task in Build with a.txt and b.txt locked. */
export const buildingRepo = (): string =>
  copiedTask('building repo', () => {
    const repo = makeRepo();
    writeFileSync(join(repo, 'b.txt'), 'b\n');
    runHp(repo, ['start', 'tasks/2026-11-08-x.md']);
    runHp(repo, ['stage', 'test']);
    expect(runHp(repo, ['lock', 'a.txt', 'b.txt']).code).toBe(0);
    runHp(repo, ['stage', 'build']);
    return repo;
  });

/** The question to the user and its answer, as the skills record them. */
export function ask(repo: string): void {
  runHp(repo, ['await-user', 'edit a locked test']);
  runHp(repo, ['resume']);
}

export function approve(repo: string, path = 'a.txt'): void {
  ask(repo);
  const r = runHp(repo, ['approve-edit', path, '--reason', REASON]);
  expect(r.code, r.stderr).toBe(0);
}

/** Why the guard blocks `tool` from editing these files in one call, or null if it lets the edit through. */
export function editBlock(repo: string, paths: string[] = ['a.txt'], tool = 'claude'): string | null {
  const patch = `*** Begin Patch\n${paths.map((p) => `*** Update File: ${p}\n@@\n-a\n+b\n`).join('')}*** End Patch\n`;
  const input: Record<string, string> = tool === 'claude' ? { file_path: join(repo, paths[0]!) } : { command: patch };
  return blockReason(runGuard(repo, tool, input));
}
