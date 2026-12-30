import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeRepo, runHp } from './helpers.js';

const TASK = 'tasks/2026-11-08-x.md';

const status = (repo: string) => JSON.parse(runHp(repo, ['status', '--history']).stdout);
const checkLocks = (repo: string) => runHp(repo, ['check-locks']);
const lockedPaths = (repo: string) => status(repo).lockedTests.map((l: { path: string }) => l.path);

/** A task in the Test stage with a.txt and b.txt locked. */
function locked(): string {
  const repo = makeRepo();
  writeFileSync(join(repo, 'b.txt'), 'b\n');
  runHp(repo, ['start', TASK]);
  runHp(repo, ['stage', 'test']);
  runHp(repo, ['lock', 'a.txt', 'b.txt']);
  return repo;
}

describe('hewpin.mjs unlock in the Test stage', () => {
  it('removes only the named paths from the locked tests', () => {
    const repo = locked();
    const r = runHp(repo, ['unlock', 'a.txt']);
    expect(r.code).toBe(0);
    expect(lockedPaths(repo)).toEqual(['b.txt']);
  });

  it('removes several paths in one call', () => {
    const repo = locked();
    expect(runHp(repo, ['unlock', 'a.txt', 'b.txt']).code).toBe(0);
    expect(lockedPaths(repo)).toEqual([]);
  });

  it('a deleted locked file is no longer reported missing once unlocked', () => {
    const repo = locked();
    rmSync(join(repo, 'a.txt'));
    expect(JSON.parse(checkLocks(repo).stdout).missing).toEqual(['a.txt']);
    expect(runHp(repo, ['unlock', 'a.txt']).code).toBe(0);
    const after = checkLocks(repo);
    expect(after.code).toBe(0);
    expect(JSON.parse(after.stdout)).toMatchObject({ ok: true, missing: [], changed: [] });
  });

  it('an edited locked file is no longer reported changed once unlocked', () => {
    const repo = locked();
    writeFileSync(join(repo, 'a.txt'), 'edited\n');
    expect(JSON.parse(checkLocks(repo).stdout).changed).toEqual(['a.txt']);
    expect(runHp(repo, ['unlock', 'a.txt']).code).toBe(0);
    const after = checkLocks(repo);
    expect(after.code).toBe(0);
    expect(JSON.parse(after.stdout)).toMatchObject({ ok: true, missing: [], changed: [] });
  });

  it('a path still locked is still checked after another is unlocked', () => {
    const repo = locked();
    expect(runHp(repo, ['unlock', 'a.txt']).code).toBe(0);
    rmSync(join(repo, 'b.txt'));
    const after = checkLocks(repo);
    expect(after.code).toBe(1);
    expect(JSON.parse(after.stdout).missing).toEqual(['b.txt']);
  });

  it('records an unlock event naming each path in the history', () => {
    const repo = locked();
    runHp(repo, ['unlock', 'a.txt', 'b.txt']);
    const events = status(repo).history.filter((e: { event: string }) => e.event === 'unlock');
    expect(events.map((e: { detail: string }) => e.detail)).toEqual(['a.txt', 'b.txt']);
  });

  it('a path unlocked before Build began is not flagged', () => {
    const repo = locked();
    expect(runHp(repo, ['unlock', 'a.txt']).code).toBe(0);
    runHp(repo, ['stage', 'build']);
    const out = JSON.parse(checkLocks(repo).stdout);
    expect(out.lockedAfterBuild).toEqual([]);
    expect(out.relockedAfterReopen).toEqual([]);
  });

  it('a file can be locked again after it is unlocked', () => {
    const repo = locked();
    expect(runHp(repo, ['unlock', 'a.txt']).code).toBe(0);
    writeFileSync(join(repo, 'a.txt'), 'new content\n');
    expect(runHp(repo, ['lock', 'a.txt']).code).toBe(0);
    expect(lockedPaths(repo).sort()).toEqual(['a.txt', 'b.txt']);
    expect(checkLocks(repo).code).toBe(0);
  });
});

