import { describe, expect, it } from 'vitest';
import { expectProblem, printed, taskNaming, toolsEnv } from './helper-model-fixtures.js';

const answer = (repo: string, role: string, provider = 'openai') =>
  printed(repo, ['model', role, '--tool', 'pi'], toolsEnv({ provider }).env);

describe.skipIf(process.platform === 'win32')('the model of a helper the task names in pi', () => {
  it.each([
    ['scout', 'sol', 'openai', 'openai/gpt-6.2-sol'],
    ['tester', 'opus', 'openai', 'anthropic/claude-opus-5-6'],
    ['implementer', 'haiku', 'anthropic', 'anthropic/claude-haiku-5-5'],
    ['reviewer', 'astra', 'azure', 'azure/gpt-6.3-astra'],
    ['scout', 'claude-opus-4-8', 'openai', 'anthropic/claude-opus-4-8'],
    ['tester', 'gpt-6.1-sol', 'azure', 'azure/gpt-6.1-sol'],
    ['reviewer', 'openai/gpt-6.2-astra', 'azure', 'openai/gpt-6.2-astra'],
  ])('is for the %s the listed model for %s (main provider %s)', (role, name, provider, model) => {
    expect(answer(taskNaming({ [role]: name }), role, provider)).toEqual({ cli: 'pi', model, from: 'task' });
  });

  it.each(['grok', 'gpt-9-unlisted', 'openai/gpt-9-unlisted'])(
    'has a problem for %s, which pi does not list',
    (name) => {
      expectProblem(answer(taskNaming({ implementer: name }), 'implementer'), 'task', /grok|unlisted/);
    },
  );
});

describe.skipIf(process.platform === 'win32')('the configured model of a helper in pi', () => {
  it.each([
    ['scout', 'openai/gpt-6.2-sol'],
    ['reviewer', 'openai/gpt-6.3-astra'],
  ])('is for the %s the newest of its family when the task names none', (role, model) => {
    expect(answer(taskNaming(), role)).toEqual({ cli: 'pi', model, from: 'config' });
  });

  it('is a full name as written', () => {
    const repo = taskNaming({}, { models: { pi: { tester: 'gpt-9-unlisted' } } });
    expect(answer(repo, 'tester')).toEqual({ cli: 'pi', model: 'gpt-9-unlisted', from: 'config' });
  });

  it.each(['inherit', 'grok'])('is no model, with the reason, for %s', (configured) => {
    const found = answer(taskNaming({}, { models: { pi: { tester: configured } } }), 'tester');
    expect(found).toMatchObject({ cli: 'pi', from: 'config', reason: expect.stringContaining(configured) });
    expect(found.model).toBeUndefined();
    expect(found.problem).toBeUndefined();
  });
});
