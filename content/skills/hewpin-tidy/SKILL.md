---
name: hewpin-tidy
description: Use only when the user names this skill or another Hewpin skill calls it. Cleans up the files that tell agents how to work in a repository (AGENTS.md, CLAUDE.md and the docs they link) when they are too large or out of date. Proposes what to keep, move, turn into a check, merge or delete, and changes only what the user approves.
---
# Hewpin tidy

Cleans up a repository's instruction files. It runs in this main thread, also without a task; do not spawn the subagents here. It is not a stage of the Plan → Done loop. Run it only when the user asks for it or accepts Done's offer.

## Setup

Before your first message to the user, read `{{HEWPIN_HOME}}/prompts/user-messages.md` and `{{HEWPIN_HOME}}/prompts/glossary.md` unless you already read them in this conversation, and write every message to the user by them, using one term for each idea.

When the user insists on something a Hewpin rule refuses, at any point, follow `{{HEWPIN_HOME}}/prompts/user-overrides.md`.

In a pi session, read `{{HEWPIN_HOME}}/prompts/pi-sessions.md` first, unless you already did: the pi rules, for every step that depends on the tool.

1. Run every Hewpin command from the worktree root: `cd -P "./$(git rev-parse --show-cdup)"`.
2. `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" brief` → `dir`, `task`, `stage`, `awaitingUser`, `config.docsDir`. `task: null` is normal, and so is `dir` `null` inside a git repo (`hewpin.mjs start` creates `.hewpin/` with the first task). Not a git repo → tell the user Hewpin must run inside a git repo, stop.
3. A task in `build` or `review`, or one in any stage with an `awaitingUser` (a question still open, or a running Codex review) → run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user --aside "tidying the instruction files"` now (not again when `awaitingUser` is already that) and `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume` after the last step: the stop gate does not push you past the question below, and what the task was waiting for is kept.
4. A task in `test`, `build` or `review` → tell the user that the changes would join that task's diff, and that a cleanup fits better once the task is closed or in another worktree. Continue unless the user objects.
5. Read `{{HEWPIN_HOME}}/prompts/instruction-files.md`, the method for the steps below.

## Steps

1. Run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" instructions`. It prints for each tool the `files` it loads at the start, their `total` size and the `limitsPassed`, then the `linkedDocs` and the `candidates`: paths, links and npm scripts that do not exist, and entries repeated word for word. Look at each candidate yourself: it is a hint, and a path may exist only after a build or in another repository.
2. Read the files loaded at the start and ask the four questions about each of their entries, using what you found about the candidates. In a linked doc, look only at its candidates and at entries that say the same as one in those files.
3. Show the user one numbered list, grouped by file, that says for each entry whether to keep it, move it, turn it into a check, merge it or delete it, with the reason. Give the exact new text of each change. Entries kept for the same reason can share a line. Name the sizes now, any limit passed, and about how much the changes save. Then ask one question: make all the changes, only the ones the user picks, or none (Claude: `AskUserQuestion`; Codex and pi: numbered text, then end the turn).
4. The `awaitingUser` of Setup's `brief` is a Codex review (`codex review running`) → change no file yet, because that would make its result invalid: run `resume` now and not again after the last step, let the review end, and make the changes once `/hewpin-review` has recorded its verdict.
   Make only the approved changes, one entry at a time; never rewrite the whole file. An entry that becomes a check stays until that check exists: do not write the check here, but offer to save it as a stub with `/hewpin-park`.
5. Run the report of step 1 again and tell the user the sizes before and after. Commit nothing: the user commits the changes, or Done does when it offered this cleanup.

When `resume` prints an `awaitingUser`, the interrupted question is open again: ask it again with the options `context main` prints (a running Codex review has no question).
