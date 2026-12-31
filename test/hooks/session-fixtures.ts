import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, onTestFinished, vi } from 'vitest';
import { isolatedEnv, loadFixture, HEWPIN, makeRepo } from './helpers.js';

const HOOKS = resolve(__dirname, '../../content/hooks');
const FIX = resolve(__dirname, '../fixtures/hooks');

/** No session id and no role inherited from the session that runs the tests. */
const NO_SESSION: NodeJS.ProcessEnv = {
  CLAUDE_CODE_SESSION_ID: undefined,
  CODEX_SESSION_ID: undefined,
  PI_SESSION_ID: undefined,
  HEWPIN_ROLE: undefined,
};

/** Drops them from this process too, which a pi session of the test inherits. */
export function stubNoSession(): void {
  for (const name of Object.keys(NO_SESSION)) vi.stubEnv(name, undefined);
  onTestFinished(() => void vi.unstubAllEnvs());
}

export const claude = (id: string): NodeJS.ProcessEnv => ({ CLAUDE_CODE_SESSION_ID: id });
export const codex = (id: string): NodeJS.ProcessEnv => ({ CODEX_SESSION_ID: id });
export const piShell = (id: string): NodeJS.ProcessEnv => ({ PI_SESSION_ID: id });

export const TASK = 'tasks/t.md';
export const LOCKED = 'test/t.test.ts';
export const GOAL = 'Ship the widget.';
export const SILENT = { code: 0, stdout: '', stderr: '' };

export function node(script: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, input: string | undefined) {
  const r = spawnSync('node', [script, ...args], {
    cwd,
    input,
    encoding: 'utf8',
    env: { ...isolatedEnv(), ...NO_SESSION, ...env },
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** A state tool command run by the shell of the session `env` names; no session id when it names none. */
export function hp(repo: string, args: string[], env: NodeJS.ProcessEnv = {}, input?: string) {
  const r = node(HEWPIN, args, repo, env, input);
  expect(r.code, r.stderr).toBe(0);
  return r;
}

export const hook = (script: string, cwd: string, payload: object, tool = 'claude', env: NodeJS.ProcessEnv = {}) =>
  node(join(HOOKS, script), ['--tool', tool], cwd, env, JSON.stringify(payload));

const recorded = (repo: string, kind: string, session: string, tool: string, more: object) => ({
  ...loadFixture(join(FIX, `${tool}-${kind}.json`), repo),
  session_id: session,
  ...more,
});

export const stop = (repo: string, session: string, tool = 'claude', env?: NodeJS.ProcessEnv, more: object = {}) =>
  hook('stop-gate.mjs', repo, recorded(repo, 'stop', session, tool, more), tool, env);

/** The locked-test guard on `session`'s edit of `file`, which the codex fixture fixes to LOCKED. */
export function edit(
  repo: string,
  session: string,
  options: { file?: string; tool?: string; env?: NodeJS.ProcessEnv; more?: object } = {},
) {
  const { file = join(repo, LOCKED), tool = 'claude', env, more = {} } = options;
  const payload = recorded(repo, 'pretooluse', session, tool, more);
  if (tool === 'claude') payload.tool_input.file_path = file;
  return hook('guard-locked-tests.mjs', repo, payload, tool, env);
}

export const restore = (repo: string, session: string, tool = 'claude', env?: NodeJS.ProcessEnv, more: object = {}) =>
  hook('reinject-context.mjs', repo, recorded(repo, 'compact', session, tool, more), tool, env);

export const precompact = (repo: string, session: string) =>
  hook('precompact-instructions.mjs', repo, {
    session_id: session,
    cwd: repo,
    hook_event_name: 'PreCompact',
    trigger: 'auto',
  });

export const question = (text: string) => ({
  question: text,
  header: 'Report',
  multiSelect: false,
  options: [
    { label: 'Stop with a message', description: 'The check ends the run.' },
    { label: 'Warn and go on', description: 'The run continues.' },
  ],
});

export const PLAIN_QUESTION = question('Which color should the button have?');
/** Names a decision the task file of `buildTaskAs` defines, without a description. */
export const ID_QUESTION = question('Is D1 still right?');

export const ask = (repo: string, session: string, asked: object) =>
  hook('plain-questions.mjs', repo, {
    session_id: session,
    cwd: repo,
    hook_event_name: 'PreToolUse',
    tool_name: 'AskUserQuestion',
    tool_input: { questions: [asked] },
    tool_use_id: 'toolu_1',
  });

/** A task the commands of `env`'s session started and took to build, with LOCKED locked. */
export function buildTaskAs(env: NodeJS.ProcessEnv, repo = makeRepo()): string {
  mkdirSync(join(repo, '.hewpin/tasks'), { recursive: true });
  writeFileSync(
    join(repo, '.hewpin', TASK),
    `# T\n\n## Goal\n\n${GOAL}\n\n## Decisions\n\n- D1 [asked] first choice\n`,
  );
  hp(repo, ['start', TASK], env);
  hp(repo, ['stage', 'test'], env);
  mkdirSync(join(repo, 'test'), { recursive: true });
  writeFileSync(join(repo, LOCKED), 'x');
  hp(repo, ['lock', LOCKED], env);
  hp(repo, ['stage', 'build'], env);
  return repo;
}

export function statePath(repo: string): string {
  const dir = join(repo, '.hewpin/state');
  return join(
    dir,
    readdirSync(dir).find((name) => name.endsWith('.json'))!,
  );
}

export const state = (repo: string) => JSON.parse(readFileSync(statePath(repo), 'utf8'));

/** The state file and the task file as they are on disk, to show that nothing changed them. */
export const snapshot = (repo: string) => ({
  state: readFileSync(statePath(repo), 'utf8'),
  task: readFileSync(join(repo, '.hewpin', TASK), 'utf8'),
});
