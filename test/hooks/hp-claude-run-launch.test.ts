import { cpSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allows, launch } from '../headless-rules.js';
import { repoPath } from '../helpers.js';
import { CHECKS, FINAL, PROMPT, claudeTask, claudeTools, listed, writeAgents } from './fake-claude.js';
import { PI_LISTED, ROLES, fakePi } from './helper-model-fixtures.js';
import { HEWPIN, isolatedEnv, makeRepo, runHp } from './helpers.js';
import { EXTRA, refusesWith, taskRepo } from './refusal-helpers.js';
import { TASK, flagValues } from './fake-codex.js';

const EDIT_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
/** The example repo's check commands on the docs page, which a task's own check commands replace. */
const EXAMPLE_CHECKS = /^Bash\((npm run (format|typecheck)|npm test|npx vitest run)/;

/** The rules docs/headless-launch.md gives `role`, with the state tool at `hp`. */
function documented(role: string, hp: string) {
  const section = launch(role)
    .replaceAll(`"'\${HEWPIN%/*}'/probe.mjs"`, `"${dirname(hp)}/probe.mjs"`)
    .replaceAll('${HEWPIN%/*}', dirname(hp))
    .replaceAll(`"'$HEWPIN'"`, `"${hp}"`)
    .replaceAll('$HEWPIN', hp);
  const tools = /--allowedTools ((?:"[A-Za-z]+" ?)+)/.exec(section)![1]!;
  return {
    tools: [...tools.matchAll(/"(\w+)"/g)].map((m) => m[1]!),
    commands: (section.match(/Bash\([^)]*\)/g) ?? []).filter((rule) => !EXAMPLE_CHECKS.test(rule)),
  };
}

function expectDocumented(role: string, hp: string, argv: string[]) {
  const { tools, commands } = documented(role, hp);
  const allowed = listed(argv, '--allowedTools').map((rule) => rule.replace(/ \*\)$/, ':*)'));
  const checks = CHECKS.flatMap((c) => [`Bash(${c})`, `Bash(${c}:*)`]);
  expect(commands.length).toBeGreaterThan(5);
  expect(allowed).toEqual(expect.arrayContaining([...tools, ...commands]));
  expect(allowed.filter((rule) => ![...tools, ...commands, ...checks].includes(rule))).toEqual([]);
  const prefixes = allowed.flatMap((rule) => /^Bash\((.*)\)$/.exec(rule)?.[1] ?? []);
  expect(CHECKS.filter((c) => !allows(prefixes, c))).toEqual([]);
}

/** The one run of claude that `claude-run <role>` starts. */
function started(
  role: string,
  task: Parameters<typeof claudeTask>[0] = {},
  env: Record<string, string> = {},
  flags: string[] = [],
) {
  const repo = claudeTask(task);
  const tools = claudeTools();
  tools.run(repo, role, env, flags);
  const calls = tools.calls();
  expect(calls).toHaveLength(1);
  return { repo, ...calls[0]! };
}

/** A pi session whose pi lists no Claude model. */
function piStarted(role: string, models: Record<string, string>) {
  const repo = claudeTask({ models: { pi: models } });
  const tools = claudeTools();
  fakePi(
    tools.env['PATH']!,
    PI_LISTED.split('\n')
      .filter((row) => !row.includes('claude'))
      .join('\n'),
  );
  tools.run(repo, role, { PI_SESSION_ID: 'pi-session', PI_PROVIDER: 'openai' });
  return tools.calls()[0]!;
}

const modelOf = (argv: string[]) => flagValues(argv, '--model');

describe.skipIf(process.platform === 'win32')('claude-run starts claude', () => {
  it.each(ROLES)('runs the %s agent in the worktree root with the prompt and its role', (role) => {
    const repo = claudeTask();
    const tools = claudeTools();
    mkdirSync(join(repo, 'sub'));
    tools.run(join(repo, 'sub'), role);
    const [call] = tools.calls();
    expect(call).toMatchObject({ cwd: repo, role, hooks: null });
    expect(call!.argv).toContain('-p');
    expect(flagValues(call!.argv, '--agent')).toEqual([`hewpin-${role}`]);
    expect((call!.argv.at(-2) === '--' ? call!.argv.at(-1)! : call!.stdin).trim()).toBe(PROMPT.trim());
  });

  it.each([
    ['scout', 'haiku'],
    ['tester', 'fable'],
    ['implementer', 'claude-opus-4-9'],
    ['reviewer', 'sonnet'],
  ])('runs the %s on the model %s the task names', (role, model) => {
    expect(modelOf(started(role, { lines: { [role]: model } }).argv)).toEqual([model]);
  });

  it.each(ROLES)('runs the %s of a pi session on its configured Claude model', (role) => {
    expect(modelOf(piStarted(role, { [role]: 'haiku' }).argv)).toEqual(['haiku']);
  });

  // The extra review of a Claude Code session, whose model may be a full name.
  it.each([
    ['claude-opus-4-9', ['claude-opus-4-9']],
    ['inherit', []],
  ])('runs on --name %s in place of the model the task names', (model, passed) => {
    const task = { lines: { reviewer: 'sonnet' } };
    const call = started('reviewer', task, { CLAUDE_CODE_SESSION_ID: 'claude-session' }, ['--name', model]);
    expect(modelOf(call.argv)).toEqual(passed);
  });

  it.each([
    ['lean', ['low', 'low', 'low', 'medium']],
    ['balanced', ['medium', 'medium', 'medium', 'high']],
  ])("passes the effort of the task's profile %s", (profile, efforts) => {
    expect(ROLES.map((role) => flagValues(started(role, { profile }).argv, '--effort')[0])).toEqual(efforts);
  });

  it("takes the effort of --profile in place of the task's profile", () => {
    const { argv } = started('implementer', { profile: 'lean' }, {}, ['--profile', 'deep']);
    expect(flagValues(argv, '--effort')).toEqual(['xhigh']);
  });

  it.each([
    ['the configured model', [], 'haiku', 'medium'],
    ['the model of --name and the effort of --profile', ['--name', 'fable', '--profile', 'lean'], 'fable', 'low'],
  ])('runs the scout on %s when no task has started', (_what, flags, model, effort) => {
    const repo = makeRepo();
    writeAgents(join(repo, '.claude'));
    writeFileSync(join(repo, '.hewpin/config.json'), JSON.stringify({ models: { pi: { scout: 'haiku' } } }));
    const tools = claudeTools();
    fakePi(tools.env['PATH']!, 'provider  model\n');
    const result = tools.run(repo, 'scout', { PI_SESSION_ID: 'pi-session', PI_PROVIDER: 'openai' }, flags);
    expect(Object.values(result)).toContain(FINAL);
    const { argv } = tools.calls()[0]!;
    expect(modelOf(argv)).toEqual([model]);
    expect(flagValues(argv, '--effort')).toEqual([effort]);
  });
});

