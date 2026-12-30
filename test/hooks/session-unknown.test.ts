import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { blockReason } from './helpers.js';
import {
  ask,
  buildTaskAs,
  claude,
  edit,
  GOAL,
  ID_QUESTION,
  hp,
  precompact,
  restore,
  SILENT,
  state,
  statePath,
  stop,
  TASK,
} from './session-fixtures.js';

const GATE = 'no passing review';
const REFUSED = 'locked acceptance test';

/** Rewrites the state with only the fields a version that recorded no sessions wrote. */
function asWrittenBefore(repo: string): void {
  const { version, task, stage, baseCommit, worktree, branch, lockedTests, verdict, stopBlocks, history } = state(repo);
  const old = {
    version,
    task,
    stage,
    baseCommit,
    worktree,
    branch,
    lockedTests,
    verdict,
    stopBlocks,
    history: history.map(({ event, detail, at }: Record<string, string>) => ({ event, detail, at })),
  };
  writeFileSync(statePath(repo), JSON.stringify(old));
}

const UNKNOWN: [how: string, task: () => string][] = [
  [
    'started without a session id',
    () => {
      const repo = buildTaskAs({});
      hp(repo, ['context', 'main'], claude('one'));
      hp(repo, ['stage', 'build'], claude('one'));
      return repo;
    },
  ],
  [
    'continued without a session id',
    () => {
      const repo = buildTaskAs(claude('one'));
      hp(repo, ['context', 'main']);
      return repo;
    },
  ],
  [
    'moved on without a session id',
    () => {
      const repo = buildTaskAs(claude('one'));
      hp(repo, ['stage', 'build']);
      return repo;
    },
  ],
  [
    'with a state written before sessions were recorded',
    () => {
      const repo = buildTaskAs({});
      asWrittenBefore(repo);
      hp(repo, ['context', 'main'], claude('one'));
      hp(repo, ['stage', 'build'], claude('one'));
      return repo;
    },
  ],
];

describe.each(UNKNOWN)('a task %s keeps every hook on in every session', (_how, task) => {
  it('holds the end of a turn and refuses a locked test', () => {
    const repo = task();

    expect(blockReason(stop(repo, 'two'))).toContain(GATE);
    expect(blockReason(edit(repo, 'two'))).toContain(REFUSED);
  });

  it('tells compaction about the task and restores it', () => {
    const repo = task();

    expect(precompact(repo, 'two').stdout).toContain(TASK);
    expect(restore(repo, 'two').stdout).toContain(GOAL);
  });

  it('sends a question with a task id back', () => {
    expect(blockReason(ask(task(), 'two', ID_QUESTION))).toContain('task ids');
  });

  it('lets a side job of any session stand the stop gate down', () => {
    const repo = task();
    hp(repo, ['await-user', '--aside', 'tidying the instruction files'], claude('two'));

    expect(stop(repo, 'two')).toEqual(SILENT);
  });
});

it('a task started without a session id holds codex sessions too', () => {
  const repo = buildTaskAs({});

  expect(blockReason(stop(repo, 'two', 'codex'))).toContain(GATE);
  expect(blockReason(edit(repo, 'two', { tool: 'codex' }))).toContain(REFUSED);
});
