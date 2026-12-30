# CLAUDE.md

Guidance for Claude Code (claude.ai/code) in this repo.

## What this is

Hewpin: local CLI (`node dist/cli.js` after build). Installs a Plan → Test → Build → Review → Done agent workflow (skills, subagents, enforcement hooks) into a git repo or user home. Tested on Claude Code and used on real tasks in pi; Codex is WIP. Zero runtime deps; Node >= 22.14, ESM, TypeScript.

Keep the package private during rollout. Follow [the release checklist](docs/releasing.md) before any publication. Test migration only in disposable repositories and isolated homes, never on a running task.

## Commands

```bash
npm run build       # tsdown → dist/cli.js
npm run typecheck   # tsc --noEmit
npm run format:check # prettier --check; `npm run format` rewrites
npm test            # pretest builds first, then vitest run
npx vitest run test/cli.test.ts   # single file (build first)
npx vitest run -t "is idempotent" # single test by name
npm run dev -- init --dry-run     # build and run CLI on cwd
npm run check:cost  # compare the size and run time of instructions and command outputs with main, no model
npm run check:pi -- --subagents <path>  # check the protections in the real pi (needs pi and the TaskCrew extension)
```

Unit tests import `src/`. E2E tests spawn `dist/cli.js` in temp git repos; hook tests spawn `content/hooks/*.mjs`. Rebuild before running vitest directly, or e2e uses stale output.

