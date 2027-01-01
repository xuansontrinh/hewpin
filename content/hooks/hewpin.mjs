#!/usr/bin/env node
// Hewpin state tool. Usage: node hewpin.mjs <cmd> [args]
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  mkdirSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { isatty } from 'node:tty';
import { fileURLToPath } from 'node:url';
import {
  CODEX_REVIEW_WAIT,
  FRESH_SESSION_OFFER,
  GOAL_INTAKE_WAIT,
  ICON_PREFIX,
  OVERRIDE_WAIT,
  PROFILES,
  REMOTE_WAIT,
  SWITCH_SESSION_WAIT,
  TASK_FILE_ICONS,
  WORKTREE_INSTALL,
  checkoutStat,
  contentEntries,
  fingerprint,
  flatTrees,
  foldersLeftOut,
  git,
  gitTopLevel,
  hewpinDir,
  hewpinPath,
  lstatOrNull,
  mainHewpinPath,
  mainWorktreeRoot,
  openWait,
  cliCommand,
  cliSync,
  listCodexModels,
  listPiModels,
  isPiModelName,
  pickCodexModel,
  pickPiModel,
  readSaved,
  readState,
  realpathLoose,
  repoRelative,
  savedFile,
  setAsideWaits,
  settingValue,
  sha256File,
  shellSessions,
  statePath,
  worksOn,
  worktreeId,
  writeFileAtomic,
  writeState,
} from './lib.mjs';
import {
  CLOSED,
  ENTRY_NAMES,
  FINISHED_ITEM,
  REPLACEABLE,
  REPLACED,
  SECTION_NAMES,
  SETTING_KEYS,
  LOG_PART_NAMES,
  MINOR_FIXES_LINE,
  WHOLE_BRANCH_LINE,
  WORK_ICON,
  TESTER_ITEM,
  withLockIcons,
  withoutLockIcons,
  addEntry,
  answeredGoBack,
  editEntry,
  fenced,
  fillTask,
  fixesMinors,
  latestMinorWork,
  header,
  markEntry,
  setSetting,
  skeleton,
  ID_SECTIONS,
  entriesOf,
  logGoBack,
  logLines,
  logScope,
  mapSections,
  nextRoundNumber,
  openScopeChange,
  refuseTypedLabel,
  replacedBy,
  requireEntry,
  minorPicks,
  pickedMinors,
  scopeRounds,
  SCOPE_CHANGE,
  sectionsText,
  sliceEntries,
  sliceMarks,
  unquoted,
  writeSection,
  WHOLE_BRANCH,
} from './task-file.mjs';
import {
  COMPLETED_TASKS,
  PAUSED_TASKS,
  findTask,
  finishedPieces,
  folderOf,
  howPassed,
  moveTask,
  readTaskText,
  rewriteTask,
} from './task-folder.mjs';
import {
  CAP_WAITS,
  PLAN_PROPOSAL_WAIT,
  answersText,
  contextParts,
  findingsOf,
  findingsText,
  savedTitle,
  startingContext,
} from './context.mjs';
import { agentMissing, claudeArgs, claudeNotReady, claudeResult, refusedReport } from './claude-run.mjs';
import { instructionsReport } from './instruction-files.mjs';
import { conversationSession, readConversation } from './conversation.mjs';

const STAGES = ['plan', 'test', 'build', 'review', 'done'];
const BRIEF_STAGES = { tester: 'test', implementer: 'build', reviewer: 'review' };
const REVIEW_PASSES = ['blind', 'change'];
const SETTING_VALUES = {
  profile: [...Object.keys(PROFILES), 'pending'],
  tier: ['small', 'standard', 'large', 'pending'],
};
// The only model names a helper start inside Claude Code takes: https://code.claude.com/docs/en/sub-agents (model)
const CLAUDE_SHORT_NAMES = ['opus', 'sonnet', 'haiku', 'fable'];
const SAVED_KINDS = ['report', 'findings', 'note', 'answers'];
/** The words `save` takes, in the order of `SAVED_KINDS`: it adds one answer at a time. */
const SAVE_WORDS = ['report', 'findings', 'note', 'answer'];
const APPROVAL_STAGES = ['build', 'review'];
const NOTE_LIMIT = 1500;
const VERDICT_SCHEMA = fileURLToPath(new URL('../schemas/verdict.json', import.meta.url));
const cwd = process.cwd();

function fail(msg) {
  process.stderr.write(msg + '\n');
  process.exit(1);
}

/**
 * Records this command's session as one that works on the task. A command without an id drops the record for good, so
 * the hooks act in every session.
 */
function joinSession(state) {
  const ids = shellSessions();
  if (!ids.length) delete state.sessions;
  else if (state.sessions) state.sessions = [...new Set([...state.sessions, ...ids])];
}

/** Whether this command leaves the task's wait alone because its session does not work on the task, which it then says. */
function leavesWait(state) {
  if (worksOn(state, shellSessions())) return false;
  process.stdout.write('hewpin: this session does not work on the task, so its wait is left as it is\n');
  return true;
}

/** Also a wait that another one has set aside. */
const codexReviewRuns = (state) => [...setAsideWaits(state), state].some((w) => w.awaitingUser === CODEX_REVIEW_WAIT);

const note = (state, event, detail, extra) => {
  (state.history ??= []).push({ event, detail, ...extra, at: new Date().toISOString() });
};
// For a step that answers no question: an open wait is recorded again after it, so its answer still counts as the
// user's choice (`lockFlags`, `approve-edit`).
const noteBeforeAnswer = (state, event, detail, extra) => {
  note(state, event, detail, extra);
  if (state.awaitingUser) note(state, 'await-user', state.awaitingUser);
};
const out = (v) => process.stdout.write(JSON.stringify(v, null, 2) + '\n');
const warn = (msg) => process.stderr.write(`${msg}\n`);
// The locked files and the history grow with the task and every call puts its output in the conversation, so only
// `status` prints them.
const outState = ({ task, stage, awaitingUser }, more) => out({ task, stage, awaitingUser, ...more });
const outLocks = (state, files) => out({ files, lockedTestCount: state.lockedTests.length });

/** Refuses words a command would otherwise ignore, so a mistyped call does not look like it worked. */
function refuseUnused(command, words) {
  if (words.length) fail(`hewpin: ${command}: unused ${words.join(' ')}`);
}

/** A single word that starts with two dashes is a mistyped flag, never a value, title or reason. */
const refuseFlagWord = (command, word = '') => refuseUnused(command, /^--\S*$/.test(word) ? [word] : []);

function refuseUnknownProfile(name) {
  if (name !== undefined && !Object.hasOwn(PROFILES, name))
    fail(`hewpin: unknown profile '${name}' (allowed: ${Object.keys(PROFILES).join(', ')})`);
}

function flag(args, name) {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  const v = args[i + 1];
  if (v === undefined) fail(`hewpin: ${name} requires a value`);
  args.splice(i, 2);
  return v;
}

/** The path of this script as a caller in `from` types it, which is the form a headless role's allow rules match. */
function typedPath(from = cwd) {
  const [, script] = process.argv;
  const inside = relative(from, script);
  return inside.startsWith('..') || isAbsolute(inside) ? script : inside.replaceAll(sep, '/');
}

/** Config a fresh install starts from: the user's, else the shipped default. */
const seedConfig = () => {
  const user = join(homedir(), '.config', 'hewpin', 'config.json');
  return existsSync(user) ? user : fileURLToPath(new URL('./default-config.json', import.meta.url));
};

const defaultConfig = () =>
  JSON.parse(readFileSync(fileURLToPath(new URL('./default-config.json', import.meta.url)), 'utf8'));

