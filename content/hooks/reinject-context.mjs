#!/usr/bin/env node
// SessionStart(compact) hook: re-inject the session's starting context after context compaction.
import { spawnSync } from 'node:child_process';
import {
  HEWPIN_COMMAND,
  HEWPIN_PATH,
  MAX_BUFFER,
  SESSION_ENV,
  USER_MESSAGES_RULES,
  allow,
  contextArgs,
  exitIfHooksOff,
  failOpen,
  hooksAct,
  hewpinDir,
  readState,
  readStdinJson,
  worktreeId,
} from './lib.mjs';

// Bytes, which also covers a limit counted in characters.
// https://code.claude.com/docs/en/hooks.md: hook output over 10,000 characters is cut to a short preview.
// https://learn.chatgpt.com/docs/hooks.md: Codex limits it to about 2,500 tokens, about 4 bytes each.
const LIMIT = 10_000;

/** `context` and the `closing` line, the context cut at a line end when both do not fit; `args` print it in full. */
function fitted(context, closing, args) {
  const whole = `${context}\n\n${closing}`;
  if (Buffer.byteLength(whole) < LIMIT) return whole;
  const cut = `The starting context does not fit the hook limit and is cut here: run ${HEWPIN_COMMAND} ${args.join(' ')} for the rest.`;
  let room = LIMIT - Buffer.byteLength(`\n${cut}\n${closing}\n`);
  const kept = [];
  for (const line of context.split('\n')) {
    room -= Buffer.byteLength(line) + 1;
    if (room < 0) break;
    kept.push(line);
  }
  return [...kept, '', cut, closing].join('\n');
}

exitIfHooksOff();

try {
  const tool = process.argv.includes('--tool') ? process.argv[process.argv.indexOf('--tool') + 1] : 'claude';
  const input = await readStdinJson();
  const cwd = input.cwd || process.cwd();
  const dir = hewpinDir(cwd);
  if (!dir) allow();
  const state = readState(dir, worktreeId(cwd));
  if (!state || !hooksAct(state, input)) allow();
  const args = contextArgs(input);
  if (!args) allow();

  // Run through the state tool, which alone picks the slice.
  const inPi = tool === 'pi';
  const command = [HEWPIN_PATH, ...args, '--restore', ...(inPi ? ['--whole'] : [])];
  const env = { ...process.env };
  if (SESSION_ENV[tool] && input.session_id) {
    for (const name of Object.values(SESSION_ENV)) delete env[name];
    env[SESSION_ENV[tool]] = input.session_id;
  }
  if (inPi) {
    delete env.HEWPIN_PI_CONVERSATION;
    if (input.conversation) env.HEWPIN_PI_CONVERSATION = JSON.stringify(input.conversation);
  }
  const r = spawnSync(process.execPath, command, { cwd, env, encoding: 'utf8', maxBuffer: MAX_BUFFER });
  if (r.status !== 0) throw new Error(r.error?.message ?? r.stderr);
  const context = r.stdout.trimEnd();
  const closing = `Write every message to the user by ${USER_MESSAGES_RULES}; read it again before your next one.`;
  // Hewpin's own extension puts the text into pi's conversation, where no limit cuts it.
  const out = inPi ? `${context}\n\n${closing}` : fitted(context, closing, args);

  if (tool === 'codex') {
    process.stdout.write(
      JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: out } }) + '\n',
    );
  } else {
    process.stdout.write(out + '\n');
  }
  allow();
} catch (err) {
  failOpen(err);
}
