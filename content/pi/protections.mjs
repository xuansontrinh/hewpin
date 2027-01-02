// Hewpin's protections in a pi session. The hook scripts make every decision; this only connects them to pi's events:
// https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/extensions.md
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changedFile } from './changed-file.mjs';
import { agentDir, unprotectedHelpers } from './helper-files.mjs';

const CLAIM = 'hewpin:active-copy';
// An install puts the place of its own hooks here.
const HOOKS = new URL('../hooks/', import.meta.url);

/** Runs a hook script on `input`; rejects when it crashes or cannot start. */
function runHook(script, input, role) {
  const path = fileURLToPath(new URL(script, HOOKS));
  const env = role ? { ...process.env, HEWPIN_ROLE: role } : process.env;
  return new Promise((resolve, reject) => {
    // Not process.execPath: in a compiled pi that is pi itself.
    const options = { env, windowsHide: true, maxBuffer: Infinity };
    const child = execFile('node', [path, '--tool', 'pi'], options, (error, stdout, stderr) => {
      if (error && error.code !== 2) reject(error);
      else resolve({ blocked: Boolean(error), stdout: stdout.trim(), stderr: stderr.trim() });
    });
    // A script that ends before it reads its input breaks the pipe; its exit code already tells what happened.
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(input));
  });
}

/** The `compaction` settings in `file`; pi itself reports a file it cannot read and goes on without it. */
function compactionIn(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8')).compaction;
  } catch {
    return undefined;
  }
}

/**
 * The tokens left free in the window of `model` when pi compacts.
 * https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/compaction.md
 */
function reservedTokens({ provider, id }, cwd, trusted) {
  const files = [join(agentDir(cwd), 'settings.json'), ...(trusted ? [join(cwd, '.pi/settings.json')] : [])];
  // pi merges the files before it looks up, so a model's own value of either file beats both values for all models.
  const [user, project] = files.map(compactionIn);
  const own = (compaction) => compaction?.modelOverrides?.[`${provider}/${id}`]?.reserveTokens;
  return own(project) ?? own(user) ?? project?.reserveTokens ?? user?.reserveTokens ?? 16_384;
}

function conversationReport(ctx) {
  const usage = ctx.getContextUsage();
  if (!usage) return;
  const limit = usage.contextWindow - reservedTokens(ctx.model, ctx.cwd, ctx.isProjectTrusted());
  const compactions = ctx.sessionManager.getBranch().filter((entry) => entry.type === 'compaction').length;
  return { tokens: usage.tokens, limit, compactions: compactions || undefined };
}

