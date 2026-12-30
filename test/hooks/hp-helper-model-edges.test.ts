import { describe, expect, it } from 'vitest';
import { codexEnv, readCalls } from './fake-codex.js';
import { expectProblem, printed, taskNaming, toolsEnv } from './helper-model-fixtures.js';
import { refusesWith } from './refusal-helpers.js';

const answer = (repo: string, tool: string, env = toolsEnv().env) =>
  printed(repo, ['model', 'scout', '--tool', tool], env);

describe.skipIf(process.platform === 'win32')('the model of a helper, less common settings', () => {
  it.each([
    ['codex', { cli: 'codex', effort: 'medium', from: 'task' }],
    ['pi', { cli: 'pi', from: 'task' }],
  ])('passes no model in %s when the task says inherit', (tool, expected) => {
    expect(answer(taskNaming({ scout: 'inherit' }), tool)).toEqual(expected);
  });

  it.each([
    ['codex', toolsEnv({ codex: false }).env, /codex/i],
    ['pi', { ...toolsEnv().env, PATH: codexEnv(false).PATH }, /pi not found/],
  ])('has a problem in %s when its model list cannot be read', (tool, env, why) => {
    expectProblem(answer(taskNaming({ scout: 'sol' }), tool, env), 'task', why);
  });

  it.each([
    ['codex', 'scout', 'gpt-6.1-astra'],
    ['codex', 'scout', 'gpt-5.5'],
    ['claude', 'reviewer', 'gpt-6.1-astra'],
  ])('has a problem in %s for a %s on the unlisted full name %s, not another version', (tool, role, model) => {
    const found = printed(taskNaming({ [role]: model }), ['model', role, '--tool', tool], toolsEnv().env);
    expectProblem(found, 'task', new RegExp(model));
  });

  it('has a problem for an unlisted full name given by --name', () => {
    const args = ['model', 'scout', '--tool', 'codex', '--name', 'gpt-6.1-astra'];
    expectProblem(printed(taskNaming(), args, toolsEnv().env), 'name', /gpt-6\.1-astra/);
  });

  it('runs the newest of its family for an unlisted full name from the config', () => {
    const repo = taskNaming({}, { models: { codex: { scout: 'gpt-6.9-sol' } } });
    expect(answer(repo, 'codex')).toMatchObject({ model: 'gpt-6.2-sol', from: 'config' });
  });

  it('refuses an unknown --profile and names the known ones', () => {
    refusesWith(taskNaming(), ['model', 'scout', '--tool', 'claude', '--profile', 'fast'], /fast[\s\S]*balanced/);
  });

  it.each(['terra', 'gpt-6.1-astra'])('starts no Codex review for the reviewer model %s it does not list', (model) => {
    const { env, calls } = toolsEnv();
    const found = printed(taskNaming({ reviewer: model }), ['codex-review'], env, 'prompt\n');
    expect(found).toEqual({ error: expect.stringContaining(model) });
    expect(readCalls(calls).filter((c) => c.argv[0] === 'exec')).toEqual([]);
  });
});
