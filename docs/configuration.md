# Configuration

Want a closer review of a risky change? Choose `thorough` when Plan asks. For one task, you can also [name a reviewer](#models-for-one-task) without editing `.hewpin/config.json`. To change the installed default for helper effort, run `npx hewpin update --profile thorough`.

For a typo, a direct edit is faster. A [profile](#effort-profiles) changes how hard helpers work, not the number of questions, tests or reviews. Your [tier](workflow.md#overview) determines whether a feature gets a separate tester.

## Settings and defaults

`.hewpin/config.json` is created with these defaults (by `init`, or by the first task start) and never overwritten. `init` and `update` render the Claude Code model settings into the generated agent files. After editing those settings, run `npx hewpin update` (add `--global` for a user-wide installation). The Codex and pi helper models are read at each helper start.

Global installs read `~/.config/hewpin/config.json` if you create it (it is optional and not written by `init --global`): its Claude Code model settings go into the global agent files, and it seeds the `config.json` of each repo's new `.hewpin/`.

```json
{
  "maxFixRounds": 3,
  "crossAgentReview": "codex",
  "docsDir": "docs/agents",
  "protectedBranches": [],
  "models": {
    "claude": { "scout": "opus", "tester": "sonnet", "implementer": "sonnet", "reviewer": "opus" },
    "codex":  { "scout": "inherit", "tester": "inherit", "implementer": "inherit", "reviewer": "astra" },
    "pi":     { "scout": "sol", "tester": "sol", "implementer": "sol", "reviewer": "astra" },
    "crossAgentReviewer": { "claude": "opus", "codex": "astra" }
  }
}
```

- `maxFixRounds`: default fix-round cap; Plan may propose a lower one per task.
- `crossAgentReview`: `"off"`, `"codex"` or `"claude"`; the default for new installs is `"codex"` (an existing `config.json` keeps the value it has, and a missing key counts as `"codex"`). On Claude Code, `"codex"` makes Codex write the review verdict instead of the Claude reviewer when the Codex CLI is installed and `codex doctor` shows credentials and the provider fine; otherwise the Claude reviewer runs as a fallback, and so it does for a pass where Codex fails, times out (20 minutes), or returns invalid output. Codex reviews in the same worktree as the Claude reviewer, in a workspace-write sandbox with network access on, so check commands work. Hewpin compares the same per-file list as the review fingerprint (files that differ from the base commit, by content, including files inside submodules and nested repos), the task file, and the state's stage, base commit, locked tests and verdict before and after the run; if Codex changed any of them its verdict is dropped, the changed files are shown by their path from the repository root, and the Claude reviewer reviews that pass instead. Files git ignores, such as build output, are not compared. Each review log round line names the reviewer that ran. A reviewer model that a task names (see [Models for one task](#models-for-one-task)) replaces this setting for that task: there is exactly one reviewer, with no extra Claude pass and no fallback to another model. On Codex and pi, `"codex"` adds no extra pass. On all three tools, `"claude"` runs the same reviewer prompt headlessly through the [`claude` program](headless-launch.md), and a failing verdict from either reviewer blocks. A missing or failing CLI in that headless pass is skipped with a note in the review log.
  - Network access is on inside the sandbox for the Codex review run, because the sandbox's network block also stops Node from reading the output of a program it starts, which fails tests that pass outside it. The risk: a command Codex runs during the review can send what it reads over the network; where it can write stays limited by the sandbox. The setting is passed for that run only: it overrides `sandbox_workspace_write.network_access` in your Codex config, and your config file is not changed. A check the sandbox still blocks is run outside it before the review can pass (see [Review, step by step](workflow.md#review-step-by-step)).
- `models.crossAgentReviewer.codex`: the model Codex uses as the reviewer on Claude Code; the default is `astra`. A family name without a version (`astra`, `sol`, `terra`, `luna`) means the newest visible model of that family that `codex debug models` lists, so a newer astra model is picked up with no config change. A full model name such as `gpt-6.2-astra` is a pin: it is used as named when listed (even when a newer one is listed), which benchmarking needs. A pin that Codex no longer lists falls back to the newest listed model of its own family, and the Claude reviewer reviews instead (with the reason in the review log) when the family has no listed model. An install that wrote `gpt-6.2-astra` keeps it, because `update` never rewrites `config.json`: change it to `astra` to follow the newest model. `inherit` keeps Codex's own default model and checks nothing. The reasoning effort is the profile's reviewer effort, or the nearest lower one the chosen model supports.
- `models.codex.<role>`: the model of each Codex helper agent (scout, tester, implementer, reviewer); the default is `astra` for the reviewer and `inherit` for the scout, tester and implementer. It takes the same family names and pins as `models.crossAgentReviewer.codex`. The installed `.codex/agents/*.toml` files name no model and no effort, because in Codex a line there wins over what is passed at the start: the state tool looks the name up at each helper start and the session passes the model and the effort, so a newer model and a changed setting need no `update`. `inherit` passes no model. When Codex is missing, `codex debug models` fails, or the family has no listed model, the helper starts without a model, on the main session's one. A Claude name for the reviewer, such as `opus`, runs the review through the [`claude` program](headless-launch.md), installed and signed in; when that cannot run it, the reviewer starts in Codex without a model and you are told why. Codex's sandbox stops `claude` without network access, so the session asks to run it outside the sandbox.
- `models.pi.<role>`: the model of each pi helper agent. A family name means the newest model of that family; see [Helper models in pi](#helper-models-in-pi).
- `protectedBranches`: branch names, such as `release` or `develop`, where Hewpin does not commit unless you choose to after a warning (default `[]`; a missing key counts as `[]`). See [Where commits are made](#where-commits-are-made).
- `docsDir`: where Done and `/hewpin-tidy` put longer standards docs linked from `AGENTS.md`.
- `models`: per tool and role; tool-native aliases or full IDs, or `inherit` (the session model). Effort is not configured here: it comes only from the profile (see below). Old `models.<tool>.effort` and `models.crossAgentReviewer.effort` keys are ignored, with no validation and no error. Editing generated agent files directly counts as a user modification and is kept on update.

## Helper models in pi

`models.pi` names one model for each helper agent:

- A family name, such as `sol`, `astra`, `opus` or `fable`: the newest model of that family that `pi --list-models` lists. It is looked up in the session each time a helper starts, so a newer model needs no config change and no `update`. When several providers offer that model, the main session's provider is used.
- A full model name, such as `openai/gpt-6.3-astra`: used as written. A full Claude name is looked up in pi's list first, like a family name.
- `inherit`: the main session's model.

A Claude name that `pi` does not list runs through the `claude` program, see below. Otherwise, when `pi` lists no model of a family in `models.pi`, that helper uses the main session's model, so the shipped default also works without GPT models. The model and the effort are passed with each helper start when the tool that starts helpers takes them. The installed `.pi/agents/*.md` files name no model, so a changed model needs no `update`, and a helper started without one runs on the main session's model.

For Claude helpers, with Opus for the scout, tester and implementer and Fable for the reviewer, put this into `.hewpin/config.json`:

```json
{
  "models": {
    "pi": { "scout": "opus", "tester": "opus", "implementer": "opus", "reviewer": "fable" }
  }
}
```

In an existing file, change or add only the `pi` line under `models`.

A Claude subscription does not work inside pi: it works only in Claude Code and Anthropic's own apps ([legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)). So there are two ways to use Claude models in pi:

- A Claude API key: `pi --list-models` then lists the Claude models, and pi runs the helpers itself.
- The `claude` program, installed and signed in: Hewpin runs each helper whose Claude model pi does not list through it ([what such a run may do](headless-launch.md)).

With neither, a helper with a configured Claude name uses the main session's model and you are told why.

Picking a pi helper's model is not tested on Windows; when the lookup fails there, the helper uses the main session's model. A run through `claude` is not tested on Windows either.

## Models for one task

Tell the agent “let Fable review this task” or [set up the state tool](installation.md#run-the-state-tool) and run `node "$HEWPIN" set "reviewer model" fable` while the task is active. To switch back to the configured model, run `node "$HEWPIN" set "reviewer model" --unset`.

A task can name a model for each helper agent, used in place of the configured one in every stage and session of that task. The settings are `scout model`, `tester model`, `implementer model` and `reviewer model`, one model name each, written at the top of the task file. A change applies from the next helper start. `config.json` and other tasks stay unchanged: a new task, a stub and `/hewpin-explore` use the configured models.

The names that work depend on the tool of the session:

| Session | Names that work |
| --- | --- |
| Claude Code | `opus`, `sonnet`, `haiku` or `fable` for each helper; for the reviewer also an OpenAI family or full name, which makes Codex the reviewer (Codex installed and signed in) |
| Codex | an OpenAI family or full name that `codex debug models` lists; for the reviewer also a Claude name, run through the `claude` program (installed and signed in) |
| pi | a family or full name that `pi --list-models` lists; a Claude name pi does not list runs through the `claude` program (installed and signed in) |

`inherit` means the main session's model, which Claude Code cannot pass to a helper. When the named model cannot run, the tool rejects it, its run through `codex` or `claude` fails, or a review on it returns no valid verdict, Hewpin starts no other model in its place, says why, and asks you to try again, name another model or use the configured one.

## Where commits are made

Hewpin commits locally, at the end of a slice of a large task and at Done, on a working branch unless you choose otherwise. `hewpin.mjs commit --prepare` and `hewpin.mjs commit` refuse on a blocked branch by default, before anything is added to git's index, and name the branch, the reason and a suggested branch name. A branch is blocked when it is:

- a detached HEAD;
- `main` or `master`;
- the remote's default branch, read from `refs/remotes/origin/HEAD` (not checked when there is no remote or no `origin/HEAD`);
- named in `protectedBranches`;
- protected on GitHub: the `gh` CLI reports a branch protection rule or an active ruleset rule that stops direct changes to it (pull request, update, required status checks, required deployments or merge queue). Rules that only block deletion, force pushes or unsigned commits do not count. Each `gh` request has a limit of about 10 seconds. A missing or signed-out `gh`, no network, or a remote that is not on GitHub skips this check, and the other rules decide.

A refused commit gets one warning with the reason, and you choose a new branch, committing on the blocked branch anyway, or skipping the commit. Only when you choose to commit there does the agent add `--on-blocked-branch` to `commit --prepare` and `commit`. To check without changing anything, [set up the state tool](installation.md#run-the-state-tool) and run `node "$HEWPIN" commit --check`. It prints the current branch and why it is blocked (`null` on a working branch).

## Effort profiles

Efforts per role (scout / tester / implementer / reviewer); profiles never change models:

| Profile | Efforts | Use for |
| --- | --- | --- |
| `lean` | low / low / low / medium | trivial or mechanical changes |
| `balanced` | medium / medium / medium / high | most tasks (default) |
| `thorough` | high / high / high / high | cross-module or risky work |
| `deep` | xhigh / xhigh / xhigh / xhigh | major refactors, complex redesigns |

On `lean` and `balanced` the reviewer sits one step above the others: the implementer has acceptance tests to work from on standard and large tasks, and review is the last independent check. `thorough` ties at `high` for all four roles. In a [replay of past reviews](benchmarking.md#replay-of-past-reviews), `xhigh` cost about twice as much for the same correctness findings. That's a sample, not a prediction for your repo.

On Claude Code, Plan recommends a profile per task in the goal restatement prompt, you confirm it, the scout runs at the profile chosen before it, and it is written as `profile:` in the task file; each subagent spawn passes that `effort` (falling back to the agent file's effort if the spawn rejects it), and Codex as the reviewer and the headless cross-agent reviewer follow the profile's reviewer effort. `--profile <name>` on `npx hewpin init` or `npx hewpin update` sets the install-time default (recorded in the manifest, reused by `update`, used by Plan's fallback); there is no `profile` config key, `--profile` never writes `config.json`. To change the installed profile, run `npx hewpin update --profile <name>`. The Codex helper files hold no effort: a Codex session passes the task's profile effort at each helper start, lowered to one the model supports (Codex support is still WIP). In pi the task's profile applies as on Claude Code when the tool that starts helpers takes an effort; otherwise the agent file's effort applies.

Caveat: profiles control subagents only. Your main-thread effort (Plan, and the orchestration of every stage) is whatever you set for the session, for example with `/effort`.

- Plan runs in your main thread, so it uses your session's model. Start the session on the model you want for planning.
