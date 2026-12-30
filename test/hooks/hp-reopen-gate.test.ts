import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeRepo, runHp } from './helpers.js';

const TASK = 'tasks/2026-11-08-x.md';
const checkLocks = (repo: string) => JSON.parse(runHp(repo, ['check-locks']).stdout);

function built(): string {
  const repo = makeRepo();
  runHp(repo, ['start', TASK]);
  runHp(repo, ['stage', 'test']);
  runHp(repo, ['lock', 'a.txt']);
  runHp(repo, ['stage', 'build']);
  return repo;
}

function relock(repo: string): void {
  writeFileSync(join(repo, 'a.txt'), 'rewritten\n');
  runHp(repo, ['lock', 'a.txt']);
  runHp(repo, ['stage', 'build']);
}

describe('check-locks reopen sanction', () => {
  it('a sanctioned reopen at stage done lists its re-lock under relockedAfterReopen', () => {
    const repo = built();
    runHp(repo, ['stage', 'done']);
    runHp(repo, ['await-user', 'go back from done']);
    runHp(repo, ['resume']);
    runHp(repo, ['reopen', 'test', 'outside review found a gap']);
    relock(repo);
    const out = checkLocks(repo);
    expect(out.lockedAfterBuild).toEqual([]);
    expect(out.relockedAfterReopen).toEqual([{ path: 'a.txt', reason: 'outside review found a gap' }]);
  });

  it('a reopen without a preceding resume leaves its re-lock in lockedAfterBuild', () => {
    const repo = built();
    runHp(repo, ['reopen', 'test', 'tidy test']);
    relock(repo);
    const out = checkLocks(repo);
    expect(out.lockedAfterBuild).toEqual(['a.txt']);
    expect(out.relockedAfterReopen).toEqual([]);
  });

  it('await-user, resume, reopen sanctions the re-lock with its reason', () => {
    const repo = built();
    runHp(repo, ['await-user', 'deviation']);
    runHp(repo, ['resume']);
    runHp(repo, ['reopen', 'test', 'user chose to go back']);
    relock(repo);
    const out = checkLocks(repo);
    expect(out.lockedAfterBuild).toEqual([]);
    expect(out.relockedAfterReopen).toEqual([{ path: 'a.txt', reason: 'user chose to go back' }]);
  });

  it('a resume followed by another event before the reopen does not sanction it', () => {
    const repo = built();
    runHp(repo, ['await-user', 'deviation']);
    runHp(repo, ['resume']);
    runHp(repo, ['stage', 'build']);
    runHp(repo, ['reopen', 'test', 'later']);
    relock(repo);
    expect(checkLocks(repo).lockedAfterBuild).toEqual(['a.txt']);
  });

  it('a lone resume before the reopen does not sanction it', () => {
    const repo = built();
    runHp(repo, ['resume']);
    runHp(repo, ['reopen', 'test', 'tidy test']);
    relock(repo);
    const out = checkLocks(repo);
    expect(out.lockedAfterBuild).toEqual(['a.txt']);
    expect(out.relockedAfterReopen).toEqual([]);
  });

  it('a stage build between resume and reopen does not sanction it', () => {
    const repo = built();
    runHp(repo, ['await-user', 'deviations in build']);
    runHp(repo, ['resume']);
    runHp(repo, ['stage', 'build']);
    runHp(repo, ['reopen', 'test', 'tidy test']);
    relock(repo);
    const out = checkLocks(repo);
    expect(out.lockedAfterBuild).toEqual(['a.txt']);
    expect(out.relockedAfterReopen).toEqual([]);
  });

  it('a bare reopen after a sanctioned one does not withdraw the sanction', () => {
    const repo = built();
    runHp(repo, ['await-user', 'deviation']);
    runHp(repo, ['resume']);
    runHp(repo, ['reopen', 'plan', 'real reason']);
    runHp(repo, ['reopen', 'test', 'bare']);
    relock(repo);
    expect(checkLocks(repo).relockedAfterReopen).toEqual([{ path: 'a.txt', reason: 'real reason' }]);
  });
});
