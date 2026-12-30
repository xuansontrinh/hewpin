import { describe, expect, it } from 'vitest';
import { blockReason } from './helpers.js';
import { buildTask, expectRoleStopsPass, run, status } from './stop-gate-helpers.js';

const stopBlocks = (repo: string) => status(repo).stopBlocks;

describe('stop gate with a headless Hewpin role in the same folder', () => {
  it.each(['build', 'review'])(
    'lets a delegated Hewpin role stop silently in %s without touching the main session retries',
    (stage) => {
      const repo = buildTask(stage);
      expectRoleStopsPass(repo, (role) => run('stop-gate.mjs', repo, 'stop', role && `hewpin-${role}`));
    },
  );

  it('still blocks the main session, and a session started as some other agent', () => {
    const repo = buildTask();
    run('stop-gate.mjs', repo, 'stop', 'hewpin-implementer');
    expect(blockReason(run('stop-gate.mjs', repo, 'stop'))).toContain('no passing review for the current code');
    expect(blockReason(run('stop-gate.mjs', repo, 'stop', 'my-main-agent'))).not.toBeNull();
    expect(blockReason(run('stop-gate.mjs', repo, 'stop', 'hewpin-coordinator'))).not.toBeNull();
    expect(stopBlocks(repo)).toBe(3);
  });

  it('blocks an agent whose name only starts with a role name', () => {
    const repo = buildTask();
    expect(blockReason(run('stop-gate.mjs', repo, 'stop', 'hewpin-implementer-custom'))).not.toBeNull();
    expect(stopBlocks(repo)).toBe(1);
  });

  it('keeps the exception to Claude Code, so codex is still gated', () => {
    const repo = buildTask();
    expect(blockReason(run('stop-gate.mjs', repo, 'stop', 'hewpin-implementer', 'codex'))).not.toBeNull();
    expect(stopBlocks(repo)).toBe(1);
  });

  it('still keeps the delegated implementer from editing a locked test', () => {
    const repo = buildTask();
    const r = run('guard-locked-tests.mjs', repo, 'pretooluse', 'hewpin-implementer');
    expect(blockReason(r)).toContain('test/t.test.ts is a locked acceptance test');
  });
});
