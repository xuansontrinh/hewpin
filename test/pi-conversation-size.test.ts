import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from './hooks/conversation-fixtures.js';
import { expectNoTrouble, type PiSession } from './hooks/fake-pi.js';
import { makeRepo } from './hooks/helpers.js';
import { conversationPi, holds, inherited } from './pi-conversation-fixtures.js';

const LEFT_BY_ANOTHER_SESSION = '{"tokens":5,"limit":10}';

interface Setup {
  entry?: string;
  env?: Record<string, string>;
  /** Settings files of pi: the user's in its agent folder, the project's in the repository. */
  user?: object;
  project?: object;
  /** Whether the user's file is in the folder pi takes without PI_CODING_AGENT_DIR. */
  inHome?: boolean;
}

function writeSettings(folder: string, settings: object) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'settings.json'), JSON.stringify(settings));
}

async function session({ entry, env, user, project, inHome = false }: Setup = {}): Promise<PiSession> {
  const repo = makeRepo();
  const home = tempDir();
  const agentDir = inHome ? join(home, '.pi/agent') : tempDir();
  if (user) writeSettings(agentDir, user);
  if (project) writeSettings(join(repo, '.pi'), project);
  return conversationPi({ repo, home, entry, env: { ...env, PI_CODING_AGENT_DIR: inHome ? undefined : agentDir } });
}

/** What a bash command of the session sees once the conversation holds `tokens`. */
async function bashSees(pi: PiSession, tokens: number | null) {
  holds(pi, tokens);
  expect(await pi.toolCall('bash', '')).toBeNull();
  return inherited();
}

const reserving = (reserveTokens: number) => ({ compaction: { reserveTokens } });

describe('a main pi session', () => {
  it('lets a bash command see the size and the compaction point, 16,384 below the window', async () => {
    const pi = await session();
    expect(await bashSees(pi, 100_000)).toEqual({ tokens: 100_000, limit: 255_616 });
    expectNoTrouble(pi);
  });

  it('lets each bash command see the size at that time', async () => {
    const pi = await session();
    await bashSees(pi, 100_000);
    expect(await bashSees(pi, 150_000)).toMatchObject({ tokens: 150_000 });
    expect(await bashSees(pi, null)).toMatchObject({ tokens: null, limit: 255_616 });
    expectNoTrouble(pi);
  });

  it.each<[where: string, setup: Setup, limit: number]>([
    ['the user settings', { user: reserving(50_000) }, 222_000],
    ['the user settings in the home folder', { user: reserving(50_000), inHome: true }, 222_000],
    ['the project settings before the user settings', { user: reserving(50_000), project: reserving(72_000) }, 200_000],
    [
      'the override for the model before the one for all models',
      {
        user: {
          compaction: { reserveTokens: 50_000, modelOverrides: { 'openai/gpt-6-luna': reserving(22_000).compaction } },
        },
      },
      250_000,
    ],
  ])('takes the reserved tokens from %s', async (_where, setup, limit) => {
    const pi = await session(setup);
    expect(await bashSees(pi, 100_000)).toMatchObject({ limit });
    expectNoTrouble(pi);
  });

  it('leaves out the settings of a project pi does not trust, as pi does', async () => {
    const pi = await session({ user: reserving(50_000), project: reserving(72_000) });
    pi.trusted = false;
    expect(await bashSees(pi, 100_000)).toMatchObject({ limit: 222_000 });
  });

  it('takes the value away when the session shuts down', async () => {
    const pi = await session();
    expect(await bashSees(pi, 100_000)).toBeDefined();
    await pi.shutdown();
    expect(inherited()).toBeUndefined();
    expectNoTrouble(pi);
  });

  it('takes away an inherited value and sets none with the hooks switched off', async () => {
    const env = { HEWPIN_HOOKS: 'off', HEWPIN_PI_CONVERSATION: LEFT_BY_ANOTHER_SESSION };
    const pi = await session({ env });
    expect(await bashSees(pi, 100_000)).toBeUndefined();
    expectNoTrouble(pi);
  });
});

it.each(['tester', 'implementer', 'reviewer'])(
  'the %s helper does not let a bash command see the numbers of the main session',
  async (entry) => {
    const pi = await session({ entry, env: { HEWPIN_PI_CONVERSATION: LEFT_BY_ANOTHER_SESSION } });
    expect(await bashSees(pi, 100_000)).toBeUndefined();
    expectNoTrouble(pi);
  },
);
