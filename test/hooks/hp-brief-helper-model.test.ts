import { describe, expect, it } from 'vitest';
import { printed, taskNaming, toolsEnv } from './helper-model-fixtures.js';

const TOOLS = ['claude', 'codex', 'pi'] as const;

function briefAndModel(repo: string, role: string, tool: string) {
  const { env } = toolsEnv();
  return {
    brief: printed(repo, ['brief', role, '--tool', tool], env),
    model: printed(repo, ['model', role, '--tool', tool], env),
  };
}

describe.skipIf(process.platform === 'win32')('brief --tool', () => {
  it.each(TOOLS.flatMap((tool) => ['tester', 'implementer'].map((role) => [role, tool] as const)))(
    'holds the %s answer of model for %s as helper',
    (role, tool) => {
      const name = tool === 'claude' ? 'opus' : 'sol';
      const { brief, model } = briefAndModel(taskNaming({ [role]: name }), role, tool);
      expect(model.from).toBe('task');
      expect(brief.helper).toEqual(model);
    },
  );

  it('holds as helper the answer for the configured model and the problem of a named one', () => {
    const configured = briefAndModel(taskNaming(), 'implementer', 'pi');
    expect(configured.brief.helper).toEqual(configured.model);
    expect(configured.brief.helper.from).toBe('config');

    const failing = briefAndModel(taskNaming({ tester: 'sol' }), 'tester', 'claude');
    expect(failing.brief.helper).toEqual(failing.model);
    expect(failing.brief.helper.problem).toMatch(/\S/);
  });

  it.each(TOOLS)('holds the reviewer answer of model for %s as reviewer', (tool) => {
    const { brief, model } = briefAndModel(taskNaming({ reviewer: 'astra' }), 'reviewer', tool);
    expect(model).toMatchObject({ model: expect.stringContaining('gpt-6.3-astra'), from: 'task' });
    expect(brief.reviewer).toEqual(model);
  });

  it.each(TOOLS)('adds no Claude review for %s when the task names the reviewer model', (tool) => {
    const review = (lines: Record<string, string>, crossAgentReview: string) =>
      printed(taskNaming(lines, { crossAgentReview }), ['brief', 'reviewer', '--tool', tool], toolsEnv().env).config
        .crossAgentReview;

    expect(review({ reviewer: 'astra' }, 'claude')).toBe('off');
    expect(review({ reviewer: 'astra' }, 'codex')).toBe('codex');
    expect(review({ tester: 'sol' }, 'claude')).toBe('claude');
  });
});
