import { describe, expect, it } from 'vitest';
import { fakeClaude } from './fake-claude.js';
import { PI_LISTED, ROLES, fakePi, printed, taskNaming, toolsEnv } from './helper-model-fixtures.js';

const rows = (drop: RegExp) =>
  PI_LISTED.split('\n')
    .filter((row) => !drop.test(row))
    .join('\n');

type Claude = 'ready' | 'signed out' | 'missing';

function answers(models: Record<string, string>, claude: Claude, list = rows(/claude/)) {
  const { env } = toolsEnv({ provider: 'anthropic' });
  fakePi(env.PATH, list);
  if (claude !== 'missing') fakeClaude(env.PATH);
  const repo = taskNaming({}, { models: { pi: models } });
  return (role: string) =>
    printed(repo, ['model', role, '--tool', 'pi'], {
      ...env,
      ...(claude === 'signed out' && { FAKE_CLAUDE_SIGNED_OUT: '1' }),
    });
}

describe.skipIf(process.platform === 'win32')('a Claude model in models.pi', () => {
  it.each(ROLES)('runs through claude for the %s when pi does not list it', (role) => {
    for (const model of ['opus', 'claude-opus-4-9']) {
      expect(answers({ [role]: model }, 'ready')(role)).toEqual({ cli: 'claude', model, from: 'config' });
    }
  });

  it('runs inside pi when pi lists it, and through claude only when pi does not', () => {
    const answer = answers({ scout: 'opus', tester: 'fable' }, 'ready', rows(/fable/));
    expect(answer('scout')).toEqual({ cli: 'pi', model: 'anthropic/claude-opus-5-6', from: 'config' });
    expect(answer('tester')).toEqual({ cli: 'claude', model: 'fable', from: 'config' });
  });

  it.each([
    ['opus', 'missing'],
    ['opus', 'signed out'],
    ['claude-opus-4-9', 'missing'],
    ['claude-opus-4-9', 'signed out'],
  ] as const)('gives %s no model and says why when claude is %s', (model, claude) => {
    for (const role of ROLES) {
      const found = answers({ [role]: model }, claude)(role);
      expect(found).toMatchObject({ cli: 'pi', from: 'config' });
      expect(found.model).toBeUndefined();
      expect(found.problem).toBeUndefined();
      expect(found.reason.replaceAll(model, '')).toMatch(/claude/i);
    }
  });
});
