import { describe, expect, it } from 'vitest';
import { fakeClaude } from './fake-claude.js';
import { ROLES, expectProblem, printed, taskNaming, toolsEnv } from './helper-model-fixtures.js';

type Claude = 'ready' | 'signed out' | 'missing';

const NOT_READY = [
  ['missing', /not found|not installed|missing|PATH/i],
  ['signed out', /(signed|logged)[ -]?(out|in)|not (sign|logg)/i],
] as const;

/** `configured` is the config's `models.codex.reviewer`. */
function codexAnswer(args: string[], lines: Record<string, string>, claude: Claude = 'ready', configured?: string) {
  const { env } = toolsEnv();
  if (claude !== 'missing') fakeClaude(env.PATH);
  const repo = taskNaming(lines, configured ? { models: { codex: { reviewer: configured } } } : {});
  return printed(repo, [...args, '--tool', 'codex'], {
    ...env,
    ...(claude === 'signed out' && { FAKE_CLAUDE_SIGNED_OUT: '1' }),
  });
}

describe.skipIf(process.platform === 'win32')('a Claude model for the reviewer of a Codex session', () => {
  it.each(['opus', 'fable', 'claude-sonnet-5-6'])('runs %s through claude when the task names it', (name) => {
    expect(codexAnswer(['model', 'reviewer'], { reviewer: name })).toEqual({
      cli: 'claude',
      model: name,
      from: 'task',
    });
  });

  it('runs through claude when the user names it with --name', () => {
    expect(codexAnswer(['model', 'reviewer', '--name', 'opus'], {})).toEqual({
      cli: 'claude',
      model: 'opus',
      from: 'name',
    });
  });

  it('is in the reviewer field of the brief call', () => {
    const { reviewer } = codexAnswer(['brief', 'reviewer'], { reviewer: 'opus' });
    expect(reviewer).toEqual({ cli: 'claude', model: 'opus', from: 'task' });
  });

  it('is the only helper of a Codex session that claude runs', () => {
    for (const role of ROLES) {
      const found = codexAnswer(['model', role], { [role]: 'opus' });
      if (role === 'reviewer') expect(found).toMatchObject({ cli: 'claude', model: 'opus' });
      else expectProblem(found, 'task');
    }
  });

  it.each(NOT_READY)('has a problem when claude is %s', (claude, why) => {
    const found = codexAnswer(['model', 'reviewer'], { reviewer: 'opus' }, claude);
    expectProblem(found, 'task', why);
    expect(found.problem).toMatch(/claude/i);
  });

  it.each(NOT_READY)('has a problem for a --name model when claude is %s', (claude, why) => {
    expectProblem(codexAnswer(['model', 'reviewer', '--name', 'opus'], {}, claude), 'name', why);
  });

  it.each(['opus', 'claude-sonnet-5-6'])('runs %s through claude when models.codex.reviewer names it', (name) => {
    expect(codexAnswer(['model', 'reviewer'], {}, 'ready', name)).toEqual({
      cli: 'claude',
      model: name,
      from: 'config',
    });
  });

  it.each(NOT_READY)('stays in Codex without the configured model and says why when claude is %s', (claude, why) => {
    const found = codexAnswer(['model', 'reviewer'], {}, claude, 'opus');
    expect(found).toMatchObject({ cli: 'codex', from: 'config', effort: 'high' });
    expect(found.model).toBeUndefined();
    expect(found.problem).toBeUndefined();
    expect(found.reason).toMatch(why);
    expect(found.reason).toMatch(/claude/i);
  });
});
