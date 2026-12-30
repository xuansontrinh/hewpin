---
name: hewpin-park
description: Use only when the user names this skill or another Hewpin skill calls it. For work that turns up while doing a task and does not belong in it. Captures it as a startable local task stub so the current task stays unchanged and the new one is planned later in a fresh session.
---
# Hewpin park

Captures work found mid-task (call it B) as a stub, so the current task (A) keeps its scope, tests, state and diff. B is picked up later through normal Plan. Park runs in this main thread; do not spawn the subagents here.

## Setup

Before your first message to the user, read `{{HEWPIN_HOME}}/prompts/user-messages.md` and `{{HEWPIN_HOME}}/prompts/glossary.md` unless you already read them in this conversation, and write every message to the user by them, using one term for each idea.

When the user insists on something a Hewpin rule refuses, at any point, follow `{{HEWPIN_HOME}}/prompts/user-overrides.md`.

In a pi session, read `{{HEWPIN_HOME}}/prompts/pi-sessions.md` first, unless you already did: the pi rules, for every step that depends on the tool.

1. Run every Hewpin command from the worktree root: `cd -P "./$(git rev-parse --show-cdup)"`.
2. `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" dir` → `<hewpin>`. `null` inside a git repo → no task has started here yet; `hewpin.mjs park` creates `.hewpin/`, so continue. Not a git repo → tell the user Hewpin must run inside a git repo, stop.
3. `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" status`. It prints a task → that is A. If A's `stage` is `build` or `review`, or in any stage when it shows an `awaitingUser` (a question still open, or a running Codex review), run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user --aside "parking follow-up work"` before asking anything, and `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume` after the answers: the stop gate does not push you past the questions, and what A was waiting for is kept. Otherwise run neither. When `await-user` says that this session does not work on the task, leave A alone: skip the question whether B blocks it. "no active task" → park without a link.

## Steps

1. Restate B for the user to edit: a title, a one-paragraph goal, and evidence as `path:line` leads from what you already saw. No scouting: do not read more code to fill this in.
2. Ask one question, "Does this block the current task?", recommendation "no" (Claude: `AskUserQuestion`; Codex and pi: numbered text). It needs an active task; with none, skip it.
3. Run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" park "<title>"`, adding `--blocks` when the answer is yes and `--kind fix` when B is a bug. It prints `{stub, foundWhile, blocks}`.
4. Write the agreed goal and the evidence into the stub (leave out the Evidence call when there are no leads: `section --set` refuses empty text), the text on stdin through a quoted heredoc (pick a delimiter that does not appear alone on a line in the text):
   ```bash
   node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" section Goal --set --file <stub> <<'HEWPIN_TEXT'
   <goal>
   HEWPIN_TEXT
   node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" section Evidence --set --file <stub> <<'HEWPIN_TEXT'
   <evidence>
   HEWPIN_TEXT
   ```
5. Blocking → suggest running B first in a new worktree (`node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" worktree "<title>" --stub <stub>` moves the stub there; print the start command as `hewpin-flow` describes under "Goal intake"), and leave A as it is.
6. Tell the user the stub path (it lives in this worktree's `.hewpin/`) and, when `foundWhile` is not null, that it is listed under A's `## Follow-ups`; null although A is open → this session does not work on A, so nothing was added to it: end here, and neither resume A nor load it (no `context main`). Otherwise resume A where it was. When `resume` prints an `awaitingUser`, the interrupted question is open again: ask it again with the options `context main` prints (a running Codex review has no question).

## Rules

- Never change the current task (A): its scope, tests, state and diff stay as they were, apart from the follow-up line `park` adds to its task file. Do not edit code.
- Never start B. Starting it is `/hewpin-plan` or `/hewpin-flow` later, in a fresh session.
- Do not write task ids into the stub.