/** Connects the protections to a pi session; `role` is the helper's role, none in a main session. */
export default function protect(pi, role) {
  let active = false;

  // pi may load a global and a repo copy. They settle it at the start of the session, not while loading: pi can load a
  // copy that never gets a session.
  pi.on('session_start', (_event, { cwd }) => {
    // The numbers of another session's conversation, which a helper or a pi started from bash inherits.
    delete process.env.HEWPIN_PI_CONVERSATION;
    // A pi started from another pi's bash inherits what that one reported.
    if (process.env.HEWPIN_HOOKS === 'off') return void delete process.env.HEWPIN_PI;
    if (active) return;
    const claim = { taken: false };
    pi.events.emit(CLAIM, claim);
    active = !claim.taken;
    if (!active) return;
    pi.events.on(CLAIM, (other) => void (other.taken = true));

    // The skills read the answer in bash, which inherits pi's environment. An extension that starts helpers answers at once:
    // https://github.com/xuansontrinh/pi-extensions/blob/main/taskcrew/README.md (Require Pi extensions)
    process.env.HEWPIN_PI = 'helpers-unconfirmed';
    let supported = false;
    const respond = ({ agentExtensions }) => void (supported ||= agentExtensions === true);
    pi.events.emit('subagents:capabilities', { respond });
    if (!supported) return;
    const unprotected = unprotectedHelpers(cwd);
    process.env.HEWPIN_PI = unprotected.length ? `helpers-unprotected: ${unprotected.join(', ')}` : 'helpers-protected';
  });

  // A reload may no longer find Hewpin, while pi's environment stays.
  pi.on('session_shutdown', () => {
    delete process.env.HEWPIN_PI;
    delete process.env.HEWPIN_PI_CONVERSATION;
  });

  /** Answers `event` with `answer`. A failure becomes a warning: pi would block an edit whose handler throws. */
  function connect(event, protection, answer) {
    pi.on(event, async (data, ctx) => {
      if (!active) return;
      // Read before waiting: ctx throws once the session is replaced.
      const { cwd, hasUI, ui } = ctx;
      const session_id = ctx.sessionManager.getSessionId();
      const warn = (text) => (hasUI ? ui.notify(text, 'warning') : console.error(text));
      const run = async (script, input) => {
        const result = await runHook(script, { cwd, session_id, ...input }, role);
        if (!result.blocked && result.stderr) warn(result.stderr);
        return result;
      };
      try {
        return await answer(data, run, cwd, ctx);
      } catch (error) {
        warn(`hewpin: ${protection} failed and was skipped. ${error.message}`);
      }
    });
  }

  connect('tool_call', 'the locked-test guard', async ({ toolName, input }, run, cwd) => {
    if (toolName !== 'edit' && toolName !== 'write') return;
    const file = changedFile(toolName, input.path, cwd);
    if (!file) return;
    const { blocked, stderr } = await run('guard-locked-tests.mjs', {
      tool_name: toolName,
      tool_input: { file_path: file },
    });
    if (blocked) return { block: true, reason: stderr };
  });

  // The bash commands that have yet to copy pi's environment. pi prepares every call of a reply before it runs any.
  const waiting = new Set();

  // The state tool cannot ask pi how full the conversation is, so bash inherits what pi reports.
  connect('tool_call', 'the report of the conversation size', ({ toolName, toolCallId }, _run, _cwd, ctx) => {
    if (role || toolName !== 'bash') return;
    const report = conversationReport(ctx);
    if (!report) return;
    process.env.HEWPIN_PI_CONVERSATION = JSON.stringify(report);
    waiting.add(toolCallId);
  });

  // Only those commands may see it, not a helper pi starts, one without protections included. pi's bash tool copies the
  // environment before its first update; the end covers a call that never ran.
  for (const event of ['tool_execution_update', 'tool_execution_end'])
    pi.on(event, ({ toolCallId }) => {
      if (waiting.delete(toolCallId) && !waiting.size) delete process.env.HEWPIN_PI_CONVERSATION;
    });

  connect('agent_before_settle', 'the stop gate', async (event, run, _cwd, ctx) => {
    // Another extension already keeps the run going, or it failed, and going on would only repeat the error.
    if (event.continue || event.outcome !== 'completed') return;
    let willResume = false;
    if (!role) {
      pi.events.emit('background:will-resume', {
        sessionId: ctx.sessionManager.getSessionId(),
        respond(answer) {
          if (
            answer &&
            typeof answer === 'object' &&
            !Array.isArray(answer) &&
            Object.getOwnPropertyDescriptor(answer, 'willResume')?.value === true
          )
            willResume = true;
        },
      });
    }
    const { blocked, stderr } = await run('stop-gate.mjs', {
      background_tasks: willResume ? [{ status: 'running' }] : undefined,
    });
    if (!blocked) return;
    const reason = { type: 'custom_message', customType: 'hewpin', content: stderr, display: true };
    return { entries: [...event.entries, reason], continue: true };
  });

  // Added to each request instead of saved with pi.sendMessage, which at the end of a run would start the model again.
  // Going by the summary in the request also restores the context after a reload or in a resumed session.
  let restored = {};
  connect('context', 'context restore', async ({ messages }, run, _cwd, ctx) => {
    const at = messages.findLastIndex((message) => message.role === 'compactionSummary');
    if (at === -1) return;
    const { timestamp } = messages[at];
    if (restored.timestamp !== timestamp) {
      restored = { timestamp };
      const conversation = role ? undefined : conversationReport(ctx);
      restored.content = (await run('reinject-context.mjs', { conversation })).stdout;
    }
    if (!restored.content) return;
    const message = { role: 'custom', customType: 'hewpin', display: false, ...restored };
    return { messages: messages.toSpliced(at + 1, 0, message) };
  });
}
