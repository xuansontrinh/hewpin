import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  claudeSession,
  COMPACTION,
  conversation,
  NO_CONVERSATION,
  reply,
  sessionFile,
  tempDir,
  USER_MESSAGE,
} from './conversation-fixtures.js';
import { makeRepo } from './helpers.js';

let repo: string;
beforeAll(() => void (repo = makeRepo()));

/** What the state tool prints for a session whose file holds `entries`. */
function sizeAfter(...entries: object[]) {
  const session = claudeSession();
  session.add(USER_MESSAGE, ...entries);
  return conversation(repo, session.env);
}

describe('the size of a Claude Code conversation', () => {
  it('is what the request of the last reply held, cached or not', () => {
    expect(sizeAfter(reply(50_000), USER_MESSAGE, reply(123_456))).toMatchObject({ currentTokensUsed: 123_456 });
  });

  it('counts a reply written as several entries once', () => {
    const parts = ['one', 'two', 'three'].map((text) => reply(90_000, { id: 'msg_split', text }));
    expect(sizeAfter(...parts)).toMatchObject({ currentTokensUsed: 90_000 });
  });

  it('leaves out the replies of a side thread', () => {
    expect(sizeAfter(reply(100_000), reply(5_000, { sidechain: true }))).toMatchObject({ currentTokensUsed: 100_000 });
  });

  it('leaves out the replies in the files of subagents', () => {
    const session = claudeSession();
    const file = session.add(reply(100_000));
    const subagents = join(dirname(file), 'session-1', 'subagents');
    mkdirSync(subagents, { recursive: true });
    writeFileSync(join(subagents, 'agent-a1.jsonl'), `${JSON.stringify(reply(5_000, { sidechain: true }))}\n`);
    expect(conversation(repo, session.env)).toMatchObject({ currentTokensUsed: 100_000 });
  });

  it('leaves out a message Claude Code wrote itself without asking the model', () => {
    expect(sizeAfter(reply(100_000), reply(0, { model: '<synthetic>' }))).toMatchObject({ currentTokensUsed: 100_000 });
  });

  it('is that of a reply after the last compaction, not of one before it', () => {
    expect(sizeAfter(reply(300_000), ...COMPACTION, reply(40_000))).toMatchObject({ currentTokensUsed: 40_000 });
  });

  it('is unknown until the first reply after a compaction', () => {
    expect(sizeAfter(reply(300_000), ...COMPACTION)).toEqual({ unknown: expect.stringMatching(/\S/) });
  });

  it('comes from the file of the current session, not from that of another one', () => {
    const session = claudeSession();
    session.add(reply(100_000));
    sessionFile(session.config, 'session-2', [reply(300_000)]);
    sessionFile(session.config, 'session-3', [reply(200_000)], '-work-other');
    expect(conversation(repo, session.env)).toMatchObject({ currentTokensUsed: 100_000 });
  });

  it('is read under the .claude folder of the home folder when no config folder is set', () => {
    const home = tempDir();
    sessionFile(join(home, '.claude'), 'session-1', [reply(100_000)]);
    const env = { ...NO_CONVERSATION, HOME: home, USERPROFILE: home, CLAUDE_CODE_SESSION_ID: 'session-1' };
    expect(conversation(repo, env)).toMatchObject({ currentTokensUsed: 100_000 });
  });

  it('does not come from a value a pi session left in the environment', () => {
    const env = { ...claudeSession().at(100_000), HEWPIN_PI_CONVERSATION: '{"tokens":5,"limit":10}' };
    expect(conversation(repo, env)).toMatchObject({ currentTokensUsed: 100_000, compactsAt: 400_000 });
  });
});

const PER_MODEL = (model: string, autoCompactWindow: number | string) => ({
  modelSettings: { [model]: { autoCompactWindow } },
});

