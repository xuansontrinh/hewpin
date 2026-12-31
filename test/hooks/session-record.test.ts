import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blockReason } from './helpers.js';
import {
  buildTaskAs,
  claude,
  codex,
  hook,
  hp,
  restore,
  SILENT,
  snapshot,
  state,
  stop,
  TASK,
} from './session-fixtures.js';

const GATE = 'no passing review';

describe('the record of working sessions', () => {
  // A hook may run without the variable a shell command has.
  it('is left as it is by context restore', () => {
    const repo = buildTaskAs(claude('one'));
    const before = snapshot(repo);

    expect(restore(repo, 'one').stdout).toContain(TASK);

    expect(snapshot(repo)).toEqual(before);
    expect(stop(repo, 'two')).toEqual(SILENT);
  });

  it('begins again when a forced restart starts another task', () => {
    const repo = buildTaskAs(claude('one'));
    hp(repo, ['start', '--force'], claude('two'), 'Another task\n');

    expect(state(repo).sessions).toEqual(['two']);
  });

  it('holds both ids of a shell that one tool started inside another', () => {
    const repo = buildTaskAs({ ...claude('outer'), ...codex('inner') });

    expect(blockReason(stop(repo, 'inner', 'codex'))).toContain(GATE);
    expect(blockReason(stop(repo, 'outer'))).toContain(GATE);
  });

  it('does not stand a hook down that gets no session id', () => {
    const repo = buildTaskAs(claude('one'));
    const r = hook('stop-gate.mjs', repo, { cwd: repo, hook_event_name: 'Stop' });

    expect(blockReason(r)).toContain(GATE);
  });
});

describe('parking in a session that does not work on the task', () => {
  it.each([[[] as string[]], [['--blocks']]])('writes the stub without linking it to the task %j', (flags) => {
    const repo = buildTaskAs(claude('one'));
    const before = snapshot(repo);

    const parked = JSON.parse(hp(repo, ['park', 'Later work', ...flags], claude('two')).stdout);

    expect(parked).toMatchObject({ foundWhile: null, blocks: false });
    expect(existsSync(join(repo, '.hewpin', parked.stub))).toBe(true);
    expect(snapshot(repo)).toEqual(before);
  });
});
