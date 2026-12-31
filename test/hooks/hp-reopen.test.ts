import { mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blockReason, isolatedEnv, loadFixture, makeRepo, runHp } from './helpers.js';

const TASK = 'tasks/2026-11-08-x.md';
const GUARD = resolve(__dirname, '../../content/hooks/guard-locked-tests.mjs');
const FIX = resolve(__dirname, '../fixtures/hooks');

const status = (repo: string) => JSON.parse(runHp(repo, ['status', '--history']).stdout);
const checkLocks = (repo: string) => JSON.parse(runHp(repo, ['check-locks']).stdout);
const relocked = (r: { relockedAfterReopen?: unknown }) => r.relockedAfterReopen ?? [];

/** A task past Build with a.txt locked. */
function built(): string {
  const repo = makeRepo();
  runHp(repo, ['start', TASK]);
  runHp(repo, ['stage', 'test']);
  runHp(repo, ['lock', 'a.txt']);
  runHp(repo, ['stage', 'build']);
  return repo;
}

describe('hewpin.mjs reopen', () => {
  it('after Build began, reopen test sets the stage and records the reason in history', () => {
    const repo = built();
    const r = runHp(repo, ['reopen', 'test', 'sibling bug needs a repro test']);
    expect(r.code).toBe(0);
    const s = status(repo);
    expect(s.stage).toBe('test');
    const events = s.history.filter((e: { event: string }) => e.event === 'reopen');
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events[0])).toContain('sibling bug needs a repro test');
    expect(JSON.stringify(events[0])).toContain('test');
  });

  it('after Build began, reopen plan sets the stage to plan', () => {
    const repo = built();
    runHp(repo, ['stage', 'review']);
    const r = runHp(repo, ['reopen', 'plan', 'user wants siblings included']);
    expect(r.code).toBe(0);
    const s = status(repo);
    expect(s.stage).toBe('plan');
    const events = s.history.filter((e: { event: string }) => e.event === 'reopen');
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events[0])).toContain('user wants siblings included');
  });

  it('reopen clears a pending awaitingUser', () => {
    const repo = built();
    runHp(repo, ['await-user', 'deviation']);
    expect(runHp(repo, ['reopen', 'test', 'deviation accepted as a test change']).code).toBe(0);
    expect(status(repo).awaitingUser).toBeUndefined();
  });

  it('reopen is refused before Build began and leaves the state unchanged', () => {
    const repo = makeRepo();
    runHp(repo, ['start', TASK]);
    runHp(repo, ['stage', 'test']);
    runHp(repo, ['lock', 'a.txt']);
    const before = status(repo);
    const r = runHp(repo, ['reopen', 'test', 'too early']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('hewpin:');
    const after = status(repo);
    expect(after.stage).toBe('test');
    expect(after.history).toEqual(before.history);
    // once Build has begun the same call is accepted
    runHp(repo, ['stage', 'build']);
    expect(runHp(repo, ['reopen', 'test', 'too early']).code).toBe(0);
  });

  it('reopen accepts only plan or test', () => {
    expect(runHp(built(), ['reopen', 'plan', 'valid target']).code).toBe(0);
    const repo = built();
    for (const target of ['build', 'review', 'done', 'bogus']) {
      const r = runHp(repo, ['reopen', target, 'some reason']);
      expect(r.code, target).toBe(1);
      expect(r.stderr, target).toContain('hewpin:');
    }
    expect(runHp(repo, ['reopen']).code).toBe(1);
    expect(status(repo).stage).toBe('build');
    expect(status(repo).history.some((e: { event: string }) => e.event === 'reopen')).toBe(false);
  });

  it('reopen without a reason is refused', () => {
    expect(runHp(built(), ['reopen', 'test', 'has a reason']).code).toBe(0);
    const repo = built();
    expect(runHp(repo, ['reopen', 'test']).code).toBe(1);
    expect(runHp(repo, ['reopen', 'test', '   ']).code).toBe(1);
    const s = status(repo);
    expect(s.stage).toBe('build');
    expect(s.history.some((e: { event: string }) => e.event === 'reopen')).toBe(false);
  });
});

