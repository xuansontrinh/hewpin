---
name: hewpin-flow
description: Use only when the user names this skill. Runs or resumes the whole Hewpin loop (Plan, Test, Build, Review, Done) for a task, stopping at every point where the user must decide.
disable-model-invocation: true
---
# Hewpin flow

Runs the stage skills in order for the confirmed tier and resumes where a task left off. Each stage's own SKILL.md is the authority for that stage.

## Setup

Before your first message to the user, read `{{HEWPIN_HOME}}/prompts/user-messages.md` and `{{HEWPIN_HOME}}/prompts/glossary.md` unless you already read them in this conversation, and write every message to the user by them, using one term for each idea.

When the user insists on something a Hewpin rule refuses, at any point, follow `{{HEWPIN_HOME}}/prompts/user-overrides.md`.

1. Run every Hewpin command from the worktree root: `cd -P "./$(git rev-parse --show-cdup)"`.
2. `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" dir` → `<hewpin>`. If it calls for `hewpin migrate`, relay the instructions and stop. `null` inside a git repo → no task has started here yet; `hewpin.mjs start` creates `.hewpin/` with the first task, so continue. Not a git repo → tell the user Hewpin must run inside a git repo, stop.
3. Hooks check: in a pi session, read `{{HEWPIN_HOME}}/prompts/pi-sessions.md` (the pi rules, for every step that depends on the tool) and do its check instead. Otherwise `grep -l "hewpin/hooks/" .claude/settings.json .codex/config.toml ~/.claude/settings.json ~/.codex/config.toml 2>/dev/null`. No match → warn the user once: "Hewpin hooks are not installed, so nothing stops the implementer from editing the locked tests, nothing keeps the agent from stopping with work unfinished (stop gate), and a shortened conversation loses track of the task (context restore); run `hewpin init` to install them." Continue unless the user objects. In Codex, hooks also need approval via `/hooks`.

## Resume

`node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" status`:
- Prints a task, and the user gave a new goal → the worktree is occupied: follow "Goal intake" below, and never continue the task or load it with `context main` unasked. Prints a task, and no goal or the goal is that task → continue it at once, without showing a list: run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" context main`: the starting context, with the next step, or the question still open (one with a saved answer is not asked again; check the stage's Setup for a recorded decision that settles it), the goal, settings, criteria, open work items, decisions, saved findings and handoff note; `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" show <id>…` prints a left-out item in full. Do not read the whole task file. It prints a long one in parts: run the command each part ends with until you have read all parts, before you go on. Continue with the next step it names (plan: `hewpin-plan` resumes the open plan; review: count rounds from the review log, which `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" log` prints).
  - A pending fresh session offer, its saved answer, or a switch the user already chose → use step 4 of "Fresh session offer" below with the stage already saved. Do not enter that stage until the wait is resolved. If context restore or starting context says no answer is needed, run `resume` as it directs and go on, without making the offer again. A saved answer to the plan proposal goes to Confirm in `hewpin-plan` first. If the preceding stage finished but the handoff has not run, take the shared steps before entering the next helper's stage.
- "no active task" → `grep -lE "^([^ ]+ )?status: active" <hewpin>/tasks/*.md`.
  - One or more files → ask the user which one (or a new task). For the chosen file, offer to rebuild state from it: `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" start tasks/<file>.md --base <base commit from its header>`, then `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" stage <stage from its header>`. Locked-test hashes are lost with the state: if the task already has acceptance tests and is past Test, tell the user; re-lock the test files named in its AC lines (`stage test`, `lock <files>`, then `stage <stage>`) only if the user confirms they are unchanged.
  - None, or the user wants a new task → continue below.
