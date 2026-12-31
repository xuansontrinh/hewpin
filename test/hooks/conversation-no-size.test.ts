import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { claudeSession, conversation, NO_CONVERSATION } from './conversation-fixtures.js';
import { makeRepo } from './helpers.js';

let repo: string;
beforeAll(() => void (repo = makeRepo()));

describe('a size or a limit that is no number is unknown, with the reason', () => {
  it.each(['{}', '{"tokens":"many","limit":400000}', '{"tokens":10,"limit":null}', '{"tokens":10,"limit":-6000}'])(
    'when pi reports %s',
    (reported) => {
      const env = { ...NO_CONVERSATION, PI_SESSION_ID: 'pi-1', HEWPIN_PI_CONVERSATION: reported };
      expect(conversation(repo, env)).toEqual({ unknown: expect.stringContaining('no number') });
    },
  );

  it.each([
    { autoCompactWindow: 'bad' },
    { autoCompactWindow: 0 },
    { modelSettings: { 'claude-opus-5-5': { autoCompactWindow: '300k' } } },
  ])('when the Claude Code settings hold %j', (settings) => {
    const session = claudeSession();
    const env = session.at(10_000);
    writeFileSync(join(session.config, 'settings.json'), JSON.stringify(settings));
    expect(conversation(repo, env)).toEqual({ unknown: expect.stringContaining('settings.json is no size') });
  });
});