/** Create <worktree>/.hewpin/ (global installs, fresh clones, new worktrees). Only the main checkout holds config.json. */
function scaffold(dir, withConfig) {
  mkdirSync(join(dir, 'tasks'), { recursive: true });
  mkdirSync(join(dir, 'state'), { recursive: true });
  const ignore = join(dir, '.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
  const cfg = join(dir, 'config.json');
  if (withConfig && !existsSync(cfg)) copyFileSync(seedConfig(), cfg);
}

/** Stdin as LF text; empty when there is none. isatty, not process.stdin.isTTY: touching process.stdin makes a piped fd 0 non-blocking, so a slow writer fails readFileSync with EAGAIN. */
const readInput = () => (isatty(0) ? '' : readFileSync(0, 'utf8')).replace(/\r\n/g, '\n');
const inputLines = () =>
  readInput()
    .split('\n')
    .map((l) => l.trimEnd())
    .filter(Boolean);

/** The task file a writer command edits: the `--file <path under .hewpin>` (a stub, another task), else the active task. */
function writerTarget(cmd, args) {
  const named = flag(args, '--file');
  const dir = hewpinPath(cwd);
  const task = named ?? (dir && readState(dir, worktreeId(cwd))?.task);
  if (!task) fail(`hewpin: ${cmd} needs an active task or --file`);
  const file = findTask(dir, task);
  if (!existsSync(file)) fail(`hewpin: ${cmd}: ${task} not found`);
  return file;
}

const isMainCheckout = () => gitTopLevel(cwd) === mainWorktreeRoot(cwd);

function ctx(create = false) {
  const dir = hewpinPath(cwd);
  if (!dir) fail('hewpin: no .hewpin directory found (not inside a git repository)');
  if (!existsSync(dir) && !create)
    fail('hewpin: no active task (no .hewpin directory yet; hewpin.mjs start creates it)');
  if (create) scaffold(dir, isMainCheckout()); // idempotent: seeds a config.json missing from an existing main .hewpin/
  return { dir, id: worktreeId(cwd) };
}

function requireState() {
  const { dir, id } = ctx();
  const state = readState(dir, id);
  if (!state) fail('hewpin: no active task (run hewpin.mjs start <task-file>)');
  return { dir, id, state };
}

/** The active task's header; empty before there is one. */
function taskHeader() {
  const dir = hewpinDir(cwd);
  const state = dir && readState(dir, worktreeId(cwd));
  if (!state?.task || !existsSync(join(dir, state.task))) return '';
  return header(readTaskText(join(dir, state.task)));
}

/** The value of the `key` line in the active task's header; undefined before there is one. */
const taskSetting = (key) => settingValue(taskHeader(), key);

/** The commands of a task header's `checks:` line, each between backticks. */
const checkCommands = (head) => {
  const line = new RegExp(`^${ICON_PREFIX}checks:(.*)`, 'm').exec(head)?.[1] ?? '';
  return [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
};

function repoManifestPath() {
  const main = mainHewpinPath(cwd);
  if (!main) return null;
  const dir = hewpinPath(cwd);
  if (dir && dir !== main) {
    const local = join(dir, WORKTREE_INSTALL);
    if (existsSync(local)) return local;
  }
  return join(main, 'manifest.json');
}

/**
 * Effort for a role: a `--profile` name, else the task header's `profile:` (`pending` means not chosen yet), else the manifest's recorded profile, else balanced.
 * An unknown profile goes to `badProfile`, which fails by default; if it returns, there is no effort.
 */
function effortFor(role, badProfile = fail, flagged) {
  if (!Object.hasOwn(PROFILES.balanced, role))
    fail(`hewpin: usage: effort <${Object.keys(PROFILES.balanced).join('|')}>`);
  // Works before `start` (Plan's scout spawn): no task or repo state just means no header.
  let name = flagged;
  try {
    if (!name) {
      const chosen = taskSetting('profile');
      if (chosen !== 'pending') name = chosen;
    }
  } catch {
    // Unreadable task or state: fall through to the manifest profile.
  }
  for (const m of [repoManifestPath(), join(homedir(), '.config', 'hewpin', 'manifest.json')]) {
    if (name || !m || !existsSync(m)) continue;
    try {
      name = JSON.parse(readFileSync(m, 'utf8')).options?.profile;
    } catch {
      // Unreadable manifest: try the next one.
    }
  }
  name ??= 'balanced';
  if (!Object.hasOwn(PROFILES, name)) {
    badProfile(`hewpin: unknown profile '${name}' (allowed: ${Object.keys(PROFILES).join(', ')})`);
    return undefined;
  }
  return PROFILES[name][role];
}

// Facts about the Codex CLI used below: https://developers.openai.com/codex/cli/reference (`codex exec` flags --sandbox,
// --output-schema, -o, -m, -c; `codex doctor --json`; `codex debug models`) and
// https://developers.openai.com/codex/config-reference (model_reasoning_effort, shell_environment_policy.exclude,
// sandbox_workspace_write.network_access).
const IS_WINDOWS = process.platform === 'win32';

/** Why Codex cannot be the reviewer right now, or null when `codex doctor` shows credentials and the provider fine. */
function codexNotReady() {
  const r = cliSync(cwd, 'codex', ['doctor', '--json']);
  if (r.error?.code === 'ENOENT') return 'codex not found on PATH';
  if (r.error?.code === 'ETIMEDOUT') return 'codex doctor timed out after 30 seconds';
  if (r.error) return `codex doctor failed: ${r.error.message}`;
  if (r.status !== 0) return `codex doctor failed (exit ${r.status ?? r.signal})`;
  let checks;
  try {
    checks = JSON.parse(r.stdout).checks;
  } catch {
    return 'codex doctor output is not valid JSON';
  }
  // codex-cli 0.173.0 keys the checks by id; a list of {id, status} is read too.
  const status = (id) => (Array.isArray(checks) ? checks.find((c) => c?.id === id) : checks?.[id])?.status;
  if (status('auth.credentials') !== 'ok') return 'codex auth credentials are not ok';
  if (status('network.provider_reachability') !== 'ok') return 'codex provider is not reachable';
  return null;
}

const CODEX_EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
/**
 * The Codex model and reasoning effort for the model `name`, or `why` Codex cannot run it: that model when
 * `codex debug models` lists it, else the newest listed model of its family (a family name such as `astra` picks the newest); the profile's effort, else the nearest lower one the
 * model supports. `inherit` keeps Codex's own model and checks nothing. With `asWritten`, for a name the task or the
 * user gave, a full name runs only as listed.
 */
function codexSettings(name, profileEffort, asWritten) {
  const wanted = profileEffort === 'max' ? 'xhigh' : profileEffort;
  if (name === 'inherit') return { effort: wanted };
  const { models: listed, why } = listCodexModels(cwd);
  if (why) return { why, effort: wanted };
  const chosen = pickCodexModel(listed, name, asWritten);
  if (!chosen) return { why: `codex lists no model for ${name}`, effort: wanted };
  const levels = (Array.isArray(chosen.supported_reasoning_levels) ? chosen.supported_reasoning_levels : [])
    .map((l) => CODEX_EFFORTS.indexOf(l?.effort))
    .filter((i) => i !== -1)
    .sort((a, b) => a - b);
  const at = CODEX_EFFORTS.indexOf(wanted);
  const effort =
    !levels.length || levels.includes(at) ? wanted : CODEX_EFFORTS[levels.findLast((i) => i < at) ?? levels[0]];
  return { model: chosen.slug, effort };
}

/** Which CLI writes the review: Codex when `crossAgentReview` is codex and it is ready, else Claude with the reason. */
function pickReviewer(cfg, profileEffort) {
  const why = (cfg.crossAgentReview ?? 'codex') === 'codex' ? codexNotReady() : 'crossAgentReview is not codex';
  if (why) return { cli: 'claude', reason: why };
  const model = cfg.models?.crossAgentReviewer?.codex ?? defaultConfig().models.crossAgentReviewer.codex;
  const settings = codexSettings(model, profileEffort);
  return settings.why ? { cli: 'claude', reason: settings.why } : { cli: 'codex', reason: 'ready', ...settings };
}

const isClaudeName = (name) => CLAUDE_SHORT_NAMES.includes(name) || name.split('/').at(-1).startsWith('claude');

// One per session tool: what runs the helper `role` on the model `named` for it, or on the configured one without it.
const SESSION_MODELS = {
  claude(role, named, cfg, effort) {
    // Without a named model, a helper other than the reviewer takes the one in its agent file.
    if (named === undefined) return role === 'reviewer' ? pickReviewer(cfg, effort()) : { cli: 'claude' };
    if (CLAUDE_SHORT_NAMES.includes(named)) return { cli: 'claude', model: named };
    if (role !== 'reviewer' || named === 'inherit' || isClaudeName(named)) {
      const takes = CLAUDE_SHORT_NAMES.join(', ');
      return { problem: `Claude Code cannot run the ${role} on ${named}: it passes a helper only ${takes}` };
    }
    const why = codexNotReady();
    const found = why ? { why } : codexSettings(named, effort(), true);
    return found.why ? { problem: found.why } : { cli: 'codex', ...found };
  },
  codex(role, named, cfg, effort) {
    const model = named ?? cfg.models?.codex?.[role] ?? defaultConfig().models.codex[role];
    // Only the reviewer of a Codex session runs through claude.
    if (role === 'reviewer' && isClaudeName(model)) {
      const why = claudeNotReady(cwd);
      if (!why) return { cli: 'claude', model };
      if (named !== undefined) return { problem: `Codex has no Claude model ${model}, and ${why}` };
      return { cli: 'codex', ...codexSettings('inherit', effort()), reason: why };
    }
    if (named !== undefined && isClaudeName(named))
      return { problem: `Codex cannot run the ${role} on the Claude model ${named}` };
    const found = codexSettings(model, effort(), named !== undefined);
    if (!found.why) return { cli: 'codex', ...found };
    return named === undefined ? { cli: 'codex', effort: found.effort, reason: found.why } : { problem: found.why };
  },
  pi(role, named, cfg) {
    const model = named ?? cfg.models?.pi?.[role] ?? defaultConfig().models.pi[role];
    // Without a model, the helper runs on the main session's.
    if (model === 'inherit')
      return { cli: 'pi', ...(named === undefined && { reason: `models.pi.${role} is inherit` }) };
    // A full configured name is used without a lookup, except a Claude one: claude runs it when pi does not list it.
    const asWritten = named === undefined && isPiModelName(model);
    if (asWritten && !isClaudeName(model)) return { cli: 'pi', model };
    const { models, why } = listPiModels(cwd);
    if (asWritten && why) return { cli: 'pi', model };
    // https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/environment-variables.md (Shell Tool Session Environment)
    const found = models && pickPiModel(models, model, process.env.PI_PROVIDER);
    if (found) return { cli: 'pi', model: `${found.provider}/${found.id}` };
    let failed = why ?? `pi lists no ${model} model`;
    if (isClaudeName(model)) {
      const notReady = claudeNotReady(cwd);
      if (!notReady) return { cli: 'claude', model };
      failed += `, and ${notReady}`;
    }
    return named === undefined ? { cli: 'pi', reason: failed } : { problem: failed };
  },
};
const TOOLS = Object.keys(SESSION_MODELS);

/**
 * The `hewpin.mjs model` answer: the program (`cli`) and model for the helper `role` in a `tool` session. A model that
 * `name` or the task names runs or gives `problem`; a configured one that cannot run is left out with its `reason`.
 */
function helperModel(role, tool, cfg, { name, configured, profile } = {}) {
  const named = name ?? (configured ? undefined : taskSetting(`${role} model`));
  const answer = SESSION_MODELS[tool](role, named, cfg, () => effortFor(role, warn, profile));
  return { ...answer, from: name !== undefined ? 'name' : named !== undefined ? 'task' : 'config' };
}

const fitsVerdict = (v) => fits(v, JSON.parse(readFileSync(VERDICT_SCHEMA, 'utf8')));

/** Whether `v` fits `schema`, for the part of JSON Schema schemas/verdict.json uses (type, enum, required, additionalProperties, items, $ref). */
function fits(v, schema, root = schema) {
  if (schema.$ref)
    return fits(
      v,
      schema.$ref
        .split('/')
        .slice(1)
        .reduce((s, k) => s[k], root),
      root,
    );
  if (schema.enum && !schema.enum.includes(v)) return false;
  if (schema.type === 'array') return Array.isArray(v) && v.every((x) => fits(x, schema.items, root));
  if (schema.type === 'integer') return Number.isInteger(v);
  if (schema.type !== 'object') return typeof v === schema.type;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const known = schema.properties ?? {};
  return (
    (schema.required ?? []).every((k) => Object.hasOwn(v, k)) &&
    Object.entries(v).every(([k, x]) =>
      Object.hasOwn(known, k) ? fits(x, known[k], root) : schema.additionalProperties !== false,
    )
  );
}

// A TOML array of strings, comments allowed between its items.
const TOML_LIST = String.raw`\[((?:\s|,|#[^\n]*|"(?:[^"\\]|\\.)*"|'[^']*')*)\]`;

/**
 * The shell_environment_policy.exclude patterns the Codex config files in `files` write: `-c` replaces the whole list,
 * so they are carried over. Read in the three TOML forms a user writes: under its table header, as a dotted key, inline.
 */
function configExcludes(files) {
  return files.flatMap((file) => {
    if (!existsSync(file)) return [];
    const text = readFileSync(file, 'utf8');
    const table = text.split(/^\[shell_environment_policy\][ \t]*(?:#.*)?$/m)[1]?.split(/^\[/m)[0] ?? '';
    const sp = String.raw`^[ \t]*shell_environment_policy[ \t]*`;
    return [
      [table, String.raw`^[ \t]*exclude[ \t]*=[ \t]*`],
      [text, String.raw`${sp}\.[ \t]*exclude[ \t]*=[ \t]*`],
      [text, String.raw`${sp}=[ \t]*\{[^}\n]*?\bexclude[ \t]*=[ \t]*`],
    ].flatMap(([from, key]) => {
      const list = new RegExp(key + TOML_LIST, 'm').exec(from)?.[1] ?? '';
      return [...list.matchAll(/#[^\n]*|"((?:[^"\\]|\\.)*)"|'([^']*)'/g)].flatMap((m) => m[1] ?? m[2] ?? []);
    });
  });
}

/** Stop a detached run with the processes it started: one signal to the process group, taskkill /T on Windows. */
function killTree(pid) {
  try {
    if (IS_WINDOWS) spawnSync('taskkill', ['/pid', String(pid), '/T', '/F']);
    else process.kill(-pid, 'SIGKILL');
  } catch {
    // already gone
  }
}

/** Run a command (a shell line when `options.shell` is set), killing its process tree after `timeout` ms. Resolves with the end state, never rejects. `input` is fed on stdin; without it stdin is closed. `keepStdout` adds what it printed. */
function runKilled(command, argv, options, timeout, input, keepStdout) {
  return new Promise((done) => {
    const child = spawn(command, argv, {
      ...options,
      stdio: [input === undefined ? 'ignore' : 'pipe', keepStdout ? 'pipe' : 'ignore', 'pipe'],
      detached: !IS_WINDOWS,
    });
    let stdout = '';
    child.stdout?.setEncoding('utf8').on('data', (d) => (stdout += d));
    let stderr = '';
    let timedOut = false;
    // Only the tail explains a failure; keeping all of it would cap a verbose run.
    child.stderr.on('data', (d) => (stderr = (stderr + d).slice(-500)));
    // A command can end before it read its input; its exit status reports that.
    child.stdin?.on('error', () => {});
    child.stdin?.end(input);
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, timeout);
    child.on('error', (error) => {
      clearTimeout(timer);
      done({ error });
    });
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      done({ status, signal, stdout, stderr, timedOut });
    });
  });
}

/** The state fields a reviewer program must leave alone, as named in the error. */
const WATCHED_STATE = ['stage', 'baseCommit', 'lockedTests', 'verdict'];

/**
 * What a reviewer program (`codex exec`, `claude -p`) must not change while it reviews: the files of the review fingerprint's per-file list (changed from the
 * base by content, files inside submodules and nested repos included), this task's file and the files of its folder,
 * and the watched state fields. The state's wait and stop-gate fields change while the main thread waits, so they are
 * not watched.
 */
function reviewWatch(top, { dir, id, state }, ...verdictFiles) {
  const files = new Map();
  const taskFile = join(dir, state.task);
  const folder = folderOf(taskFile);
  // Files this run and the state tool write themselves, or watched below, in case the repository tracks them.
  const inRepo = (f) => relative(top, f).split(sep).join('/');
  const own = [...verdictFiles, taskFile].map(inRepo);
  const ownFolders = [join(dir, 'state'), folder].map((f) => `${inRepo(f)}/`);
  for (const entry of contentEntries(top, state.baseCommit)) {
    const p = entry.slice(0, entry.indexOf('\0'));
    if (own.includes(p) || ownFolders.some((f) => p.startsWith(f))) continue;
    files.set(p, (files.get(p) ?? '') + entry);
  }
  const inFolder = existsSync(folder) ? readdirSync(folder, { recursive: true }).map((name) => join(folder, name)) : [];
  const now = readState(dir, id);
  return {
    files,
    task: new Map(
      [taskFile, ...inFolder]
        .filter((f) => statSync(f, { throwIfNoEntry: false })?.isFile())
        .map((f) => [`.hewpin/${relative(dir, f).split(sep).join('/')}`, readFileSync(f, 'utf8')]),
    ),
    state: Object.fromEntries(WATCHED_STATE.map((k) => [k, JSON.stringify(now?.[k])])),
  };
}

/** Where `after` differs from `before`, named for the error; empty when the reviewer changed nothing. */
function reviewChanges(before, after) {
  const changed = (key) =>
    [...new Set([...before[key].keys(), ...after[key].keys()])]
      .sort()
      .filter((p) => before[key].get(p) !== after[key].get(p));
  return [
    ...changed('files'),
    ...changed('task').map((p) => `${p} (task file)`),
    ...WATCHED_STATE.filter((k) => before.state[k] !== after.state[k]).map((k) => `state ${k}`),
  ];
}

/** The whole Codex review in the worktree: `codex exec`, then the verdict as one result, never a thrown error. */
async function codexReview(prompt, active) {
  const { dir } = active;
  const verdictFile = join(dir, 'codex-review.json');
  const timeout = Number(process.env.HEWPIN_CODEX_TIMEOUT_MS) || 20 * 60_000;
  const top = gitTopLevel(cwd);
  try {
    const reviewer = helperModel('reviewer', 'claude', configOrDefault('codex-review'));
    if (reviewer.cli !== 'codex') {
      const why = reviewer.problem ?? reviewer.reason ?? `the task names the Claude model ${reviewer.model}`;
      return { error: `codex cannot review: ${why}` };
    }
    rmSync(verdictFile, { force: true });
    // The user's config and the repository's both carry exclusions; Codex takes the nearer list, so keep both.
    const excludes = configExcludes([
      join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'config.toml'),
      join(top, '.codex/config.toml'),
    ]);
    const before = reviewWatch(top, active, verdictFile);
    const [command, argv, shell] = cliCommand('codex', [
      'exec',
      '--sandbox',
      'workspace-write',
      // The sandbox's network block also breaks the pipes Node uses to read a child process's output.
      '-c',
      'sandbox_workspace_write.network_access=true',
      '--output-schema',
      VERDICT_SCHEMA,
      '-o',
      verdictFile,
      ...(reviewer.model ? ['-m', reviewer.model] : []),
      ...(reviewer.effort ? ['-c', `model_reasoning_effort=${reviewer.effort}`] : []),
      // Codex's own hooks see HEWPIN_HOOKS=off; the commands it runs must not, or hook tests under it pass silently.
      '-c',
      `shell_environment_policy.exclude=${JSON.stringify([...new Set([...excludes, 'HEWPIN_HOOKS'])])}`,
      // cmd.exe cannot carry a multi-line prompt, so on Windows it goes on stdin ("-").
      IS_WINDOWS ? '-' : prompt,
    ]);
    const run = await runKilled(
      command,
      argv,
      { ...shell, cwd: top, env: { ...process.env, HEWPIN_HOOKS: 'off' } },
      timeout,
      IS_WINDOWS ? prompt : undefined,
    );
    const changed = reviewChanges(before, reviewWatch(top, active, verdictFile));
    // A failed or timed-out run can have edited files too; the user is told either way.
    const edits = changed.length ? `codex changed files during the review: ${changed.join(', ')}` : '';
    const failed = (message) => ({ error: edits ? `${message}; ${edits}` : message });
    if (run.timedOut) return failed(`codex timed out after ${Math.round(timeout / 60_000)} minutes`);
    if (run.error) return failed(`codex could not run: ${run.error.message}`);
    if (run.status !== 0) return failed(`codex exited ${run.status ?? run.signal}: ${run.stderr.trim()}`);
    if (edits) return { error: edits };
    let verdict;
    try {
      verdict = JSON.parse(readFileSync(verdictFile, 'utf8'));
    } catch (err) {
      return { error: `codex wrote no valid verdict (${err.message})` };
    }
    if (!fitsVerdict(verdict)) return { error: 'codex wrote JSON that is not a verdict' };
    return { verdict };
  } catch (err) {
    return { error: `codex review could not start: ${err.message}` };
  } finally {
    rmSync(verdictFile, { force: true });
  }
}

/** One helper run through `claude -p` in the worktree root, then its result as one object, never a thrown error. */
async function claudeRun(role, prompt, { name, profile }, active) {
  const timeout = Number(process.env.HEWPIN_CLAUDE_TIMEOUT_MS) || 60 * 60_000;
  const top = gitTopLevel(cwd);
  const reviewer = role === 'reviewer';
  try {
    const why = claudeNotReady(cwd) ?? agentMissing(top, role);
    if (why) return { error: why };
    // Without `--name` or a model of the task, pi and Codex take the one their config names; in Claude Code the agent file
    // holds it.
    const session = process.env.PI_SESSION_ID ? 'pi' : process.env.CODEX_SESSION_ID ? 'codex' : undefined;
    const model =
      name ??
      taskSetting(`${role} model`) ??
      (session && (configOrDefault('claude-run').models?.[session]?.[role] ?? defaultConfig().models[session][role]));
    const [command, argv, shell] = cliCommand(
      'claude',
      claudeArgs(role, {
        // pi writes a provider before a model's name, which claude does not take.
        model: model === 'inherit' ? undefined : model?.split('/').at(-1),
        effort: effortFor(role, warn, profile),
        schema: reviewer ? JSON.stringify(JSON.parse(readFileSync(VERDICT_SCHEMA, 'utf8'))) : undefined,
        hewpin: typedPath(top).replaceAll(sep, '/'),
        checks: checkCommands(taskHeader()),
        top,
        locked: role === 'implementer' ? active.state.lockedTests.map((t) => t.path) : [],
      }),
    );
    const before = reviewer ? reviewWatch(top, active) : undefined;
    const run = await runKilled(
      command,
      argv,
      { ...shell, cwd: top, env: { ...process.env, HEWPIN_ROLE: role } },
      timeout,
      prompt,
      true,
    );
    const changed = before ? reviewChanges(before, reviewWatch(top, active)) : [];
    const edits = changed.length ? `claude changed files during the review: ${changed.join(', ')}` : '';
    const { result, denied } = claudeResult(run.stdout);
    const refused = denied.length ? { denied } : {};
    const failed = (message) => ({ error: [message, edits].filter(Boolean).join('; '), ...refused });
    if (run.timedOut) return failed(`claude timed out after ${Math.round(timeout / 60_000)} minutes`);
    if (run.error) return failed(`claude could not run: ${run.error.message}`);
    if (run.status !== 0 || result?.is_error) {
      const said = [result?.is_error && result.result, run.stderr.trim()].filter(Boolean).join('; ');
      return failed(`claude exited ${run.status ?? run.signal}: ${said}`);
    }
    if (typeof result?.result !== 'string') return failed('claude printed no valid result');
    if (edits) return failed();
    if (!reviewer) {
      const report = role === 'implementer' && refusedReport(denied);
      if (report) saveText(active, 'report', report);
      return { text: result.result, ...refused };
    }
    const verdict = result.structured_output;
    if (!fitsVerdict(verdict)) return failed('claude gave no valid verdict');
    if (contextFailure(verdict) === undefined) saveText(active, 'findings', verdict);
    return { verdict, ...refused };
  } catch (err) {
    return { error: `claude could not start: ${err.message}` };
  }
}

function tryRewrite(taskPath, what, change) {
  try {
    rewriteTask(taskPath, change);
    return null;
  } catch (err) {
    if (!err.code) return err.message;
    return err.code === 'ENOENT' ? 'task file missing' : `cannot write ${what} (${err.code})`;
  }
}

/**
 * Set `key: value` in the task file header (the text before the first `## `). The body is never touched,
 * and the file's line endings are kept. Returns null when written, else why not (nothing is written then).
 */
function setHeader(taskPath, key, value) {
  return tryRewrite(taskPath, `"${key}:"`, (t) => {
    if (!new RegExp(`^${ICON_PREFIX}${key}:`, 'm').test(header(t))) throw new Error(`no "${key}:" line`);
    return setSetting(t, key, value);
  });
}

/** A missed header write is a warning, never a failure: state is already saved. Returns whether every write landed. */
function headerResult(misses) {
  const missed = [...new Set(misses.filter(Boolean))];
  if (missed.length) process.stderr.write(`hewpin: task file header not updated (${missed.join('; ')})\n`);
  return missed.length === 0;
}

const PROGRESS_OPEN = '<!-- hewpin progress: written by the state tool, edits are overwritten -->';
const PROGRESS_CLOSE = '<!-- /hewpin progress -->';
// Markers only count at a line start, so a decision that quotes them in running text is never taken for the block.
const PROGRESS_BLOCK = /^<!-- (hewpin|loopwright) progress[^\r\n]*-->[\s\S]*?^<!-- \/\1 progress -->/m;

/** The slices held by the last go-back until its review and slice marks are settled. */
function reopenedSlices(history, marks) {
  const back = history.findLastIndex((e) => e.event === 'reopen');
  const recorded = history[back]?.slice;
  if (!recorded) return undefined;
  const at = history.findLastIndex((e, i) => i > back && e.event === 'verdict' && e.slice === recorded);
  const verdict = history[at];
  if (!verdict?.detail.startsWith('pass')) return recorded;
  // A pull can reopen slices whose marks already say passed. Only marks after this review settle its commit step.
  const marked = new Set(
    history
      .slice(at + 1)
      .filter((e) => e.event === 'slice-passed')
      .map((e) => e.detail),
  );
  return recorded.split(',').every((id) => marks.get(id) === 'passed' && (!verdict.needsSliceMarks || marked.has(id)))
    ? undefined
    : recorded;
}

/**
 * The slice a stage works on, the one pick the state tool alone makes: the slices a go-back recorded; else Test takes
 * the first todo, Build and Review the first tested, none left open → the whole branch.
 */
function currentSlice(text, history, stage) {
  const slices = sliceEntries(text);
  if (!['test', 'build', 'review'].includes(stage) || !slices.length) return undefined;
  const reopened = reopenedSlices(history, sliceMarks(slices));
  if (reopened) return reopened;
  const open =
    slices.find((m) => m[2] === (stage === 'test' ? 'todo' : 'tested')) ?? slices.find((m) => m[2] !== 'passed');
  return open ? open[1] : WHOLE_BRANCH;
}

/** The history of the current task. A forced restart of the same task keeps it; only a start of another task begins an empty one. */
function taskHistory(state) {
  const all = state.history ?? [];
  const starts = all.flatMap((e, i) => (e.event === 'start' ? [{ i, task: e.task ?? e.detail }] : []));
  let first = starts.length - 1;
  while (first > 0 && starts[first].task === starts[first - 1].task) first--;
  return all.slice(first < 0 ? 0 : starts[first].i + 1);
}

/**
 * The go-back still open, else null. A reopen counts until the next Build or Review: Review sends a pulled test back
 * to Test and goes on to pass without a Build, and that reopen must not scope the next slice's Test.
 */
function openReopen(state) {
  const mine = taskHistory(state);
  const lastScoped = mine.findLastIndex((e) => e.event === 'stage' && (e.detail === 'build' || e.detail === 'review'));
  const reopen = mine.findLast((e, i) => e.event === 'reopen' && i > lastScoped);
  return reopen ? { target: reopen.detail, reason: reopen.reason } : null;
}

/** The slice to record on a stage or verdict event; none when the task has no Slices list. */
const sliceFor = (dir, state, stage) =>
  existsSync(join(dir, state.task))
    ? currentSlice(readTaskText(join(dir, state.task)), taskHistory(state), stage)
    : undefined;

const andList = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items.join(''));
const slicesText = (numbers) => `slice${numbers.length > 1 ? 's' : ''} ${andList(numbers)}`;
const sliceName = (label) =>
  /^S\d+(,S\d+)*$/.test(label) ? slicesText(label.split(',').map((id) => id.slice(1))) : label;
const capital = (s) => s[0].toUpperCase() + s.slice(1);

/** The part of the work item list that belongs to `slice`, a slice pick of `currentSlice`, as written in the task file. */
function scopeWork(text, slice) {
  const work = sectionsText(text, ID_SECTIONS.W);
  const blockUnder = (line) => new RegExp(`^${line}(?:\\n {2}.*)*`, 'm').exec(work)?.[0] ?? '';
  if (slice && slice !== WHOLE_BRANCH)
    return slice
      .split(',')
      .map((id) => blockUnder(`- ${id} .*`))
      .join('\n');
  if (fixesMinors(text)) return latestMinorWork(text).join('\n');
  return sliceEntries(text).length ? blockUnder(WHOLE_BRANCH_LINE) : work.replace(blockUnder(MINOR_FIXES_LINE), '');
}

/** The work item lines among `lines`, without the replaced ones. */
const workItemLines = (lines) => lines.filter((l) => /^ *- W\d+ /.test(l) && !replacedBy(l));

/** Trail steps from the history since the task started. The last one stands for the current stage. */
function trailSteps(history, state, finished) {
  const steps = [];
  for (const e of history) {
    const last = steps.at(-1);
    if (e.event === 'reopen') steps.push({ stage: e.detail, back: true, slice: e.slice, event: e });
    else if (e.event === 'verdict' && last?.stage === 'review') last.pass = e.detail.startsWith('pass');
    else if (e.event === 'stage' && e.detail !== 'plan') {
      const same = last?.stage === e.detail && last.pass === undefined && (last.back || last.slice === e.slice);
      if (!same) steps.push({ stage: e.detail, slice: e.slice, event: e });
    }
  }
  const want = finished ? 'done' : state.stage;
  if (want !== 'plan' && steps.at(-1)?.stage !== want) steps.push({ stage: want });
  return steps;
}

const MINOR_FIXES = 'minor fixes';

/** Picks the passing verdicts of the last review of the task: the whole-branch one when it has slices. */
function finalPass(text) {
  const scope = sliceEntries(text).length ? WHOLE_BRANCH : undefined;
  return (e) => e.event === 'verdict' && e.detail.startsWith('pass') && e.slice === scope;
}

/**
 * The events that fix the minor findings of one pick: from the final pass they were asked at to the first go-back after
 * the pass of their review. Undefined when one of these events is a go-back that named slices, so its steps stay on the
 * slice lines. Read from the history and the Review log: a history event for the answer would make the go-back after it
 * count as not chosen by the user.
 */
function pickEvents(history, isFinal, { closing }) {
  const closed = closing ? history.findIndex((e) => isFinal(e) && e.detail === `pass round ${closing.n}`) : -1;
  const from = history.findLastIndex((e, i) => isFinal(e) && (closed === -1 || i < closed));
  if (from === -1) return undefined;
  const back = closed === -1 ? -1 : history.findIndex((e, i) => i > closed && e.event === 'reopen');
  const events = history.slice(from, back === -1 ? history.length : back);
  return events.some((e) => e.event === 'reopen' && e.slice) ? undefined : events;
}

/** The events of `pickEvents` for every pick, undefined when there are none. */
function minorFixesEvents(history, text) {
  const isFinal = finalPass(text);
  const events = minorPicks(text).flatMap((pick) => pickEvents(history, isFinal, pick) ?? []);
  return events.length ? new Set(events) : undefined;
}

const ASK_PERCENT = 80;
const GROWTH_PER_STAGE = 20_000;
// From the stage that begins to the Review of its slice; Plan and Test have all three before them.
const STAGES_LEFT = { build: 2, review: 1, done: 1 };

/**
 * The tokens each stage of the task added, where the size was read at both of its ends, in one session, with no
 * compaction between.
 */
function stageGrowths(history) {
  const growths = [];
  let open;
  for (const e of history) {
    // A go-back cuts its stage short, and a review ends with its verdict even when a review comes next.
    if (e.event === 'reopen') open = undefined;
    else if (e.event === 'verdict' && open) open.reviewed = true;
    else if (e.event === 'stage' && (open?.name !== e.detail || open.reviewed)) {
      const [from, to] = [open?.size, e.size];
      const comparable = from && to && from.session === to.session && from.compactions === to.compactions;
      // A size also goes down without a compaction, such as after going back to an earlier point of the conversation.
      if (comparable && to.tokens >= from.tokens) growths.push(to.tokens - from.tokens);
      open = { name: e.detail, size: e.size };
    }
  }
  return growths;
}

/** What `stage` tells the skills about a fresh session: whether to ask, and what that goes by. */
function freshSession(state, stage, text, { tokens, limit, unknown }) {
  const history = taskHistory(state);
  if (unknown) {
    const late =
      history.findLastIndex(finalPass(text)) >
      history.findLastIndex((e) => e.event === 'reopen' && e.detail === 'plan');
    const ask = stage !== 'done' && settingValue(header(text), 'tier') === 'large' && !late;
    return { ask, long: null, reason: unknown };
  }
  const measured = stageGrowths(history);
  const perStage = measured.length < 3 ? GROWTH_PER_STAGE : measured.reduce((a, b) => a + b) / measured.length;
  const expectedTokensUsed = tokens + Math.round((STAGES_LEFT[stage] ?? 3) * perStage);
  const long = expectedTokensUsed * 100 >= limit * ASK_PERCENT;
  return { ask: stage !== 'done' && long, long, currentTokensUsed: tokens, expectedTokensUsed, compactsAt: limit };
}

function recordWait(state, reason) {
  state.awaitingUser = reason;
  if (reason === FRESH_SESSION_OFFER || reason === SWITCH_SESSION_WAIT) state.offerOrigin = { ids: shellSessions() };
  note(state, 'await-user', reason);
}

function recordHandoff(state, text, conversation, choice) {
  const estimate = freshSession(state, state.stage, text, conversation);
  if (choice === 'check' && estimate.ask) recordWait(state, FRESH_SESSION_OFFER);
  if (choice === 'fresh') recordWait(state, SWITCH_SESSION_WAIT);
  return choice === 'here' || choice === 'fresh' ? { ...estimate, ask: false } : estimate;
}

/** Whether the saved handoff can proceed without an answer in this session. */
function skipFreshSessionOffer(wait, estimate) {
  if (wait.answered) return false;
  if (estimate.long !== null) return !estimate.long;
  const session = conversationSession();
  const origin = wait.offerOrigin?.ids;
  return Boolean(session && origin?.length && !origin.includes(session));
}

/**
 * The fix round `slice` is in, 0 when its latest round did not fail: its failed rounds in the Review log after the last
 * scope-change line. Read from the log alone, so a result recorded without a round line shows none.
 */
function fixRoundOf(text, slice) {
  const log = sectionsText(text, ['Review log']).split('\n');
  const scope = logScope(slice);
  const after = scopeRounds(log.slice(log.findLastIndex((l) => l.startsWith(SCOPE_CHANGE)) + 1), scope);
  const failed = after.filter((r) => r.text.startsWith('fail'));
  return failed.at(-1) === after.at(-1) ? failed.length : 0;
}

/**
 * The stage a new session goes on with: the recorded one, moved on past work that disk shows is finished, so a session
 * that ended between two stages does not repeat one. `picked`: Review still has to send on picked minor findings.
 * `goBack` and `doneGoBack`: Review or Done still has to run the go-back the user chose; `goBackPlan` and `goBackTest`:
 * the one recorded as the answer to an undecided finding.
 */
function nextStage(dir, state, text) {
  const history = taskHistory(state);
  const marks = sliceMarks(sliceEntries(text));
  if (state.stage === 'test') {
    // Going back to Test leaves the marks alone, so they do not show whether its tests are finished.
    if (state.pullTest || openReopen(state)?.target === 'test') return 'test';
    const scope = currentSlice(text, history, 'build')?.split(',');
    return scope?.every((id) => marks.get(id) === 'tested') ? 'build' : 'test';
  }
  if (state.stage === 'build') {
    const report = readSaved(dir, state.task, 'report');
    if (!report) return 'build';
    const mark = savedMark(dir, state);
    const redone = (e) => e.event === 'reopen' || (e.event === 'stage' && e.detail === 'build');
    const current = report.slice === mark.slice && report.round === mark.round;
    return current && !history.some((e) => redone(e) && e.at > report.at) ? 'review' : 'build';
  }
  if (state.stage === 'plan') {
    const head = header(text);
    if (settingValue(head, 'plan') !== 'confirmed') return 'plan';
    // Plan is over; only its stage call has not run yet.
    return settingValue(head, 'tier') === 'small' && settingValue(head, 'kind') !== 'fix' ? 'build' : 'test';
  }
  const log = sectionsText(text, ['Review log']).split('\n');
  const openGoBack = openScopeChange(log) !== -1;
  if (state.stage === 'done') return openGoBack ? 'doneGoBack' : 'done';
  if (state.stage === 'review') {
    const last = history.findLast((e) => ['stage', 'verdict', 'reopen'].includes(e.event));
    if (last?.event !== 'verdict') return 'review';
    // Only after a verdict: a later event means the go-back ran, also where an older version did not mark its line.
    if (openGoBack) return 'goBack';
    const answered = answeredGoBack(log);
    if (answered) return `goBack${answered}`;
    if (last.detail.startsWith('fail')) return 'build';
    if (state.verdict?.fingerprint !== fingerprint(cwd, state.baseCommit)) return 'reviewAgain';
    if (!marks.size || last.slice === WHOLE_BRANCH) {
      const picked = pickedMinors(text);
      return picked && !picked.closing ? 'picked' : 'done';
    }
    if (reopenedSlices(history, marks)) return 'reviewPassed';
    if (!last.slice?.split(',').every((id) => marks.get(id) === 'passed')) return 'review';
    const left = [...marks.values()];
    return left.includes('tested') ? 'build' : left.includes('todo') ? 'test' : 'review';
  }
  return state.stage;
}

/** Whether an entry of `type` just added to `text` is the user's choice of a next step that `nextStage` names. */
const isChoice = (type, text) =>
  ['scope-change', 'minor-answer'].includes(type) ||
  (type === 'finding' && !!answeredGoBack(sectionsText(text, ['Review log']).split('\n')));

/** The last review result or go-back, whichever came later: a go-back ends the fix round that a failed review began. */
const lastOutcome = (state) => taskHistory(state).findLast((e) => e.event === 'verdict' || e.event === 'reopen');

/** Whether Build of `slice` fixes what its last review found; undefined otherwise, so `brief` leaves it out. */
function inFixRound(state, slice) {
  const last = lastOutcome(state);
  return (last?.detail.startsWith('fail') && last.slice === slice) || undefined;
}

/** Whether the tester already fixed every minor finding the user picked. */
function picksFixedInTest(history, text) {
  if (!fixesMinors(text)) return false;
  // One go-back since the final pass: the return to Test for the picks. A second one, or a failed review, has other work.
  const events = pickEvents(history, finalPass(text), pickedMinors(text)) ?? [];
  const [, back, ...later] = events.filter((e) => ['verdict', 'reopen'].includes(e.event));
  // Work beyond the tester's: a work item of the latest pick without its label, open or done (a pick outside locked
  // tests, or a failed check), or any open one.
  const hasWork =
    workItemLines(latestMinorWork(text)).some((l) => !TESTER_ITEM.test(l)) ||
    workItemLines(sectionsText(text, ID_SECTIONS.W).split('\n')).some((l) => !FINISHED_ITEM.test(l));
  return back?.detail === 'test' && !later.length && !hasWork;
}

/**
 * Whether the latest go-back went from Build to Test and left only a locked test to correct: a test file was locked or
 * unlocked since, no review came between, and every work item of the current slice pick is done.
 */
function testsCorrectedMidBuild(history, text) {
  const back = history.findLastIndex((e) => e.event === 'reopen');
  if (history[back]?.detail !== 'test') return false;
  if (history.slice(0, back).findLast((e) => e.event === 'stage')?.detail !== 'build') return false;
  const since = history.slice(back + 1);
  if (since.some((e) => e.event === 'verdict') || !since.some((e) => e.event === 'lock' || e.event === 'unlock'))
    return false;
  const items = workItemLines(scopeWork(text, currentSlice(text, history, 'build')).split('\n'));
  // No work item at all, or only the tester's, leaves nothing to show that the code was written.
  return items.some((l) => !TESTER_ITEM.test(l)) && items.every((l) => FINISHED_ITEM.test(l));
}

/** Whether Build only has checks to run; undefined otherwise, so `brief` leaves it out. */
function nothingToBuild(dir, state) {
  const file = join(dir, state.task);
  if (state.stage !== 'build' || !existsSync(file)) return undefined;
  const text = readTaskText(file);
  if (!checkCommands(header(text)).length) return undefined;
  const history = taskHistory(state);
  return picksFixedInTest(history, text) || testsCorrectedMidBuild(history, text) || undefined;
}

/** Reviewers save before `add round` assigns the round's id, so the mark takes the id the scope gets next. */
function savedMark(dir, state) {
  const file = join(dir, state.task);
  const text = existsSync(file) ? readTaskText(file) : '';
  const slice = sliceFor(dir, state, state.stage);
  const log = sectionsText(text, ['Review log']).split('\n');
  return { slice, round: nextRoundNumber(log, logScope(slice)) };
}

const writeSaved = (dir, task, kind, saved) =>
  writeFileAtomic(savedFile(dir, task, kind), JSON.stringify(saved, null, 2) + '\n');

/** The wait an answer given now belongs to: a goal intake is never answered itself, but the question it set aside is. */
const askedWait = (state) => (state.awaitingUser === GOAL_INTAKE_WAIT ? setAsideWaits(state).at(-1) : state);

/**
 * Marks the open wait as answered, so a new session acts on the answer instead of waiting for it. The mark is no history
 * event: one between `await-user` and `resume` would make a go-back count as not chosen by the user.
 */
function markAnswered(dir, state) {
  const wait = askedWait(state);
  if (!wait?.awaitingUser || CAP_WAITS.includes(wait.awaitingUser)) return;
  wait.answered = true;
  writeState(dir, worktreeId(cwd), state);
}

function saveAnswer({ dir, state }, text) {
  const { answers = [] } = readSaved(dir, state.task, 'answers') ?? {};
  writeSaved(dir, state.task, 'answers', { answers: [...answers, { wait: askedWait(state)?.awaitingUser, text }] });
  markAnswered(dir, state);
}

/** A saved answer is only for a session that ends before the step it answers has run. */
function dropAnswers(dir, state, keep) {
  if (keep) {
    const { answers = [] } = readSaved(dir, state.task, 'answers') ?? {};
    const kept = answers.filter(keep);
    if (kept.length) {
      if (kept.length < answers.length) writeSaved(dir, state.task, 'answers', { answers: kept });
      return;
    }
  }
  rmSync(savedFile(dir, state.task, 'answers'), { force: true });
}

/** The yes to a remote operation ends with its wait, however that ends, so the operation is never carried out twice. */
const dropRemoteYes = (dir, state) => dropAnswers(dir, state, (a) => a.wait !== REMOTE_WAIT);

/** Each reviewer pass of a round saves on its own, so a later pass must not drop the findings of an earlier one. */
function saveText({ dir, state }, kind, value) {
  const mark = savedMark(dir, state);
  if (kind !== 'findings')
    return writeSaved(dir, state.task, kind, { ...mark, at: new Date().toISOString(), text: value });
  const old = readSaved(dir, state.task, kind);
  const results = old && old.slice === mark.slice && old.round === mark.round ? old.results : [];
  writeSaved(dir, state.task, kind, { ...mark, results: [...results, value] });
}

/** Why the reviewer had no starting context, from the one finding that says so when it may only answer with a verdict. */
function contextFailure({ pass, blocking }) {
  const [only, ...more] = blocking;
  const named = /^`?(?:node\s.*|\S*)hewpin\.mjs["']? context reviewer\b/.test(only?.location ?? '');
  return !pass && named && !more.length ? only.proof : undefined;
}

function parseVerdict(text) {
  let verdict;
  try {
    verdict = JSON.parse(text);
  } catch (err) {
    fail(`hewpin: save findings: the input is not JSON (${err.message})`);
  }
  if (!fitsVerdict(verdict))
    fail('hewpin: save findings: the input does not fit the verdict schema (schemas/verdict.json)');
  const failure = contextFailure(verdict);
  if (failure !== undefined)
    fail(`hewpin: save findings: no verdict, the reviewer could not load its starting context: ${failure}`);
  return verdict;
}

/**
 * Marks the saved finding that a `<location>: dismissed` line of the active task's review log names. Passes that
 * report one finding twice are marked together; a location with different findings is left alone, not guessed.
 */
function markDismissed(file, line) {
  const location = /^(.*?): dismissed\b/.exec(line.trim())?.[1];
  const dir = hewpinPath(cwd);
  const state = dir && readState(dir, worktreeId(cwd));
  if (location === undefined || !state || resolve(dir, state.task) !== file) return;
  const saved = readSaved(dir, state.task, 'findings');
  const hits = (saved?.results ?? []).flatMap(findingsOf).filter((f) => f.location === location);
  const count = new Set(hits.map((f) => f.expectation)).size;
  if (count !== 1)
    return warn(
      count
        ? `hewpin: ${count} saved findings are at '${location}'; none is marked as dismissed`
        : `hewpin: no saved finding is at '${location}'; nothing is marked as dismissed`,
    );
  for (const f of hits) f.dismissed = true;
  writeSaved(dir, state.task, 'findings', saved);
}

/** The progress block lines: a Now line, then the step trail. Facts come from what the tool recorded in the history. */
function progressLines(state, text) {
  const { finished: done, failed, running, paused, back } = TASK_FILE_ICONS.progress;
  const { awaitingUser: wait = state.awaitingUser } = openWait(state);
  // A background Codex review waits on a completion notice, not on the user.
  const userWait = wait && wait !== CODEX_REVIEW_WAIT;
  const head = text.split(/^## /m)[0];
  const isPaused = settingValue(head, 'status') === 'paused';
  const halted = userWait || isPaused;
  const history = taskHistory(state);
  const finished = history.at(-1)?.event === 'done';
  const steps = trailSteps(history, state, finished);
  const mark = (s, isLast) => {
    if (s.pass === false) return failed;
    if (!isLast || finished) return done;
    return s.pass ? done : halted ? paused : running;
  };
  const shown = steps.map(
    (s, i) => `${s.back ? `${back} ` : ''}${capital(s.stage)} ${mark(s, i === steps.length - 1)}`,
  );
  const fixes = minorFixesEvents(history, text);
  const trail = [];
  let label;
  let tailLabel;
  steps.forEach((s, i) => {
    label = s.slice ?? label;
    tailLabel = fixes?.has(s.event) && (!label || label === WHOLE_BRANCH) ? MINOR_FIXES : label;
    let line = trail.find((t) => t.label === tailLabel);
    if (!line) trail.push((line = { label: tailLabel, steps: [] }));
    line.steps.push(shown[i]);
  });
  const planMark = steps.length ? done : halted ? paused : running;
  // A task without slices keeps the steps outside the minor fixes on the Plan line.
  const main = trail.some((t) => t.label && t.label !== MINOR_FIXES) ? undefined : trail.find((t) => !t.label);
  const lines = [
    [`Plan ${planMark}`, ...(main?.steps ?? [])].join(' → '),
    ...trail
      .filter((t) => t !== main)
      .map(
        (t) =>
          `${t.label ? `${TASK_FILE_ICONS.headings.Slices} **${sliceName(t.label)}:** ` : ''}${t.steps.join(' → ')}`,
      ),
  ];

  const slices = sliceEntries(text);
  const tail = steps.at(-1);
  // After a passing review the Now line keeps naming that slice until the next Test starts.
  const current = finished ? undefined : currentSlice(text, history, state.stage);
  const passed =
    current !== WHOLE_BRANCH && tail?.stage === 'review' && tail.pass && state.stage === 'review'
      ? tail.slice
      : undefined;
  const live = finished ? undefined : (passed ?? current);
  const ids = live && live !== WHOLE_BRANCH ? live.split(',') : [];
  const at = ids.map((id) => slices.findIndex((m) => m[1] === id));
  const title = at.length === 1 && at[0] !== -1 ? ` (${slices[at[0]][3].replace(/ — [^—]*$/, '')})` : '';
  const fixing = state.stage !== 'done' && tailLabel === MINOR_FIXES;
  const where = fixing
    ? `, ${MINOR_FIXES}`
    : live === WHOLE_BRANCH
      ? `, ${WHOLE_BRANCH}`
      : !at.length || at.includes(-1)
        ? ''
        : `, ${slicesText(at.map((i) => i + 1))} of ${slices.length}${title}`;
  const verdicts = history.filter((e) => e.event === 'verdict');
  const fixRound = fixRoundOf(text, live);
  const cap = Number(settingValue(head, 'fix-round cap')) || 0;
  // During the minor fixes of a large task, what passed before is the whole branch.
  const prev =
    fixing && slices.length
      ? WHOLE_BRANCH
      : verdicts.findLast((e) => e.slice && e.slice !== live && e.detail.startsWith('pass'))?.slice;
  const scope = scopeWork(text, live);
  const items = workItemLines(scope.split('\n'));
  const doneItems = items.filter((l) => FINISHED_ITEM.test(l)).length;
  const facts = [
    state.stage === 'build' && fixRound ? `fix round ${fixRound}${cap ? ` of ${cap}` : ''}` : null,
    state.stage === 'build' && items.length
      ? `${doneItems} of ${items.length} work items done${slices.length && live !== WHOLE_BRANCH ? ' in this slice' : ''}`
      : null,
    userWait ? `waiting for you (${wait})` : wait || null,
    prev ? `${sliceName(prev)} ${howPassed(text, prev)}` : null,
  ].filter(Boolean);
  const now = finished
    ? `**All stages finished** ${done}`
    : `**${isPaused ? 'Paused' : 'Now'}: ${capital(state.stage)}${where}**${facts.map((f) => ` · ${f}`).join('')} ${halted ? paused : running}`;
  return [now, '', ...lines.map((l) => `${l}  `)];
}

/** Settings lines, known headings and tagged lines with a missing or wrong icon get the one from TASK_FILE_ICONS. Text is never reflowed. */
function repairIcons(text) {
  const { settings, headings, tags } = TASK_FILE_ICONS;
  const at = text.search(/^## /m);
  const split = at === -1 ? text.length : at;
  const headed =
    text
      .slice(0, split)
      .replace(new RegExp(`^${ICON_PREFIX}([a-z][a-z -]*):`, 'gm'), (all, key) =>
        Object.hasOwn(settings, key) ? `${settings[key]} ${key}:` : all,
      ) +
    text
      .slice(split)
      .replace(new RegExp(`^## ${ICON_PREFIX}(.+?)(?=[ \\t]*$)`, 'gm'), (all, name) =>
        Object.hasOwn(headings, name) ? `## ${headings[name]} ${name}` : all,
      );
  const tagged = ['D', 'A', 'S'].reduce(
    (acc, letter) =>
      mapSections(acc, ID_SECTIONS[letter], (body) =>
        body.replace(
          new RegExp(`^(- ${letter}\\d+) (?!${REPLACED})${ICON_PREFIX}\\[([a-z-]+)\\]`, 'gm'),
          (all, id, tag) => (Object.hasOwn(tags, tag) ? `${id} ${tags[tag]} [${tag}]` : all),
        ),
      ),
    headed,
  );
  return mapSections(tagged, ID_SECTIONS.W, (body) =>
    body.replace(new RegExp(`^( *- W\\d+) (?!${WORK_ICON}|${REPLACED})`, 'gm'), (_, id) => `${id} ${tags.todo} `),
  );
}