describe('hewpin.mjs unlock after Build began', () => {
  it('an unlock without a reopen is flagged in lockedAfterBuild', () => {
    const repo = locked();
    runHp(repo, ['stage', 'build']);
    runHp(repo, ['stage', 'test']);
    expect(runHp(repo, ['unlock', 'a.txt']).code).toBe(0);
    runHp(repo, ['stage', 'build']);
    const out = JSON.parse(checkLocks(repo).stdout);
    expect(out).toMatchObject({ ok: true, missing: [], changed: [] });
    expect(out.lockedAfterBuild).toEqual(['a.txt']);
    expect(out.relockedAfterReopen).toEqual([]);
  });

  it('an unlock after a reopen is listed under relockedAfterReopen with its reason', () => {
    const repo = locked();
    runHp(repo, ['stage', 'build']);
    runHp(repo, ['await-user', 'tester deleted a locked fixture']);
    runHp(repo, ['resume']);
    runHp(repo, ['reopen', 'test', 'drop the unused fixture']);
    expect(runHp(repo, ['unlock', 'a.txt']).code).toBe(0);
    runHp(repo, ['stage', 'build']);
    const out = JSON.parse(checkLocks(repo).stdout);
    expect(out.lockedAfterBuild).toEqual([]);
    expect(out.relockedAfterReopen).toEqual([{ path: 'a.txt', reason: 'drop the unused fixture' }]);
    expect(out.lastLockEvent).toEqual({ 'a.txt': 'unlock' });
  });

  it('an unlock of a path locked after Build began is not flagged', () => {
    const repo = locked();
    runHp(repo, ['stage', 'build']);
    runHp(repo, ['reopen', 'test', 'bare reopen']);
    writeFileSync(join(repo, 'c.txt'), 'c\n');
    runHp(repo, ['lock', 'c.txt']);
    expect(runHp(repo, ['unlock', 'c.txt']).code).toBe(0);
    runHp(repo, ['stage', 'build']);
    const out = JSON.parse(checkLocks(repo).stdout);
    expect(out.lockedAfterBuild).not.toContain('c.txt');
  });
});

describe('hewpin.mjs unlock errors', () => {
  it('outside the Test stage it exits 1 with its own message and changes nothing', () => {
    const repo = locked();
    runHp(repo, ['stage', 'build']);
    const before = runHp(repo, ['status', '--history']).stdout;
    const r = runHp(repo, ['unlock', 'a.txt']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('unlock');
    expect(r.stderr).toContain('stage test');
    expect(runHp(repo, ['status', '--history']).stdout).toBe(before);
  });

  it('a path that is not locked exits 1 naming it and changes nothing', () => {
    const repo = locked();
    const before = runHp(repo, ['status', '--history']).stdout;
    const r = runHp(repo, ['unlock', 'other.txt']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('other.txt');
    expect(r.stderr).toContain('not locked');
    expect(runHp(repo, ['status', '--history']).stdout).toBe(before);
  });

  it('one path that is not locked leaves the locked paths in the same call locked', () => {
    const repo = locked();
    const before = runHp(repo, ['status', '--history']).stdout;
    const r = runHp(repo, ['unlock', 'a.txt', 'other.txt']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('not locked');
    expect(lockedPaths(repo)).toEqual(['a.txt', 'b.txt']);
    expect(runHp(repo, ['status', '--history']).stdout).toBe(before);
  });

  it('no path exits 1 with its usage line', () => {
    const repo = locked();
    const r = runHp(repo, ['unlock']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('usage: unlock');
    expect(lockedPaths(repo)).toEqual(['a.txt', 'b.txt']);
  });

  it('no active task exits 1 with its own message', () => {
    const r = runHp(makeRepo(), ['unlock', 'a.txt']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('no active task');
  });
});
