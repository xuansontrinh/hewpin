import { describe, expect, it } from 'vitest';
import { readSkill } from '../helpers.js';
import { expectProblem, printed, taskNaming, toolsEnv } from './helper-model-fixtures.js';
import { makeBareRepo } from './helpers.js';
import { refusesWith } from './refusal-helpers.js';

const answer = (repo: string, tool: string, role: string, ...more: string[]) =>
  printed(repo, ['model', role, '--tool', tool, ...more], toolsEnv().env);

describe.skipIf(process.platform === 'win32')('model --name', () => {
  it.each<[string, string, string, string[], object]>([
    ['claude', 'scout', 'opus', [], { cli: 'claude', model: 'opus' }],
    ['claude', 'reviewer', 'astra', [], { cli: 'codex', model: 'gpt-6.3-astra', effort: 'high' }],
    ['codex', 'scout', 'sol', ['--profile', 'lean'], { cli: 'codex', model: 'gpt-6.2-sol', effort: 'low' }],
    ['pi', 'scout', 'opus', [], { cli: 'pi', model: 'anthropic/claude-opus-5-6' }],
  ])('answers in %s for a %s on %s without any task', (tool, role, name, more, expected) => {
    expect(answer(makeBareRepo(), tool, role, '--name', name, ...more)).toMatchObject({ ...expected, from: 'name' });
  });

  it.each([
    ['claude', 'claude-opus-4-8'],
    ['codex', 'terra'],
    ['pi', 'grok'],
  ])('has a problem in %s for %s, which cannot run there', (tool, name) => {
    expectProblem(answer(makeBareRepo(), tool, 'scout', '--name', name), 'name');
  });

  it("answers for the given model, not the active task's", () => {
    const repo = taskNaming({ scout: 'haiku' });
    expect(answer(repo, 'claude', 'scout', '--name', 'opus')).toEqual({ cli: 'claude', model: 'opus', from: 'name' });
  });
});

describe.skipIf(process.platform === 'win32')('model --configured', () => {
  it.each<[string, string, string | undefined]>([
    ['claude', 'fable', undefined],
    ['codex', 'sol', undefined],
    ['pi', 'opus', 'openai/gpt-6.2-sol'],
  ])("ignores the active task's model in %s", (tool, name, model) => {
    const found = answer(taskNaming({ scout: name }), tool, 'scout', '--configured');
    expect(found).toMatchObject({ cli: tool, from: 'config' });
    expect(found.model).toBe(model);
  });

  it('is refused together with --name', () => {
    const repo = taskNaming({ scout: 'haiku' });
    expect(answer(repo, 'claude', 'scout', '--configured').from).toBe('config');
    refusesWith(
      repo,
      ['model', 'scout', '--tool', 'claude', '--name', 'opus', '--configured'],
      /(?=[\s\S]*--name)(?=[\s\S]*--configured)/,
    );
  });

  it('is how the explore skill asks for the scout model', () => {
    expect(readSkill('explore')).toMatch(/hewpin\.mjs" model scout [^`\n]*--configured/);
  });
});
