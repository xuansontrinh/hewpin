import { describe, expect, it } from 'vitest';
import { withStatus } from './fake-codex.js';
import { expectProblem, printed, taskNaming, toolsEnv } from './helper-model-fixtures.js';

const WORKERS = ['scout', 'tester', 'implementer'] as const;

const answer = (repo: string, role: string, env = toolsEnv().env) =>
  printed(repo, ['model', role, '--tool', 'claude'], env);

describe.skipIf(process.platform === 'win32')('the model of a helper in Claude Code', () => {
  it.each([
    ['scout', 'haiku'],
    ['tester', 'sonnet'],
    ['implementer', 'opus'],
    ['reviewer', 'fable'],
  ])('is the Claude name the task gives the %s, run by claude', (role, model) => {
    const repo = taskNaming({ [role]: model }, { crossAgentReview: 'codex' });
    expect(answer(repo, role)).toEqual({ cli: 'claude', model, from: 'task' });
  });

  it.each([
    ['astra', 'gpt-6.3-astra', 'codex'],
    ['gpt-6.2-sol', 'gpt-6.2-sol', 'off'],
    ['sol', 'gpt-6.2-sol', 'claude'],
  ])(
    'runs the reviewer in Codex for the OpenAI name %s, with %s, when crossAgentReview is %s',
    (name, listed, crossAgentReview) => {
      const repo = taskNaming({ reviewer: name }, { crossAgentReview });
      const found = answer(repo, 'reviewer');
      expect(found).toMatchObject({ cli: 'codex', model: listed, effort: 'high', from: 'task' });
      expect(found.problem).toBeUndefined();
    },
  );

  it.each<[string, string, Parameters<typeof toolsEnv>[0], RegExp]>([
    ['Codex is missing', 'astra', { codex: false }, /codex/i],
    ['Codex is signed out', 'astra', { checks: withStatus('auth.credentials', 'fail') }, /auth|sign|logged/i],
    ['Codex lists no such model', 'terra', {}, /terra/],
  ])('has a problem for a reviewer named for Codex when %s', (_case, name, tools, why) => {
    expectProblem(answer(taskNaming({ reviewer: name }), 'reviewer', toolsEnv(tools).env), 'task', why);
  });

  it.each(WORKERS)('has a problem for an OpenAI name for the %s', (role) => {
    expectProblem(answer(taskNaming({ [role]: 'sol' }), role), 'task');
  });

  it.each(['claude-opus-4-8', 'anthropic/claude-opus-4-8', 'inherit'])(
    'has a problem for %s, which Claude Code cannot pass to a helper',
    (name) => {
      for (const role of ['implementer', 'reviewer']) {
        expectProblem(answer(taskNaming({ [role]: name }), role), 'task');
      }
    },
  );

  it.each(WORKERS)('is left to the agent file of the %s when the task names none', (role) => {
    const repo = taskNaming({ reviewer: 'fable' });
    expect(answer(repo, role)).toEqual({ cli: 'claude', from: 'config' });
  });

  it('is the configured reviewer choice when the task names no reviewer model', () => {
    const repo = taskNaming({ scout: 'haiku' }, { codexModel: 'astra' });
    expect(answer(repo, 'reviewer')).toMatchObject({
      cli: 'codex',
      model: 'gpt-6.3-astra',
      effort: 'high',
      from: 'config',
    });
  });

  it.each<[string, string, Parameters<typeof toolsEnv>[0], RegExp]>([
    ['crossAgentReview is off', 'off', {}, /crossAgentReview/],
    ['Codex is missing', 'codex', { codex: false }, /codex/i],
  ])('falls back to claude for the configured reviewer when %s', (_case, crossAgentReview, tools, reason) => {
    const found = answer(taskNaming({}, { crossAgentReview }), 'reviewer', toolsEnv(tools).env);
    expect(found).toEqual({ cli: 'claude', from: 'config', reason: expect.stringMatching(reason) });
  });
});
