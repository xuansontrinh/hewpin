import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codexEnv, readCalls, TASK } from './fake-codex.js';
import { ROLES, printed, taskNaming } from './helper-model-fixtures.js';

export const PROMPT = 'Do the step. It costs $5 "quoted" with `ticks`\nSecond line.\n';
export const CHECKS = ['make lint', 'make test'];
export const FINAL = 'The helper is done.\n\nTwo files changed.';

export type ClaudeCall = {
  argv: string[];
  cwd: string;
  role: string | null;
  hooks: string | null;
  stdin: string;
};

// The shapes are cut from what the real claude 2.1.358 prints for `auth status`, `-p --output-format json` (also with
// --json-schema) and an --agent it does not find, run with an empty CLAUDE_CONFIG_DIR against a local stand-in API.
const source = (calls: string) => `#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const argv = process.argv.slice(2);
const env = process.env;
const flag = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);

function run() {
  const agent = flag('--agent');
  const homes = [path.join(process.cwd(), '.claude'), env.CLAUDE_CONFIG_DIR ?? path.join(env.HOME, '.claude')];
  if (agent && !homes.some((home) => fs.existsSync(path.join(home, 'agents', agent + '.md')))) {
    process.stderr.write("--agent '" + agent + "' not found. Available agents: claude, Explore, general-purpose, Plan\\n");
    process.exit(1);
  }
  let stdin = '';
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    fs.appendFileSync(
      ${JSON.stringify(calls)},
      JSON.stringify({ argv, cwd: process.cwd(), role: env.HEWPIN_ROLE ?? null, hooks: env.HEWPIN_HOOKS ?? null, stdin }) + '\\n',
    );
    if (env.FAKE_CLAUDE_EDIT) fs.writeFileSync(env.FAKE_CLAUDE_EDIT, 'changed by claude\\n');
    if (env.FAKE_CLAUDE_PID_FILE) {
      const child = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      fs.writeFileSync(env.FAKE_CLAUDE_PID_FILE, process.pid + ' ' + child.pid);
      setInterval(() => {}, 1000);
      return;
    }
    process.stderr.write(env.FAKE_CLAUDE_STDERR ?? '');
    process.exitCode = Number(env.FAKE_CLAUDE_EXIT ?? 0);
    if (env.FAKE_CLAUDE_STDOUT !== undefined) return void process.stdout.write(env.FAKE_CLAUDE_STDOUT);
    const text = env.FAKE_CLAUDE_TEXT ?? ${JSON.stringify(FINAL)};
    if (flag('--output-format') !== 'json') return void process.stdout.write(text + '\\n');
    const verdict = argv.includes('--json-schema') && env.FAKE_CLAUDE_VERDICT;
    process.stdout.write(
      JSON.stringify({
        type: 'result',
        subtype: 'success',
        is_error: false,
        api_error_status: null,
        num_turns: 2,
        stop_reason: verdict ? 'tool_use' : 'end_turn',
        terminal_reason: 'completed',
        session_id: '5f5683a0-0b46-4b6f-9f4f-68a93f96a77e',
        result: verdict || text,
        ...(verdict && { structured_output: JSON.parse(verdict) }),
        permission_denials: JSON.parse(env.FAKE_CLAUDE_DENIED ?? '[]').map((command, i) => ({
          tool_name: 'Bash',
          tool_use_id: 'toolu_' + i,
          tool_input: { command, description: 'x' },
        })),
      }),
    );
  };
  process.stdin.on('data', (d) => (stdin += d));
  process.stdin.on('end', finish);
  setTimeout(finish, 5000).unref();
}

if (argv[0] === 'auth' && argv[1] === 'status') {
  const loggedIn = !env.FAKE_CLAUDE_SIGNED_OUT;
  process.stdout.write(
    JSON.stringify({ loggedIn, authMethod: loggedIn ? 'claude.ai' : 'none', apiProvider: 'firstParty' }, null, 2) + '\\n',
  );
  process.exitCode = loggedIn ? 0 : 1;
} else if (argv.includes('-p') || argv.includes('--print')) run();
else process.exit(1);
`;

/** Puts a claude stand-in into `bin`; `FAKE_CLAUDE_*` variables steer it. Returns the log of its \`-p\` runs. */
export function fakeClaude(bin: string): string {
  const calls = join(bin, 'claude-calls.log');
  writeFileSync(join(bin, 'claude'), source(calls));
  chmodSync(join(bin, 'claude'), 0o755);
  return calls;
}

export function writeAgents(claudeHome: string): void {
  mkdirSync(join(claudeHome, 'agents'), { recursive: true });
  for (const role of ROLES) {
    const name = `hewpin-${role}`;
    writeFileSync(join(claudeHome, 'agents', `${name}.md`), `---\nname: ${name}\ndescription: x\n---\n\nx\n`);
  }
}

/** A started task with the check commands `CHECKS`, `lines` naming helper models, and by default the agent files. */
export function claudeTask({
  lines = {},
  agents = true,
  ...opts
}: Parameters<typeof taskNaming>[1] & { lines?: Record<string, string>; agents?: boolean } = {}): string {
  const repo = taskNaming(lines, opts);
  const file = join(repo, '.hewpin', TASK);
  const checks = CHECKS.map((c) => `\`${c}\``).join(' · ');
  writeFileSync(file, readFileSync(file, 'utf8').replace('\n\n## Goal', `\nchecks: ${checks}\n\n## Goal`));
  if (agents) writeAgents(join(repo, '.claude'));
  return repo;
}

/** The PATH and home of a command that finds no real claude, and a claude stand-in unless `installed` is false. */
export function claudeTools(installed = true) {
  const { PATH } = codexEnv(false);
  const calls = installed ? fakeClaude(PATH) : join(PATH, 'claude-calls.log');
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'hp-claude-home-')));
  const env: Record<string, string> = { PATH, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, '.claude') };
  const run = (repo: string, role: string, extra: Record<string, string> = {}, flags: string[] = []) =>
    printed(repo, ['claude-run', role, ...flags], { ...env, ...extra }, PROMPT);
  return { env, run, calls: () => readCalls(calls) as unknown as ClaudeCall[] };
}

/** Every value of a flag that takes several, such as --allowedTools. */
export function listed(argv: string[], flag: string): string[] {
  const values: string[] = [];
  let inside = false;
  for (const arg of argv) {
    if (arg.startsWith('-')) inside = arg === flag;
    else if (inside) values.push(arg);
  }
  return values;
}
