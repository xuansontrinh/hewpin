#!/usr/bin/env node
// PreToolUse guard: block edits to locked acceptance tests during the build stage.
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import {
  allow,
  exitIfHooksOff,
  deny,
  failOpen,
  gitTopLevel,
  hooksAct,
  hewpinDir,
  realpathLoose,
  readState,
  readStdinJson,
  repoRelative,
  worktreeId,
} from './lib.mjs';

function patchPaths(command) {
  const out = [];
  for (const line of String(command ?? '').split('\n')) {
    const fileLine = line.trimStart(); // Codex also applies an indented file line
    for (const prefix of ['*** Add File: ', '*** Update File: ', '*** Delete File: ', '*** Move to: ']) {
      if (!fileLine.startsWith(prefix)) continue;
      // Whitespace at either end may belong to the name or be ignored by the patch reader: check each reading.
      const path = fileLine.slice(prefix.length);
      out.push(path, path.trimEnd(), path.trim());
    }
  }
  return new Set(out);
}

/** Top-level of the worktree holding abs (via its nearest existing folder); null outside git. */
function ownerTop(abs) {
  let cur = dirname(abs);
  while (!existsSync(cur) && dirname(cur) !== cur) cur = dirname(cur);
  try {
    return gitTopLevel(cur);
  } catch {
    return null;
  }
}

/**
 * Locked test paths, without an approved edit, of the task building in the worktree at top; empty unless it is in build
 * and the guard acts on it in the session of `input`.
 */
function lockedTests(top, input) {
  const dir = hewpinDir(top);
  const state = dir && readState(dir, worktreeId(top));
  if (!state || state.stage !== 'build' || !Array.isArray(state.lockedTests) || !hooksAct(state, input))
    return new Set();
  return new Set(state.lockedTests.filter((l) => !l.approved).map((l) => l.path));
}

exitIfHooksOff();

try {
  const input = await readStdinJson();
  const cwd = input.cwd || process.cwd();
  const ti = input.tool_input ?? {};
  const raw = input.tool_name === 'apply_patch' ? patchPaths(ti.command) : ti.file_path ? [ti.file_path] : [];
  // A file is locked by the session worktree's task or by its own worktree's, which need not match: check both.
  const lockedByTop = new Map();
  for (const p of raw) {
    const abs = realpathLoose(isAbsolute(p) ? resolve(p) : resolve(cwd, p));
    for (const top of new Set([cwd, ownerTop(abs) ?? cwd])) {
      if (!lockedByTop.has(top)) lockedByTop.set(top, lockedTests(top, input));
      const locked = lockedByTop.get(top);
      if (locked.size === 0) continue;
      const rel = repoRelative(top, abs);
      if (locked.has(rel))
        deny('PreToolUse', `hewpin: ${rel} is a locked acceptance test. Ask the user before changing it.`);
    }
  }
  allow();
} catch (err) {
  failOpen(err);
}
