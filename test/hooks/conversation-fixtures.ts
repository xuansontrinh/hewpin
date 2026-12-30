import { appendFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lw } from './session-fixtures.js';

/** Nothing about the conversation of the session that runs the tests; `lw` drops its session ids already. */
export const NO_CONVERSATION: NodeJS.ProcessEnv = {
  CLAUDE_CONFIG_DIR: undefined,
  CLAUDE_CODE_AUTO_COMPACT_WINDOW: undefined,
  CLAUDE_CODE_DISABLE_1M_CONTEXT: undefined,
  HEWPIN_PI_CONVERSATION: undefined,
  HEWPIN_HOOKS: undefined,
};

export const tempDir = (): string => mkdtempSync(join(tmpdir(), 'lw-conversation-'));

let replies = 0;

/**
 * A reply in a session file of Claude Code 2.1.358, copied from a real one with its text and ids cut. `tokens` is what
 * the request held. The output is 0, so no test depends on whether it counts.
 */
export function reply(
  tokens: number,
  { id = `msg_${++replies}`, model = 'claude-opus-5-5', sidechain = false, text = 'ok' } = {},
) {
  const cacheRead = Math.max(tokens - 642, 0);
  const cacheWrite = Math.min(tokens - cacheRead, 640);
  const counts = {
    input_tokens: tokens - cacheRead - cacheWrite,
    cache_creation_input_tokens: cacheWrite,
    cache_read_input_tokens: cacheRead,
    output_tokens: 0,
    cache_creation: { ephemeral_1h_input_tokens: cacheWrite, ephemeral_5m_input_tokens: 0 },
  };
  return {
    parentUuid: null,
    isSidechain: sidechain,
    type: 'assistant',
    message: {
      model,
      id,
      type: 'message',
      role: 'assistant',
      content: [{ type: 'text', text }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { ...counts, service_tier: 'standard', iterations: [{ ...counts, type: 'message' }] },
    },
  };
}

/** What Claude Code appends when it compacts the conversation. */
export const COMPACTION = [
  {
    parentUuid: null,
    isSidechain: false,
    type: 'system',
    subtype: 'compact_boundary',
    content: 'Conversation compacted',
    level: 'info',
    compactMetadata: { trigger: 'auto', preTokens: 367000, postTokens: 32010 },
  },
  {
    parentUuid: null,
    isSidechain: false,
    type: 'user',
    isCompactSummary: true,
    isVisibleInTranscriptOnly: true,
    message: { role: 'user', content: 'Summary.' },
  },
];

export const USER_MESSAGE = { isSidechain: false, type: 'user', message: { role: 'user', content: 'go on' } };

/** Appends `entries` to the session file of `session` in a project folder of the config folder `config`. */
export function sessionFile(config: string, session: string, entries: object[], project = '-work-repo'): string {
  const folder = join(config, 'projects', project);
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `${session}.jsonl`);
  appendFileSync(file, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(''));
  return file;
}

/**
 * A Claude Code session with a config folder of its own. `env` is what its shell commands see; `at` adds a reply that
 * brings the conversation to `tokens` and returns `env`.
 */
export function claudeSession(id = 'session-1', config = tempDir()) {
  const env: NodeJS.ProcessEnv = { ...NO_CONVERSATION, CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_SESSION_ID: id };
  const add = (...entries: object[]) => sessionFile(config, id, entries);
  const at = (tokens: number) => {
    add(reply(tokens));
    return env;
  };
  return { env, config, add, at };
}

/** What the shell of a pi session sees: the extension reports `tokens` and the compaction point `limit`. */
export const piShellAt = (tokens: number | null, limit = 400_000, id = 'pi-1'): NodeJS.ProcessEnv => ({
  ...NO_CONVERSATION,
  PI_SESSION_ID: id,
  HEWPIN_PI_CONVERSATION: JSON.stringify({ tokens, limit }),
});

/** Moves the task in `repo` to `stage` and returns what that says about a fresh session. */
export const freshSession = (repo: string, stage: string, env: NodeJS.ProcessEnv) =>
  JSON.parse(lw(repo, ['stage', stage], env).stdout).freshSession;

/** The growth `freshSession` expects until the slice ends. */
export function expectedGrowth(repo: string, stage: string, env: NodeJS.ProcessEnv): number {
  const { currentTokensUsed, expectedTokensUsed } = freshSession(repo, stage, env);
  return expectedTokensUsed - currentTokensUsed;
}

export const conversation = (repo: string, env: NodeJS.ProcessEnv) =>
  JSON.parse(lw(repo, ['conversation'], env).stdout);
