import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeRepo, runHp } from './helpers.js';
import { layoutTask, startedTask, withoutProgress } from './task-file-fixtures.js';

const layouts = {
  'new layout': (settings = {}) => layoutTask({ settings }),
  'old layout': (settings = {}) =>
    layoutTask({ settings, plainSettings: true, progress: null, body: '## Goal\n\nShip the widget.\n' }),
};

describe.each(Object.entries(layouts))('hewpin.mjs on a task file in the %s', (name, make) => {
  const newLayout = name === 'new layout';
  const stageKey = newLayout ? '📍 stage: ' : 'stage: ';
  const planKey = newLayout ? '📋 plan: ' : 'plan: ';

  it('stage sets the stage line, keeps its icon and the fence, and prints the usual result', () => {
    const { repo, file } = startedTask(make());
    const r = runHp(repo, ['stage', 'test']);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ stage: 'test', header: true });
    const text = readFileSync(file, 'utf8');
    expect(text).toContain(`\n${stageKey}test\n`);
    expect(text).not.toContain(`${stageKey}plan`);
    expect(withoutProgress(text)).toBe(withoutProgress(make()).replace(`${stageKey}plan`, `${stageKey}test`));
  });

  it('reopen to plan sets the stage and the plan line, keeping their icons', () => {
    const { repo, file } = startedTask(make());
    for (const s of ['test', 'build']) expect(runHp(repo, ['stage', s]).code).toBe(0);
    const r = runHp(repo, ['reopen', 'plan', 'scope grew']);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ stage: 'plan', reopened: true, header: true });
    const text = readFileSync(file, 'utf8');
    expect(text).toContain(`\n${stageKey}plan\n`);
    expect(text).toContain(`\n${planKey}draft\n`);
    expect(text).not.toContain(`${planKey}confirmed`);
  });

  it('reopen to test sets the stage and leaves the plan line alone', () => {
    const { repo, file } = startedTask(make());
    for (const s of ['test', 'build']) expect(runHp(repo, ['stage', s]).code).toBe(0);
    expect(runHp(repo, ['reopen', 'test', 'criterion was wrong']).code).toBe(0);
    const text = readFileSync(file, 'utf8');
    expect(text).toContain(`\n${stageKey}test\n`);
    expect(text).toContain(`\n${planKey}confirmed\n`);
  });

  it('effort reads the profile from the settings', () => {
    const { repo } = startedTask(make({ profile: 'deep' }));
    const r = runHp(repo, ['effort', 'tester']);
    expect(r.code, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('xhigh');
  });

  it('start refuses a task whose worktree line names another worktree', () => {
    const repo = makeRepo();
    writeFileSync(join(repo, '.hewpin/tasks/t.md'), make({ worktree: '/nowhere/else (branch other)' }));
    const r = runHp(repo, ['start', 'tasks/t.md']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(`belongs to the worktree ${resolve(repo, '/nowhere/else')}`);
  });

  it('start accepts a task whose worktree line names this worktree', () => {
    const repo = makeRepo();
    writeFileSync(join(repo, '.hewpin/tasks/t.md'), make({ worktree: `${repo} (branch main)` }));
    expect(runHp(repo, ['start', 'tasks/t.md']).code).toBe(0);
  });

  it('tasks lists an active task with its status, stage, title and goal', () => {
    const repo = makeRepo();
    writeFileSync(join(repo, '.hewpin/tasks/active.md'), make({ stage: 'build' }));
    const r = runHp(repo, ['tasks']);
    expect(r.code, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.inProgress).toHaveLength(1);
    expect(out.inProgress[0]).toMatchObject({
      task: 'tasks/active.md',
      title: 'Title',
      stage: 'build',
      goal: 'Ship the widget.',
    });
  });

  it('tasks lists a proposed task as proposed and skips a done one', () => {
    const repo = makeRepo();
    writeFileSync(join(repo, '.hewpin/tasks/idea.md'), make({ status: 'proposed' }));
    writeFileSync(join(repo, '.hewpin/tasks/old.md'), make({ status: 'done' }));
    const out = JSON.parse(runHp(repo, ['tasks']).stdout);
    expect(out.proposed.map((t: { task: string }) => t.task)).toEqual(['tasks/idea.md']);
    expect(out.inProgress).toEqual([]);
  });
});
