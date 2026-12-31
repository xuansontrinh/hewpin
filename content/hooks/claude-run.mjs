// What `hewpin.mjs claude-run` needs to run one helper through the `claude` program: whether claude can run it, its command
// line with the role's permission rules, and what its output holds.
// https://code.claude.com/docs/en/cli-reference (`claude auth status`, -p, --agent, --output-format, --json-schema,
// --allowedTools, --disallowedTools) and https://code.claude.com/docs/en/permissions (Bash and Edit rules)
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { cliSync } from './lib.mjs';

/** Why `claude` cannot run a helper right now, or null when it is installed and signed in. */
export function claudeNotReady(cwd) {
  const r = cliSync(cwd, 'claude', ['auth', 'status', '--json']);
  if (r.error?.code === 'ENOENT') return 'claude not found on PATH';
  if (r.error) return `claude auth status failed: ${r.error.message}`;
  let loggedIn;
  try {
    loggedIn = JSON.parse(r.stdout).loggedIn;
  } catch {
    return `claude auth status failed (exit ${r.status ?? r.signal})`;
  }
  return loggedIn ? null : 'claude is not signed in';
}

/** Why `claude --agent` would not find the helper `role` from the worktree root `top`, or null. */
export function agentMissing(top, role) {
  const file = `hewpin-${role}.md`;
  const folders = [join(top, '.claude'), process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude')].map((home) =>
    join(home, 'agents'),
  );
  if (folders.some((folder) => existsSync(join(folder, file)))) return null;
  return `no agent file ${file} in ${folders.join(' or ')}`;
}

const READ_TOOLS = ['Read', 'Grep', 'Glob'];
const EDIT_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
const EVERY_ROLE = ['dir', 'status', 'check-locks'];
const GIT_READS = ['diff', 'status', 'log'];
const contextRules = (args) => [`context ${args}`, `context ${args} --part:*`];

// The rules docs/headless-launch.md lists for each role: its tools, state tool commands and git commands.
const ROLE_RULES = {
  scout: { tools: READ_TOOLS, state: [], git: [...GIT_READS, 'show', 'blame'] },
  tester: {
    tools: [...READ_TOOLS, 'Edit', 'Write'],
    state: [...contextRules('tester'), 'show:*', 'lock:*', 'unlock:*', 'mark:*'],
    git: GIT_READS,
  },
  implementer: {
    tools: [...READ_TOOLS, 'Edit', 'Write', 'MultiEdit'],
    state: [...contextRules('implementer'), 'show:*', 'save report:*', 'mark:*', 'add work-item:*', 'edit:*'],
    git: [...GIT_READS, 'ls-files'],
  },
  reviewer: {
    tools: READ_TOOLS,
    state: [
      ...contextRules('reviewer --pass blind'),
      ...contextRules('reviewer --pass change'),
      'show:*',
      'fingerprint',
      'review-diff:*',
    ],
    git: GIT_READS,
  },
};

/**
 * The deny rule for one locked test. Claude Code does not read `[`, `]`, `\` or `)` in a rule as that character, so each
 * becomes `?`, which stands for any one character. `//` starts a path at the filesystem root, and a Windows path is
 * matched as /c/…
 */
function lockRule(top, path) {
  const root = top
    .replaceAll(sep, '/')
    .replace(/^([A-Za-z]):/, (_, drive) => drive.toLowerCase())
    .replace(/^\//, '');
  return `Edit(//${`${root}/${path}`.replace(/[[\]\\)]/g, '?')})`;
}

/**
 * The arguments of the `claude` run of `role`; the prompt goes on stdin. `hewpin` is the state tool as the agent files type
 * it, `checks` the task's check commands and `locked` the locked tests the run must not edit, under `top`.
 */
export function claudeArgs(role, { model, effort, schema, hewpin, checks, top, locked }) {
  const { tools, state, git } = ROLE_RULES[role];
  const probe = `${dirname(hewpin)}/probe.mjs`;
  // An agent may type the state tool's path quoted or unquoted.
  const commands = [
    ...[...EVERY_ROLE, ...state].flatMap((command) => [`node "${hewpin}" ${command}`, `node ${hewpin} ${command}`]),
    `node "${probe}"`,
    `node ${probe}`,
    ...git.map((command) => `git ${command}:*`),
    ...checks.map((command) => `${command}:*`),
  ];
  const denied = [...(tools.includes('Edit') ? [] : EDIT_TOOLS), ...locked.map((path) => lockRule(top, path))];
  return [
    '-p',
    '--agent',
    `hewpin-${role}`,
    '--output-format',
    'json',
    ...(model ? ['--model', model] : []),
    ...(effort ? ['--effort', effort] : []),
    ...(schema ? ['--json-schema', schema] : []),
    '--allowedTools',
    ...tools,
    ...commands.map((command) => `Bash(${command})`),
    ...(denied.length ? ['--disallowedTools', ...denied] : []),
  ];
}

/** The result object a run printed (undefined when it is not JSON) and each call it was refused, as one text. */
export function claudeResult(stdout) {
  let result;
  try {
    result = JSON.parse(stdout);
  } catch {
    // No result: the caller says so.
  }
  const denied = (result?.permission_denials ?? []).map(
    ({ tool_name, tool_input }) => tool_input?.command ?? [tool_name, tool_input?.file_path].filter(Boolean).join(' '),
  );
  return { result, denied };
}

/** The report of the last refused `save report` call, whose heredoc lines are the report; undefined without one. */
export function refusedReport(denied) {
  const call = denied.map((command) => command.trimEnd().split('\n')).findLast((l) => l[0].includes(' save report '));
  return call?.slice(1, -1).join('\n');
}
