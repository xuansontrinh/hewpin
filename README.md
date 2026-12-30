# Hewpin

[![CI status](https://github.com/xuansontrinh/loopwright/actions/workflows/ci.yml/badge.svg)](https://github.com/xuansontrinh/loopwright/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Make your AI coding agent plan, test, build and review like a careful team. Hewpin installs that workflow into your repo: the agent asks you before it assumes, tests are written and locked before the code, a separate reviewer checks the result, and it commits only after you approve.

![Terminal recording: a goal typed into loopwright goes through Plan, Test, Build, Review and Done, up to the approved commit](docs/assets/demo.gif)

This example session shows the previous name, loopwright. Use the Hewpin commands below.

<details>
<summary>Read the same session as text</summary>

```text
> /loopwright-flow let users reset a forgotten password by email

Plan: you want a "Forgot password?" link that emails the user a reset link.
Is that right, and how much effort should the helper agents spend?
  1. Right, balanced effort (recommended): fits most tasks
  2. Right, thorough effort: slower, for risky changes
> 1
I read your repo. One choice is yours: how long should a reset link work?
  1. One hour (recommended): an old email is no use to a thief
  2. One day: people who read their email late can still use it
> 1
I also assume that a link works once, and that your mail service sends it.
Reply ok, or say what to change.
> ok
The plan is ready: 4 things the finished work must do. Shall I start?
> yes

Test: the tester wrote a test for each of the 4, before any code exists.
The tests are locked, so the implementer cannot change them.

Build: the implementer tried to edit a test. A hook stopped it:
  loopwright: test/reset.test.ts is a locked acceptance test.
  Ask the user before changing it.
It changed the code instead, and all tests pass.

Review: a separate reviewer found 1 blocking problem. The page says "no such
user" for an unknown email, so a stranger can find out who has an account.
Build: fixed. The page now gives the same answer for every email.
Review: the reviewer checked the fix, and the change passes.

Done: I suggest a new line for AGENTS.md, so the next task knows it too:
  "Sign-in pages never reveal whether an email has an account."
> add it
Commit these 6 files on the branch password-reset with this message?
  "Let users reset a forgotten password by email"
> yes, commit
Committed on your machine. I push or open a pull request only when you ask.
```

</details>

## Why

| A coding agent left alone | With Hewpin |
|---|---|
| guesses what you meant and builds on the guess | lists every assumption and asks you about the ones that matter |
| writes tests that fit its own code | has a separate tester write the tests first and lock them |
| grades its own work | has a separate reviewer check it, starting without the builder's explanations |
| forgets what you agreed once a long conversation is shortened | keeps your decisions in one short task file and reads them back |
| says "done" when it is not | cannot finish a build or review until the review passes |

## Quick start

You need Node 22.14 or later, npm, Bash and a git repository. Hewpin is not published yet. From this source checkout, build the CLI and try it in a fresh repository, not one with a loopwright install:

```bash
npm ci --ignore-scripts && npm run build || exit 1
HEWPIN_CLI="$PWD/dist/cli.js"
hewpin() { node "$HEWPIN_CLI" "$@"; }
repo=$(mktemp -d) && cd "$repo" && git init -q || exit 1
git -c user.name=Demo -c user.email=demo@example.com commit --allow-empty -m 'Initial commit' || exit 1
hewpin init
```

Then open Claude Code in the repo and type your goal:

```text
/hewpin-flow add rate limiting to the login endpoint
```

The agent first restates your goal for you to confirm. Then it reads your repo and asks you about the assumptions that matter. Nothing is built until you confirm the plan.

- **What the install changes**: it adds skills, subagents and hooks to the repo, with hook entries in `.claude/settings.json` and `.codex/config.toml`, and a local `.hewpin/` folder for settings and tasks. It never edits your `AGENTS.md`, `CLAUDE.md` or `.gitignore`. Commit the new files to share them with your team.
- **How to undo it**: run `hewpin uninstall`. It keeps files you edited and your tasks.

[Installation](docs/installation.md) lists the exact files, the flags and the install for all your repos (`--global`).

## How it works

1. **Plan**: the agent restates your goal, reads your repo and asks what it cannot know. Work beyond your goal is kept or saved as a stub for later, your choice. You confirm the plan.
2. **Test**: a tester writes tests from the plan, without seeing the code, and locks them. Small feature tasks skip this stage.
3. **Build**: an implementer writes the code that makes the tests pass. A hook stops it from editing a locked test.
4. **Review**: a separate reviewer runs your checks and reports what it can prove. Problems that normal use would run into go back to Build; you pick which minor findings to fix.
5. **Done**: the agent suggests lessons for your `AGENTS.md` and drafts the commit message. You approve each one, then the commit.

Each task's goal, decisions and review log live in `.hewpin/tasks/<date>-<HH-MM>-<title>.md` and the folder next to it. You can [pause a task](docs/workflow.md#pausing-a-task) and continue it later, and closed tasks move to `tasks/completed/`. [Workflow in detail](docs/workflow.md) has the charts, the path for large tasks and every point where Hewpin waits for you.

### Commands

Run a single stage, or the whole loop with `flow`. `flow`, `fix`, `triage` and `explore` start only when you type them. In Codex, use `$` instead of `/`; in pi, write `/skill:hewpin-flow`, and the other skills the same way.

| Command | Does |
|---|---|
| `/hewpin-flow` | Run or resume the whole loop, stopping wherever you must decide |
| `/hewpin-fix` | Fix a bug: a repro test is locked first, then the root cause is fixed |
| `/hewpin-triage` | Choose what to work on: suggests which issues matter most and which belong together |
| `/hewpin-park` | Capture work found mid-task as a startable stub, without growing the current task |
| `/hewpin-explore` | Understand an unfamiliar codebase: a verified walkthrough, written under `.hewpin/` |
| `/hewpin-tidy` | Clean up `AGENTS.md`, `CLAUDE.md` and the docs they link: you approve each change from one list |
| `/hewpin-plan` | Plan stage |
| `/hewpin-test` | Test stage |
| `/hewpin-build` | Build stage |
| `/hewpin-review` | Review stage |
| `/hewpin-done` | Done stage |

## How it compares

[superpowers](https://github.com/obra/superpowers), [Spec Kit](https://github.com/github/spec-kit) and [OpenSpec](https://github.com/Fission-AI/OpenSpec) also give a coding agent a process to follow. Hewpin is built around three things:

- **Rules that hold.** Hooks stop the agent from editing a locked test and from finishing without a passing review. A written instruction can be forgotten or argued away; a hook cannot.
- **Separate agents check the work.** The tester writes the tests without seeing the code. The reviewer starts blind and reports only what it can prove.
- **You decide.** The agent lists every assumption and asks you about the ones that matter, one at a time. It commits only after you approve.

**Already use one of them?** Keep it: Hewpin takes a spec or plan written with any of them and carries it through tests, build and review.

## FAQ

### Does it work in a repo I already have?

Yes. Plan first restates your goal, then reads your repo before it asks you about the code, and follows the repo's conventions and check commands. A session that uses no Hewpin command is left alone. If the codebase is new to you, `/hewpin-explore` writes a verified walkthrough of it.

### What does it cost in time and tokens?

More than asking an agent for the code directly, because separate agents write the tests and review the result. Two things drive the cost: the size of the task and its profile, which is how much effort the helper agents spend. You confirm both in Plan; see [effort profiles](docs/configuration.md#effort-profiles).

### Will it commit or push without asking?

No. It commits only after you approve, and by default only on a [working branch](docs/configuration.md#where-commits-are-made). It pushes, opens a PR or changes anything else on your remote only when you ask and say yes.

### Can I overrule a rule?

Yes, you have the final say. Insist on something a rule refuses, and the agent gives one warning: what could go wrong and a safer way. After your yes, it does what you chose.

### Which coding tools does it work with?

It is tested on Claude Code and used on real tasks in pi, and Codex support is work in progress. [Support by tool](docs/support.md) says what works in each and how to start.

### How do I remove it?

Run `hewpin uninstall` in the repo, or `hewpin uninstall --global` for a global install. [Update and uninstall](docs/installation.md#update-and-uninstall) says what it removes and what it keeps.

## Support

Tested on Claude Code and used on real tasks in pi. Codex support is work in progress. See [Support by tool](docs/support.md).

## Learn more

- [Installation](docs/installation.md): flags, files written, update, uninstall, worktrees.
- [Configuration](docs/configuration.md): models (also for one task only), fix rounds, cross-agent review, effort profiles (`lean`, `balanced`, `thorough`, `deep`; set with `--profile`).
- [Support by tool](docs/support.md): what works in Claude Code, Codex and pi, and how to start in pi.
- [Workflow in detail](docs/workflow.md): the full flow with charts: slices, the Plan and Review stages, and where it waits for you.
- [Enforcement and its limits](docs/enforcement.md): what the hooks block, and what they cannot.
- [Start a role from another tool](docs/headless-launch.md): the permission rules for running one role headless with `claude -p --agent`, launches on Codex and pi (WIP), and how to see denied calls.
- [Dogfood checklist](docs/dogfood-checklist.md): a manual end-to-end test run.

## Contributing

See [CLAUDE.md](CLAUDE.md) for the project layout and conventions, [writing documentation guidelines](docs/writing-documentation-guidelines.md) before editing docs, and [Releasing](docs/releasing.md) for maintainers.

## License

MIT
