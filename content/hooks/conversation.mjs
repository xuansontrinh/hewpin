// How full the conversation of the session that runs a command is, where its tool tells.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { gitTopLevel, shellSessions } from './lib.mjs';

export function conversationSession() {
  const { PI_SESSION_ID: pi, HEWPIN_PI_CONVERSATION: report } = process.env;
  // The extension supplies a report only to pi's bash commands, even when pi inherited a parent session id.
  if (pi && report) return pi;
  const ids = shellSessions();
  if (ids.length === 1) return ids[0];
}

/**
 * The tokens the conversation holds and the limit at which its tool compacts it, with the session and how often it was
 * compacted; `unknown` names why the size cannot be read.
 */
export function readConversation(cwd) {
  try {
    const { CLAUDE_CODE_SESSION_ID: claude, PI_SESSION_ID: pi, CODEX_SESSION_ID: codex } = process.env;
    const session = conversationSession();
    if (session && session === pi) return piConversation(pi);
    if (session && session === claude) return claudeConversation(claude, cwd);
    if (!session && shellSessions().length > 1)
      return { unknown: 'the command has the session ids of more than one tool' };
    return { unknown: `Hewpin cannot read the size of a conversation in ${codex ? 'Codex' : 'this tool'}` };
  } catch (error) {
    return { unknown: error.message };
  }
}

/** pi's extension puts what pi reports in the environment of its bash commands (`pi/protections.mjs`). */
function piConversation(session) {
  const reported = process.env.HEWPIN_PI_CONVERSATION;
  if (!reported)
    return {
      unknown:
        "Hewpin's pi extension reports no size in this session; if Hewpin was updated while pi was open, quit pi and start it again (`/new` and `/reload` are not enough)",
    };
  const { tokens, limit, compactions } = JSON.parse(reported);
  if (tokens === null) return { unknown: 'pi does not know the size until the model replies again' };
  if (!Number.isFinite(tokens) || !(limit > 0)) return { unknown: 'pi reports a size or a limit that is no number' };
  return { tokens, limit, session, compactions };
}

const claudeFolder = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');

/**
 * Read from the session file of Claude Code, whose format is not documented: what the request of the last reply of the
 * main thread held.
 */
function claudeConversation(session, cwd) {
  const projects = join(claudeFolder(), 'projects');
  const file = (existsSync(projects) ? readdirSync(projects) : [])
    .map((project) => join(projects, project, `${session}.jsonl`))
    .find((path) => existsSync(path));
  if (!file) return { unknown: 'Claude Code has no session file for this session' };

  let reply;
  let compactions = 0;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue; // the last line may be half written
    }
    if (entry.isSidechain) continue;
    if (entry.type === 'system' && entry.subtype === 'compact_boundary') {
      compactions++;
      reply = undefined;
    } else if (entry.type === 'assistant' && entry.message?.model !== '<synthetic>') reply = entry.message;
  }
  if (!reply) return { unknown: 'the session file holds no reply since the conversation began or was last compacted' };

  const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens } = reply.usage ?? {};
  const tokens = input_tokens + cache_creation_input_tokens + cache_read_input_tokens;
  if (!Number.isInteger(tokens)) return { unknown: 'the session file holds no token counts where Hewpin reads them' };
  return { tokens, limit: claudeLimit(reply.model, cwd), session, compactions };
}

// The first version of each family that runs with a 1M window; older ones have 200K.
// https://code.claude.com/docs/en/model-config.md#extended-context
const FIRST_1M = { opus: 4.7, sonnet: 5, haiku: 5.5 };

/** https://code.claude.com/docs/en/model-config.md#set-the-auto-compact-window */
function claudeLimit(model, cwd) {
  const [, family, major, minor = 0] = /claude-(opus|sonnet|haiku)-(\d+)(?:-(\d{1,2})(?!\d))?/.exec(model) ?? [];
  const small = process.env.CLAUDE_CODE_DISABLE_1M_CONTEXT === '1' || Number(`${major}.${minor}`) < FIRST_1M[family];
  const set = environmentWindow() ?? settingsWindow(model, gitTopLevel(cwd));
  // Without a window of the user's, `auto` compacts a 1M model near 400K.
  return Math.min(set ?? 400_000, small ? 200_000 : 1_000_000);
}

/** `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, at least 100K; undefined when unset or no size. */
function environmentWindow() {
  const [, number, unit] = /^(\d+(?:\.\d+)?)([km]?)$/i.exec(process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW ?? '') ?? [];
  if (number) return Math.max(number * ({ k: 1000, m: 1_000_000 }[unit.toLowerCase()] ?? 1), 100_000);
}

/**
 * The window of the first settings file that sets one, for `model` before all models; undefined when none does or it
 * says `auto`, an error when it is no size. https://code.claude.com/docs/en/settings-reference#modelsettings
 */
function settingsWindow(model, root) {
  const name = model.replace(/-\d{8}$/, '');
  const files = [
    join(root, '.claude/settings.local.json'),
    join(root, '.claude/settings.json'),
    join(claudeFolder(), 'settings.json'),
  ];
  for (const file of files.filter((path) => existsSync(path))) {
    const settings = JSON.parse(readFileSync(file, 'utf8'));
    const window = settings.modelSettings?.[name]?.autoCompactWindow ?? settings.autoCompactWindow;
    if (window === undefined) continue;
    if (window === 'auto') return;
    if (!(window > 0)) throw new Error(`the compaction window in ${file} is no size`);
    return window;
  }
}