describe.skipIf(process.platform === 'win32')('claude-run permissions', () => {
  it.each(ROLES)("allows the %s the documented commands and the task's check commands, nothing else", (role) => {
    expectDocumented(role, HEWPIN, started(role).argv);
  });

  it('allows the state tool by the path a repo install writes into its agent files', () => {
    const repo = claudeTask();
    const home = join(repo, '.agents/hewpin');
    for (const folder of ['hooks', 'schemas', 'prompts'])
      cpSync(repoPath(`content/${folder}`), join(home, folder), { recursive: true });
    const tools = claudeTools();
    const hp = '.agents/hewpin/hooks/hewpin.mjs';
    const r = spawnSync('node', [hp, 'claude-run', 'tester'], {
      cwd: repo,
      input: PROMPT,
      encoding: 'utf8',
      env: isolatedEnv(tools.env),
    });
    expect(r.status, r.stderr).toBe(0);
    expectDocumented('tester', hp, tools.calls()[0]!.argv);
  });

  it.each(['scout', 'reviewer'])('gives the %s no edit tool', (role) => {
    const { argv } = started(role);
    expect(listed(argv, '--allowedTools').filter((tool) => EDIT_TOOLS.includes(tool))).toEqual([]);
    expect(listed(argv, '--disallowedTools')).toEqual(expect.arrayContaining(EDIT_TOOLS));
  });

  const LOCKED = [
    ['tests/plain.test.ts', 'tests/plain.test.ts'],
    ['tests/with space.test.ts', 'tests/with space.test.ts'],
    ['tests/[id].test.ts', 'tests/?id?.test.ts'],
    ['tests/a\\b.test.ts', 'tests/a?b.test.ts'],
    ['tests/a) b.test.ts', 'tests/a? b.test.ts'],
    ['tests/one\ntwo.test.ts', 'tests/one\ntwo.test.ts'],
  ] as const;

  it.each([
    ['tester', 'test', 'no deny rule', []],
    ['implementer', 'build', 'one deny rule for every locked test', LOCKED.map(([, written]) => written)],
  ] as const)('gives the %s in stage %s %s', (role, stage, _what, written) => {
    // The state tool knows a task by the checkout's folder name, so the task is started again after the rename.
    const made = claudeTask();
    const repo = `${made} [old] (2)`;
    renameSync(made, repo);
    mkdirSync(join(repo, 'tests'));
    for (const [path] of LOCKED) writeFileSync(join(repo, path), 't\n');
    for (const args of [
      ['start', TASK],
      ['stage', 'test'],
      ['lock', ...LOCKED.map(([path]) => path)],
      ['stage', stage],
    ]) {
      const r = runHp(repo, args);
      expect(r.code, r.stderr).toBe(0);
    }
    const tools = claudeTools();
    tools.run(repo, role);
    const root = repo.slice(1).replace(/[[\]\\)]/g, '?');
    const rules = written.map((path) => `Edit(//${root}/${path})`);
    const denied = listed(tools.calls()[0]!.argv, '--disallowedTools');
    expect(denied).toHaveLength(rules.length);
    expect(denied).toEqual(expect.arrayContaining(rules));
  });
});

describe('claude-run refuses what it would not use', () => {
  it.each<[string, string[], RegExp, string]>([
    ['an extra word', ['scout', EXTRA], new RegExp(EXTRA), PROMPT],
    ['an unknown role', ['zzrole'], /scout/, PROMPT],
    ['no prompt on stdin', ['scout'], /stdin/, ''],
    ['an unknown profile', ['scout', '--profile', 'zzprofile'], /zzprofile.*balanced/, PROMPT],
  ])('%s', (_what, args, message, input) => {
    refusesWith(taskRepo(), ['claude-run', ...args], message, input);
  });
});
