import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { claudeSession, conversation, NO_CONVERSATION, piShellAt } from './conversation-fixtures.js';
import { makeBareRepo, makeRepo } from './helpers.js';
import { refusesWith } from './refusal-helpers.js';
import { buildTaskAs, claude, snapshot } from './session-fixtures.js';

const UNKNOWN: [situation: string, env: NodeJS.ProcessEnv][] = [
  ['a Codex session', { ...NO_CONVERSATION, CODEX_SESSION_ID: 'codex-1' }],
  ['a pi session that does not know its size', piShellAt(null)],
];

describe('hewpin.mjs conversation', () => {
  it.each(UNKNOWN)('prints why the size is unknown in %s', (_situation, env) => {
    expect(conversation(makeRepo(), env)).toEqual({ unknown: expect.stringMatching(/\S/) });
  });

  it('works in a repository where no task was ever started, and creates nothing', () => {
    const repo = makeBareRepo();
    expect(conversation(repo, claudeSession().at(100_000))).toMatchObject({ currentTokensUsed: 100_000 });
    expect(existsSync(join(repo, '.hewpin'))).toBe(false);
  });

  it('leaves the task and the state as they are', () => {
    const repo = buildTaskAs(claude('session-9'));
    const before = snapshot(repo);
    conversation(repo, claudeSession().at(390_000));
    expect(snapshot(repo)).toEqual(before);
  });

  it.each(['zzextra', '--json'])('refuses %s, which it does not use', (word) => {
    refusesWith(makeRepo(), ['conversation', word], new RegExp(`hewpin: conversation: unused ${word}`));
  });
});
