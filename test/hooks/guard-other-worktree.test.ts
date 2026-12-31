import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blockReason, git, isolatedEnv, loadFixture, makeRepo, runHp } from './helpers.js';

const HOOKS = resolve(__dirname, '../../content/hooks');
const FIX = resolve(__dirname, '../fixtures/hooks');
const TASK = 'tasks/2026-11-13-x.md';
const TOOLS = ['claude', 'codex'] as const;

/** Main checkout with no task, plus a linked worktree in build with test/t.test.ts locked. */
function setup(): { repo: string; wt: string } {
  const repo = makeRepo();
  const wt = join(realpathSync.native(mkdtempSync(join(tmpdir(), 'hp-wt-'))), 'wt');
  git(repo, ['worktree', 'add', '-q', '-b', 'feat', wt]);
  expect(runHp(wt, ['start', TASK]).code).toBe(0);
  expect(runHp(wt, ['stage', 'test']).code).toBe(0);
  mkdirSync(join(wt, 'test'));
  writeFileSync(join(wt, 'test/t.test.ts'), 'x');
  expect(runHp(wt, ['lock', 'test/t.test.ts']).code).toBe(0);
  expect(runHp(wt, ['stage', 'build']).code).toBe(0);
  return { repo, wt };
}

/** Payload for the session in `repo` editing `target` (an absolute path). */
function payload(tool: string, repo: string, target: string): string {
  const p = loadFixture(join(FIX, `${tool}-pretooluse.json`), repo);
  if (tool === 'claude') p.tool_input.file_path = target;
  else p.tool_input.command = `*** Begin Patch\n*** Update File: ${target}\n@@\n-a\n+b\n*** End Patch\n`;
  return JSON.stringify(p);
}

function runGuard(tool: string, input: string, sessionDir: string) {
  const r = spawnSync('node', [join(HOOKS, 'guard-locked-tests.mjs'), '--tool', tool], {
    cwd: sessionDir,
    input,
    encoding: 'utf8',
    env: isolatedEnv(),
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

describe.each(TOOLS)('guard-locked-tests across worktrees (%s)', (tool) => {
  it('denies an edit by absolute path to a test locked in another worktree', () => {
    const { repo, wt } = setup();
    const r = runGuard(tool, payload(tool, repo, join(wt, 'test/t.test.ts')), repo);
    expect(blockReason(r)).toContain('locked acceptance test');
  });

  it('allows an edit to an unlocked file in the other worktree', () => {
    const { repo, wt } = setup();
    const r = runGuard(tool, payload(tool, repo, join(wt, 'src/other.ts')), repo);
    expect(blockReason(r)).toBeNull();
  });

  it('allows a same-named file in the main checkout, which locks nothing', () => {
    const { repo } = setup();
    const r = runGuard(tool, payload(tool, repo, join(repo, 'test/t.test.ts')), repo);
    expect(blockReason(r)).toBeNull();
  });
});
