# Hewpin in a pi session

For the main thread in a pi session: how to do the steps that depend on the tool. A helper is a `hewpin-<role>` subagent, or a run of that role through the `claude` program ("A helper through `claude`").

## Check the protections

Once per conversation, before the first helper at the latest, run `echo "$HEWPIN_PI"`:

- Not set → Hewpin's protections are off in this session. Warn the user once: "Hewpin's protections are not loaded, so nothing stops the implementer from editing the locked tests, nothing keeps the agent from stopping with work unfinished (stop gate), and a shortened conversation loses track of the task (context restore)." Continue unless the user objects. Name the possible causes, each with its fix, after which pi has to be started again:
  - pi was not started in the repository's top folder, the only place where a repo install protects → start it there.
  - The project is not trusted in pi → `/trust`. Name this one only when these skills come from a global install (`~/.config/hewpin`) and the repository has its own install: without trust, pi does not load a repo install's skills either.
  - The protections are not installed, or Hewpin was installed with `--no-hook` → `hewpin init` without `--no-hook`, and with `--global` for a global install.
  - `HEWPIN_HOOKS=off` is set where pi was started → start pi without it.
- Not set, `helpers-unconfirmed` or `helpers-unprotected: <agent files>` → helpers may run without their protections. For the last one, name the listed files to the user: helpers start from them, and they do not load the protections. Before the first helper, ask the user whether to go on with unprotected helpers: go on, and nothing stops a helper from editing the locked tests; or stop, fix the cause and start pi again. Recommend to stop. The fix to name: not set → the one above that fits; `helpers-unconfirmed` → update the extension that starts helpers, or install one that loads an agent file's `extensions` and confirms this in answer to the `subagents:capabilities` event; `helpers-unprotected` → for each file the one that fits:
  - Hewpin was installed with `--no-hook`, or the list says "no agent file" → `hewpin init` without `--no-hook`, and with `--global` for a file in the home folder.
  - `helpers-unprotected` names a file the user wrote or edited, which an install leaves as it is → add `../extensions/hewpin/<role>.js` to the list under `extensions` in that file (the path starts at the file's folder), or `~/.pi/agent/extensions/hewpin/<role>.js` when only a global install is there.
- `helpers-protected` → both are on; say nothing.

With an active task, the question about unprotected helpers needs a wait, or the stop gate pushes you on:

1. Before the question, run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user --aside "unprotected helpers"`, but not again when `awaitingUser` in `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" status` is already that (an earlier session ended before the wait did).
2. The user goes on → run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" resume`.
3. The user stops → say how to fix the cause and end the turn without `resume`: the wait stays open. Run `resume` once the check prints `helpers-protected` or the user decides to go on after all, and only while `awaitingUser` is still that wait.

When `resume` prints an `awaitingUser`, the interrupted question is open again: ask it again with the options `context main` prints.

## Start a helper

- Start `hewpin-<role>` by its name with whatever tool the session has for starting a named helper, give it the prompt the step describes, and wait for its result. When the answer for its model has `cli` `claude`, use "A helper through `claude`" below instead.
- The session has no tool for that → stop before the first helper, and never do its work in this thread. Tell the user to install an extension that starts helpers and to start pi again. Hewpin is tested with TaskCrew (https://github.com/xuansontrinh/pi-extensions/tree/main/taskcrew); another extension works too when it loads the `extensions` an agent file lists and confirms this in answer to the `subagents:capabilities` event. With an active task, run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" await-user --aside "a helper could not start"` before you end the turn (not again when `awaitingUser` is already that), so the stop gate does not push you on. The wait stays open until a session has such a tool: run `resume` there, then start the helper.
- Several helpers in parallel: start them at once, in one call when the tool takes several, and wait for all results.
- Model: the step's `brief` call (`helper`, or `reviewer`) or `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" model <role> --tool pi` answers in JSON. Pass its `model`; when it names none, pass no model, so the helper uses the main session's model. A `reason` in the answer means a configured model was left out: tell the user why in one line.
- Effort: the one the step passes on Claude Code. An extension may call it thinking level.
- Pass model and effort with each start, but only when the tool takes them. When it rejects the effort, start the helper again without it.
- A `problem` in the answer, or the tool rejects (or does not take) a model whose `from` is `task` or `name` → "A model that cannot run" in `hewpin-flow` (read its SKILL.md if it is not in this conversation). A configured model it rejects → start the helper again without the model.

## A helper through `claude`

- `cli` `claude` in the answer → run `node "{{HEWPIN_HOME}}/hooks/hewpin.mjs" claude-run <role> --name <model>` (`<model>` = the answer's `model`) from the worktree root in place of the helper start, with the same prompt on stdin from a quoted heredoc (`<<'HEWPIN_PROMPT'`, the prompt, `HEWPIN_PROMPT`). Before the task file exists, add `--profile <name>`. A reviewer's prompt ends with "The caller saves your result, so do not save it yourself."
- It runs up to 60 minutes: wait for it like the Codex review, until it prints its one JSON result, with no shorter time limit on the command. While a reviewer runs, write nothing to the task file, which would count as a change by the reviewer.
- The result holds `text`, the helper's final reply, or for the reviewer `verdict`, already saved as findings.
- `denied` lists the commands the helper was refused: tell the user each one, in plain words following the rules file.
- `error` → for a model whose `from` is `task` or `name`, "A model that cannot run" in `hewpin-flow`; for a configured one, start the helper in pi without a model and tell the user why.

## How full the conversation is

The protections hand the size of the conversation to bash commands, so `stage` and `conversation` of the state tool know it; without them it is unknown.

When the size is unknown and the reason (`reason` of `freshSession`, or `unknown` of `conversation`) says that pi may have to be started again, tell the user that hint: only they can restart pi.

## Talk to the user

- A question: numbered plain-text options, your recommendation first, then end the turn.
- A skill for the user to run, written `/hewpin-<name>` or `$hewpin-<name>` in the skills: `/skill:hewpin-<name>`.
- A fresh session: `/new`, then `/skill:hewpin-flow`.
- Start command for another worktree: `cd <path> && pi '/skill:hewpin-flow'`.
