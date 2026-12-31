import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  claudeSession,
  COMPACTION,
  freshSession,
  NO_CONVERSATION,
  piShellAt,
  reply,
  USER_MESSAGE,
} from './conversation-fixtures.js';
import { largeSession } from './progress-trail-fixtures.js';

/** What the shell of a Claude Code session sees when its file holds `entries`. */
function holding(...entries: object[]) {
  const session = claudeSession();
  session.add(...entries);
  return session.env;
}

const renamedUsage = () => {
  const { message, ...entry } = reply(10_000);
  const { usage, ...rest } = message;
  return [usage, { ...entry, message: rest }] as const;
};

const UNKNOWN: [situation: string, env: () => NodeJS.ProcessEnv][] = [
  ['a Codex session', () => ({ ...NO_CONVERSATION, CODEX_SESSION_ID: 'codex-1' })],
  ['a shell without a session id', () => NO_CONVERSATION],
  ['the ids of Claude Code and pi', () => ({ ...piShellAt(10_000), ...claudeSession().at(10_000) })],
  ['the ids of Claude Code and Codex', () => ({ ...claudeSession().at(10_000), CODEX_SESSION_ID: 'codex-1' })],
  ['no session file', () => claudeSession().env],
  [
    'a session file that cannot be read',
    () => {
      const session = claudeSession();
      mkdirSync(join(session.config, 'projects', '-work-repo', 'session-1.jsonl'), { recursive: true });
      return session.env;
    },
  ],
  [
    'a broken session file',
    () => {
      const session = claudeSession();
      writeFileSync(session.add(), 'not json\n{"type":"assist');
      return session.env;
    },
  ],
  [
    'replies whose token counts moved to another place',
    () => {
      const [usage, entry] = renamedUsage();
      return holding({ ...entry, tokenUsage: usage });
    },
  ],
  [
    'replies whose token counts have other names',
    () => {
      const [usage, entry] = renamedUsage();
      const renamed = { input: usage.input_tokens, cacheRead: usage.cache_read_input_tokens };
      return holding({ ...entry, message: { ...entry.message, usage: renamed } });
    },
  ],
  ['no reply yet', () => holding(USER_MESSAGE)],
  ['no reply since a compaction', () => holding(reply(300_000), ...COMPACTION)],
  ['a pi session without the extension', () => ({ ...NO_CONVERSATION, PI_SESSION_ID: 'pi-1' })],
  ['a pi session that does not know its size', () => piShellAt(null)],
];

it.each(UNKNOWN)('asks and says why when a large task cannot read the size: %s', (_situation, env) => {
  const { repo, file } = largeSession();
  expect(freshSession(repo, 'test', env())).toMatchObject({
    ask: true,
    long: null,
    reason: expect.stringMatching(/\S/),
  });
  expect(readFileSync(file, 'utf8')).toMatch(/stage: test/);
});