/**
 * Whether a path names a locked file that is protected now: not one a go-back has opened for the tester and it has not
 * locked again, nor one with an approved edit, and none once the task is done.
 */
function protectedTest(state) {
  const history = taskHistory(state);
  if (history.at(-1)?.event === 'done') return () => false;
  const back = openReopen(state) ? history.findLastIndex((e) => e.event === 'reopen') : -1;
  const relocked = new Set(history.slice(back + 1).flatMap((e) => (e.event === 'lock' ? [e.detail] : [])));
  const locks = (state.lockedTests ?? []).filter((l) => !l.approved && (back === -1 || relocked.has(l.path)));
  const paths = new Set(locks.map((l) => l.path));
  const top = gitTopLevel(cwd);
  return (path) => paths.has(repoRelative(top, path));
}

/** The task text with its progress block rewritten (inserted under the title when missing), lock icons on its `test:` lines, and icons repaired in a file with the fenced settings block. */
function withProgress(text, state) {
  const block = [PROGRESS_OPEN, ...progressLines(state, text), PROGRESS_CLOSE].join('\n');
  const afterTitle = /^# [^\n]*\n+/.exec(text)?.[0].length ?? 0;
  const next = PROGRESS_BLOCK.test(text)
    ? text.replace(PROGRESS_BLOCK, () => block)
    : `${text.slice(0, afterTitle)}${block}\n\n${text.slice(afterTitle)}`;
  return withLockIcons(fenced(next) ? repairIcons(next) : next, protectedTest(state));
}

