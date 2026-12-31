---
name: hewpin-fix
description: Use only when the user names this skill. Fixes a bug from a description, issue text or log path, running the Hewpin loop with a locked repro test that fails for the reported reason before any code changes.
disable-model-invocation: true
---
# Hewpin fix

Entry for bug fixes. It reuses Plan, Test, Build, Review and Done with `kind: fix`; it is not a separate pipeline. The point: a separate tester locks a test that reproduces the reported bug, and the implementer fixes the root cause without being able to change that test. No repro, no fix, unless the user insists after a warning.

## Setup

Before your first message to the user, read `{{HEWPIN_HOME}}/prompts/user-messages.md` and `{{HEWPIN_HOME}}/prompts/glossary.md` unless you already read them in this conversation, and write every message to the user by them, using one term for each idea.

When the user insists on something a Hewpin rule refuses, at any point, follow `{{HEWPIN_HOME}}/prompts/user-overrides.md`.

1. Run every Hewpin command from the worktree root: `cd -P "./$(git rev-parse --show-cdup)"`.
2. `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" dir` prints the `.hewpin` directory (`<hewpin>` below). `null` inside a git repo → no task has started here yet; `hewpin.mjs start` creates `.hewpin/`, so continue with a new task. Not a git repo → tell the user Hewpin must run inside a git repo, stop.
3. `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" status`. "no active task" → this worktree is free; the bug is a new goal, so run "Goal intake" below before Steps (a related task in another worktree is not started again here). It prints a task → this worktree is occupied; follow "Goal intake" below instead of starting a second task here.
4. Hooks check: in a pi session, read `{{HEWPIN_HOME}}/prompts/pi-sessions.md` (the pi rules, for every step that depends on the tool) and do its check instead. Otherwise `grep -l "hewpin/hooks/" .claude/settings.json .codex/config.toml ~/.claude/settings.json ~/.codex/config.toml 2>/dev/null`. No match → warn the user once: "Hewpin hooks are not installed, so nothing stops the implementer from editing the locked tests, nothing keeps the agent from stopping with work unfinished (stop gate), and a shortened conversation loses track of the task (context restore); run `hewpin init` to install them." Continue unless the user objects.

## Goal intake

A new goal, while open tasks may exist: `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" tasks` lists every worktree's open tasks (`inProgress`, each with its `goal` and `current`), the paused tasks (`paused`) and the parked stubs. Whether a task is related to the goal is your judgment; ask the user when unsure.

First step, before any question or message: if `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" status` shows this worktree's task in `build` or `review`, or in any stage with an `awaitingUser` (a question still open), run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user --aside "handing a new goal to a new worktree"` once, so the stop gate does not push this session into that task or spend its stop-block cap on any turn of this intake, and the open question is kept. Never run `resume` in goal intake: the wait clears when that task's own work resumes (its stage skill's `stage` call, `reopen` or `verdict`, or the `resume` after the answer to its open question), also when the user switches to continuing it.
- A related task in this worktree → ask whether to continue it with `/hewpin-flow`. A paused one only while this worktree is free (`status` prints "no active task"); otherwise say that it can be continued once this worktree is free. A related task in another worktree → do not start here; tell the user to continue it there and print the start command.
- Only unrelated tasks, and this worktree is free (`status` prints "no active task") → start the goal here.
- This worktree is occupied (`status` prints a task; the Plan stage counts) → say which task occupies it, suggest a new worktree, and never offer to close or shelve an unrelated task; never suggest pausing it either, because a task is paused only when the user asks. On yes, pass the goal on stdin through a quoted heredoc, so backticks and `$` in it stay text (pick a delimiter that does not appear alone on a line in the goal), then print the start command.
  ```bash
  node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" worktree "<title>" --kind fix <<'HEWPIN_GOAL'
  <goal, exactly as the user wrote it>
  HEWPIN_GOAL
  ```
  It prints `{worktree, branch, base, stub, installMissing}`. Planning happens in the new session, from the stub, not here.
- `installMissing` true → the new worktree lacks the repo-mode install: say so and print `hewpin update` (run in that folder) before the start command.
- Start command, by tool: Claude `cd <path> && claude "/hewpin-flow"`; Codex `cd <path> && codex '$hewpin-flow'`; pi: see the pi rules. This session does not change directory; the user starts the new session.
- A question of this worktree's task was open before the intake, and `await-user --aside` did not say that this session does not work on the task → once the start command is printed, ask it again with the options `hewpin.mjs context main` prints (a running Codex review has no question, and a question with a saved answer is not asked again).

## Steps

1. Input: a bug description, issue text, or a path to a log or report. None given → ask the user for one.
2. Follow `hewpin-plan` with `kind: fix` (`/hewpin-plan` in Claude Code, `$hewpin-plan` in Codex, `/skill:hewpin-plan` in pi). The plan skill's fix rules apply: the goal is restated and confirmed first (with the effort profile), then the scout reads the report, the user is asked once for missing evidence, and the root-cause hypothesis is confirmed with the user.
3. Continue as `hewpin-flow` says: read its SKILL.md, in the folder next to this skill's (only the user can start it), and follow it from "Run" on: Test runs at every tier, then Build, Review and Done. `/hewpin-flow` resumes a fix task like any other.

## Rules

- Do not edit code in this skill; the stages do the work. When a stage says to spawn the `hewpin-<role>` subagent, spawn the subagent and wait for its result; never do its work in this thread.
- Never offer to continue without a locked repro test. When the user insists on a fix without one, follow the bullet on it in `hewpin-test`.