/** The limit of a session on `model`, with the settings files given and `env` added to its shell. */
function limitWith(
  { user, project, local }: { user?: object; project?: object; local?: object } = {},
  { model = 'claude-opus-5-5', env = {} as NodeJS.ProcessEnv } = {},
): number {
  const session = claudeSession();
  session.add(reply(10_000, { model }));
  const settings = join(repo, '.claude');
  rmSync(settings, { recursive: true, force: true });
  mkdirSync(settings);
  for (const [file, content] of [
    [join(session.config, 'settings.json'), user],
    [join(settings, 'settings.json'), project],
    [join(settings, 'settings.local.json'), local],
  ] as const)
    if (content) writeFileSync(file, JSON.stringify(content));
  return conversation(repo, { ...session.env, ...env }).compactsAt;
}

describe('the limit of a Claude Code conversation', () => {
  it.each(['claude-opus-5-6', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'])(
    'is 400,000 for %s when the user set no compaction window',
    (model) => {
      expect(limitWith({}, { model })).toBe(400_000);
    },
  );

  it.each(['claude-haiku-4-5-20251001', 'claude-sonnet-4-5-20250929'])(
    'is 200,000 for %s, which has that window',
    (model) => {
      expect(limitWith({}, { model })).toBe(200_000);
    },
  );

  it('follows the model of the last reply', () => {
    const session = claudeSession();
    session.add(reply(10_000), reply(10_000, { model: 'claude-haiku-4-5-20251001' }));
    expect(conversation(repo, session.env)).toMatchObject({ compactsAt: 200_000 });
  });

  it('is 200,000 when the user turned the 1M window off', () => {
    expect(limitWith({}, { env: { CLAUDE_CODE_DISABLE_1M_CONTEXT: '1' } })).toBe(200_000);
  });

  it.each([
    ['300000', 300_000],
    ['300k', 300_000],
    ['1M', 1_000_000],
  ])('is the window set in the environment as %s, before the one in the settings', (value, limit) => {
    const env = { CLAUDE_CODE_AUTO_COMPACT_WINDOW: value };
    expect(limitWith({ user: { autoCompactWindow: 500_000 } }, { env })).toBe(limit);
  });

  it('ignores a value in the environment that is no size', () => {
    const env = { CLAUDE_CODE_AUTO_COMPACT_WINDOW: 'lots' };
    expect(limitWith({ user: { autoCompactWindow: 500_000 } }, { env })).toBe(500_000);
  });

  it('is the window the user settings set for all models', () => {
    expect(limitWith({ user: { autoCompactWindow: 500_000 } })).toBe(500_000);
  });

  it('is never more than the window of the model', () => {
    const user = { autoCompactWindow: 500_000 };
    expect(limitWith({ user }, { model: 'claude-haiku-4-5-20251001' })).toBe(200_000);
  });

  it('is the window saved for the model before the one for all models', () => {
    const user = { autoCompactWindow: 500_000, ...PER_MODEL('claude-opus-5-5', 600_000) };
    expect(limitWith({ user })).toBe(600_000);
  });

  it('leaves out the window saved for another model', () => {
    const user = { autoCompactWindow: 500_000, ...PER_MODEL('claude-sonnet-5-5', 600_000) };
    expect(limitWith({ user })).toBe(500_000);
  });

  it('matches a model ID with a date to the window saved under its name', () => {
    const user = PER_MODEL('claude-haiku-4-5', 150_000);
    expect(limitWith({ user }, { model: 'claude-haiku-4-5-20251001' })).toBe(150_000);
  });

  it('is the default again when the window saved for the model is auto', () => {
    const user = { autoCompactWindow: 500_000, ...PER_MODEL('claude-opus-5-5', 'auto') };
    expect(limitWith({ user })).toBe(400_000);
  });

  it('takes the project settings before the user settings', () => {
    const user = PER_MODEL('claude-opus-5-5', 600_000);
    expect(limitWith({ user, project: { autoCompactWindow: 500_000 } })).toBe(500_000);
  });

  it('takes the local project settings before the shared ones', () => {
    const project = { autoCompactWindow: 500_000 };
    expect(limitWith({ project, local: { autoCompactWindow: 700_000 } })).toBe(700_000);
  });
});
