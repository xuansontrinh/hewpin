---
name: hewpin-done
description: Use only when the user names this skill or another Hewpin skill calls it. For a Hewpin task that passed review. Proposes AGENTS.md knowledge updates, drafts the commit message and PR description, makes a local commit the user approves, and closes the task.
---
# Hewpin done

Done runs in this main thread; do not spawn the subagents here. You propose; the user approves each change and the commit.

## Setup

Before your first message to the user, read `{{HEWPIN_HOME}}/prompts/user-messages.md` and `{{HEWPIN_HOME}}/prompts/glossary.md` unless you already read them in this conversation, and write every message to the user by them, using one term for each idea.

When the user asks for a push, a PR or anything else that writes to the remote, at any point, follow `{{HEWPIN_HOME}}/prompts/remote-operations.md`. This also holds after the task is closed.

When the user insists on something a Hewpin rule refuses, at any point, follow `{{HEWPIN_HOME}}/prompts/user-overrides.md`.

In a pi session, read `{{HEWPIN_HOME}}/prompts/pi-sessions.md` first, unless you already did: the pi rules, for every step that depends on the tool.

1. Run every Hewpin command from the worktree root: `cd -P "./$(git rev-parse --show-cdup)"`.
2. `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" brief` → `dir` (`<hewpin>`), `task`, `verdict`, `config.docsDir` (the main checkout's config; default `docs/agents`). `dir` `null` inside a git repo → no task has started here yet; `hewpin.mjs start` creates `.hewpin/` with the first task, so continue and `task: null` reports "no active task". Not a git repo → tell the user Hewpin must run inside a git repo, stop.
3. `task: null` → "no active task": stop. Then run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" context main`, the starting context (goal, settings, decisions, what was left out), instead of reading the whole task file, and `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" fingerprint`. The first one prints a long starting context in parts: run the command each part ends with until you have read all parts, before you go on.
   - Its next step names the go-back the user chose (the session ended after the user's answer, before `reopen` ran) → skip the rest of Setup and go to "Going back": take Plan or Test from the recorded decision and ask the user only when it is not recorded (record it then), and follow its `reopen` and handoff steps with their `--slice` rules; add no second scope-change line, run no second `resume` (it already ran after the answer; when the next step says that the task still waits, run `resume` and the `reopen` as one call; a question asked now gets its own `await-user` and `resume`) and no `stage` command before it, so it still counts as the user's choice.
   - It holds the saved answer "follow-ups only" to the siblings question (the session ended in Review before every follow-up was added) → before step 4, run `resume` when the next step says so and add only the follow-ups still missing, as Setup of `hewpin-review` says; ask nothing again.
   - It holds a saved answer to a commit question (the session ended before the commit) → run `resume` when the next step says so, then step 4 of Setup, and go straight to "4. Commit": do what the answer says with the message saved in it, and ask only about what it leaves open.
   - It holds a saved answer to "clean up the instruction files" and none to a commit question (the session ended after Done's offer of the cleanup) → run `resume` when the next step says so, then step 4 of Setup, and skip "1. Knowledge", whose approved changes are made; do not ask about the cleanup again. On a yes without a saved "cleanup finished" follow `hewpin-tidy` first and save that when it ends, as step 1 says. Then go on with step 2.
   - No `verdict.pass: true`, or its `fingerprint` differs from the current one → the code changed since review or never passed: use "Fresh session offer" in `hewpin-flow` with Review as the next stage, and run `/hewpin-review` only when it says to go on. Continue only if the user explicitly says so, and record that as a decision (`node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" add decision --tag asked <<'HEWPIN_TEXT'`, the text on the next line, then `HEWPIN_TEXT`, written and labeled as `{{HEWPIN_HOME}}/prompts/decision-labels.md` says).
4. `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" stage done` (it updates the task file header `stage:` line; if it prints `"header": false`, run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" set stage done`).

## 1. Knowledge (AGENTS.md)

From the task's decisions and overrides (`show D<n>…` prints their reasons), its review log (`node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" log` prints it from every file), `## Notes for Done` in the task file when present, written before a fresh session, and what this task taught you, find durable cross-task knowledge: conventions, "we don't do X here", gotchas a future task would hit. Not task history. Then:
- Read `{{HEWPIN_HOME}}/prompts/instruction-files.md` and choose, place and word each lesson by it.
- Run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" instructions`: its `files` and `linkedDocs` are the files to compare with.
- Compare each lesson with the existing entries and the linked docs on its topic before you propose it, so that it fits into what is there.
- Entries this task showed to be stale or wrong → propose an edit or removal.
- No AGENTS.md → propose creating one with the first entry.

Propose each change individually, with the exact text, and wait for approval (Claude: `AskUserQuestion`; Codex and pi: numbered text). Apply only approved changes. Nothing worth adding → say so.

If `CLAUDE.md` exists and has no line `@AGENTS.md`, propose adding that import line instead of copying content into CLAUDE.md. Never duplicate AGENTS.md content elsewhere.

Then, with the approved changes and that import line in place, run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" instructions` again. In this result, a tool has a `limitsPassed` that is not empty → run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user "clean up the instruction files"`, name the size and the limit, and offer to run `hewpin-tidy` now, before the commit. While the task still waits, save the answer with `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" save answer <<'HEWPIN_TEXT'`, the answer on the next lines, then `HEWPIN_TEXT`; then run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume`. On yes follow that skill, save "cleanup finished" with `save answer` in the same way, then go on here; on no go on.

## 2. Parked follow-ups

`grep -lE "^([^ ]+ )?found while: <this task path>" <hewpin>/tasks/*.md` lists the stubs parked while this task ran (`status: proposed` ones are still open). For each, draft issue text (title, what and why, `path:line` evidence from its `## Evidence`) and show it to the user, written by `{{HEWPIN_HOME}}/prompts/commit-and-pr.md`. It is shown only: never file it unless the user asks (then follow `{{HEWPIN_HOME}}/prompts/remote-operations.md`), and write no task paths or ids into it. A stub with `blocks: <this task path>` that is still `proposed` → ask one question: clear the flag (the stub no longer blocks; `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" set blocks --unset --file tasks/<stub>.md`) or note it in the PR.

In a linked worktree, its `status: proposed` stubs are deleted along with the worktree. List them and offer one question: move them to the main checkout with `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" carry` (it copies each into the main checkout's `tasks/` and marks the source `status: moved`; it fails in the main checkout, where the stubs already are). Run it only on yes; a stub the user keeps here is lost when the worktree is removed, so say so.

## 3. Commit message and PR description

Never write task ids (AC, D, S shorthands) into tests, code, comments, commit messages or PR drafts. Describe decisions in words.

Draft both by `{{HEWPIN_HOME}}/prompts/commit-and-pr.md` and show them to the user. Do not list the diff file by file. With the drafts, list all decisions tagged `agent-decided`, one plain line each, as a short record of what you decided yourself; it asks nothing. Run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" check-locks`. Sections built from the task record appear only when it has content:
- Locked tests changed after a reopen or an approved edit: when `relockedAfterReopen` is non-empty, list each with its reason; when `accepted` is non-empty, list each accepted re-lock or restart with its reason there too.
- `## Follow-ups`: the parked stubs by title and any follow-ups in the task file, minor review findings the user did not pick included (still no task paths or ids).
- Fix tasks (`kind: fix`): the root cause in one line (from `## Root cause`) and the repro test name(s) with "failed before, passes after", and the follow-ups from `## Follow-ups`. When the user went on without a repro test, or with one that never ran, say that no test reproduced the bug.
- Overruled rules: each decision where the user overruled a Hewpin rule after a warning (skipped git hooks, an approved test edit, …), in plain words. One made at the commit below is added to the draft then.

## Going back

When the user says at any question above that something needs fixing, and before Close, offer to go back; do not ask it on every run. Run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user "go back from done"` before asking one question, in plain words following the rules file: back to Test, back to Plan, or stay in Done. Recommend Test when only a test or the code changes, Plan when a decision, acceptance criterion or the scope changes.
- Stay in Done → run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume` and continue.
- Plan or Test → while the task still waits, record the go-back with `add decision --tag asked --from User`, naming Plan or Test and the user's reason, written and labeled as `{{HEWPIN_HOME}}/prompts/decision-labels.md` says, and then run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" add scope-change` with the reason on stdin (the fix-round budget starts fresh after it).
  Then run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume && node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" reopen <plan|test> "<reason>"` as one call, so the `reopen` directly follows the `resume` and counts as the user's choice, with `--handoff check` for Test only and `--slice S<n>,S<m>` listing exactly the slices the go-back redoes (without the flag the whole branch is redone; the flag replaces that default, and a passed slice named there is redone too) (it sets the header `stage:` line, and `plan: draft` for plan; if it prints `"header": false`, run `set stage <plan|test>` and, for plan, `set plan draft`), and only after the user chooses it. For Plan continue with `/hewpin-plan`; for Test follow "Fresh session offer" in `hewpin-flow` with Test as the next stage, and enter `/hewpin-test` only when the shared steps say to go on.
- Applied AGENTS.md/docs edits and carried stubs are kept, not reverted; tell the user they enter the next review's diff.

## 4. Commit

Offer a local commit with the message drafted in step 3, in every tier. In a large task it also holds the fixes of the whole-branch review. Run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user "commit the work"`, then `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" commit --prepare` (it runs `git add` for the task's changes and lists the files). Tell the user in plain words following the rules file which files are added to the commit and that `git restore --staged <file>` leaves one out. If the output has a `left out of the commit:` block, say which folders are left out and why, and that `git submodule add <url> <folder>` makes a nested repo part of the commit. Show the message, and ask one question: commit these files with this message, or not. While the task still waits, save the answer with `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" save answer <<'HEWPIN_TEXT'`, an approval with the approved message word for word below it, then `HEWPIN_TEXT`; then run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume`.
- Approved → run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" commit <<'HEWPIN_COMMIT'` with the message on the next lines, then `HEWPIN_COMMIT`. It commits exactly what is in git's index and pushes nothing; approving the commit approves nothing else. Tell the user the commit id it prints.
- Declined → nothing is committed; the files stay in git's index.
- `commit --prepare` or `commit` refuses because the branch is blocked → follow `{{HEWPIN_HOME}}/prompts/blocked-branch.md`.
- It fails (a git hook or signing rejected the commit) → show git's error and run `await-user "commit failed"`, then ask: retry, skip (the changes stay added and the task goes on) or commit it yourself; save the answer with `save answer`, a retry with the approved message below it, then run `resume`. Never skip hooks on your own. Only when the user asks for it, warn as `{{HEWPIN_HOME}}/prompts/user-overrides.md` says, and after the yes record it as a decision while the task still waits, make that one commit with `commit --skip-hooks`, the message on stdin as before, and only then end the waits as that file says.
- The output names files a hook rewrote → tell the user which; their content changed after the review, so Review runs again before Close. Use "Fresh session offer" with Review as in Setup, then return to Done after Review passes.

## 5. Close

1. `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" set status done`.
2. `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" done` (removes this worktree's machine state; the task file moves to `tasks/completed/`).
3. Tell the user what was committed, or that nothing was and the changes wait in git's index, including any approved AGENTS.md/docs changes.

Never push or create the PR unless the user asks (`{{HEWPIN_HOME}}/prompts/remote-operations.md`): until then the PR description stays a draft. Never delete the task file.