/** The pieces of work whose review has passed, for a task file's next text: what leaves its main file. */
const finishedIn = (state) => (text) => {
  const history = taskHistory(state);
  const last = history.findLast((e) => ['stage', 'verdict', 'reopen'].includes(e.event));
  return finishedPieces(text, {
    reopened: reopenedSlices(history, sliceMarks(sliceEntries(text)))?.split(','),
    inReview: state.stage === 'review' && last?.event !== 'verdict',
  });
};

/** Write the progress block into the task file. A failure is a warning only: state is already saved. */
function refreshTaskFile(taskPath, state, reviewPassed) {
  try {
    rewriteTask(taskPath, (t) => withProgress(t, state), finishedIn(state), reviewPassed);
  } catch (err) {
    // A missing file is already reported by the header write.
    if (err.code !== 'ENOENT')
      process.stderr.write(`hewpin: task file progress list not updated (${err.code ?? err.message})\n`);
  }
}

/** The state of the active task when `file` is its task file, else null. */
function activeState(file) {
  const dir = hewpinPath(cwd);
  const state = dir && readState(dir, worktreeId(cwd));
  return state?.task && resolve(dir, state.task) === file ? state : null;
}

/** A writer command's edit; the active task's progress block is rewritten in the same write, any other file keeps its block. */
function editTask(file, change, passedSlice) {
  const state = activeState(file);
  if (!state) return rewriteTask(file, change);
  const verdict = passedSlice && lastOutcome(state);
  const reviewPassed = verdict?.detail.startsWith('pass');
  const confirmsPass = reviewPassed && verdict.needsSliceMarks && verdict.slice.split(',').includes(passedSlice);
  if (confirmsPass) noteBeforeAnswer(state, 'slice-passed', passedSlice);
  rewriteTask(file, (t) => withProgress(change(t), state), finishedIn(state), reviewPassed);
  if (confirmsPass) writeState(hewpinPath(cwd), worktreeId(cwd), state);
}

/** Where a task is, `plan-0` for one without a state: its stage, and how many stages and review rounds have begun. */
function stagePoint(state) {
  return state ? `${state.stage}-${trailSteps(taskHistory(state), state).length}` : 'plan-0';
}

/** The value of `--once`, which it takes out of `args`: where the task `file` is now, undefined without the flag. */
function onceFlag(args, file) {
  const at = args.indexOf('--once');
  if (at === -1) return undefined;
  args.splice(at, 1);
  return stagePoint(activeState(file));
}

const buildBegan = (state) => taskHistory(state).some((e) => e.event === 'stage' && e.detail === 'build');

/** Refuses, on a return to Plan, to overwrite an entry a Build may have worked from. */
function refuseOverwrite(cmd, file, id) {
  const state = activeState(file);
  const type = REPLACEABLE[/^[A-Z]+/.exec(id)[0]];
  if (type && state?.stage === 'plan' && buildBegan(state) && !state.newEntries?.includes(id))
    fail(
      `hewpin: ${cmd}: Build has begun, so ${id} stays readable as it was; add its new version with add ${type} --replaces ${id}`,
    );
}

/** Remembers an entry added after a Build, whose text can change until the next Build starts. */
function rememberNew(file, id) {
  const state = activeState(file);
  if (!state || state.stage === 'build' || !buildBegan(state)) return;
  state.newEntries = [...(state.newEntries ?? []), id];
  writeState(hewpinPath(cwd), worktreeId(cwd), state);
}

/** The main checkout's config.json, else the seed config. */
const readConfig = () => {
  const main = mainHewpinPath(cwd);
  const file = main && join(main, 'config.json');
  return JSON.parse(readFileSync(file && existsSync(file) ? file : seedConfig(), 'utf8'));
};

/** config.json, or the shipped default with a warning on stderr when it is unreadable: a stage's setup goes on without it. */
function configOrDefault(command) {
  try {
    return readConfig();
  } catch (err) {
    warn(`hewpin: config.json unreadable (${err.message}); ${command} uses the default config`);
    return defaultConfig();
  }
}

const gitOut = (args, env) => git(cwd, args, env);

/** A path as a task file writes it: a JSON string when it would not survive on one line as it is. */
const linePath = (path) => (/[\r\n]|^ | $/.test(path) ? JSON.stringify(path) : path);

/** The worktree a task header names: `worktree: <path> (branch <name>)`, the path as `linePath` writes it. */
function namedWorktree(header) {
  const m = new RegExp(
    `^${ICON_PREFIX}worktree:[ \\t]*(?:("(?:[^"\\\\]|\\\\.)*")|(.+?))(?:[ \\t]+\\(branch[ \\t]+(.*?)\\))?[ \\t]*$`,
    'm',
  ).exec(header);
  return m ? { path: resolve(m[1] ? JSON.parse(m[1]) : m[2]), branch: m[3] ?? null } : null;
}

/** Task file fields: status, stage and pause reason from the header (before the first `## `), title, goal. */
function readTask(root, rel) {
  const text = readFileSync(findTask(root, rel), 'utf8').replace(/\r\n/g, '\n');
  const head = header(text);
  return {
    title: /^# (.*)$/m.exec(head)?.[1].trim() ?? null,
    status: settingValue(head, 'status') ?? null,
    stage: settingValue(head, 'stage') ?? null,
    reason: new RegExp(`^${ICON_PREFIX}paused:[ \\t]*(.*)$`, 'm').exec(head)?.[1].trim() ?? null,
    named: namedWorktree(head),
    goal: unquoted(sectionsText(text, ['Goal']).trim()).trim(),
  };
}

/** `git worktree list`: the main checkout first, then linked worktrees. A missing folder is still listed. */
// A path may hold line breaks and blank lines, so it ends at the line git always writes after it, not at the first break.
const listWorktrees = () =>
  Array.from(
    gitOut(['worktree', 'list', '--porcelain']).matchAll(
      /^worktree ([\s\S]*?)\r?\n(?:bare|HEAD [0-9a-f]+)$((?:\r?\n.+)*)/gm,
    ),
    ([, path, rest]) => ({ path: resolve(path), branch: /^branch refs\/heads\/(.+)$/m.exec(rest)?.[1] ?? null }),
  );

// Global tools can be ready before the repository's tasks and locks have moved.
function migratedWorktrees(lookup) {
  if (!hewpinPath(cwd)) return [];
  const trees = listWorktrees();
  const here = gitTopLevel(cwd);
  const common = resolve(gitOut(['rev-parse', '--path-format=absolute', '--git-common-dir']));
  const present = (path) => lstatSync(path, { throwIfNoEntry: false });
  const elsewhere = lookup ? lstatOrNull : present;
  if (
    present(join(common, 'hewpin-migration')) ||
    present(join(here, '.loopwright')) ||
    trees.some(({ path }) => path !== here && elsewhere(join(path, '.loopwright')))
  )
    fail(
      'hewpin: loopwright data or an unfinished migration. Close sessions, stop helpers and reviews, then run `hewpin migrate` in this repository before restarting.',
    );
  return trees;
}

/** A move copies; the source is kept, marked so no listing offers it again. */
function markMoved(file, to) {
  const status = new RegExp(`^(${ICON_PREFIX})status:.*$`, 'm');
  writeFileAtomic(
    file,
    readFileSync(file, 'utf8').replace(status, (_, icon) => `${icon}status: moved\nmoved to: ${linePath(to)}`),
  );
  completeClosed(file);
}

const p2 = (n) => String(n).padStart(2, '0');

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};

/**
 * File name (no extension) for a new task file or stub: local date and time, then the title with spaces and path
 * characters dashed. A title's own `.md` ending is left out, or the task folder's name would look like a file's.
 */
const stubBase = (title) => {
  const d = new Date();
  return `${today()}-${p2(d.getHours())}-${p2(d.getMinutes())}-${title
    .replace(/(?:\.md)+$/i, '')
    .replace(/\s+/g, '-')
    .replace(/[\\/:*?"<>|]/g, '-')}`;
};

/**
 * Write `tasks/<base>.md`, adding `-2`, `-3`... when a task file of that name is there or paused or completed; returns
 * the path relative to `dir`.
 */