ESLint is dropped until typescript-eslint supports TypeScript 7 (typescript-eslint#10940; tracked in #20).

## Architecture

- `content/` — **the product.** Copied verbatim (`{{HEWPIN_HOME}}` templated) at install; shipped in package `files`.
  - `skills/hewpin-{flow,plan,fix,test,build,review,done,park,explore,tidy,triage}/SKILL.md` — stage behavior; `flow` and `fix` run the stages, `park`, `explore`, `tidy` and `triage` stand beside them.
  - `agents/<role>.md` — one Claude-format source per role; `src/generate/agents.ts` renders `.claude/agents/*.md`, `.codex/agents/*.toml` and `.pi/agents/*.md` with models from config (the Codex and pi files name none).
  - `pi/` — the pi extension: `index.js` for a main session, `<role>.js` for a helper, both through `protections.mjs`, which connects pi's events to the hook scripts, hands bash the size pi reports for the conversation and decides nothing itself. `changed-file.mjs` finds the file pi's `edit` and `write` change, as pi does; `helper-files.mjs` finds the agent files its helpers start from, as the TaskCrew extension does.
  - `hooks/*.mjs` — plain Node, no build: `guard-locked-tests`, `stop-gate`, `reinject-context`, `precompact-instructions` (Claude Code only: tells compaction what to keep while a task is active), `plain-questions` (Claude Code only: sends an `AskUserQuestion` question back for a rewrite when it holds a task id the task file defines outside brackets or backticks; lets it through after 2 denials in a row), `lib.mjs`, `probe.mjs` (starts one child process and prints what comes back: the proof that a sandbox blocks a check), `task-file.mjs` (pure text edits behind the writer commands), `task-folder.mjs` (reads and writes the main file and the task folder as one text, and moves a task between `tasks/`, `paused/` and `completed/`), `claude-run.mjs` (the readiness check, permission rules and output of a helper `hewpin.mjs claude-run` starts through `claude`), `context.mjs` (the starting context `hewpin.mjs context <role>` prints), `conversation.mjs` (how full the conversation is, for `hewpin.mjs stage` and `conversation`), `instruction-files.mjs` (the size report `hewpin.mjs instructions` prints) and `hewpin.mjs` (state tool the skills call; each stage's Setup reads it in one `hewpin.mjs brief <role>` call; `start`, `set`, `add`, `mark`, `edit` and `section` write the task file, and `stage`/`reopen` its header). The hooks act only in working sessions and helpers (`hooksAct`). Fail open; exit 0 silently under `HEWPIN_HOOKS=off`. `hewpin.mjs start` creates a missing `.hewpin/` (global installs, fresh clones) from `hooks/default-config.json`; a test pins it equal to `DEFAULT_CONFIG` in `src/core/config.ts`.
  - `prompts/blocked-branch.md` — what to do when a commit is refused on the current branch.
  - `prompts/commit-and-pr.md` — rules for commit messages, PR descriptions and issue text drafted at Done and Review.
  - `prompts/decision-labels.md` — how Plan writes and labels a decision.
  - `prompts/glossary.md` — one term for each idea; `GLOSSARY.md` at the root is a copy of `content/prompts/glossary.md`.
  - `prompts/instruction-files.md` — how an entry of the instruction files is chosen, placed and cleaned up, for Done, the notes for Done and `hewpin-tidy`.
  - `prompts/pi-sessions.md` — how the main thread does the steps that depend on the tool in a pi session; it names no tool of any one pi extension. Only pi sessions read it, so pi rules go there, not into the skills.
  - `prompts/remote-operations.md` — how the main thread does a push, PR or other remote operation the user asks for (written instructions only, no hook).
  - `prompts/standards.md` — code standards the tester, implementer and reviewer share.
  - `prompts/user-messages.md` — how the main thread words messages to the user.
  - `prompts/user-overrides.md` — how the main thread overrules a rule when the user insists (one warning, a yes, that one case); every skill points to it.
  - `prompts/reviewer.md`, `schemas/verdict.json` — reviewer procedure and verdict schema; both also serve headless cross-agent review.
- `src/cli.ts` — `node:util` `parseArgs` dispatch to `src/commands/{init,update,migrate,uninstall}.ts`. `migrate` previews all worktrees together or the global install separately; `src/install/migration-plan.ts` checks ownership, `src/core/migration.ts` applies the move and `src/core/recovery.ts` keeps the recovery copy and lock.
- `src/core/` — `targets.ts` (repo vs global paths; each worktree keeps its own tasks and state in `.hewpin/`. See [worktree install records](docs/installation.md#worktrees) for shared settings, local manifests and bare repositories). `config.ts` (`DEFAULT_CONFIG`), `manifest.ts` + `writer.ts` (hash manifest; writes idempotent, honor `dryRun`, keep user-edited files).
- `src/install/` — `install.ts` orchestrates; `claude-settings.ts` merges hooks into JSON; `hook-wiring.ts` lists the hooks each tool gets; `codex-config.ts` upserts the `# BEGIN/END hewpin` TOML block; `symlink.ts` handles `.claude/skills`; `hewpin-dir.ts` scaffolds `.hewpin/`.

## Topic pages

Each page holds the rules for one topic. Read every page that matches your change before you start it.

- Read `docs/agents/skills-and-gates.md` when you change a skill, add a step, question or user gate to one, write a command into a skill or doc, or change how `content/agents/implementer.md` handles work items.
- Read `docs/agents/task-files.md` when you change what a task file or task folder holds, how it is read or written, or a skill step that does so.
- Read `docs/agents/state-tool-and-hooks.md` when you change `content/hooks/` or `content/schemas/`, add a command or flag to the installer, write a `hewpin.mjs` call into a skill, or write code or tests that handle paths, git output, stdin or Windows.
- Read `docs/agents/tests.md` when you add or change a test, refactor code, or `tsc` is missing after an install.
- Read `docs/agents/codex-review-and-models.md` when you change the Codex review, `content/prompts/reviewer.md`, model or effort settings or a command a role runs, or measure token cost or a permission rule.
- Read `docs/agents/pi.md` when you change `content/pi/`, how pi files are installed, or a hook script they run.
- Read `docs/agents/wording-and-docs.md` when you change wording in `content/`, `README.md` or `docs/`, a CLI flag, or code or tests that rely on external documentation.
- Read `docs/agents/installer-and-worktrees.md` when you change `src/`, remove a file from `content/`, run `update` or `init` in this checkout, make sample files for the user, or run a task in a separate worktree (always start a new session in the worktree).
- Read `docs/agents/ci-and-releases.md` when you change `.github/`, need a CI run before a pull request, or release; and `docs/ci-test-times.md` before you change how CI runs the tests or how they build repositories.

## Conventions

- For every change under `content/`, run `npm run check:cost` before Review and explain any growth it shows in the pull request. For a wording change that may affect an agent's reasoning, also run the benchmark with a model (docs/benchmarking.md).
- Content phrase assertions live in `test/content.test.ts`, `test/agents.test.ts` and many other test files: search `test/` for the wording. Change them with any `content/` wording change.
- Commits and PRs made in this repo follow `content/prompts/commit-and-pr.md`: short, plain, no task ids.
- Work found along the way that does not belong in the task becomes a GitHub issue in this repo (`gh issue create`, text on stdin through a quoted heredoc, written by `content/prompts/commit-and-pr.md`), not a `/hewpin-park` stub: a stub lives only in one checkout's ignored `.hewpin/` and nobody else sees it. This rule is for Hewpin itself only; `content/` keeps Park for every other repo. Plan's keep-or-stub question follows it too: in Hewpin itself, a part split off from the goal becomes a GitHub issue, not a stub.
- We dogfood Hewpin while developing it, so every task in this repo is also a test of Hewpin: its maintainer and the agent running it are both its main users. Whenever something is not right while you work on any task (a stage, message, command or instruction that is confusing, wasteful, wrong or missing), file a GitHub issue for it as above, even when you found a way around it, and go on with the task. When the problem is directly related to what the task changes, you may ask the user first whether to extend the task's scope to fix it now; file the issue when they say no.
- Before filing a GitHub issue in this repo, list all of its issues, open and closed (`gh issue list --state all --limit 1000`), and look for the same problem: comment on or reopen a match instead of filing a duplicate, and name a closely related issue in the new issue's text. This keeps duplicates out and helps triage.
- Label each new GitHub issue with one type (`bug`, `enhancement` or `maintenance`), plus `harness:<tool>`, `area:<topic>` and `rare-case` where they fit; pick from `gh label list`, and create a new `harness:` or `area:` label only when no existing one fits.
- Run one full `npm test` at a time: two suites at once (parallel reviewers, a second worktree) make the 5-second test timeouts fail and look like real failures.
- The user has the final say: a rule in `content/` that would refuse something the user explicitly asks for gives one warning (what could go wrong, a safer way) and then does it after a yes. Only rules against acting on the agent's own initiative, and refusals that keep the task records correct, stay absolute. The shipped rule lives once in `content/prompts/user-overrides.md`; every skill points to it (a new skill too), and its test phrases live in `test/user-overrides-content.test.ts`.
- Files under `content/` ship to every user's repo: never write "this repo" in them to mean Hewpin; write "Hewpin itself".
- When a change makes a rule cover a new case (such as whole-branch work next to slices), search all of `content/`, `docs/`, `README.md` and `CLAUDE.md` for sentences that describe only the old case, and fix them in the same change before Review: otherwise each review finds one more.
- Task ids (AC, D, S and similar shorthands) live only in the task file. Never write them into tests, code, comments, commit messages or PR descriptions; name tests by behavior.
- When dogfooding Hewpin here, acceptance tests go in new test files; never lock shared files like `test/content.test.ts` or `test/init.test.ts`: a lock covers the whole file and blocks later phrase-assertion edits.
- A Hewpin task in this repo runs on the installed copy (global: `~/.config/hewpin`), not `content/`: new `hewpin.mjs` commands or skill changes reach tasks only after `npm run build` and `node dist/cli.js update --global` (or the repo-mode `update`). Update before starting a task too: an older installed copy lacks main's commands (for example `accept-locks`), and its skills differ from the ones the task changes. `update --global` asks y/N before it writes: without an answer it changes nothing and still exits 0, so check that the installed files changed.
- `AGENTS.md` is a symlink to `CLAUDE.md`: edit `CLAUDE.md` only. `sed -i` or bulk replace on `AGENTS.md` turns the link into a regular file; exclude it or use `--follow-symlinks`.
- `npm run format:check` and `npm run typecheck` both cover `test/`: run `npm run format` and `npm run typecheck` before `hewpin.mjs lock`. A later format rewrites locked tests and breaks their hashes, and a type error in a locked test cannot be fixed without a reopen.
- Hook scripts (`content/hooks/*.mjs`, `hewpin.mjs` included) are tried out by hand only in a throwaway repository: run in this checkout, they change the state of the running task.
