import { describe, expect, it } from 'vitest';
import { catalog } from './fake-codex.js';
import { ROLES, expectProblem, printed, taskNaming, toolsEnv } from './helper-model-fixtures.js';
import { makeBareRepo } from './helpers.js';

const answer = (repo: string, role: string, tools: Parameters<typeof toolsEnv>[0] = {}, ...more: string[]) =>
  printed(repo, ['model', role, '--tool', 'codex', ...more], toolsEnv(tools).env);

// The crossAgentReviewer model differs from models.codex.reviewer, so the answer shows which one was read.
const configured = {
  codexModel: 'gpt-6.2-sol',
  models: { codex: { scout: 'sol', tester: 'gpt-6.2-astra', implementer: 'inherit', reviewer: 'astra' } },
};

describe.skipIf(process.platform === 'win32')('the model of a helper in Codex', () => {
  it.each([
    ['scout', 'sol', 'gpt-6.2-sol', 'medium'],
    ['tester', 'astra', 'gpt-6.3-astra', 'medium'],
    ['implementer', 'gpt-6.2-astra', 'gpt-6.2-astra', 'medium'],
    ['reviewer', 'sol', 'gpt-6.2-sol', 'high'],
  ])('is for the %s the model Codex lists for %s in the task', (role, name, model, effort) => {
    expect(answer(taskNaming({ [role]: name }), role)).toEqual({ cli: 'codex', model, effort, from: 'task' });
  });

  it.each(['terra', 'gpt-9-terra'])('has a problem for %s, which Codex does not list', (name) => {
    expectProblem(answer(taskNaming({ implementer: name }), 'implementer'), 'task', /terra/);
  });

  it.each(['opus', 'claude-sonnet-5-6'])('has a problem for the Claude name %s', (name) => {
    for (const role of ['scout', 'tester', 'implementer']) {
      expectProblem(answer(taskNaming({ [role]: name }), role), 'task');
    }
  });

  it.each([
    ['scout', 'gpt-6.2-sol', 'medium'],
    ['tester', 'gpt-6.2-astra', 'medium'],
    ['reviewer', 'gpt-6.3-astra', 'high'],
  ])('is the configured models.codex model for the %s when the task names none', (role, model, effort) => {
    expect(answer(taskNaming({}, configured), role)).toEqual({ cli: 'codex', model, effort, from: 'config' });
  });

  it('is no model when models.codex says inherit', () => {
    const found = answer(taskNaming({}, configured), 'implementer');
    expect(found).toMatchObject({ cli: 'codex', effort: 'medium', from: 'config' });
    expect(found.model).toBeUndefined();
    expect(found.problem).toBeUndefined();
  });

  it.each<[string, Parameters<typeof toolsEnv>[0]]>([
    ['Codex is missing', { codex: false }],
    ['Codex lists no model of the configured family', { models: catalog('gpt-6.2-sol') }],
  ])('is no model, with the reason, for a configured name when %s', (_case, tools) => {
    const found = answer(taskNaming({}, configured), 'reviewer', tools);
    expect(found).toMatchObject({ cli: 'codex', effort: 'high', from: 'config', reason: expect.stringMatching(/\S/) });
    expect(found.model).toBeUndefined();
    expect(found.problem).toBeUndefined();
  });

  it.each([
    ['lean', ['low', 'low', 'low', 'medium']],
    ['deep', ['xhigh', 'xhigh', 'xhigh', 'xhigh']],
  ])("comes with the effort of the task's profile %s", (profile, efforts) => {
    const repo = taskNaming({ scout: 'sol' }, { profile });
    expect(ROLES.map((role) => answer(repo, role).effort)).toEqual(efforts);
  });

  it.each<Record<string, string>>([{ implementer: 'sol' }, {}])(
    'lowers the effort to one the model supports, with %o in the task',
    (lines) => {
      const repo = taskNaming(lines, { profile: 'deep', models: { codex: { implementer: 'sol' } } });
      const models = catalog({ slug: 'gpt-6.2-sol', levels: ['low', 'medium'] });
      expect(answer(repo, 'implementer', { models })).toMatchObject({ model: 'gpt-6.2-sol', effort: 'medium' });
    },
  );

  it('comes with the effort of --profile before the task exists', () => {
    const found = answer(makeBareRepo(), 'scout', {}, '--profile', 'deep');
    expect(found).toMatchObject({ cli: 'codex', effort: 'xhigh', from: 'config' });
    expect(found.model).toBeUndefined();
  });
});
