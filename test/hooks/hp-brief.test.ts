import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../src/core/config.js';
import { HEWPIN, makeRepo, runHp } from './helpers.js';

const TASK = 'tasks/t.md';
const ROLES = ['scout', 'tester', 'implementer', 'reviewer'] as const;

/** A repo with a started task whose header says `profile: thorough`. */
function started(): string {
  const repo = makeRepo();
  writeFileSync(join(repo, '.hewpin', TASK), '# T\n\nstatus: active\nstage: plan\nprofile: thorough\n\n## Goal\n\nx\n');
  expect(runHp(repo, ['start', TASK]).code).toBe(0);
  return repo;
}

const brief = (repo: string, ...args: string[]) => JSON.parse(runHp(repo, ['brief', ...args]).stdout);

describe('hewpin.mjs brief', () => {
  it('returns dir, task, stage, config and effort in one call', () => {
    const repo = started();
    const r = runHp(repo, ['brief', 'reviewer']);
    expect(r.code).toBe(0);
    const b = JSON.parse(r.stdout);
    expect(b).toMatchObject({ task: TASK, stage: 'plan', reopened: null, effort: 'high' });
    expect(b.config).toMatchObject({ maxFixRounds: 3, crossAgentReview: 'codex', docsDir: 'docs/agents' });
    expect(b.config.crossAgentReviewer).toEqual(DEFAULT_CONFIG.models.crossAgentReviewer);
    expect(Object.keys(b.config).sort()).toEqual(['crossAgentReview', 'crossAgentReviewer', 'docsDir', 'maxFixRounds']);
    expect(b.dir).toBe(runHp(repo, ['dir']).stdout.trim());
    expect(b).not.toHaveProperty('history');
  });

  it('effort matches the effort command for every role', () => {
    const repo = started();
    for (const role of ROLES) {
      expect(brief(repo, role).effort, role).toBe(runHp(repo, ['effort', role]).stdout.trim());
    }
  });

  it('carries the base commit and has no effort without a role', () => {
    const repo = started();
    const b = brief(repo);
    expect(b.baseCommit).toBe(JSON.parse(runHp(repo, ['status']).stdout).baseCommit);
    expect(b).not.toHaveProperty('effort');
  });

  it('reads config values from the repo config file', () => {
    const repo = started();
    writeFileSync(
      join(repo, '.hewpin/config.json'),
      JSON.stringify({ ...DEFAULT_CONFIG, maxFixRounds: 5, docsDir: 'notes' }),
    );
    expect(brief(repo).config).toMatchObject({ maxFixRounds: 5, docsDir: 'notes' });
  });

  it('works before any task has started', () => {
    const repo = makeRepo();
    const r = runHp(repo, ['brief']);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ task: null, reopened: null });
  });

  it('reports a reopen that follows the last build', () => {
    const repo = started();
    runHp(repo, ['stage', 'test']);
    runHp(repo, ['stage', 'build']);
    runHp(repo, ['reopen', 'test', 'criterion was wrong']);
    expect(brief(repo).reopened).toEqual({ target: 'test', reason: 'criterion was wrong' });
  });

  it('keeps the reopen while the reopened stage runs, and reports the last of several', () => {
    const repo = started();
    runHp(repo, ['stage', 'test']);
    runHp(repo, ['stage', 'build']);
    runHp(repo, ['reopen', 'test', 'first reason']);
    runHp(repo, ['stage', 'test']);
    expect(brief(repo).reopened).toEqual({ target: 'test', reason: 'first reason' });
    runHp(repo, ['stage', 'build']);
    runHp(repo, ['reopen', 'plan', 'second reason']);
    expect(brief(repo).reopened).toEqual({ target: 'plan', reason: 'second reason' });
  });

  it('drops the reopen once build has started again', () => {
    const repo = started();
    runHp(repo, ['stage', 'test']);
    runHp(repo, ['stage', 'build']);
    runHp(repo, ['reopen', 'test', 'criterion was wrong']);
    runHp(repo, ['stage', 'test']);
    runHp(repo, ['stage', 'build']);
    expect(brief(repo).reopened).toBeNull();
  });

  it('drops the reopen once review has started, so the next slice is not scoped by it', () => {
    const repo = started();
    runHp(repo, ['stage', 'test']);
    runHp(repo, ['stage', 'build']);
    runHp(repo, ['stage', 'review']);
    runHp(repo, ['reopen', 'test', 'a pulled test went back to the tester']);
    runHp(repo, ['stage', 'test']);
    expect(brief(repo).reopened).not.toBeNull();
    runHp(repo, ['stage', 'review']);
    runHp(repo, ['stage', 'test']);
    expect(brief(repo).reopened).toBeNull();
  });

  it('rejects an unknown role with the effort usage message', () => {
    const r = runHp(started(), ['brief', 'nobody']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('usage: effort <');
  });

  it('is listed in the usage string', () => {
    const usage =
      readFileSync(HEWPIN, 'utf8')
        .match(/usage: hewpin\.mjs <([^>]+)>/)?.[1]
        ?.split('|') ?? [];
    expect(usage).toContain('brief');
  });
});
