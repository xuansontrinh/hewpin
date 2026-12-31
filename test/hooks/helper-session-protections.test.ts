import { describe, expect, it } from 'vitest';
import { startPi } from './fake-pi.js';
import { blockReason } from './helpers.js';
import {
  buildTaskAs,
  claude,
  edit,
  LOCKED,
  piShell,
  restore,
  SILENT,
  snapshot,
  stop,
  stubNoSession,
} from './session-fixtures.js';

const REFUSED = 'locked acceptance test';

const HELPERS: [who: string, payload: object, env: NodeJS.ProcessEnv][] = [
  ['a subagent', { agent_id: 'agent-1', agent_type: 'hewpin-implementer' }, {}],
  ['a headless session started as a role agent', { agent_type: 'hewpin-implementer' }, {}],
  ['a session started with HEWPIN_ROLE', {}, { HEWPIN_ROLE: 'implementer' }],
];

describe.each(HELPERS)('%s whose session never started or continued the task', (_who, more, env) => {
  it('is refused a locked test', () => {
    const repo = buildTaskAs(claude('one'));

    expect(blockReason(edit(repo, 'helper', { env, more }))).toContain(REFUSED);
  });

  it('finishes without using up the stop blocks of the working session', () => {
    const repo = buildTaskAs(claude('one'));
    const before = snapshot(repo);

    expect(stop(repo, 'helper', 'claude', env, more)).toEqual(SILENT);
    expect(snapshot(repo)).toEqual(before);
  });

  it('gets the context of its role back after compaction', () => {
    const repo = buildTaskAs(claude('one'));

    expect(restore(repo, 'helper', 'claude', env, more).stdout).toContain('starting context for the implementer');
  });
});

it('a pi helper with its own session id is refused a locked test', async () => {
  stubNoSession();
  const repo = buildTaskAs(piShell('pi-one'));
  const pi = await startPi(repo, { entry: 'implementer', sessionId: 'pi-helper' });

  expect(await pi.toolCall('edit', LOCKED)).toContain(REFUSED);
});
