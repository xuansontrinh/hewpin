import { describe, expect, it } from 'vitest';
import { buildTaskAs, claude, GOAL, precompact, restore, SILENT, TASK } from './session-fixtures.js';

describe('compaction of a session that does not work on the task', () => {
  it('gets no instructions about the summary, while the working session does', () => {
    const repo = buildTaskAs(claude('one'));

    expect(precompact(repo, 'two')).toEqual(SILENT);
    expect(precompact(repo, 'one').stdout).toContain(`Hewpin task in progress: ${TASK} (stage: build).`);
  });

  it('gets no restored context, while the working session does', () => {
    const repo = buildTaskAs(claude('one'));

    expect(restore(repo, 'two')).toEqual(SILENT);
    const restored = restore(repo, 'one').stdout;
    expect(restored).toContain(TASK);
    expect(restored).toContain(GOAL);
  });
});
