import { describe, expect, it } from 'vitest';
import { fakeClaude } from './fake-claude.js';
import { PI_LISTED, ROLES, expectProblem, fakePi, printed, taskNaming, toolsEnv } from './helper-model-fixtures.js';

const NO_CLAUDE_LISTED = PI_LISTED.split('\n')
  .filter((row) => !row.includes('claude'))
  .join('\n');

function answer(role: string, name: string, claude: 'ready' | 'signed out' | 'missing') {
  const { env } = toolsEnv();
  fakePi(env.PATH, NO_CLAUDE_LISTED);
  if (claude !== 'missing') fakeClaude(env.PATH);
  return printed(taskNaming({ [role]: name }), ['model', role, '--tool', 'pi'], {
    ...env,
    ...(claude === 'signed out' && { FAKE_CLAUDE_SIGNED_OUT: '1' }),
  });
}

describe.skipIf(process.platform === 'win32').each(ROLES)(
  'a Claude model the task names, pi does not list: %s',
  (role) => {
    it.each(['opus', 'haiku', 'claude-opus-4-9'])('runs %s through claude', (name) => {
      expect(answer(role, name, 'ready')).toEqual({ cli: 'claude', model: name, from: 'task' });
    });

    it.each([
      ['missing', /not found|not installed|missing|PATH/i],
      ['signed out', /(signed|logged)[ -]?(out|in)|not (sign|logg)/i],
    ] as const)('has a problem that says why neither can run it when claude is %s', (claude, why) => {
      const found = answer(role, 'opus', claude);
      expectProblem(found, 'task', why);
      expect(found.problem).toMatch(/\bpi\b/i);
      expect(found.problem).toMatch(/claude/i);
    });
  },
);
