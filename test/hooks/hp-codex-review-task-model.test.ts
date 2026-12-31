import { describe, expect, it } from 'vitest';
import { flagValues, readCalls, validVerdict } from './fake-codex.js';
import { nameModels, printed, taskNaming, toolsEnv } from './helper-model-fixtures.js';

/** Runs of codex-review against one codex stand-in, and the models its `exec` calls were given so far. */
function reviewer() {
  const { env, calls } = toolsEnv();
  const execs = () => readCalls(calls).filter((c) => c.argv[0] === 'exec');
  return {
    review: (repo: string) =>
      printed(repo, ['codex-review'], { ...env, FAKE_EXEC_VERDICT: JSON.stringify(validVerdict) }, 'prompt\n'),
    models: () => execs().map((c) => flagValues(c.argv, '-m')),
  };
}

describe.skipIf(process.platform === 'win32')("codex-review with the task's reviewer model", () => {
  it('starts Codex with it also when crossAgentReview is off', () => {
    const { review, models } = reviewer();
    expect(review(taskNaming({ reviewer: 'sol' }, { crossAgentReview: 'off' }))).toEqual({ verdict: validVerdict });
    expect(models()).toEqual([['gpt-6.2-sol']]);
  });

  it('uses a changed setting at the next run', () => {
    const { review, models } = reviewer();
    const repo = taskNaming({ reviewer: 'sol' });
    review(repo);
    nameModels(repo, { reviewer: 'gpt-6.2-astra' });
    review(repo);
    expect(models()).toEqual([['gpt-6.2-sol'], ['gpt-6.2-astra']]);
  });

  it.each(['fable', 'claude-opus-4-8'])('returns an error and starts no Codex for the Claude model %s', (name) => {
    const { review, models } = reviewer();
    expect(review(taskNaming({ reviewer: name }))).toEqual({ error: expect.stringMatching(/claude|fable/i) });
    expect(models()).toEqual([]);
  });
});