describe('check-locks after reopen', () => {
  it('a re-lock after a reopen is relockedAfterReopen with its reason, not lockedAfterBuild', () => {
    const repo = built();
    runHp(repo, ['await-user', 'sibling repro needs a test change']);
    runHp(repo, ['resume']);
    runHp(repo, ['reopen', 'test', 'include sibling repro']);
    writeFileSync(join(repo, 'a.txt'), 'with sibling test\n');
    expect(runHp(repo, ['lock', 'a.txt']).code).toBe(0);
    runHp(repo, ['stage', 'build']);
    const r = runHp(repo, ['check-locks']);
    expect(r.code).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.ok).toBe(true);
    expect(out.lockedAfterBuild).toEqual([]);
    expect(out.relockedAfterReopen).toEqual([{ path: 'a.txt', reason: 'include sibling repro' }]);
  });

  it('a re-lock after reopen plan then test is also relockedAfterReopen', () => {
    const repo = built();
    runHp(repo, ['await-user', 'scope changed, user decision needed']);
    runHp(repo, ['resume']);
    runHp(repo, ['reopen', 'plan', 'scope changed']);
    runHp(repo, ['stage', 'test']);
    writeFileSync(join(repo, 'a.txt'), 'changed\n');
    runHp(repo, ['lock', 'a.txt']);
    runHp(repo, ['stage', 'build']);
    const out = checkLocks(repo);
    expect(out.lockedAfterBuild).toEqual([]);
    expect(out.relockedAfterReopen).toEqual([{ path: 'a.txt', reason: 'scope changed' }]);
  });

  it('a re-lock after Build without a reopen stays in lockedAfterBuild', () => {
    const repo = built();
    runHp(repo, ['stage', 'test']);
    writeFileSync(join(repo, 'a.txt'), 'laundered\n');
    runHp(repo, ['lock', 'a.txt']);
    const out = checkLocks(repo);
    expect(out.lockedAfterBuild).toEqual(['a.txt']);
    expect(relocked(out)).toEqual([]);
  });

  it('a re-lock after a second Build without a new reopen is flagged again', () => {
    const repo = built();
    runHp(repo, ['reopen', 'test', 'first reopen']);
    runHp(repo, ['lock', 'a.txt']);
    runHp(repo, ['stage', 'build']);
    runHp(repo, ['stage', 'test']);
    writeFileSync(join(repo, 'a.txt'), 'laundered later\n');
    runHp(repo, ['lock', 'a.txt']);
    const out = checkLocks(repo);
    expect(out.lockedAfterBuild).toEqual(['a.txt']);
  });

  it('reopen re-locks and plain re-locks of different paths are reported separately', () => {
    const repo = makeRepo();
    writeFileSync(join(repo, 'b.txt'), 'b\n');
    runHp(repo, ['start', TASK]);
    runHp(repo, ['stage', 'test']);
    runHp(repo, ['lock', 'a.txt', 'b.txt']);
    runHp(repo, ['stage', 'build']);
    runHp(repo, ['await-user', 'sibling needs coverage']);
    runHp(repo, ['resume']);
    runHp(repo, ['reopen', 'test', 'cover sibling']);
    writeFileSync(join(repo, 'a.txt'), 'a2\n');
    runHp(repo, ['lock', 'a.txt']);
    runHp(repo, ['stage', 'build']);
    runHp(repo, ['stage', 'test']);
    writeFileSync(join(repo, 'b.txt'), 'b2\n');
    runHp(repo, ['lock', 'b.txt']);
    const out = checkLocks(repo);
    expect(out.relockedAfterReopen).toEqual([{ path: 'a.txt', reason: 'cover sibling' }]);
    expect(out.lockedAfterBuild).toEqual(['b.txt']);
  });

  it('a locked test edited after reopen without re-locking is still reported as changed', () => {
    const repo = built();
    runHp(repo, ['reopen', 'test', 'cover sibling']);
    writeFileSync(join(repo, 'a.txt'), 'edited, not re-locked\n');
    runHp(repo, ['stage', 'build']);
    const r = runHp(repo, ['check-locks']);
    expect(r.code).toBe(1);
    expect(JSON.parse(r.stdout)).toMatchObject({ ok: false, changed: ['a.txt'] });
  });
});

describe('guard-locked-tests after reopen', () => {
  function guard(repo: string) {
    const input = JSON.stringify(loadFixture(join(FIX, 'claude-pretooluse.json'), repo));
    const r = spawnSync('node', [GUARD, '--tool', 'claude'], {
      cwd: repo,
      input,
      encoding: 'utf8',
      env: isolatedEnv(),
    });
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  }

  it('blocks edits to locked tests again once the flow returns to Build', () => {
    const repo = makeRepo();
    runHp(repo, ['start', TASK]);
    runHp(repo, ['stage', 'test']);
    mkdirSync(join(repo, 'test'));
    writeFileSync(join(repo, 'test/t.test.ts'), 'x');
    expect(runHp(repo, ['lock', 'test/t.test.ts']).code).toBe(0);
    runHp(repo, ['stage', 'build']);
    expect(blockReason(guard(repo))).not.toBeNull();

    expect(runHp(repo, ['reopen', 'test', 'cover sibling']).code).toBe(0);
    expect(blockReason(guard(repo))).toBeNull(); // the tester may edit in stage test
    writeFileSync(join(repo, 'test/t.test.ts'), 'y');
    expect(runHp(repo, ['lock', 'test/t.test.ts']).code).toBe(0);

    runHp(repo, ['stage', 'build']);
    const r = guard(repo);
    expect(blockReason(r)).toContain('test/t.test.ts is a locked acceptance test');
  });

  it('blocks edits in Build after reopen plan, test and Build again', () => {
    const repo = makeRepo();
    runHp(repo, ['start', TASK]);
    runHp(repo, ['stage', 'test']);
    mkdirSync(join(repo, 'test'));
    writeFileSync(join(repo, 'test/t.test.ts'), 'x');
    runHp(repo, ['lock', 'test/t.test.ts']);
    runHp(repo, ['stage', 'build']);
    expect(runHp(repo, ['reopen', 'plan', 'scope changed']).code).toBe(0);
    runHp(repo, ['stage', 'test']);
    runHp(repo, ['stage', 'build']);
    expect(blockReason(guard(repo))).not.toBeNull();
  });
});
