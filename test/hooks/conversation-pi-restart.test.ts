import { expect, it } from 'vitest';
import { conversation, freshSession, NO_CONVERSATION, piShellAt } from './conversation-fixtures.js';
import { largeSession } from './progress-trail-fixtures.js';

it('only the reason for a size the pi extension does not report names the restart', () => {
  const { repo } = largeSession();
  const silent = { ...NO_CONVERSATION, PI_SESSION_ID: 'pi-1' };

  const { unknown } = conversation(repo, silent);
  expect(unknown).toContain("Hewpin's pi extension reports no size in this session");
  expect(unknown).toMatch(/\bif Hewpin was updated while pi was open\b/i);
  expect(unknown).toMatch(/quit pi and start it again/i);
  expect(unknown).toMatch(/\/new`? and `?\/reload`? are not enough/);
  expect(freshSession(repo, 'test', silent).reason).toBe(unknown);

  expect(conversation(repo, piShellAt(null))).toEqual({
    unknown: 'pi does not know the size until the model replies again',
  });
  expect(conversation(repo, piShellAt(10, -1))).toEqual({ unknown: 'pi reports a size or a limit that is no number' });
});