- Offer paused tasks only when no task is in progress here: the `paused` entries of `hewpin.mjs tasks` with `current: true`, the ones of this folder, each with its `reason`, next to the stubs, as continue or a new task instead. Never list completed tasks. Continue → "Pause and continue" below.
- Also list stubs parked by `/hewpin-park` (`status: proposed` in `hewpin.mjs tasks`, from any worktree; `grep -lE "^([^ ]+ )?status: proposed" <hewpin>/tasks/*.md` lists this worktree's). Offer each as start, drop, or a new task instead. Start → run `hewpin-plan` on it as in that skill ("Parked stubs"); a stub that sits in another worktree starts in a new worktree instead (`hewpin.mjs worktree "<title>" --stub <absolute path>`, then print the start command). Drop → run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" set status dropped --file <stub path>`, where the path is the stub's worktree from `hewpin.mjs tasks` + `/.hewpin/` + its task (`--file tasks/<stub>.md` only finds this worktree's stubs); never delete it.
- An `olderLayout` entry listed under this worktree is a task from before tasks were kept per worktree: offer `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" adopt <task>` to copy it and its state (with locks) in. Nothing moves or is deleted unasked.
- Nothing to continue or start from the list, or the user wants a new task → run "Goal intake" below for the user's goal, then start at Plan with the goal or spec path.

## Goal intake

A new goal, while open tasks may exist: `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" tasks` lists every worktree's open tasks (`inProgress`, each with its `goal` and `current`), the paused tasks (`paused`) and the parked stubs (`proposed`). Whether a task is related to the goal is your judgment; ask the user when unsure.

First step, before any question or message: if `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" status` shows this worktree's task in `build` or `review`, or in any stage with an `awaitingUser` (a question still open), run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user --aside "handing a new goal to a new worktree"` once, so the stop gate does not push this session into that task or spend its stop-block cap on any turn of this intake, and the open question is kept. Never run `resume` in goal intake: the wait clears when that task's own work resumes (its stage skill's `stage` call, `reopen` or `verdict`, or the `resume` after the answer to its open question), also when the user switches to continuing it.
- A related task in this worktree → ask whether to continue it. A paused one only while this worktree is free (`status` prints "no active task"), as "Pause and continue" says; otherwise say that it can be continued once this worktree is free. A related task in another worktree → do not start here; tell the user to continue it there and print the start command.
- Only unrelated tasks, and this worktree is free (`status` prints "no active task") → start the goal here.
- This worktree is occupied (`status` prints a task; the Plan stage counts) → say which task occupies it, suggest a new worktree, and never offer to close or shelve an unrelated task; never suggest pausing it either, because a task is paused only when the user asks. On yes, pass the goal on stdin through a quoted heredoc, so backticks and `$` in it stay text (pick a delimiter that does not appear alone on a line in the goal), then print the start command.
  ```bash
  node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" worktree "<title>" <<'HEWPIN_GOAL'
  <goal, exactly as the user wrote it>
  HEWPIN_GOAL
  ```
  It prints `{worktree, branch, base, stub, installMissing}`. Planning happens in the new session, from the stub, not here.
- `installMissing` true → the new worktree lacks the repo-mode install: say so and print `hewpin update` (run in that folder) before the start command.
- Start command, by tool: Claude `cd <path> && claude "/hewpin-flow"`; Codex `cd <path> && codex '$hewpin-flow'`; pi: see the pi rules. This session does not change directory; the user starts the new session.
- A question of this worktree's task was open before the intake, and `await-user --aside` did not say that this session does not work on the task → once the start command is printed, ask it again with the options `hewpin.mjs context main` prints (a running Codex review has no question, and a question with a saved answer is not asked again).

## Pause and continue

Pause a task only when the user asks for it, and never suggest pausing one for an unrelated task.

### Pause

Run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" pause '<reason>'`, the reason short and in single quotes, with each apostrophe written as `'\''`. The task file moves to `tasks/paused/` and this folder is free. When it lists uncommitted changes, it changed nothing: run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user --aside "uncommitted changes before a pause"`, which keeps a question already open, name the files in plain words and ask one question, how to shelve the changes:
- Stash them; `continue` puts them back. Leave this choice out for changes inside a submodule, a submodule moved to another commit or removed, or changes to Hewpin's own installed files, which `--stash` refuses. It also refuses, naming them, when an ignored file is where git would put a tracked file back. Run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume && node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" pause '<reason>' --stash` as one call.
- Commit them to a working branch. First run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" commit --check`: it always exits 0 and prints only `branch` and `reason`. `reason` null → the commit goes on `branch`; else make up a name for a new working branch from the task title, in lowercase with hyphens. Put that branch and the commit message, written by `{{HEWPIN_HOME}}/prompts/commit-and-pr.md`, into the question. While the task still waits, save the answer with `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" save answer <<'HEWPIN_TEXT'`, the answer on the next lines, then `HEWPIN_TEXT`; then run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume`. When `reason` was not null, run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" branch <name>`. Run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" commit --prepare`, then `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" commit` with the message on stdin through a quoted heredoc, then `pause` again without a flag. Changes inside a submodule are committed inside it first.
- A new worktree instead of pausing. Run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume`; this task stays in progress here, and the other goal goes to a new worktree as "Goal intake" says.
- Leave them in the folder. The question carries one warning: the next task in this folder sees these changes, and its checks and review include them. Run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume && node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" pause '<reason>' --keep-changes` as one call.

### Continue

Run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" continue <task>`, the `task` of its `paused` entry in `hewpin.mjs tasks`. It is refused while another task is active here. Tell the user what it prints:
- `stash`: `applied` → the stashed changes are back; `kept` → they were not put back, so say why and give the command, both as printed.
- A warning that the commit of the pause is no longer in the repository → say that the new commits cannot be listed.
- `baseMoved` → the task, still in its first Plan, now starts from the newest commit.
- Otherwise `branchChanged` (another branch is checked out than at the pause) or `newCommits` → run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user --aside 'after continue: <the other branch and the short ids of the new commits>'`, name them and ask one question: include that work in the review, switch branches first or, only when `continue` printed `canLeaveOut`, leave it out of the review. Without `canLeaveOut`, say in the question that it cannot be left out: the task had commits of its own before the pause, which would drop out of the review too (after the warning about the commit of the pause: Hewpin cannot tell whether it had). While the task still waits, save the answer with `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" save answer <<'HEWPIN_TEXT'`, the answer on the next lines, then `HEWPIN_TEXT`, and record it with `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" add decision --tag asked <<'HEWPIN_TEXT'`, the decision on the next line, then `HEWPIN_TEXT`, written and labeled as `{{HEWPIN_HOME}}/prompts/decision-labels.md` says; then run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume`.
  - Leave it out → run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" move-base --reason '<the decision in words>'` (each apostrophe in it written as `'\''`). The base commit moves to HEAD; the stage and an open question stay.
  - Include it → run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" keep-base --reason '<the decision in words>'` (apostrophes written the same way), with `--pulled` when some of the commits are pulled.
  - Switch first → run `git switch <the branch the user names; `from` of `branchChanged` when there is one>`, which takes uncommitted changes along; show the user a refusal.

Then go on as "Resume" says for a task in progress.

## Run

Follow each stage skill in turn (Claude Code `/hewpin-<stage>`, Codex `$hewpin-<stage>`, pi `/skill:hewpin-<stage>`):
- small feature: `hewpin-plan` → `hewpin-build` → `hewpin-review` → `hewpin-done`
- standard (and any fix): `hewpin-plan` → `hewpin-test` → `hewpin-build` → `hewpin-review` → `hewpin-done`
- large: `hewpin-plan` → for each slice in order: `hewpin-test` → `hewpin-build` → `hewpin-review` → then one whole-branch `hewpin-review` → `hewpin-done`
- A fix (`kind: fix` in the task file header; set by `/hewpin-fix`, or by Plan after the user agrees to run a bug-like goal as a fix) runs `hewpin-test` at every tier: a small fix is never built without a locked repro test, unless the user insists (see Gates). Large keeps its slice loop.
- Going back is the user's choice only: at a deviation, an undecided review finding, blocking findings in review that show the approach is wrong, a picked minor finding inside a locked test, or a fix the user raises at Done, run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" reopen <plan|test> "<reason>"`, with `--handoff check` for Test only and `--slice S<n>,S<m>` listing exactly the slices the go-back redoes (without the flag the state tool records the current slice, or the whole branch from Done; the flag replaces that default) (plan or test; accepted only after Build began; it sets the header `stage:` line, and `plan: draft` for plan; if it prints `"header": false`, run `set stage <plan|test>` and, for plan, `set plan draft`), then follow the stage skill it names, using "Fresh session offer" first for Test. Except at Done and when siblings are included, leave `--slice` out while `slice` in `brief` is `whole branch` (as for a picked minor finding inside a locked test), so the go-back stays on the whole branch. Locked tests may then be edited by the tester in Test and are re-locked.
- A failed review returns to `hewpin-build` and then `hewpin-review`, up to the task's fix-round cap. So do minor findings the user picks to fix after a final passing review, each time they pick some; when a picked one is inside a locked test, the task goes back to Test first, and when siblings are included too, one go-back to Plan covers both.

A "fresh session" answer (to Plan's question about the proposal, or to the offer below) ends the turn after the stage is advanced; the next session resumes from `status` and the starting context, as in Resume.

Exploring is not a stage of the loop: to understand an unfamiliar codebase before any task, the user runs `hewpin-explore` (`/hewpin-explore [folder]`).

Choosing what to work on is not a stage either: before a task, the user runs `hewpin-triage` (`/hewpin-triage [hint]`).

Cleaning up the instruction files is not a stage either: run `hewpin-tidy` (`/hewpin-tidy`) when the user asks for it.

Work found along the way that does not belong in the task goes to `hewpin-park` (`/hewpin-park`), which leaves the current task unchanged.

When a stage says to spawn the `hewpin-<role>` subagent, spawn the subagent and wait for its result; never do its work in this thread. After each stage, tell the user one line in plain words, following the rules file: what finished and what the next stage does for the user. A decision tagged `agent-decided` that was recorded in a stage after Plan also gets one line in the message that ends the stage, without a stop, so the user can object early.

## Helper models

Each helper (scout, tester, implementer, reviewer) runs on its configured model, or on the model the task names for it, and the reviewer's model also decides who reviews. When the user names a model for a helper of this task, at any point, save it with `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" set "<role> model" <name>` (`set "<role> model" --unset` goes back to the configured one). It applies from the next helper start, so run the `brief` or `model` call again before that start. A new task, a stub and `hewpin-explore` use the configured models: never copy a task's model lines to them.

The stage's `brief` call (`helper`, or `reviewer` for the reviewer) and `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" model <role> --tool <claude|codex|pi>` give the same answer: `cli`, the program that runs the helper; `model`, to pass at the start (none → pass none); `effort` (Codex only), to pass with it; `from` (`task`, `name` or `config`); `reason`, why a configured model was left out; `problem`, why a named model cannot run. `--tool` is `claude` on Claude Code, `codex` on Codex and `pi` in a pi session.

### A model that cannot run

The answer holds a `problem` (it then has no `cli` or `model`), the start rejects a model whose `from` is `task` or `name`, `codex-review` or `claude-run` returns an `error` for a model the task or the user named, or a reviewer on the task's model saves no findings → start no helper on another model in its place. Run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user "a model cannot run"` (in Plan before the task file exists, ask without it), tell the user why in plain words following the rules file, and ask one question: try again, name another model, or use the configured one. While the task still waits, save the answer with `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" save answer <<'HEWPIN_TEXT'`, on the next lines the role, the answer and, for another model or the configured one, the `set` command above that records it, then `HEWPIN_TEXT`, so a new session acts on it without asking again. Then run `resume`, joined with `&&` to that `set` command when there is one. Then run the `brief` or `model` call again and start the helper. Before the task file exists, run the `model` call with `--name <model>` for another model or `--configured` for the configured one, and save another model once the task file exists.

A configured model that the start rejects, or that `claude-run` returns an `error` for → start the helper without it and tell the user in one line.

## Fresh session offer

Use these steps at the handoff from Plan, Test, Build or Review, including repeat Review after a hand fix, a stale pass or a slice commit rewrite. Do not use them to retry a helper within unfinished Test, Build or Review. Record an approved go-back before taking these steps (`resume && reopen` when a wait is open, with `--handoff check` for Test). On a large task, save the notes (steps 1 and 2) whether or not it asks. Before switching immediately after Plan at any other tier, save Notes for Done and missing decisions (step 1), before step 3 for a proposal choice or before recording the switch in step 4 for a later offer. On resuming a saved handoff, start at step 4, not at steps 1–3.
1. Write up to five lines of things learned so far that Done may propose for `AGENTS.md`, chosen by `{{HEWPIN_HOME}}/prompts/instruction-files.md`: `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" section "Notes for Done" --append`, the lines on stdin through a quoted heredoc. Add any decision made in this conversation that the task file does not hold, with `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" add decision`, written and labeled as `{{HEWPIN_HOME}}/prompts/decision-labels.md` says. One missing from the Decisions part of `context main` can be listed under its `Left out` part, as replaced or for another slice, or as a one-time step: `show <id>…` prints it, and it is never added again.
2. Save the handoff note: `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" save note <<'HEWPIN_TEXT'`, the note, then `HEWPIN_TEXT`. It holds only what the task file, the code and git do not show: work in progress, failed attempts, environment quirks. At most 1,500 characters; it replaces the last one. If Plan saved it for the proposal, save it again only if it changed.
3. Use the next stage the caller names: after Plan, Build for a small feature and Test for every other task; Build after Test (the recorded return stage after a pull); Review after Build; Build after a failed Review, or as "After a pass" in `hewpin-review` says after a pass. Run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" stage <test|build|review|done> --handoff check`. Only at the handoff immediately out of Plan, if the proposal already chose where to continue, use `--handoff here` or `--handoff fresh` instead. If `reopen test` already moved the stage, use its output instead of running `stage` again. If either command prints `"header": false`, run `set stage <stage>`. The handoff records any required wait with the stage and prints `freshSession`: `ask`; `long`, whether `expectedTokensUsed` reaches 80% of `compactsAt`; the sizes in tokens, `currentTokensUsed` (the conversation now), `expectedTokensUsed` (by the end of the slice, or of Review on a task without slices) and `compactsAt` (where the tool compacts it); and, when the size cannot be read, `long: null` with the `reason` instead of the sizes.
4. When the next stage is Done, skip the offer and go on. If this is the handoff immediately out of Plan and the proposal already asked where to continue, reuse its answer below without asking again. Otherwise, when `ask` is false, go on without recommending or offering a switch.
   When `ask` is true and no choice was reused, the handoff has already done the work of `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user "fresh session offer"`. Do not repeat that command. Ask one question, continue here or in a fresh session, in plain words following the rules file. Explain the tradeoff: later turns re-read the conversation, but a fresh session rewrites the cache and can cost more when little work remains. When `long` is true, recommend switching in that question and give `currentTokensUsed`, `expectedTokensUsed` and `compactsAt` in tokens rounded to thousands (such as "203k"); when `long` is `null`, say that Hewpin could not read the size. End the turn; do not enter the next stage or start a helper until the choice is made or starting context says no answer is needed. On resume, use the rechecked sizes or unknown reason in starting context, not the numbers from the original question.
   On the reply, while the task still waits, record the choice ("Continue here" or "Fresh session") with `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" save answer` on stdin through a quoted heredoc. If the answer is already saved, do not ask or save it again.
   - Continue here → run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume` if the offer's wait is still open, then go on with the saved next stage without offering again.
   - Fresh session → if the switch is not already recorded, run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume && node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user "switching to a fresh session"` as one call. Tell the user what to type, by tool: Claude Code "`/clear`, then `/hewpin-flow`" (`/compact` keeps a summary). On Claude Code also offer a cheaper model: leave this session and run `claude --model sonnet "/hewpin-flow"` in the same folder; subagents keep their configured models, or the ones the task names, and a role whose model is `inherit` follows the session model. Codex: start a new session and run the flow; pi: see the pi rules. End the turn. If the user instead continues in the same session, run `resume` and continue with the next stage without offering again.

## Gates: stop and wait for the user

- the goal restatement and the effort profile (one prompt) before the scout, each high-impact question, the keep-or-stub question for work beyond the goal (right after an answer that widens the task, and once in the proposal), the "run this as a fix?" question for a bug-like goal, the low-impact batch, and one question about the proposal, which also confirms the plan;
- the slice commit question after a large-tier slice review passes (commit the files added to git's index with the shown message, or not);
- the fresh session offer before Test, Build or Review when the conversation is long, or when its size is unknown on a large task before the final pass (`stage` prints `ask: true`);
- the question how to shelve uncommitted changes, when the user asks to pause a task that has them (stash, commit to a working branch, a new worktree instead of pausing, or leave them in the folder after one warning);
- the question after a continued task finds another branch or new commits in a later stage (include that work in the review, switch branches first or, only while the task has no commits of its own, leave it out);
- the new-branch question, when a commit is refused on a blocked branch (create a working branch and commit there, commit on the blocked branch anyway after one warning, or skip the commit);
- the commit-failed question, at a slice or at Done, when a commit fails (retry, skip, or commit it yourself);
- the question before a push, a PR or any other operation on the remote that the user asked for, at any point and also after a task is closed: do it only after a yes (`{{HEWPIN_HOME}}/prompts/remote-operations.md`);
- in a pi session, before the first helper: whether to go on when helpers would be unprotected, and the stop when no tool starts them;
- tester `Uncovered`/`Needs` items and implementer `Deviations`;
- a helper model named by the task or the user that cannot run, that the tool rejects, or whose review or `claude-run` run fails, before a helper starts in its place (try again, name another model, or use the configured one);
- a blocked check that cannot run on the host either, in Test, Build or Review (make it runnable, or go on without it);
- a tester, implementer or reviewer that could not load its starting context: the user sees the reason and deals with the cause before it is started again;
- a missing task file, when the starting context says so: the user restores it before the task goes on;
- the moved-branch question at the start of Build and Review, when the branch has new commits, at least one already on the upstream branch that the state tool did not commit (pulled commits, or this task's own);
- fixes: the no-repro gate (no locked repro test: provide evidence, find the faulty unit, or stop; never continue without one unless the user insists, after one warning) and, after the final passing review (whole-branch for large), the sibling gate (include siblings in this fix or list them as follow-ups), in one prompt with the minor findings question when there are both;
- each undecided review finding, each blocking finding Review doubts (fix or dismiss), the go-back-or-patch question when the reviewer's advice or Review's own check says blocking findings show a wrong approach (back to Plan, or patch), and the fix-round cap being reached (raise it, fix by hand and then Review again, accept the findings left, or back to Plan);
- the minor findings question, after every final passing review (whole-branch for large) that has new minor findings: which of them to fix now; the ones not picked become follow-ups;
- going back from Done: when the user says at a Done question that something needs fixing, the question back to Plan, back to Test, or stay in Done;
- the offer at Done to run `hewpin-tidy`, when the instruction files pass a size limit (run it now, or not);
- in `hewpin-tidy`, the approval of its list of entries to keep, move, turn into a check, merge or delete (all changes, some or none);
- in `hewpin-triage`, which issues are meant (Hewpin's own tasks, GitHub issues or another tracker), unless a hint makes that clear, and what to read instead when it cannot read them;
- in `hewpin-triage`, which suggestion to work on, or none;
- each AGENTS.md / docs change, the commit message and PR draft, and the commit question at Done (commit with that message, or not);
- the warning and yes when the user insists on something a Hewpin rule refuses, at any point (`{{HEWPIN_HOME}}/prompts/user-overrides.md`).

In Test, Build, Review and Done (the commit questions, going back), run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user "<reason>"` before asking, save the answer while the task still waits, and only then run `resume`, as those skills say (at the fix-round cap the answer decides what ends the wait); otherwise the stop gate pushes you past the gate. Never answer a gate yourself or treat silence as approval. Commit only through the commit steps in Review and Done or the commit under "Pause", after the user approves. When the user asks for a push, a PR or anything else that writes to the remote, follow `{{HEWPIN_HOME}}/prompts/remote-operations.md`; never do one unasked.
