# Support by tool

Tested on Claude Code and used on real tasks in pi. Codex support is work in progress.

After [installation](installation.md), sign in and open your tool at the repo root. In Claude Code, try `/hewpin-flow Add multiline chat`. In [pi](#pi), check your helper extension first. In [Codex](#codex), trust the project and approve hooks before you start.

This table covers interactive sessions. [Headless launches](headless-launch.md) run one role from another tool or script. A working helper launch is not evidence that a whole task works.

| Feature | Claude Code | Codex | pi |
|---|---|---|---|
| Skills install | Supported, tested | WIP: installed, not tested end-to-end | Supported, used on real tasks: reads `.agents/skills` |
| Subagents (scout, tester, implementer, reviewer) | Supported, tested | WIP: installed, not tested end-to-end | Supported, used on real tasks: `.pi/agents`; needs an extension that starts them (tested with TaskCrew) |
| Hook enforcement (locked-test guard, stop gate, context restore; on Claude Code also the question check and the compaction instructions) | Supported, tested | WIP: installed, not tested end-to-end | Supported, used on real tasks: as a pi extension, `.pi/extensions/hewpin` |
| Plain-words rules for messages to you | Supported | WIP: installed, not tested end-to-end | Supported: reads `.agents/skills` |
| Structured questions | `AskUserQuestion` | Plain-text fallback (numbered options) | Plain-text fallback (numbered options) |
| Codex as the reviewer instead of the Claude reviewer (falls back to Claude; see [`crossAgentReview`](configuration.md)) | Supported; untested on Windows, where a failure falls back to the Claude reviewer | Not applicable | Not needed: each helper runs on a model that `pi --list-models` lists, of any vendor, or on a Claude model through `claude` |
| Cross-agent review (an extra review through the `claude` program; see [`crossAgentReview`](configuration.md)) | Supported, tested | WIP: untested | WIP: untested |
| Global install | Supported, tested | WIP: installed, not tested end-to-end | Supported, used on real tasks: `~/.pi/agent` |

## pi

You need pi 1.11.0 or later. Whole tasks are run in pi with real models as part of Hewpin's own development, on Linux so far; macOS and Windows are not verified yet. The protections are also checked in the real pi with a scripted model.

- Start it with `/skill:hewpin-flow add rate limiting to the login endpoint`.
- pi starts the helper agents through an extension. Hewpin is tested with [TaskCrew](https://github.com/xuansontrinh/pi-extensions). Another extension works too when it starts a helper by name from an agent file, loads the extensions that file lists, and confirms this in answer to the `subagents:capabilities` event; check that yours does. Without such an extension, the workflow stops before the first helper.
- [Background waits](enforcement.md#background-waits-in-pi) need an extension that confirms it will resume the session. Extensions without this support, including older TaskCrew versions, keep the usual stop gate behavior. Hewpin checks the event in real pi with a temporary responder; TaskCrew's delivery is not yet verified with it.
- After a repo install, start pi in the repo's top folder and trust the project; otherwise [nothing is enforced](enforcement.md#pi-protections).
- Each helper runs on the model you name for it, from any vendor you are logged in to in pi. A Claude subscription does not work inside pi, so a Claude model needs a Claude API key, or runs through the [`claude` program](configuration.md#helper-models-in-pi). By default the scout, tester and implementer run on GPT Sol and the reviewer on GPT Astra. [Configuration](configuration.md#helper-models-in-pi) has a setup with Claude helpers to copy.

## Codex

Single helper agents were [started on the real Codex CLI 0.179.0](headless-launch.md#codex-launches-wip), but no whole task has run in a real Codex session yet. Expect rough edges.

- Start it with `$hewpin-flow add rate limiting to the login endpoint`.
- Approve the hooks via `/hooks` first; until then [they do not run](enforcement.md#codex-trust-step-wip).