function writeUnique(dir, base, text) {
  for (let n = 1; ; n++) {
    const name = `${base}${n === 1 ? '' : `-${n}`}.md`;
    if ([PAUSED_TASKS, COMPLETED_TASKS].some((folder) => existsSync(join(dir, folder, name)))) continue;
    const rel = `tasks/${name}`;
    try {
      writeFileSync(join(dir, rel), text, { flag: 'wx' });
      return rel;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
}

/** A proposed stub in park's format, settings in a yaml fence with their icons; `goal` is empty for a stub parked mid-task. */
function stubText(title, kind, goal = '', links = {}) {
  const { settings, headings } = TASK_FILE_ICONS;
  const lines = Object.entries({ kind, status: 'proposed', stage: 'plan', plan: 'draft', ...links }).map(
    ([key, value]) => `${settings[key]} ${key}: ${value}`,
  );
  const stub = `# ${title}\n\n\`\`\`yaml\n${lines.join('\n')}\n\`\`\`\n\n## ${headings.Goal} Goal\n\n## ${headings.Evidence} Evidence\n`;
  return goal.trim() ? writeSection(stub, 'Goal', goal) : stub;
}

/** The branch name a title suggests: lower-case words joined by dashes. */
const titleSlug = (title) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '') || 'task';

const refExists = (ref) => {
  try {
    gitOut(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
};

/** Run gh with a time limit; null when it is missing, fails or times out, so GitHub never blocks a commit. */
function ghJson(path) {
  const r = spawnSync('gh', ['api', path], { cwd, encoding: 'utf8', timeout: 10_000 });
  if (r.status !== 0) return null;
  try {
    return JSON.parse(r.stdout);
  } catch {
    return null;
  }
}

// https://docs.github.com/en/rest/repos/rules#get-rules-for-a-branch: rule types that stop direct changes to a branch.
const PUSH_RESTRICTING_RULES = [
  'pull_request',
  'update',
  'required_status_checks',
  'required_deployments',
  'merge_queue',
];

/** Why committing on the current branch is refused, or null when it is a working branch. */
function blockedBranchReason(branch) {
  if (branch === 'HEAD') return 'a detached HEAD is not a working branch';
  if (branch === 'main' || branch === 'master') return `Hewpin does not commit on ${branch} by default`;
  let remoteDefault = null;
  try {
    remoteDefault = gitOut(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']).replace(/^origin\//, '');
  } catch {
    // No remote or no origin/HEAD: only the built-in names and the config list apply.
  }
  if (branch === remoteDefault) return `${branch} is the default branch`;
  if ((readConfig().protectedBranches ?? []).includes(branch))
    return `${branch} is in protectedBranches in config.json`;
  let url = '';
  try {
    url = gitOut(['remote', 'get-url', 'origin']);
  } catch {
    return null;
  }
  const repo = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(url)?.[1];
  if (!repo) return null;
  const ref = encodeURIComponent(branch);
  // `protected` is also true for a ruleset of any rule type; `protection.enabled` is false when only rulesets protect it.
  const info = ghJson(`repos/${repo}/branches/${ref}`);
  if (
    (info?.protected === true && info.protection?.enabled !== false) ||
    ghJson(`repos/${repo}/rules/branches/${ref}`)?.some((rule) => PUSH_RESTRICTING_RULES.includes(rule.type))
  )
    return `${branch} is protected on GitHub`;
  return null;
}

/** Fails with the reason when the current branch is blocked for commits; call before anything touches git's index. */
function requireWorkingBranch() {
  const branch = gitOut(['rev-parse', '--abbrev-ref', 'HEAD']);
  const reason = blockedBranchReason(branch);
  if (!reason) return;
  const dir = hewpinDir(cwd);
  const state = dir && readState(dir, worktreeId(cwd));
  const title = state?.task ? readTask(dir, state.task).title : null;
  fail(
    `hewpin: commit refused: ${reason}. Create a working branch with hewpin.mjs branch (suggested name: ${titleSlug(title ?? '')}), or skip the commit.`,
  );
}

/**
 * Re-locks and restarts that the history flags for the user's attention, and the ones an `accept-locks` or an
 * approved edit took out.
 * Re-locking an existing lock after a build could launder an implementer's edit, and so could unlocking it; first-time locks in later slices are legitimate.
 * A reopen covers re-locks until the next Build starts, but only when the history reads
 * await-user, resume, reopen with nothing between (the pair the skills run around the user's answer
 * to going back); any other reopen is ignored. A faked triple is not detected.
 * An acceptance covers only what was flagged when it ran: a later re-lock or forced restart flags again.
 */
function lockFlags(history = []) {
  const lockedAfterBuild = [];
  const relockedAfterReopen = [];
  const accepted = [];
  const seen = new Map();
  const latest = new Map();
  let reopenReason = null;
  let prev = null;
  let prev2 = null;
  let built = false;
  let forcedRestartAfterBuild = false;
  const unaccept = (match) => {
    const i = accepted.findIndex(match);
    if (i !== -1) accepted.splice(i, 1);
  };
  for (const e of history) {
    const sanctioned = prev2 === 'await-user' && prev === 'resume';
    prev2 = prev;
    prev = e.event;
    if (e.event === 'stage' && e.detail === 'build') {
      for (const p of seen.keys()) seen.set(p, true);
      reopenReason = null;
      built = true;
    }
    if (e.event === 'reopen' && sanctioned) reopenReason = e.reason ?? '';
    if (built && e.event === 'start' && e.detail === '--force') {
      forcedRestartAfterBuild = true;
      unaccept((a) => a.restart);
    }
    if (e.event === 'accept-locks') {
      if (e.detail === '--restart') {
        forcedRestartAfterBuild = false;
        accepted.push({ restart: true, reason: e.reason });
      } else {
        const i = lockedAfterBuild.indexOf(e.detail);
        if (i !== -1) lockedAfterBuild.splice(i, 1);
        accepted.push({ path: e.detail, reason: e.reason });
      }
    }
    if (e.event !== 'lock' && e.event !== 'unlock') continue;
    latest.set(e.detail, e.event);
    if (e.approved) {
      unaccept((a) => a.path === e.detail);
      accepted.push({ path: e.detail, reason: e.approved });
      // Marked as locked before a Build, so a later re-lock of the file without an approval is flagged.
      seen.set(e.detail, true);
      continue;
    }
    if (seen.get(e.detail) === true) {
      if (reopenReason !== null) {
        if (!relockedAfterReopen.some((r) => r.path === e.detail))
          relockedAfterReopen.push({ path: e.detail, reason: reopenReason });
      } else {
        unaccept((a) => a.path === e.detail);
        if (!lockedAfterBuild.includes(e.detail)) lockedAfterBuild.push(e.detail);
      }
    }
    if (e.event === 'unlock') seen.delete(e.detail);
    else seen.set(e.detail, false);
  }
  const flagged = [...lockedAfterBuild, ...relockedAfterReopen.map((r) => r.path)];
  const lastLockEvent = flagged.length ? Object.fromEntries(flagged.map((p) => [p, latest.get(p)])) : undefined;
  return { lockedAfterBuild, relockedAfterReopen, forcedRestartAfterBuild, accepted, lastLockEvent };
}

/** Ends the open wait and every one set aside, so a stale question never comes back. */
function clearWaits(state) {
  delete state.awaitingUser;
  delete state.question;
  delete state.answered;
  delete state.offerOrigin;
  delete state.setAside;
}

/** Moves a closed task file to tasks/completed/; a file of its name there is never overwritten. */
function complete(dir, file) {
  const to = join(dir, COMPLETED_TASKS, basename(file));
  if (existsSync(to)) warn(`hewpin: ${to} exists, so ${file} stays where it is`);
  else moveTask(file, to);
}

/** A task file just closed moves at once, except the task in progress of its worktree, which moves at done. */
function completeClosed(file) {
  const tasks = basename(dirname(file)) === 'paused' ? dirname(dirname(file)) : dirname(file);
  const root = dirname(tasks);
  if (basename(tasks) !== 'tasks' || basename(root) !== '.hewpin') return;
  const state = readState(root, worktreeId(dirname(root)));
  if (!state || resolve(root, state.task) !== file) complete(root, file);
}

/** Completes the closed files that still lie directly in tasks/. */
function sweepClosed(dir) {
  for (const name of readdirSync(join(dir, 'tasks')).filter((n) => n.endsWith('.md'))) {
    let status;
    try {
      status = readTask(dir, `tasks/${name}`).status;
    } catch {
      continue; // one unreadable file does not block the command
    }
    if (CLOSED.includes(status)) complete(dir, join(dir, 'tasks', name));
  }
}

/** Deletes the saved `kinds` of a task, and its folder under saved/ once that is empty. */
function dropSaved(dir, task, kinds) {
  for (const kind of kinds) rmSync(savedFile(dir, task, kind), { force: true });
  const folder = dirname(savedFile(dir, task, 'state'));
  if (existsSync(folder) && !readdirSync(folder).length) rmdirSync(folder);
}

/**
 * The uncommitted changes of the checkout at `top`, as `git status` shows them: `{ path, line, submodule }`. A
 * submodule's changed and untracked files are listed by their own path; ignored files and untracked nested git repos
 * are none.
 */
function uncommitted(top, prefix = '') {
  const status = ['status', '--porcelain=v2', '-z', '-uall', '--no-renames', '--ignore-submodules=none'];
  return (
    git(top, status)
      .split('\0')
      // A line that starts with # is a header of git's, such as the number of stashes with `status.showStash`.
      .filter((line) => line && !line.startsWith('#'))
      .flatMap((line) => {
        // The path ends the line and may hold spaces; this many fields stand before it, by the kind of the line.
        const fields = line.split(' ');
        const [kind, xy, sub] = fields;
        const path = fields.slice({ '?': 1, 1: 8, u: 10 }[kind]).join(' ');
        // git lists an untracked folder as such, with a slash, only when it is a repository of its own.
        if (kind === '?') return path.endsWith('/') ? [] : [{ path: prefix + path, line }];
        if (sub[0] !== 'S') return [{ path: prefix + path, line }];
        const dirty = sub[2] !== '.' || sub[3] !== '.';
        const inside = dirty ? uncommitted(join(top, path), `${prefix}${path}/`) : [];
        // The submodule itself changed too, unless only files inside it did.
        const itself = xy !== '.M' || sub[1] === 'C';
        return [...(itself ? [{ path: prefix + path, line }] : []), ...inside].map((c) => ({ ...c, submodule: true }));
      })
  );
}

/** The `paths` that are one of `others`, inside one, or a folder that one is in: both cannot be on disk. */
const overlapping = (paths, others) =>
  paths.filter((path) => {
    const own = `${path.replace(/\/$/, '')}/`;
    return others.some((other) => own.startsWith(`${other}/`) || `${other}/`.startsWith(own));
  });

const stashIds = () => gitOut(['stash', 'list', '--format=%H']).split('\n').filter(Boolean);

/** Stashes the changed and untracked files; the id of the new stash, undefined when git saved none. */
function pushStash(message) {
  const [before] = stashIds();
  gitOut(['stash', 'push', '-q', '--include-untracked', '-m', message]);
  const [newest] = stashIds();
  return newest === before ? undefined : newest;
}

/** Lock paths are lower-cased on win32 (repoRelative), git prints the tracked case. */
const foldCase = (path) => (process.platform === 'win32' ? path.toLowerCase() : path);

/** git may write other line endings than a lock was taken from (core.autocrlf), which would read as a changed test. */
function restoreLineEndings(top, written, lockedTests) {
  const locks = new Map(lockedTests.map((l) => [foldCase(l.path), l.sha256]));
  const statOf = checkoutStat(top);
  for (const path of written) {
    const sha256 = locks.get(foldCase(path));
    const abs = resolve(top, path);
    if (!sha256 || !statOf(path)?.isFile() || sha256File(abs) === sha256) continue;
    // latin1 keeps every byte as it is.
    const lf = readFileSync(abs, 'latin1').replaceAll('\r\n', '\n');
    const locked = [lf, lf.replaceAll('\n', '\r\n')].find(
      (text) => createHash('sha256').update(text, 'latin1').digest('hex') === sha256,
    );
    if (locked !== undefined) writeFileSync(abs, locked, 'latin1');
  }
}

/**
 * Puts the stash of a pause back and drops it: all of it, or nothing and the stash stays. The result is worked out in
 * git's storage and in a copy of the index first, because `git stash apply` can stop halfway.
 */
function restoreStash(top, id, lockedTests) {
  const at = stashIds().indexOf(id);
  if (at === -1) {
    warn(`hewpin: the stash of the pause (${id}) is no longer in git stash list, so nothing is put back`);
    return undefined;
  }
  const keep = (why, first = '', list = []) => {
    const message = `hewpin: ${why}, so it is kept; ${first}apply it by hand with: git stash apply --index ${id}`;
    warn([message, ...list].join('\n'));
    return { kept: id };
  };
  const misfit = 'git cannot apply the stash of the pause cleanly';
  const files = (...args) => git(top, args).split('\0').filter(Boolean);
  const indexFile = git(top, ['rev-parse', '--path-format=absolute', '--git-path', 'index']);
  // Next to the index, so that the finished index can be moved over it.
  const work = mkdtempSync(`${indexFile}-hewpin-`);
  const onIndex = (name, args, env) => git(top, args, { ...env, GIT_INDEX_FILE: join(work, name) });
  try {
    let current, merged;
    try {
      git(top, ['update-index', '-q', '--refresh']);
      current = git(top, ['write-tree']);
      // Nothing ever points to this commit; the name is for a repository where git knows none, which commit-tree needs.
      const author = { GIT_AUTHOR_NAME: 'hewpin', GIT_AUTHOR_EMAIL: 'hewpin@localhost' };
      const committer = { GIT_COMMITTER_NAME: 'hewpin', GIT_COMMITTER_EMAIL: 'hewpin@localhost' };
      const ours = git(top, ['commit-tree', current, '-p', `${id}^1`, '-m', 'index'], { ...author, ...committer });
      merged = git(top, ['merge-tree', '--write-tree', ours, id]);
      // The staged part, the way `git stash apply --index` stages it.
      const patch = join(work, 'patch');
      git(top, ['diff-tree', '-p', '--binary', `--output=${patch}`, `${id}^1`, `${id}^2`]);
      cpSync(indexFile, join(work, 'staged'), { preserveTimestamps: true });
      onIndex('staged', ['apply', '--cached', '--allow-empty', '--whitespace=nowarn', patch]);
    } catch (e) {
      // An older git does not know `merge-tree --write-tree` and prints its usage instead.
      return keep(e.status === 129 ? 'putting the stash of the pause back needs git 2.38 or later' : misfit);
    }
    // git holds a stash's untracked files in a third parent.
    const others = refExists(`${id}^3`) ? files('ls-tree', '-r', '-z', '--name-only', `${id}^3`) : [];
    const writes = [...files('diff-tree', '-r', '-z', '--name-only', '--no-renames', current, merged), ...others];
    // Ignored files included: git overwrites those without a word.
    const inTheWay = overlapping(files('ls-files', '-z', '--others'), writes);
    if (inTheWay.length)
      return keep(
        'the stash of the pause would overwrite files that git does not track',
        'move them away, then ',
        inTheWay,
      );
    // git takes a deletion that is not staged for a clean file and would write it back.
    const unstaged = files('diff-files', '--name-only', '-z');
    const taken = overlapping(others, files('ls-tree', '-r', '-z', '--name-only', merged));
    if (taken.length || overlapping(unstaged, writes).length) return keep(misfit);
    // `ls-files` lists no empty folder, and `checkout-index` writes no file over one.
    const statOf = checkoutStat(top);
    const empty = others.filter(
      (path) =>
        statOf(path)?.isDirectory() &&
        readdirSync(join(top, path), { recursive: true, withFileTypes: true }).every((e) => e.isDirectory()),
    );
    if (empty.length)
      return keep('the stash of the pause has a file where an empty folder is', 'remove the folder, then ', empty);
    try {
      // git succeeds although it writes no file marked skip-worktree. Which files of the result a sparse checkout marks
      // only a run with `-u` shows, so that one writes into a scratch folder.
      let marks = files('ls-files', '-z', '-t');
      if (git(top, ['config', '--type=bool', '--default=false', 'core.sparseCheckout']) === 'true') {
        cpSync(indexFile, join(work, 'result'), { preserveTimestamps: true });
        mkdirSync(join(work, 'tree'));
        onIndex('result', ['read-tree', '-m', '-u', current, merged], { GIT_WORK_TREE: join(work, 'tree') });
        marks = marks.concat(onIndex('result', ['ls-files', '-z', '-t']).split('\0'));
      }
      const skipped = new Set(marks);
      // Also what is only staged: applying it marks a file that is left out as deleted from the folder.
      const staged = files('diff-tree', '-r', '-z', '--name-only', '--no-renames', `${id}^1`, `${id}^2`);
      const left = [...new Set([...writes, ...staged])].filter((path) => skipped.has(`S ${path}`));
      if (left.length)
        return keep(
          'the stash of the pause changes files that the sparse checkout leaves out',
          'add them to it, then ',
          left,
        );
      git(top, ['read-tree', '-m', '-u', current, merged]);
      renameSync(join(work, 'staged'), indexFile);
      if (others.length) {
        onIndex('untracked', ['read-tree', `${id}^3`]);
        onIndex('untracked', ['checkout-index', '-a']);
      }
    } catch (e) {
      const cause = (e.stderr || e.message).trim();
      return keep(`writing the stash of the pause failed and nothing is undone (${cause})`, 'check the folder, then ');
    }
    restoreLineEndings(top, writes, lockedTests);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  gitOut(['stash', 'drop', '-q', `stash@{${at}}`]);
  return 'applied';
}

const currentBranch = () => gitOut(['rev-parse', '--abbrev-ref', 'HEAD']);

/**
 * Sets the task of `state` aside: its header says why, its state is saved next to its saved texts, and its task file
 * and task folder move to tasks/paused/, which leaves the folder without an active task. Returns where it is now.
 */
function pauseTask(dir, id, state, reason, stashChanges) {
  const file = resolve(dir, state.task);
  const paused = `${PAUSED_TASKS}/${basename(file)}`;
  if (existsSync(join(dir, paused))) fail(`hewpin: pause: ${paused} already exists`);
  // Before anything is written, so a stash that git refuses leaves the task as it was.
  if (stashChanges) state.stash = pushStash(`hewpin: paused ${state.task}`);
  state.pausedAt = { branch: currentBranch(), head: gitOut(['rev-parse', 'HEAD']) };
  editTask(file, (t) => setSetting(setSetting(t, 'status', 'paused'), 'paused', reason));
  writeSaved(dir, state.task, 'state', state);
  moveTask(file, join(dir, paused));
  unlinkSync(statePath(dir, id));
  return paused;
}

/** An approved edit of a locked test ends when the task moves to another stage. */
function moveStage(state, name) {
  if (name === state.stage) return;
  if (name === 'test' && ['build', 'review'].includes(state.stage) && state.pulledReason) {
    const paths = pendingPulledLocks(state);
    if (paths.length) {
      state.pullTest = { paths, reason: state.pulledReason, returnStage: state.stage, since: state.history.length };
    }
  } else if (state.stage === 'test') delete state.pullTest;
  for (const l of state.lockedTests ?? []) delete l.approved;
  state.stage = name;
}

/** Outside stage test, only files with an approved edit are locked or unlocked. */
const approvedEdit = (state, paths) =>
  APPROVAL_STAGES.includes(state.stage) &&
  paths.every((p) => state.lockedTests.some((l) => l.path === p && l.approved));

const isAncestor = (a, b) => {
  try {
    gitOut(['merge-base', '--is-ancestor', a, b]);
    return true;
  } catch {
    return false;
  }
};

/**
 * Locked tests out of step with their lock that the pulled commits from..to touched: the ones on the upstream
 * branch, never the task's local-only commits or the ones the state tool made. A repo without an upstream branch
 * counts every other commit.
 */
function pulledLockedTests(state, from, to) {
  const top = gitTopLevel(cwd);
  const stale = (state.lockedTests ?? []).filter((l) => {
    const abs = resolve(top, l.path);
    return existsSync(abs) && sha256File(abs) !== l.sha256;
  });
  if (!stale.length) return undefined;
  try {
    const lines = (args) => gitOut(args).split('\n').filter(Boolean);
    const upstream = ['@{u}', 'origin/HEAD'].find(refExists);
    const made = new Set(state.madeCommits);
    let commits = lines(['rev-list', `${from}..${to}`]).filter((c) => !made.has(c));
    if (upstream) {
      const onUpstream = new Set(lines(['rev-list', `${from}..${upstream}`]));
      commits = commits.filter((c) => onUpstream.has(c));
    }
    const names = (args) =>
      gitOut(['-c', 'core.quotePath=false', ...args])
        .split('\0')
        .filter(Boolean)
        .map(foldCase);
    // `--cc` lists a merge commit's own edits (conflict resolutions) only, never what its second parent brings in:
    // the commits that merge brought are listed on their own. `-m` would list every file the mainline changed since
    // the merged branch forked, from before the base too. A file the pulled commits changed and then reverted is
    // dropped by the net diff from..to.
    const touched = new Set(
      commits.length ? names(['log', '--cc', '--no-walk', '--name-only', '--format=', '-z', ...commits]) : [],
    );
    const net = new Set(names(['diff', '--name-only', '-z', from, to]));
    return stale.filter((l) => touched.has(foldCase(l.path)) && net.has(foldCase(l.path))).map((l) => l.path);
  } catch (err) {
    process.stderr.write(`hewpin: cannot diff the previous base (${err.message.split('\n')[0]}); no pulledLocks\n`);
    return undefined;
  }
}

function pendingPulledLocks(state) {
  if (!state?.pulledSnapshot?.length) return [];
  const top = gitTopLevel(cwd);
  const relocked = new Set(
    state.history
      .slice(state.baseMovedAt ?? 0)
      .filter((e) => e.event === 'lock')
      .map((e) => e.detail),
  );
  return state.lockedTests
    .filter((l) => {
      const abs = resolve(top, l.path);
      return (
        state.pulledSnapshot.includes(l.path) &&
        !relocked.has(l.path) &&
        existsSync(abs) &&
        sha256File(abs) !== l.sha256
      );
    })
    .map((l) => l.path);
}

function unfinishedPullLocks(state) {
  const { paths, since } = state.pullTest;
  const changes = state.history.slice(since).filter((e) => e.event === 'lock' || e.event === 'unlock');
  return paths.filter((path) => changes.findLast((e) => e.detail === path)?.event !== 'lock');
}

/** The answered HEAD when it sits on the way from the base to `to`: those commits stay in the review. */
const keptHead = (state, to) =>
  state.answeredHead && isAncestor(state.baseCommit, state.answeredHead) && isAncestor(state.answeredHead, to)
    ? state.answeredHead
    : undefined;

/** Moves the base commit to `head`; the locked tests that the commits it moves over changed count as pulled. */
function moveBase(state, head) {
  const files = pulledLockedTests(state, state.baseCommit, head);
  state.pulledSnapshot = files?.length ? files : undefined;
  delete state.pulledReason;
  state.baseMovedAt = state.history.length;
  state.baseCommit = head;
}

/**
 * HEAD past the base with at least one commit already on the upstream branch (else origin/HEAD) that the state tool
 * did not make, and not yet answered. Once answered, only the commits made since that answer are checked, and
 * `keptEarlier` says the answered commits stay in the review. `localOnly` lists the short shas of the task's own
 * work (commits that exist only locally or that the state tool made, so the branch holds both kinds); a merge
 * commit holds no work of its own and never counts.
 */
function movedHead(state) {
  try {
    const to = gitOut(['rev-parse', 'HEAD']);
    if (to === state.baseCommit || to === state.answeredHead) return undefined;
    const upstream = ['@{u}', 'origin/HEAD'].find(refExists);
    if (!upstream) return undefined;
    const kept = keptHead(state, to);
    const keptEarlier = Boolean(kept);
    const range = `${kept ?? state.baseCommit}..`;
    const lines = (args) => gitOut(args).split('\n').filter(Boolean);
    const onUpstream = new Set(lines(['rev-list', `${range}${upstream}`]));
    const made = new Set(state.madeCommits);
    const pulled = (c) => onUpstream.has(c) && !made.has(c);
    const commits = lines(['log', '--format=%H %s', `${range}HEAD`]);
    if (!commits.some((c) => pulled(c.split(' ')[0]))) return undefined;
    const localOnly = lines(['rev-list', '--no-merges', `${range}HEAD`])
      .filter((c) => !pulled(c))
      .map((c) => c.slice(0, 7));
    return {
      from: state.baseCommit,
      to,
      commits,
      ...(keptEarlier && { keptEarlier }),
      ...(localOnly.length && { localOnly }),
    };
  } catch {
    return undefined;
  }
}

/** How many commits the task already has since its base, so a later pull is known to sit on top of them. */
function ownCommits(state, head = 'HEAD') {
  try {
    return Number(gitOut(['rev-list', '--count', `${state.baseCommit}..${head}`])) || undefined;
  } catch {
    return undefined;
  }
}

/** The verdict's snapshot of the reviewed code, while its git tree still exists and the review now in scope is the one it came from; else undefined. */
function usableSnapshot(dir, state) {
  const tree = state?.reviewed?.tree;
  if (typeof tree !== 'string' || !/^[0-9a-f]{40,64}$/.test(tree)) return undefined;
  if (state.reviewed.scope !== sliceFor(dir, state, 'review')) return undefined;
  try {
    gitOut(['cat-file', '-e', `${tree}^{tree}`]);
    return state.reviewed;
  } catch {
    return undefined;
  }
}

const [cmd, ...rest] = process.argv.slice(2);
try {
  const lookup = ['dir', 'status', 'brief', 'tasks'].includes(cmd);
  const create = ['start', 'continue', 'adopt', 'worktree', 'carry', 'park', 'explore'];
  const trees = lookup || create.includes(cmd) ? migratedWorktrees(lookup) : [];
  switch (cmd) {
    case 'dir':
      refuseUnused(cmd, rest);
      process.stdout.write((hewpinDir(cwd) ?? 'null') + '\n');
      break;
    case 'start': {
      const base = flag(rest, '--base') ?? 'HEAD';
      const force = rest.includes('--force');
      if (force) rest.splice(rest.indexOf('--force'), 1);
      const kindGiven = flag(rest, '--kind');
      const kind = kindGiven ?? 'feature';
      const profile = flag(rest, '--profile');
      refuseUnused(cmd, [...rest.filter((w) => w.startsWith('--')), ...rest.slice(1)]);
      let task = rest[0];
      // Without a path the title comes on stdin and the state tool names the file.
      // An existing task file never reads stdin, so an open stdin cannot hold the call.
      const own = hewpinPath(cwd);
      const found = task && own ? findTask(own, task) : undefined;
      const exists = Boolean(found && existsSync(found));
      if (exists && dirname(found) === join(own, PAUSED_TASKS))
        fail(`hewpin: start: ${task} is paused; continue it with hewpin.mjs continue ${task}`);
      const completed = exists && dirname(found) === join(own, COMPLETED_TASKS);
      if (completed) {
        const to = join(own, 'tasks', basename(found));
        const taken = [to, folderOf(to)].find((path) => existsSync(path));
        if (taken) fail(`hewpin: start: ${relative(own, taken)} already exists`);
      }
      const header = exists ? readFileSync(found, 'utf8').split(/^## /m)[0] : '';
      const proposed = settingValue(header, 'status') === 'proposed';
      const closed = CLOSED.includes(settingValue(header, 'status'));
      if (exists)
        refuseUnused(cmd, [
          ...(kindGiven !== undefined ? ['--kind'] : []),
          ...(profile !== undefined && !proposed ? ['--profile'] : []),
        ]);
      const given = exists ? [] : inputLines().map((l) => l.trim());
      if (given.length > 1) fail(`hewpin: start takes one line of title on stdin, got ${given.length}`);
      const titled = task ? '' : (given[0] ?? '');
      if (!task && !titled) fail('hewpin: start: give a task path, or a title on stdin');
      if (kind !== 'feature' && kind !== 'fix') fail(`hewpin: start: kind must be feature or fix, not '${kind}'`);
      refuseUnknownProfile(profile);
      // A task file belongs to the worktree its header names; starting it elsewhere would split its state.
      const named = namedWorktree(header)?.path;
      if (named && realpathLoose(named) !== realpathLoose(gitTopLevel(cwd)))
        fail(`hewpin: ${task} belongs to the worktree ${named}; start it there`);
      const { dir, id } = ctx(true);
      const prior = readState(dir, id);
      if (!force && prior) fail('hewpin: task already active (run hewpin.mjs done first, or start --force)');
      // However its path is spelled, the file it names tells whether this start is for the same task.
      const isPriorTask = (path) => realpathLoose(resolve(dir, prior.task)) === realpathLoose(resolve(dir, path));
      if (prior && codexReviewRuns(prior) && !(task && isPriorTask(task)))
        fail(
          `hewpin: start: a background review of ${prior.task} runs; start another task once that review has finished`,
        );
      const baseCommit = gitOut(['rev-parse', base]);
      const worktree = gitTopLevel(cwd);
      const branch = currentBranch();
      const fill = { profile, worktree: `${linePath(worktree)} (branch ${branch})`, base: baseCommit };
      if (!task) task = writeUnique(dir, stubBase(titled), fillTask(skeleton(titled, kind), fill));
      else if (completed) {
        // A completed task that is started again is worked on, so it goes back to tasks/.
        task = `tasks/${basename(found)}`;
        moveTask(found, join(dir, task));
      }
      const same = prior && isPriorTask(task);
      if (same) task = prior.task;
      // Only a restart of the same task takes over its records.
      const kept = same ? prior : undefined;
      const baseMoved = kept?.baseCommit !== baseCommit;
      // Locked tests out of step with their lock now that the base moves, that the commits it moves over touched:
      // the pull's files, fixed here so a later edit of a test that matched its lock is never taken for a pull.
      const pulledSnapshot = baseMoved
        ? kept?.baseCommit && pulledLockedTests(kept, kept.baseCommit, baseCommit)
        : kept?.pulledSnapshot;
      const state = {
        version: 1,
        task,
        stage: 'plan',
        baseCommit,
        // The locked tests a pull changed, and where in the history the base moved, so a re-lock after it counts
        // as handled; both kept across restarts that leave the base alone.
        pulledSnapshot: pulledSnapshot?.length ? pulledSnapshot : undefined,
        pulledReason: baseMoved ? undefined : kept.pulledReason,
        baseMovedAt: baseMoved ? (kept?.history?.length ?? 0) : kept.baseMovedAt,
        answeredHead: kept?.answeredHead,
        madeCommits: kept?.madeCommits,
        worktree,
        branch,
        // A forced restart keeps the audit trail and the lock records, so a locked test edited
        // during Build cannot be re-baselined unnoticed.
        lockedTests: Array.isArray(kept?.lockedTests)
          ? kept.lockedTests.map(({ path, sha256 }) => ({ path, sha256 }))
          : [],
        verdict: null,
        stopBlocks: 0,
        newEntries: kept?.newEntries,
        sessions: kept ? kept.sessions : [],
        history: Array.isArray(kept?.history) ? kept.history : [],
      };
      joinSession(state);
      note(state, 'start', force ? '--force' : task, { task });
      // A file that is missing (the title comes on stdin) or a proposed stub becomes a task file at Plan; any other
      // file is left alone except for the base commit line of a forced restart.
      const file = join(dir, task);
      const title = existsSync(file) ? '' : (given[0] ?? '');
      if (title) writeFileAtomic(file, fillTask(skeleton(title, kind), fill));
      else if (proposed) rewriteTask(file, (t) => fillTask(t, fill));
      else {
        // `done` alone leaves the header of the task it completes active, so the status does not tell.
        const startedAgain = closed || completed;
        // A dropped stub has no base commit line yet, which setHeader would not add.
        if (startedAgain)
          rewriteTask(file, (t) =>
            setSetting(setSetting(setSetting(t, 'status', 'active'), 'stage', 'plan'), 'base commit', baseCommit),
          );
        else if (force) setHeader(file, 'base commit', baseCommit);
      }
      // A forced start of another task pauses the old one; a closed one is completed below instead.
      if (prior && !same) {
        if (!existsSync(resolve(dir, prior.task))) warn(`hewpin: ${prior.task} is missing, so it is not paused`);
        else if (!CLOSED.includes(readTask(dir, prior.task).status)) {
          const newTitle = existsSync(file) ? readTask(dir, task).title : null;
          pauseTask(dir, id, prior, `replaced by ${newTitle || basename(task, '.md')}`);
        }
      }
      sweepClosed(dir);
      writeState(dir, id, state);
      if (title || proposed || titled || closed || completed) refreshTaskFile(file, state);
      outState(state, { baseCommit, worktree, branch });
      break;
    }
    case 'set': {
      const file = writerTarget('set', rest);
      const unset = rest.includes('--unset');
      if (unset) rest.splice(rest.indexOf('--unset'), 1);
      const [key, value, ...more] = rest;
      if (!SETTING_KEYS.includes(key))
        fail(`hewpin: set: unknown setting '${key ?? ''}' (one of ${SETTING_KEYS.join(', ')})`);
      if (unset !== (value === undefined) || more.length)
        fail('hewpin: usage: set <key> <value> | set <key> --unset [--file <path>]');
      refuseFlagWord(cmd, value);
      const known = SETTING_VALUES[key];
      if (!unset && known && !known.includes(value))
        fail(`hewpin: set: unknown ${key} '${value}' (allowed: ${known.join(', ')})`);
      editTask(file, (t) => setSetting(t, key, unset ? null : value));
      if (key === 'status' && CLOSED.includes(value)) completeClosed(file);
      break;
    }
    case 'add': {
      const file = writerTarget('add', rest);
      const opts = Object.fromEntries(
        ['tag', 'interface', 'test', 'scope', 'resolves', 'slice', 'replaces', 'from', 'round'].map((name) => [
          name,
          flag(rest, `--${name}`),
        ]),
      );
      opts.once = onceFlag(rest, file);
      const none = rest.includes('--none');
      if (none) rest.splice(rest.indexOf('--none'), 1);
      opts.none = none || undefined;
      for (const name of Object.keys(opts)) if (opts[name] === undefined) delete opts[name];
      const [type, ...more] = rest;
      if (!ENTRY_NAMES.includes(type) || more.length)
        fail(`hewpin: add: unknown entry type '${rest.join(' ')}' (one of ${ENTRY_NAMES.join(', ')})`);
      let id;
      const input = inputLines();
      editTask(file, (t) => {
        const added = addEntry(t, type, opts, input);
        id = added.id;
        return added.text;
      });
      if (Object.values(REPLACEABLE).includes(type)) rememberNew(file, id);
      if (type === 'finding') markDismissed(file, input[0]);
      const state = activeState(file);
      const overruled = type === 'decision' && state?.awaitingUser === OVERRIDE_WAIT;
      if (state && (overruled || isChoice(type, readTaskText(file)))) markAnswered(hewpinPath(cwd), state);
      out({ id });
      break;
    }
    case 'mark': {
      const file = writerTarget('mark', rest);
      refuseUnused(cmd, rest.slice(2));
      const [id, to] = rest;
      const change = (t) => {
        const marked = markEntry(t, id, to);
        const reopens = to === 'todo' && entriesOf(t, ID_SECTIONS.W, id).some((e) => FINISHED_ITEM.test(e.lines[0]));
        if (reopens) refuseOverwrite(cmd, file, id);
        return marked;
      };
      editTask(file, change, to === 'passed' ? id : undefined);
      const state = to === 'passed' && activeState(file);
      if (state) dropAnswers(hewpinPath(cwd), state); // The answer about the slice commit has no use after this.
      break;
    }
    case 'edit': {
      const file = writerTarget('edit', rest);
      const opts = Object.fromEntries(
        ['interface', 'test', 'tag', 'slice', 'replaces', 'round', 'from'].map((name) => [
          name,
          flag(rest, `--${name}`),
        ]),
      );
      opts.once = onceFlag(rest, file);
      const subLines = rest.indexOf('--sub-lines');
      if (subLines !== -1) rest.splice(subLines, 1);
      refuseUnused(cmd, rest.slice(1));
      requireEntry(readTaskText(file), rest[0], opts);
      const lines = inputLines();
      if (subLines !== -1) opts.subLines = lines;
      else if (lines.length > 1) fail(`hewpin: edit takes one line of new text on stdin, got ${lines.length}`);
      else opts.text = lines[0];
      if (Object.values(opts).every((v) => v === undefined))
        fail(
          'hewpin: edit needs the new text on stdin, or --interface, --test, --tag, --slice, --replaces, --once, --sub-lines, --round or --from',
        );
      let id;
      editTask(file, (t) => {
        const edited = editEntry(t, rest[0], opts);
        id = edited.id;
        if (opts.text !== undefined) refuseOverwrite(cmd, file, rest[0]);
        return edited.text;
      });
      if (id) out({ id });
      break;
    }
    case 'section': {
      const file = writerTarget('section', rest);
      const set = rest.includes('--set');
      const append = rest.includes('--append');
      const [name, ...extra] = rest.filter((a) => a !== '--set' && a !== '--append');
      refuseUnused(cmd, extra);
      if (!SECTION_NAMES.includes(name))
        fail(`hewpin: section: unknown section '${name ?? ''}' (one of ${SECTION_NAMES.join(', ')})`);
      if (set === append) fail('hewpin: section needs one of --set or --append');
      const body = readInput();
      if (set && !body.trim()) fail('hewpin: section --set needs text on stdin');
      editTask(file, (t) => writeSection(t, name, body, append));
      break;
    }
    case 'stage': {
      const handoff = flag(rest, '--handoff');
      const name = rest[0];
      refuseUnused(cmd, rest.slice(1));
      if (!STAGES.includes(name)) fail(`hewpin: invalid stage '${name ?? ''}' (one of ${STAGES.join(', ')})`);
      if (handoff !== undefined && !['check', 'here', 'fresh'].includes(handoff))
        fail('hewpin: stage: --handoff takes check, here or fresh');
      const { dir, id, state } = requireState();
      if (
        handoff &&
        (name === 'plan' || (handoff !== 'check' && (state.stage !== 'plan' || !['test', 'build'].includes(name))))
      )
        fail('hewpin: stage: --handoff is for Test through Done; here and fresh are only for leaving Plan');
      const moves = name !== state.stage;
      moveStage(state, name);
      state.stopBlocks = 0;
      clearWaits(state);
      if (name === 'build') delete state.newEntries;
      joinSession(state);
      const conversation = readConversation(cwd);
      const size = conversation.unknown ? undefined : conversation;
      note(state, 'stage', name, { slice: sliceFor(dir, state, name), size });
      const file = join(dir, state.task);
      const text = existsSync(file) ? readTaskText(file) : '';
      const estimate = recordHandoff(state, text, conversation, handoff);
      writeState(dir, id, state);
      if (moves) dropAnswers(dir, state);
      else dropRemoteYes(dir, state);
      const header = headerResult([setHeader(file, 'stage', name)]);
      refreshTaskFile(file, state);
      out({ stage: name, header, awaitingUser: state.awaitingUser, freshSession: estimate });
      break;
    }
    case 'reopen': {
      const target = rest[0];
      if (target !== 'plan' && target !== 'test') fail('hewpin: usage: reopen <plan|test> "<reason>"');
      const named = flag(rest, '--slice');
      const handoff = target === 'test' ? flag(rest, '--handoff') : undefined;
      refuseUnused(cmd, rest.slice(2));
      if (handoff !== undefined && handoff !== 'check') fail('hewpin: reopen test: --handoff takes check');
      const reason = (rest[1] ?? '').trim();
      if (!reason) fail('hewpin: reopen requires a reason');
      const { dir, id, state } = requireState();
      if (!(state.history ?? []).some((e) => e.event === 'stage' && e.detail === 'build'))
        fail('hewpin: reopen is only for a task that has begun Build');
      const file = join(dir, state.task);
      const text = existsSync(file) ? readTaskText(file) : '';
      const marks = sliceMarks(sliceEntries(text));
      const missing = named?.split(',').find((id) => !marks.has(id));
      if (missing !== undefined) fail(`hewpin: reopen: ${missing || "''"} is not a slice of this task file`);
      // A go-back normally redoes the slice the task is leaving.
      const pick = currentSlice(text, taskHistory(state), state.stage);
      const back = named ?? (pick === WHOLE_BRANCH ? undefined : pick);
      // Only the return to Test for just-picked minor findings keeps the snapshot, so their fixes get a change review.
      if (target !== 'test' || nextStage(dir, state, text) !== 'picked') delete state.reviewed;
      moveStage(state, target);
      state.stopBlocks = 0;
      clearWaits(state);
      joinSession(state);
      note(state, 'reopen', target, { slice: back, reason });
      const estimate = handoff && recordHandoff(state, text, readConversation(cwd), handoff);
      writeState(dir, id, state);
      dropAnswers(dir, state);
      // Both lines are attempted even if the first misses, so a partial header is still fixed.
      const set = [setHeader(file, 'stage', target)];
      if (target === 'plan') {
        set.push(setHeader(file, 'plan', 'draft'));
        if (back)
          set.push(
            tryRewrite(file, `${back} marks`, (t) =>
              back.split(',').reduce((acc, id) => markEntry(acc, id, 'todo'), t),
            ),
          );
      }
      set.push(tryRewrite(file, 'the go-back line', (t) => logGoBack(t, target, reason)));
      const header = headerResult(set);
      refreshTaskFile(file, state);
      out({ stage: target, reopened: true, header, awaitingUser: state.awaitingUser, freshSession: estimate });
      break;
    }
    case 'lock': {
      if (rest.length === 0) fail('hewpin: usage: lock <paths...>');
      const { dir, id, state } = requireState();
      // Once per file: a second entry would drop the approval and flag the re-lock.
      const files = new Map(rest.map((p) => [repoRelative(cwd, p), p]));
      if (state.stage !== 'test' && !approvedEdit(state, [...files.keys()]))
        fail('hewpin: tests can only be locked in stage test, or after approve-edit in build or review');
      if (state.pullTest && [...files.keys()].some((p) => !state.pullTest.paths.includes(p)))
        fail('hewpin: lock: only the locked tests changed by the approved pull may be re-locked here');
      for (const [rel, p] of files) {
        const abs = isAbsolute(p) ? p : resolve(cwd, p);
        if (!existsSync(abs)) fail(`hewpin: cannot lock missing file ${p}`);
        if (rel.startsWith('..')) fail(`hewpin: path outside worktree: ${p}`);
        const entry = { path: rel, sha256: sha256File(abs) };
        const i = state.lockedTests.findIndex((l) => l.path === rel);
        const approval = state.lockedTests[i]?.approved;
        if (i === -1) state.lockedTests.push(entry);
        else state.lockedTests[i] = entry;
        note(state, 'lock', rel, approval && { approved: approval });
      }
      writeState(dir, id, state);
      refreshTaskFile(join(dir, state.task), state);
      outLocks(state, [...files.keys()]);
      break;
    }
    case 'unlock': {
      // For a locked file the tester deleted on purpose: the lock would report it missing for good.
      if (rest.length === 0) fail('hewpin: usage: unlock <paths...>');
      const { dir, id, state } = requireState();
      const paths = rest.map((p) => repoRelative(cwd, p));
      if (state.stage !== 'test' && !approvedEdit(state, paths))
        fail('hewpin: unlock only works in stage test, or after approve-edit in build or review');
      if (state.pullTest && paths.some((p) => !state.pullTest.paths.includes(p)))
        fail('hewpin: unlock: only the locked tests changed by the approved pull may be unlocked here');
      const notLocked = paths.filter((p) => !state.lockedTests.some((l) => l.path === p));
      if (notLocked.length) fail(`hewpin: unlock: not locked: ${notLocked.join(', ')}`);
      for (const p of paths) {
        const approval = state.lockedTests.find((l) => l.path === p).approved;
        note(state, 'unlock', p, approval && { approved: approval });
      }
      state.lockedTests = state.lockedTests.filter((l) => !paths.includes(l.path));
      writeState(dir, id, state);
      refreshTaskFile(join(dir, state.task), state);
      outLocks(state, paths);
      break;
    }
    case 'approve-edit': {
      // The user's choice after the warning in prompts/user-overrides.md.
      const usage = 'hewpin: usage: approve-edit <path> --reason "<text>"';
      const reason = flag(rest, '--reason')?.trim();
      refuseUnused(cmd, rest.slice(1));
      if (!rest[0]) fail(usage);
      if (!reason) fail(`hewpin: approve-edit requires --reason <text>\n${usage}`);
      const { dir, id, state } = requireState();
      if (!APPROVAL_STAGES.includes(state.stage)) fail('hewpin: approve-edit only works in stage build or review');
      // The order the skills keep around a question to the user; it cannot show that the answer was a yes.
      const [asked, answered] = (state.history ?? []).slice(-2);
      if (asked?.event !== 'await-user' || answered?.event !== 'resume')
        fail("hewpin: approve-edit goes directly after await-user, the user's yes and resume");
      const rel = repoRelative(cwd, rest[0]);
      const lock = state.lockedTests.find((l) => l.path === rel);
      if (!lock) fail(`hewpin: approve-edit: ${rest[0]} is not a locked test`);
      lock.approved = reason;
      note(state, 'approve-edit', rel);
      state.history.at(-1).reason = reason;
      writeState(dir, id, state);
      refreshTaskFile(join(dir, state.task), state);
      outLocks(state, [rel]);
      break;
    }
    case 'check-locks': {
      refuseUnused(cmd, rest);
      const { state } = requireState();
      const top = gitTopLevel(cwd);
      const changed = [];
      const missing = [];
      for (const l of state.lockedTests) {
        const abs = resolve(top, l.path);
        if (!existsSync(abs)) missing.push(l.path);
        else if (sha256File(abs) !== l.sha256) changed.push(l.path);
      }
      const ok = changed.length === 0 && missing.length === 0;
      out({ ok, changed, missing, ...lockFlags(state.history) });
      process.exit(ok ? 0 : 1);
      break;
    }
    case 'accept-locks': {
      // Takes re-locks and a forced restart that a decision covers, or that the user dismissed, out of check-locks.
      const usage = 'hewpin: usage: accept-locks --reason "<text>" [--restart] [<path>...]';
      const reason = flag(rest, '--reason')?.trim();
      if (!reason) fail(`hewpin: accept-locks requires --reason <text>\n${usage}`);
      const restart = rest.includes('--restart');
      if (restart) rest.splice(rest.indexOf('--restart'), 1);
      const unknown = rest.filter((p) => p.startsWith('--'));
      if (unknown.length) fail(`hewpin: accept-locks: unknown flag ${unknown.join(' ')}\n${usage}`);
      if (!restart && rest.length === 0) fail(`hewpin: accept-locks needs a path or --restart\n${usage}`);
      const { dir, id, state } = requireState();
      const flags = lockFlags(state.history);
      const items = [...rest.map((p) => repoRelative(cwd, p)), ...(restart ? ['--restart'] : [])];
      const pull = state.pullTest;
      if (pull && reason !== pull.reason) fail('hewpin: accept-locks: use the recorded pull reason');
      const unfinished = pull && unfinishedPullLocks(state);
      const flagged = (item) => {
        if (pull && (!pull.paths.includes(item) || unfinished.includes(item))) return false;
        return item === '--restart' ? flags.forcedRestartAfterBuild : flags.lockedAfterBuild.includes(item);
      };
      const accepted = items.filter(flagged);
      for (const item of accepted) {
        note(state, 'accept-locks', item);
        state.history.at(-1).reason = reason;
      }
      const recordsPull = restart && state.pulledSnapshot?.length && !state.pulledReason;
      if (recordsPull) state.pulledReason = reason;
      if (accepted.length || recordsPull) writeState(dir, id, state);
      out({ accepted, notFlagged: items.filter((item) => !flagged(item)) });
      break;
    }
    case 'keep-base': {
      // Records the current HEAD as answered, so `brief` stops reporting headMoved until HEAD moves again.
      // `--pulled`: some of those commits are pulled, so the locked tests they changed are recorded as after a base move.
      const reason = flag(rest, '--reason')?.trim();
      if (!reason) fail('hewpin: keep-base requires --reason <text>');
      const pulled = rest.includes('--pulled');
      if (pulled) rest.splice(rest.indexOf('--pulled'), 1);
      refuseUnused(cmd, rest);
      const { dir, id, state } = requireState();
      const head = gitOut(['rev-parse', 'HEAD']);
      if (pulled) {
        const files = pulledLockedTests(state, keptHead(state, head) ?? state.baseCommit, head);
        state.pulledSnapshot = files?.length ? files : undefined;
        state.pulledReason = state.pulledSnapshot && reason;
        state.baseMovedAt = state.history.length;
      }
      state.answeredHead = head;
      noteBeforeAnswer(state, 'keep-base', state.answeredHead, { reason });
      writeState(dir, id, state);
      out({ answeredHead: state.answeredHead });
      break;
    }
    case 'move-base': {
      // Leaves the commits since the base commit out of the review. A forced restart would drop the open questions.
      const reason = flag(rest, '--reason')?.trim();
      if (!reason) fail('hewpin: move-base requires --reason <text>');
      refuseUnused(cmd, rest);
      const { dir, id, state } = requireState();
      const baseMoved = { from: state.baseCommit, to: gitOut(['rev-parse', 'HEAD']) };
      moveBase(state, baseMoved.to);
      if (state.pulledSnapshot) state.pulledReason = reason;
      // A change review from the old snapshot would show the work just left out, so the next review is a full one. The
      // verdict stays: its fingerprint tells Done whether the change still is the reviewed one.
      delete state.reviewed;
      noteBeforeAnswer(state, 'move-base', baseMoved.to, { reason });
      writeState(dir, id, state);
      const file = join(dir, state.task);
      headerResult([setHeader(file, 'base commit', baseMoved.to)]);
      refreshTaskFile(file, state);
      outState(state, { baseMoved });
      break;
    }
    case 'conversation': {
      refuseUnused(cmd, rest);
      const { tokens, limit, unknown } = readConversation(cwd);
      out(unknown ? { unknown } : { currentTokensUsed: tokens, compactsAt: limit });
      break;
    }
    case 'fingerprint': {
      refuseUnused(cmd, rest);
      const { state } = requireState();
      out({ fingerprint: fingerprint(cwd, state.baseCommit) });
      break;
    }
    case 'commit': {
      if (rest.includes('--check')) {
        refuseUnused(
          cmd,
          rest.filter((a) => a !== '--check'),
        );
        const branch = gitOut(['rev-parse', '--abbrev-ref', 'HEAD']);
        out({ branch, reason: blockedBranchReason(branch) });
        break;
      }
      const prepare = rest.includes('--prepare');
      // The user's choice after the warning in prompts/blocked-branch.md.
      const onBlocked = rest.includes('--on-blocked-branch');
      // The user's choice after the warning in prompts/user-overrides.md; --prepare runs no hook.
      const skipHooks = !prepare && rest.includes('--skip-hooks');
      refuseUnused(
        cmd,
        rest.filter((a) => a !== '--prepare' && a !== '--on-blocked-branch' && !(skipHooks && a === '--skip-hooks')),
      );
      if (!onBlocked) requireWorkingBranch();
      const names = (args, env) => gitOut(['-c', 'core.quotePath=false', 'diff', '--name-only', ...args], env);
      if (prepare) {
        const leftOut = foldersLeftOut(cwd);
        gitOut(['add', '-A', '--', ':/', ...leftOut.map((f) => `:(top,exclude,literal)${f.path}`)]);
        process.stdout.write(names(['--cached']) + '\n');
        if (leftOut.length) {
          const reason = (f) =>
            f.kind === 'worktree'
              ? 'a linked worktree of this repo'
              : `a nested git repo that is not a submodule; run \`git submodule add\` for it to commit it`;
          process.stdout.write(
            `left out of the commit:\n${leftOut.map((f) => `${f.path}: ${reason(f)}`).join('\n')}\n`,
          );
        }
        break;
      }
      const message = readInput().trim();
      if (!message) fail('hewpin: commit requires the message on stdin');
      if (!names(['--cached'])) fail('hewpin: commit has nothing in the index to commit; run commit --prepare first');
      const { dir, id, state } = requireState();
      const before = flatTrees(cwd, [null]).trees[0];
      // --no-verify skips the pre-commit and commit-msg hooks and leaves signing on:
      // https://git-scm.com/docs/git-commit#Documentation/git-commit.txt---no-verify
      const commitArgs = ['commit', ...(skipHooks ? ['--no-verify'] : []), '-F', '-'];
      const r = spawnSync('git', commitArgs, { cwd, encoding: 'utf8', input: message });
      if (r.status !== 0) fail(`hewpin: git commit failed\n${r.stdout}${r.stderr}`.trimEnd());
      // A hook that rewrote a file changed content after the review, so the files it touched are named.
      const after = flatTrees(cwd, [null]);
      const rewritten = names([before, after.trees[0]], { GIT_ALTERNATE_OBJECT_DIRECTORIES: after.alternates });
      const head = gitOut(['rev-parse', 'HEAD']);
      // Kept by full id so that, once pushed, these are never taken for pulled commits.
      (state.madeCommits ??= []).push(head);
      const commit = head.slice(0, 7);
      noteBeforeAnswer(state, 'commit', commit, skipHooks ? { skippedHooks: true } : undefined);
      writeState(dir, id, state);
      // A pause commit can interrupt an approved proposal or a fresh session choice still to be acted on.
      const offerOpen = [...setAsideWaits(state), state].some((w) => w.awaitingUser === FRESH_SESSION_OFFER);
      dropAnswers(
        dir,
        state,
        (a) =>
          (state.stage === 'plan' && a.wait === PLAN_PROPOSAL_WAIT) || (offerOpen && a.wait === FRESH_SESSION_OFFER),
      );
      process.stdout.write(`committed ${commit}\n`);
      if (rewritten) process.stdout.write(`hooks rewrote files after the review:\n${rewritten}\n`);
      break;
    }
    case 'branch': {
      refuseUnused(cmd, rest.slice(1));
      const { dir, id, state } = requireState();
      const name = rest[0] ?? titleSlug(readTask(dir, state.task).title ?? '');
      if (refExists(`refs/heads/${name}`)) fail(`hewpin: branch: ${name} already exists; give another name`);
      gitOut(['switch', '-c', name]);
      state.branch = name;
      noteBeforeAnswer(state, 'branch', name);
      writeState(dir, id, state);
      headerResult([setHeader(join(dir, state.task), 'worktree', `${linePath(gitTopLevel(cwd))} (branch ${name})`)]);
      process.stdout.write(`switched to ${name}\n`);
      break;
    }
    case 'verdict': {
      const result = rest.shift();
      if (result !== 'pass' && result !== 'fail') fail('hewpin: usage: verdict <pass|fail> --round <n>');
      const roundRaw = flag(rest, '--round');
      const round = Number(roundRaw);
      if (roundRaw === undefined || !Number.isInteger(round) || round < 0) fail('hewpin: verdict requires --round <n>');
      refuseUnused(cmd, rest);
      const { dir, id, state } = requireState();
      const slice = sliceFor(dir, state, 'review');
      const reopened = taskHistory(state).findLast((e) => e.event === 'reopen')?.slice;
      const needsSliceMarks = (result === 'pass' && slice && slice === reopened) || undefined;
      state.verdict = { pass: result === 'pass', fingerprint: fingerprint(cwd, state.baseCommit), round };
      // The reviewed code as a git tree, so the next round can look only at what changed since (review-diff).
      try {
        state.reviewed = { tree: flatTrees(cwd, [null]).trees[0], round, scope: slice };
      } catch (err) {
        delete state.reviewed;
        process.stderr.write(
          `hewpin: reviewed snapshot not recorded (${err instanceof Error ? err.message : String(err)})\n`,
        );
      }
      clearWaits(state);
      note(state, 'verdict', `${result} round ${round}`, { slice, needsSliceMarks });
      writeState(dir, id, state);
      dropAnswers(dir, state);
      refreshTaskFile(join(dir, state.task), state, state.verdict.pass);
      out(state.verdict);
      break;
    }
    case 'review-diff': {
      const [stat, base] = ['--stat', '--base'].map((flagName) => {
        const at = rest.indexOf(flagName);
        if (at !== -1) rest.splice(at, 1);
        return at !== -1;
      });
      refuseUnused(
        cmd,
        rest.filter((w) => w.startsWith('--')),
      );
      const { dir, state } = requireState();
      const snapshot = usableSnapshot(dir, state);
      if (!base && !snapshot) fail('hewpin: no reviewed snapshot; run a full review');
      // Numstat, not stat: git cuts long paths to `...` when stdout is not a terminal, and the paths are reused.
      // Stdout streams straight through, so a large diff never fills a buffer. Paths are relative to the worktree root.
      // The working tree's objects go to a temporary folder, because a Codex reviewer's sandbox keeps `.git/objects` read-only.
      const objects = mkdtempSync(join(tmpdir(), 'hewpin-objects-'));
      try {
        const { trees, alternates } = flatTrees(cwd, base ? [state.baseCommit, null] : [null], objects);
        execFileSync(
          'git',
          [
            '--no-pager',
            '-c',
            'core.quotePath=false',
            'diff',
            '--src-prefix=a/',
            '--dst-prefix=b/',
            '--no-color',
            '--no-ext-diff',
            '--no-textconv',
            '--no-renames',
            ...(stat ? ['--numstat'] : []),
            ...(base ? trees : [snapshot.tree, trees[0]]),
            '--',
            ...rest,
          ],
          {
            cwd: gitTopLevel(cwd),
            stdio: ['ignore', 'inherit', 'pipe'],
            env: { ...process.env, GIT_ALTERNATE_OBJECT_DIRECTORIES: alternates },
          },
        );
      } finally {
        rmSync(objects, { recursive: true, force: true });
      }
      break;
    }
    case 'await-user': {
      const aside = rest.includes('--aside');
      if (aside) rest.splice(rest.indexOf('--aside'), 1);
      refuseUnused(cmd, rest.slice(1));
      const reason = (rest[0] ?? '').trim();
      refuseFlagWord(cmd, reason);
      if (!reason) fail('hewpin: usage: await-user [--aside] "<reason>"');
      const { dir, id, state } = requireState();
      const interrupts = aside || reason === GOAL_INTAKE_WAIT;
      if (interrupts && leavesWait(state)) break;
      const { awaitingUser: open, question, answered, offerOrigin } = state;
      const waits = setAsideWaits(state);
      if (interrupts) {
        // An intake may start again before this task's question is answered.
        if (open && !(open === GOAL_INTAKE_WAIT && reason === open))
          waits.push({ awaitingUser: open, question, answered, offerOrigin });
      } else if (open === GOAL_INTAKE_WAIT) waits.pop(); // The task goes on, so its new wait replaces the one set aside.
      clearWaits(state);
      if (waits.length) state.setAside = waits;
      recordWait(state, reason);
      writeState(dir, id, state);
      if (!waits.some((w) => w.awaitingUser === REMOTE_WAIT)) dropRemoteYes(dir, state);
      refreshTaskFile(join(dir, state.task), state);
      outState(state);
      break;
    }
    case 'resume': {
      refuseUnused(cmd, rest);
      const { dir, id, state } = requireState();
      if (leavesWait(state)) break;
      const ended = state.awaitingUser;
      note(state, 'resume', ended ?? '');
      const waits = setAsideWaits(state);
      // A goal intake never resumes itself: this is the answer to the wait it set aside.
      if (ended === GOAL_INTAKE_WAIT) waits.pop();
      const back = waits.pop();
      clearWaits(state);
      if (back) {
        Object.assign(state, back);
        if (waits.length) state.setAside = waits;
        // The answer to the wait that is back still has to count as the user's choice (`lockFlags`, `approve-edit`).
        note(state, 'await-user', back.awaitingUser);
      }
      writeState(dir, id, state);
      if (ended === REMOTE_WAIT) dropRemoteYes(dir, state);
      refreshTaskFile(join(dir, state.task), state);
      outState(state);
      break;
    }
    case 'pause': {
      const stash = rest.includes('--stash');
      if (stash) rest.splice(rest.indexOf('--stash'), 1);
      const keep = rest.includes('--keep-changes');
      if (keep) rest.splice(rest.indexOf('--keep-changes'), 1);
      refuseUnused(cmd, [...rest.slice(1), ...(stash && keep ? ['--keep-changes'] : [])]);
      // The reason is one line of the task file header.
      const reason = (rest[0] ?? '').replace(/\s+/g, ' ').trim();
      refuseFlagWord(cmd, reason);
      if (!reason) fail('hewpin: usage: pause "<reason>" [--stash | --keep-changes]');
      const { dir, id, state } = requireState();
      if (codexReviewRuns(state))
        fail('hewpin: pause: a background review of this task runs; pause it once that review has finished');
      const changes = keep ? [] : uncommitted(gitTopLevel(cwd));
      if (stash && changes.some((c) => c.submodule))
        fail(
          'hewpin: pause: --stash cannot stash the changes of a submodule, so nothing changed; commit them or use --keep-changes',
        );
      // Stashing an install that was never committed would take hewpin.mjs away, and `continue` with it.
      const manifest = repoManifestPath();
      const installed = stash && existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')).files : [];
      const own = changes.filter((c) => installed.some((f) => f.path === c.path));
      if (own.length)
        fail(
          `hewpin: pause: --stash would stash Hewpin's own files, so nothing changed; commit them or use --keep-changes:\n${own.map((c) => c.path).join('\n')}`,
        );
      // To put a tracked file back, git deletes what is in its way, also what the stash does not hold (ignored files,
      // nested git repos).
      const saved = new Set(changes.map((c) => c.path));
      const unsaved = stash
        ? git(gitTopLevel(cwd), ['ls-files', '-z', '--others'])
            .split('\0')
            .filter((path) => path && !saved.has(path))
        : [];
      const lost = overlapping(unsaved, [...saved]);
      if (lost.length)
        fail(
          `hewpin: pause: --stash would delete files that the stash cannot hold, so nothing changed; move them away or use --keep-changes:\n${lost.join('\n')}`,
        );
      if (!stash && changes.length) {
        // The question how to shelve them is about this task, so the session now works on it: only then does
        // `await-user --aside` keep an open question, which the saved answer would else mark as answered.
        if (shellSessions().length) {
          joinSession(state);
          writeState(dir, id, state);
        }
        fail(
          `hewpin: pause: uncommitted changes, so nothing changed:\n${changes.map((c) => c.path).join('\n')}\nRun it again with --stash (continue puts them back) or --keep-changes (they stay in the folder).`,
        );
      }
      const paused = pauseTask(dir, id, state, reason, changes.length > 0);
      sweepClosed(dir);
      out({ paused, stage: state.stage, reason, stash: state.stash });
      break;
    }
    case 'continue': {
      const [task] = rest;
      refuseUnused(cmd, rest.slice(1));
      if (!task) fail('hewpin: usage: continue <task>');
      const { dir, id } = ctx();
      const active = readState(dir, id);
      if (active) fail(`hewpin: continue: ${active.task} is active in this folder; finish or pause it first`);
      const file = findTask(dir, task);
      if (dirname(file) !== join(dir, PAUSED_TASKS) || !existsSync(file))
        fail(`hewpin: continue: ${task} is not a paused task`);
      const name = basename(file);
      const to = join(dir, 'tasks', name);
      if (existsSync(to)) fail(`hewpin: continue: tasks/${name} already exists`);
      let state;
      try {
        state = readSaved(dir, name, 'state');
      } catch {
        // Damaged: refused like a missing one.
      }
      const usable =
        STAGES.includes(state?.stage) &&
        Array.isArray(state.lockedTests) &&
        state.lockedTests.every((l) => l?.path) &&
        Array.isArray(state.history) &&
        state.history.every((e) => e?.event) &&
        state.baseCommit &&
        state.pausedAt;
      if (!usable)
        fail(
          `hewpin: continue: the saved state of ${task} is missing or damaged (${relative(dir, savedFile(dir, name, 'state'))})`,
        );
      const { pausedAt, stash } = state;
      delete state.pausedAt;
      delete state.stash;
      // Read before the task file moves, so a git error leaves the task paused.
      const branch = currentBranch();
      const head = gitOut(['rev-parse', 'HEAD']);
      // A rebase and then git gc can remove the commit of the pause.
      const newCommits = refExists(pausedAt.head)
        ? gitOut(['log', '--format=%h %s', `${pausedAt.head}..HEAD`])
            .split('\n')
            .filter(Boolean)
        : undefined;
      moveTask(file, to);
      state.task = `tasks/${name}`;
      // Only a first Plan has nothing built on the old base commit.
      const firstPlan = state.stage === 'plan' && !buildBegan(state);
      const baseMoved =
        firstPlan && ![pausedAt.head, state.baseCommit].includes(head)
          ? { from: state.baseCommit, to: head }
          : undefined;
      const branchChanged = branch === pausedAt.branch ? undefined : { from: pausedAt.branch, to: branch };
      // Leaving the other work out moves the base commit to HEAD, which would also drop what the task had committed.
      const canLeaveOut =
        !baseMoved &&
        newCommits &&
        (branchChanged || newCommits.length) &&
        refExists(state.baseCommit) &&
        !ownCommits(state, pausedAt.head);
      if (baseMoved) moveBase(state, head);
      // A goal intake or a background review belonged to the session that paused; a question either of them
      // interrupted is the open one.
      const waits = [...setAsideWaits(state), state]
        .filter((w) => w.awaitingUser && ![GOAL_INTAKE_WAIT, CODEX_REVIEW_WAIT].includes(w.awaitingUser))
        .map(({ awaitingUser, question, answered, offerOrigin }) => ({
          awaitingUser,
          question,
          answered,
          offerOrigin,
        }));
      clearWaits(state);
      Object.assign(state, waits.pop());
      if (waits.length) state.setAside = waits;
      state.sessions = [];
      joinSession(state);
      writeState(dir, id, state);
      dropSaved(dir, state.task, ['state']);
      editTask(to, (t) => setSetting(setSetting(t, 'status', 'active'), 'paused', null));
      if (baseMoved) headerResult([setHeader(to, 'base commit', head)]);
      sweepClosed(dir);
      if (!newCommits)
        warn(
          `hewpin: continue: the commit of the pause (${pausedAt.head}) is no longer in the repository, so the new commits cannot be listed`,
        );
      outState(state, {
        stash: stash && restoreStash(gitTopLevel(cwd), stash, state.lockedTests),
        branchChanged,
        newCommits: newCommits?.length ? newCommits : undefined,
        baseMoved,
        canLeaveOut: canLeaveOut || undefined,
      });
      break;
    }
    case 'tasks': {
      // Read-only: lists what is open in every worktree. Never creates a .hewpin/ or touches a task.
      refuseUnused(cmd, rest);
      const real = (p) => realpathLoose(resolve(p));
      const here = real(gitTopLevel(cwd));
      const [main] = trees;
      const live = trees.filter((t) => t !== main && existsSync(t.path));
      const result = { inProgress: [], paused: [], proposed: [], olderLayout: [], worktreeGone: [], unreadable: [] };
      const entry = (wt, branch, task, t) => ({
        worktree: wt,
        branch,
        task,
        title: t.title,
        stage: t.stage,
        goal: t.goal,
        current: real(wt) === here,
      });
      const gone = new Map();
      for (const wt of trees) {
        const root = join(wt.path, '.hewpin');
        let names = [];
        try {
          if (!statSync(wt.path).isDirectory()) throw new Error('folder missing');
          names = ['tasks', PAUSED_TASKS].flatMap((folder) =>
            existsSync(join(root, folder))
              ? readdirSync(join(root, folder))
                  .filter((n) => n.endsWith('.md'))
                  .sort()
                  .map((n) => `${folder}/${n}`)
              : [],
          );
        } catch (err) {
          result.unreadable.push({ worktree: wt.path, branch: wt.branch, reason: err.message });
          continue;
        }
        for (const task of names) {
          let t;
          try {
            t = readTask(root, task);
          } catch {
            continue; // one unreadable file does not hide the rest
          }
          if (CLOSED.includes(t.status)) continue;
          if (dirname(task) === PAUSED_TASKS) {
            result.paused.push({ ...entry(wt.path, wt.branch, task, t), reason: t.reason });
            continue;
          }
          if (t.status === 'proposed') {
            result.proposed.push(entry(wt.path, wt.branch, task, t));
            continue;
          }
          // Task files written before per-worktree layout sit in the main checkout and name their worktree.
          if (wt === main && t.named && real(t.named.path) !== real(main.path)) {
            const owner = live.find((l) => real(l.path) === real(t.named.path));
            if (owner) result.olderLayout.push(entry(owner.path, owner.branch, task, t));
            else gone.set(`${t.named.path}\0${task}`, entry(t.named.path, t.named.branch, task, t));
            continue;
          }
          result.inProgress.push(entry(wt.path, wt.branch, task, t));
        }
      }
      // A state file whose worktree folder is gone, even when its task file is too.
      const stateDir = join(main.path, '.hewpin', 'state');
      for (const name of existsSync(stateDir) ? readdirSync(stateDir).sort() : []) {
        let s;
        try {
          s = JSON.parse(readFileSync(join(stateDir, name), 'utf8'));
        } catch {
          continue;
        }
        if (typeof s?.worktree !== 'string' || typeof s.task !== 'string' || existsSync(s.worktree)) continue;
        const key = `${resolve(s.worktree)}\0${s.task}`;
        let t = { title: null, stage: null, goal: '' };
        try {
          t = readTask(join(main.path, '.hewpin'), s.task);
        } catch {
          // Task file gone too: report the state alone.
        }
        // An adopted or finished task leaves its main-checkout state behind; its header says it is closed.
        if (CLOSED.includes(t.status)) continue;
        gone.set(key, entry(resolve(s.worktree), s.branch ?? null, s.task, { ...t, stage: s.stage ?? t.stage }));
      }
      result.worktreeGone.push(...gone.values());
      out(result);
      break;
    }
    case 'adopt': {
      // Pulls a task written before per-worktree layout (main checkout) into the worktree it names. Copies; never deletes.
      const task = rest[0];
      refuseUnused(cmd, rest.slice(1));
      if (!task) fail('hewpin: usage: adopt <task-rel-path>');
      if (isMainCheckout())
        fail('hewpin: adopt runs in the linked worktree that should own the task, not in the main checkout');
      const mainDir = mainHewpinPath(cwd);
      const src = join(mainDir, task);
      if (!existsSync(src)) fail(`hewpin: adopt: ${task} not found in the main checkout's .hewpin/`);
      const named = namedWorktree(readFileSync(src, 'utf8').split(/^## /m)[0]);
      if (named && realpathLoose(named.path) !== realpathLoose(gitTopLevel(cwd)))
        fail(`hewpin: adopt: ${task} belongs to the worktree ${named.path}; run adopt there`);
      const id = worktreeId(cwd);
      const old = readState(mainDir, id);
      const state = old?.task === task ? old : null;
      const own = hewpinPath(cwd);
      if (existsSync(join(own, task))) fail(`hewpin: adopt: ${task} already exists in this worktree`);
      if (state && readState(own, id)) fail('hewpin: adopt: this worktree already has an active task');
      const { dir } = ctx(true);
      if (existsSync(folderOf(src))) cpSync(folderOf(src), folderOf(join(dir, task)), { recursive: true });
      copyFileSync(src, join(dir, task));
      if (state) {
        note(state, 'adopt', task);
        writeState(dir, id, state);
      }
      markMoved(src, join(dir, task));
      out({ task, state: Boolean(state) });
      break;
    }
    case 'worktree': {
      // Creates a sibling worktree on a new branch with a stub to plan from. Does not enter it or start a session there.
      const usage = 'hewpin: usage: worktree "<title>" [--base <ref>] [--stub <file>] [--kind feature|fix]';
      const baseFlag = flag(rest, '--base');
      const stubFlag = flag(rest, '--stub');
      const kindGiven = flag(rest, '--kind');
      const kind = kindGiven ?? 'feature';
      refuseUnused(cmd, [...rest.slice(1), ...(stubFlag && kindGiven !== undefined ? ['--kind'] : [])]);
      const title = (rest[0] ?? '').trim();
      if (!title) fail(usage);
      if (kind !== 'feature' && kind !== 'fix') fail(`${usage} (kind must be feature or fix)`);
      // Validate everything before git changes anything.
      let source = null;
      if (stubFlag) {
        source = resolve(hewpinPath(cwd), stubFlag);
        if (!existsSync(source)) fail(`hewpin: worktree: stub ${stubFlag} not found`);
        if (readTask(dirname(source), basename(source)).status !== 'proposed')
          fail(`hewpin: worktree: ${stubFlag} is not a proposed stub`);
      }
      let goal = '';
      if (!source) goal = readInput();
      let base = baseFlag;
      if (base !== undefined) {
        if (base.startsWith('-') || !refExists(base)) fail(`hewpin: worktree: unknown base '${base}'`);
      } else {
        // The remote's default branch beats a local main that may be ahead or stale-checked-out.
        base = ['origin/HEAD', 'main', 'master'].find(refExists) ?? 'HEAD';
      }
      const main = mainWorktreeRoot(cwd);
      const slug = titleSlug(title);
      let name;
      let folder;
      for (let n = 1; ; n++) {
        name = `${slug}${n === 1 ? '' : `-${n}`}`;
        folder = join(dirname(main), `${basename(main)}-${name}`);
        if (!existsSync(folder) && !refExists(`refs/heads/${name}`)) break;
      }
      gitOut(['worktree', 'add', '--no-track', '-b', name, folder, base]);
      const dir = join(folder, '.hewpin');
      scaffold(dir, false);
      let stub;
      if (source) {
        stub = `tasks/${basename(source)}`;
        copyFileSync(source, join(dir, stub));
        markMoved(source, join(dir, stub));
      } else {
        stub = writeUnique(dir, stubBase(title), stubText(title, kind, goal));
      }
      const hook = join('.agents', 'hewpin', 'hooks', 'hewpin.mjs');
      out({
        worktree: folder,
        branch: name,
        base,
        stub,
        installMissing: existsSync(join(gitTopLevel(cwd), hook)) && !existsSync(join(folder, hook)),
      });
      break;
    }
    case 'carry': {
      // Moves this worktree's proposed stubs to the main checkout so they outlive the worktree. Copies; never deletes.
      refuseUnused(cmd, rest);
      if (isMainCheckout()) fail('hewpin: carry runs in a linked worktree; the main checkout already holds its stubs');
      const own = hewpinPath(cwd);
      const mainDir = mainHewpinPath(cwd);
      scaffold(mainDir, true);
      const carried = [];
      const names = existsSync(join(own, 'tasks')) ? readdirSync(join(own, 'tasks')).sort() : [];
      for (const name of names.filter((n) => n.endsWith('.md'))) {
        const file = join(own, 'tasks', name);
        let status;
        try {
          status = readTask(own, `tasks/${name}`).status;
        } catch {
          continue; // one unreadable file does not block the rest
        }
        if (status !== 'proposed') continue;
        const to = join(mainDir, writeUnique(mainDir, name.slice(0, -3), readFileSync(file, 'utf8')));
        markMoved(file, to);
        carried.push({ from: file, to });
      }
      out({ carried });
      break;
    }
    case 'config':
      refuseUnused(cmd, rest);
      out(readConfig());
      break;
    case 'brief': {
      // One call for a stage's setup: what `dir`, `status`, `config` and `effort <role>` told it, minus the history.
      // A bad profile or an unreadable config.json costs only that field (warned on stderr), not the whole brief.
      const tool = flag(rest, '--tool');
      refuseUnused(cmd, rest.slice(1));
      if (tool !== undefined && !(Object.hasOwn(BRIEF_STAGES, rest[0] ?? '') && TOOLS.includes(tool)))
        refuseUnused(cmd, ['--tool']);
      const effort =
        rest[0] === undefined ? undefined : effortFor(rest[0], (msg) => warn(`${msg}; brief has no effort`));
      const dir = hewpinDir(cwd);
      const state = dir && readState(dir, worktreeId(cwd));
      const history = state?.history ?? [];
      const cfg = configOrDefault('brief');
      const { maxFixRounds, docsDir, models } = cfg;
      const crossAgentReview = cfg.crossAgentReview ?? 'codex';
      const helper = tool === undefined ? undefined : helperModel(rest[0], tool, cfg);
      const reviewer = rest[0] === 'reviewer' ? helper : undefined;
      const flags = lockFlags(history);
      const flaggedLocks =
        flags.lockedAfterBuild.length || flags.forcedRestartAfterBuild
          ? { lockedAfterBuild: flags.lockedAfterBuild, forcedRestartAfterBuild: flags.forcedRestartAfterBuild }
          : undefined;
      const pull = state?.pullTest;
      const pulledLocks = pull ? unfinishedPullLocks(state) : pendingPulledLocks(state);
      const slice = state && BRIEF_STAGES[rest[0]] ? sliceFor(dir, state, BRIEF_STAGES[rest[0]]) : undefined;
      out({
        dir,
        task: state?.task ?? null,
        stage: state?.stage,
        baseCommit: state?.baseCommit,
        lockedTestCount: state?.lockedTests.length,
        verdict: state?.verdict,
        reviewed: usableSnapshot(dir, state) ? { round: state.reviewed.round } : undefined,
        awaitingUser: state?.awaitingUser,
        flaggedLocks,
        pulledLocks: pulledLocks.length ? pulledLocks : undefined,
        pullTest: pull && { paths: pull.paths, reason: pull.reason, returnStage: pull.returnStage },
        headMoved: state && movedHead(state),
        ownCommits: state ? ownCommits(state) : undefined,
        reopened: state ? openReopen(state) : null,
        slice,
        fixRound: state && rest[0] === 'implementer' ? inFixRound(state, slice) : undefined,
        nothingToBuild: state && rest[0] === 'implementer' ? nothingToBuild(dir, state) : undefined,
        config: {
          maxFixRounds,
          // A reviewer model the task names gives exactly one reviewer.
          crossAgentReview: reviewer?.from === 'task' && crossAgentReview === 'claude' ? 'off' : crossAgentReview,
          docsDir,
          crossAgentReviewer: models?.crossAgentReviewer,
        },
        effort,
        helper: reviewer ? undefined : helper,
        reviewer,
      });
      break;
    }
    case 'context': {
      const passGiven = flag(rest, '--pass');
      const part = flag(rest, '--part');
      // Context restore runs this for a session that already works on the task, with or without its id.
      const restore = rest.includes('--restore');
      if (restore) rest.splice(rest.indexOf('--restore'), 1);
      // For context restore in pi, which has no limit on what it adds to the conversation.
      const whole = rest.includes('--whole');
      if (whole) rest.splice(rest.indexOf('--whole'), 1);
      const [role, ...more] = rest;
      refuseUnused(cmd, more);
      if (role !== 'main' && !Object.hasOwn(BRIEF_STAGES, role ?? ''))
        fail(`hewpin: context: the role is main, ${Object.keys(BRIEF_STAGES).join(', ')}, not '${role ?? ''}'`);
      if (passGiven !== undefined && role !== 'reviewer') refuseUnused(cmd, ['--pass']);
      if (passGiven !== undefined && !REVIEW_PASSES.includes(passGiven))
        fail(`hewpin: context: unknown pass '${passGiven}' (one of ${REVIEW_PASSES.join(', ')})`);
      if (whole && part !== undefined) refuseUnused(cmd, ['--part']);
      const pass = role === 'reviewer' ? (passGiven ?? 'blind') : undefined;
      const { dir, id, state } = requireState();
      if (role === 'main' && !restore) {
        joinSession(state);
        writeState(dir, id, state);
      }
      const file = join(dir, state.task);
      const text = existsSync(file) ? readTaskText(file) : '';
      const offer =
        role === 'main' && [...setAsideWaits(state), state].find((w) => w.awaitingUser === FRESH_SESSION_OFFER);
      const offerEstimate =
        offer && !offer.answered ? freshSession(state, state.stage, text, readConversation(cwd)) : undefined;
      const skipOffer = !offer || skipFreshSessionOffer(offer, offerEstimate);
      const switchPending =
        role === 'main' &&
        state.awaitingUser === SWITCH_SESSION_WAIT &&
        state.offerOrigin?.ids.includes(conversationSession());
      const next = role === 'main' ? (offer || switchPending ? state.stage : nextStage(dir, state, text)) : undefined;
      const context = startingContext({
        role,
        pass,
        task: state.task,
        text,
        state,
        next,
        skipOffer,
        offerEstimate,
        switchPending,
        // A go-back chosen in Review is Review's work until it has run.
        slice: sliceFor(dir, state, BRIEF_STAGES[role] ?? (/^(goBack|review)/.test(next) ? 'review' : next)),
        wentBack: lastOutcome(state)?.event === 'reopen',
        point: stagePoint(state),
        saved: (kind) => readSaved(dir, state.task, kind),
      });
      const args = ['context', role, ...(pass ? ['--pass', pass] : [])];
      const parts = whole ? [`${context}\n`] : contextParts(`${context}\n`, `node "${typedPath()}" ${args.join(' ')}`);
      const printed = parts.find((_, i) => String(i + 1) === (part ?? '1'));
      if (!printed) fail(`hewpin: context: no part '${part}', the starting context has ${parts.length}`);
      process.stdout.write(printed);
      break;
    }
    case 'show': {
      const file = writerTarget('show', rest);
      if (!rest.length) fail('hewpin: usage: show <id>… [--file <path>]');
      const text = withoutLockIcons(readTaskText(file));
      const found = rest.flatMap((id) => {
        const kind = /^(D|A|AC|S|W|R|U)\d+$/.exec(id)?.[1];
        const entries = kind ? entriesOf(text, ID_SECTIONS[kind], id) : [];
        if (!entries.length) fail(`hewpin: show: no item '${id}'`);
        return entries.flatMap((e) => e.lines);
      });
      process.stdout.write(found.join('\n') + '\n');
      break;
    }
    case 'log': {
      const [part, ...more] = rest;
      if (part !== undefined && !LOG_PART_NAMES.includes(part))
        fail(`hewpin: log: unknown part '${part}' (one of ${LOG_PART_NAMES.join(', ')})`);
      refuseUnused(cmd, more);
      const { dir, state } = requireState();
      const lines = logLines(readTaskText(join(dir, state.task)), part);
      process.stdout.write(lines.map((l) => `${l}\n`).join(''));
      break;
    }
    case 'codex-review': {
      // The whole Codex review in one call, so the skill never assembles the codex exec line itself.
      refuseUnused(cmd, rest);
      const prompt = readInput();
      if (!prompt.trim()) fail('hewpin: codex-review takes the reviewer prompt on stdin');
      const active = requireState();
      const result = await codexReview(prompt, active);
      if (result.verdict && contextFailure(result.verdict) === undefined) saveText(active, 'findings', result.verdict);
      out(result);
      break;
    }
    case 'claude-run': {
      const name = flag(rest, '--name');
      const profile = flag(rest, '--profile');
      const [role, ...more] = rest;
      refuseUnused(cmd, more);
      const roles = Object.keys(PROFILES.balanced);
      if (!roles.includes(role))
        fail(`hewpin: usage: claude-run <${roles.join('|')}> [--name <model>] [--profile <name>]`);
      refuseFlagWord(cmd, name);
      refuseUnknownProfile(profile);
      const prompt = readInput();
      if (!prompt.trim()) fail('hewpin: claude-run takes the helper prompt on stdin');
      // A scout can start before the task file exists; the other helpers work on a task.
      const active = role === 'scout' ? undefined : requireState();
      out(await claudeRun(role, prompt, { name, profile }, active));
      break;
    }
    case 'save':
    case 'saved': {
      const [word, ...more] = rest;
      refuseUnused(cmd, more);
      const words = cmd === 'save' ? SAVE_WORDS : SAVED_KINDS;
      if (!words.includes(word)) fail(`hewpin: usage: ${cmd} <${words.join('|')}>`);
      const kind = SAVED_KINDS[words.indexOf(word)];
      const active = requireState();
      if (cmd === 'saved') {
        const saved = readSaved(active.dir, active.state.task, kind);
        if (!saved) {
          process.stdout.write(`no saved ${kind}\n`);
          break;
        }
        if (kind === 'answers') {
          process.stdout.write(`${answersText(saved)}\n`);
          break;
        }
        const body = kind === 'findings' ? findingsText(saved.results) : saved.text;
        process.stdout.write(`${savedTitle(kind, saved)}\n\n${body}\n`);
        break;
      }
      const text = readInput().replace(/\n+$/, '');
      if (!text.trim()) fail(`hewpin: save ${word} takes its text on stdin`);
      const length = [...text].length;
      if (kind === 'note' && length > NOTE_LIMIT)
        fail(`hewpin: save note: ${length} characters, over the limit of ${NOTE_LIMIT}`);
      if (kind === 'answers') saveAnswer(active, text);
      else saveText(active, kind, kind === 'findings' ? parseVerdict(text) : text);
      process.stdout.write(`saved ${word}\n`);
      break;
    }
    case 'effort': {
      const profile = flag(rest, '--profile');
      refuseUnused(cmd, rest.slice(1));
      process.stdout.write(effortFor(rest[0], fail, profile) + '\n');
      break;
    }
    case 'model': {
      const tool = flag(rest, '--tool');
      const name = flag(rest, '--name');
      const profile = flag(rest, '--profile');
      const configured = rest.includes('--configured');
      if (configured) rest.splice(rest.indexOf('--configured'), 1);
      const [role, ...more] = rest;
      refuseUnused(cmd, [...more, ...(tool === undefined || TOOLS.includes(tool) ? [] : ['--tool', tool])]);
      const roles = Object.keys(PROFILES.balanced);
      if (!tool || !roles.includes(role))
        fail(
          `hewpin: usage: model <${roles.join('|')}> --tool <${TOOLS.join('|')}> [--name <model> | --configured] [--profile <name>]`,
        );
      if (name !== undefined && configured) fail('hewpin: model takes --name or --configured, not both');
      refuseFlagWord(cmd, name);
      refuseUnknownProfile(profile);
      out(helperModel(role, tool, configOrDefault('model'), { name, configured, profile }));
      break;
    }
    case 'park': {
      // Captures work found mid-task as a proposed stub. Reads state only to find the active task; never writes it.
      const usage = 'hewpin: usage: park "<title>" [--blocks] [--kind feature|fix]';
      const blocks = rest.includes('--blocks');
      if (blocks) rest.splice(rest.indexOf('--blocks'), 1);
      const kind = flag(rest, '--kind') ?? 'feature';
      if (kind !== 'feature' && kind !== 'fix') fail(`${usage} (kind must be feature or fix)`);
      refuseUnused(cmd, rest.slice(1));
      const title = (rest[0] ?? '').trim();
      refuseFlagWord(cmd, title);
      if (!title) fail(usage);
      const existing = hewpinDir(cwd);
      const state = existing && readState(existing, worktreeId(cwd));
      if (blocks && !state?.task) fail('hewpin: park --blocks needs an active task');
      const outside = state?.task && !worksOn(state, shellSessions());
      if (outside) warn('hewpin: this session does not work on the task, so the stub is not linked to it');
      const active = outside ? null : (state?.task ?? null);
      const { dir } = ctx(true);
      const foundWhile = active && existsSync(join(dir, active)) ? active : null;
      if (active && !foundWhile)
        process.stderr.write(`hewpin: warning: active task file ${active} is missing; follow-up not linked\n`);
      const links = {
        ...(foundWhile && { 'found while': foundWhile }),
        ...(blocks && foundWhile && { blocks: foundWhile }),
      };
      if (foundWhile) refuseTypedLabel('park', title);
      const stub = writeUnique(dir, stubBase(title), stubText(title, kind, '', links));
      if (foundWhile)
        rewriteTask(
          join(dir, foundWhile),
          (t) => addEntry(t, 'followup', {}, [`${title} — ${stub}${blocks ? ' [blocking]' : ''}`]).text,
        );
      out({ stub, foundWhile, blocks: Boolean(blocks && foundWhile) });
      break;
    }
    case 'explore': {
      // Run-folder bookkeeping for /hewpin-explore. Never reads or writes worktree state.
      const usage = 'hewpin: usage: explore "<scope>" [--new]';
      const fresh = rest.includes('--new');
      if (fresh) rest.splice(rest.indexOf('--new'), 1);
      if (rest.length > 1) fail(usage);
      const top = gitTopLevel(cwd);
      const abs = resolve(top, rest[0] ?? '.');
      const rel = relative(top, abs).split(sep).join('/');
      if (rel.startsWith('..') || isAbsolute(rel) || !existsSync(abs))
        fail(`hewpin: explore: scope path does not exist in this repository: ${rest[0] ?? '.'}`);
      const scope = rel || '.';
      const headSha = () => {
        try {
          return gitOut(['rev-parse', 'HEAD']);
        } catch {
          return null; // repo without commits
        }
      };
      const { dir } = ctx(true);
      const root = join(dir, 'explore');
      mkdirSync(root, { recursive: true });
      const field = (text, name) => new RegExp(`^${name}: (.*)$`, 'm').exec(text)?.[1];
      // Same date, then the shorter name first, so `-2` sorts before `-10`.
      const byAge = (a, b) => a.slice(0, 10).localeCompare(b.slice(0, 10)) || a.length - b.length || a.localeCompare(b);
      let open = null;
      for (const name of readdirSync(root).sort(byAge)) {
        let text;
        try {
          text = readFileSync(join(root, name, 'run.md'), 'utf8');
        } catch {
          continue;
        }
        if (field(text, 'scope') === scope && field(text, 'status') === 'in-progress') open = { name, text };
      }
      const head = headSha();
      // Paths, not a boolean, so the skill can name them. The review's listing, so files inside sub-repos are named.
      const dirty = [...new Set(contentEntries(top, head).map((e) => e.slice(0, e.indexOf('\0'))))].sort();
      let name;
      let commit;
      let resume = false;
      if (open && !fresh) {
        ({ name } = open);
        resume = true;
        const c = field(open.text, 'commit');
        commit = c === undefined || c === 'null' ? null : c;
      } else {
        if (open)
          writeFileSync(join(root, open.name, 'run.md'), open.text.replace(/^status: .*$/m, 'status: abandoned'));
        const d = new Date();
        const p2 = (n) => String(n).padStart(2, '0');
        const today = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
        const slug = scope === '.' ? 'repo' : scope.replace(/\s+/g, '-').replace(/[\\/:*?"<>|]/g, '-');
        for (let n = 1; ; n++) {
          name = `${today}-${slug}${n === 1 ? '' : `-${n}`}`;
          try {
            mkdirSync(join(root, name));
            break;
          } catch (err) {
            if (err.code !== 'EEXIST') throw err;
          }
        }
        commit = head;
        writeFileSync(
          join(root, name, 'run.md'),
          `scope: ${scope}\ncommit: ${commit}\nstarted: ${today}\nstatus: in-progress\ndirty: ${dirty.length ? 'yes' : 'no'}\n`,
        );
      }
      const present = [];
      const walk = (sub) => {
        for (const e of readdirSync(join(root, name, sub), { withFileTypes: true })) {
          const r = sub ? `${sub}/${e.name}` : e.name;
          if (e.isDirectory()) walk(r);
          else present.push(r);
        }
      };
      if (resume) walk('');
      out({ dir: `explore/${name}`, resume, commit, head, dirty, present: present.sort() });
      break;
    }
    case 'instructions':
      refuseUnused(cmd, rest);
      // Older Node 22 versions warn that the glob functions of the report are experimental.
      // https://nodejs.org/api/fs.html#fsglobsyncpattern-options (History)
      process.removeAllListeners('warning');
      out(instructionsReport(gitTopLevel(cwd)));
      break;
    case 'status': {
      const full = rest.includes('--history');
      if (full) rest.splice(rest.indexOf('--history'), 1);
      refuseUnused(cmd, rest);
      const { state } = requireState();
      const lockedTests = state.lockedTests.map(({ sha256, ...lock }) => lock);
      out({
        ...state,
        ...(!full && { lockedTests, history: undefined, sessions: undefined }),
        reopened: openReopen(state),
      });
      break;
    }
    case 'done': {
      refuseUnused(cmd, rest);
      const { dir, id, state } = requireState();
      state.stage = 'done';
      note(state, 'done', state.task);
      writeState(dir, id, state);
      refreshTaskFile(join(dir, state.task), state);
      dropSaved(dir, state.task, SAVED_KINDS);
      unlinkSync(statePath(dir, id));
      const file = resolve(dir, state.task);
      if (existsSync(file)) complete(dir, file);
      sweepClosed(dir);
      outState(state);
      break;
    }
    default: {
      const usage =
        'hewpin: usage: hewpin.mjs <dir|start|set|add|mark|edit|section|stage|reopen|lock|unlock|approve-edit|check-locks|accept-locks|keep-base|move-base|fingerprint|codex-review|claude-run|save|saved|context|show|log|commit|branch|verdict|review-diff|await-user|resume|pause|continue|park|explore|instructions|conversation|status|config|brief|tasks|adopt|worktree|carry|effort|model|done>';
      if (cmd === '--help' || cmd === '-h') {
        refuseUnused(cmd, rest);
        process.stdout.write(usage + '\n');
        break;
      }
      fail(usage);
    }
  }
} catch (err) {
  fail(`hewpin: ${err instanceof Error ? err.message : String(err)}`);
}
