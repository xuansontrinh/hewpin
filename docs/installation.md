# Install Hewpin or migrate from loopwright

Already using loopwright? [Preview the migration](#migrate-from-loopwright) before installing Hewpin. To try Hewpin on a task in your own repo, follow the [quick start](../README.md#quick-start).

## Choose where to install

You need Node 22.14 or later and npm. Use Git 2.36+ for a repo install. A global install doesn't need a repo.

- **This checkout:** run `npx hewpin init --dry-run` from the repo, then `npx hewpin init` if the preview looks right. To share the workflow, review and commit the installed files, not the local tasks.
- **Your user account instead:** run `npx hewpin init --global --dry-run`, then `npx hewpin init --global`. Check the preview and answer `y` to apply it.

`npx` doesn't leave a bare `hewpin` command on your `PATH`. Hewpin's `--global` installs workflow files in your home directory, not the CLI. If a follow-up message says to run `hewpin update` or `hewpin migrate --global`, keep its flags and run `npx hewpin update` or `npx hewpin migrate --global` instead.

Open your [coding tool](support.md) at the project root and follow its trust instructions before starting a task. Putting back the stash of a [paused task](workflow.md#pausing-a-task) needs Git 2.38 or later. With an older Git the stash is kept and you get the command that applies it.

## Migrate from loopwright

`init` and `update` stop when they find loopwright in the target. Neither migrates it. Rehearse with disposable repositories and an isolated home before moving real data.

1. Close affected coding-agent sessions. Stop all helpers and reviews. For global tools that includes sessions in other projects. Leave the tools closed until both the tools and the repo data have moved. Back up your task data, installed files and settings before proceeding.
2. **Once per repository**, run `npx hewpin migrate --dry-run` from any checkout. Check the main checkout and all linked worktrees in the preview, including ones with tasks but no installed tools. Run `npx hewpin migrate` and confirm with `y`. A blank answer cancels. Repeat for each repo with local data, even if you installed the tools globally.
3. **Separately, for a global installation**, run `npx hewpin migrate --global --dry-run`, then `npx hewpin migrate --global` and confirm. This moves user tools and settings, not repository tasks.
4. Check the success message, keep the printed recovery copy and repeat each preview. Expect no loopwright files to migrate. Compare your configuration and task list with the originals. Review `git status` in each checkout for installed files to share. Keep recovery files out of Git.

### Update scripts and shortcuts

There are no old command aliases. Update your CI, shell functions, editor shortcuts and custom prompts, not the text of historical tasks:

| Before | After |
|---|---|
| `loopwright` CLI | `npx hewpin` |
| `loopwright-*` skills and helpers | `hewpin-*`, for example `/hewpin-flow` and `hewpin-tester` |
| `.loopwright/` | `.hewpin/` |
| `.agents/loopwright/hooks/lw.mjs` | `.agents/hewpin/hooks/hewpin.mjs` |
| `~/.config/loopwright/` | `~/.config/hewpin/` (state tool: `hooks/hewpin.mjs`) |
| `LOOPWRIGHT_*` environment variables | `HEWPIN_*`, for example `HEWPIN_ROLE` |

Restart your tools, not just the conversation. [Trust the project and approve hooks where needed](support.md). Check that installed hooks point to Hewpin once, not to both names. In each worktree, resume with `/hewpin-flow` without a goal (pi: `/skill:hewpin-flow`; Codex: `$hewpin-flow`). Check the stage, progress, decisions, saved answers and test locks before continuing. For a paused task, [choose it when the worktree is free](workflow.md#pausing-a-task) and verify the same details.

### Resolve a conflict or recover after interruption

- **Before writing:** an inaccessible worktree, edited installation file, missing proof of ownership or conflicting destination stops the move for the entire scope. `migrate` refuses `--force`. Reconnect a missing drive, move a competing file somewhere safe outside the installation, or restore a known original and its matching manifest from backup. Save your customizations separately. Don't invent a manifest or delete a task folder. Retry the preview.
- **Bare Git storage named `storage/.git`:** the parent is not a checkout. If Hewpin reports shared records there, back up the old state folder it names. Copy its `config.json`, if present, into the same folder name in each worktree. Copy `manifest.json` only to worktrees with the matching installation. Never overwrite local files or copy tasks between worktrees. If you're sure the records belong to these worktrees, move the shared originals to a safe location outside the repo and retry `npx hewpin migrate --dry-run`. Otherwise stop and check your backups.
- **Failed write or full disk:** Hewpin verifies the move and tries to restore the originals on failure. Free space without deleting recovery files. Keep the printed paths, including any separate recovery directories on other devices. If restoration succeeded, fix the cause and retry migration.
- **Ctrl+C, crash or failed restoration:** make sure the prior migration process has stopped. A running or uncertain owner blocks a second migration or recovery across the repo and its worktrees; global tools have a separate lock. Don't remove locks by hand. Run the same `migrate` command again with `--dry-run`. If it offers to put back a competing save, rerun without `--dry-run` and confirm that step before moving the file. Compare the named original and displaced files, move competing saves aside safely and retry. When Hewpin offers restoration, confirm **restore** before previewing and running migration again. Stop if you can't account for a file.

Treat recovery copies as private. They stay until you remove them; wait until you've verified the restarted tasks. This protects against process interruption, not sudden power loss. Keep an independent backup.

## Flags

| Flag | Effect |
|---|---|
| `--global` | Install into your home directory instead of the repo. Shows the planned changes and asks before touching user config. |
| `--no-hook` | Skip hook wiring and the pi extension. Skills and review checks still work, but a fresh install has no edit guard, stop gate or context restore. Protections an earlier install added stay. |
| `--no-symlink` | Do not create the `.claude/skills` symlink. |
| `--profile <name>` | Effort profile of the helper agents: `lean`, `balanced` (default), `thorough` or `deep`. `update` keeps the recorded profile; running `init` again without the flag goes back to `balanced`. See [effort profiles](configuration.md#effort-profiles). |
| `--dry-run` | Show what would change without writing. |
| `--force` | Skip prompts and allow overwrites on install or update. Uninstall still keeps modified files. Not accepted by `migrate`. |
| `-v`, `--version` / `-h`, `--help` | Print version / help. |

## What gets written

Repo install:

- `.agents/skills/hewpin-{flow,fix,triage,park,explore,tidy,plan,test,build,review,done}/SKILL.md` (`flow`, `fix`, `triage` and `explore` also with `agents/openai.yaml`, which keeps Codex from starting them by itself), and `.claude/skills` as a symlink to `../.agents/skills` (existing directories or other symlinks are prompted about unless `--force`)
- `.claude/agents/hewpin-<role>.md` and `.codex/agents/hewpin-<role>.toml` for `scout`, `tester`, `implementer`, `reviewer`
- for pi: `.pi/agents/hewpin-<role>.md` for the same roles, and `.pi/extensions/hewpin/` with Hewpin's protections (unless `--no-hook`); pi reads the skills from `.agents/skills/`
- `.agents/hewpin/` with `hooks/`, `prompts/reviewer.md`, `prompts/standards.md`, `prompts/glossary.md`, `prompts/user-messages.md`, `prompts/decision-labels.md`, `prompts/commit-and-pr.md`, `prompts/blocked-branch.md`, `prompts/remote-operations.md`, `prompts/user-overrides.md`, `prompts/pi-sessions.md`, `prompts/instruction-files.md`, `schemas/verdict.json`
- hook wiring (unless `--no-hook`): entries in `.claude/settings.json`, and a `# BEGIN hewpin` ... `# END hewpin` block in `.codex/config.toml`
- `.hewpin/` in the main worktree with its own `.gitignore` (`*`), `config.json`, `manifest.json`, `tasks/` (a file and a folder per task), `state/`

If `.claude/skills/` already holds files, `init` asks whether to merge them into `.agents/skills/` (`--force` merges). A merge never overwrites or deletes a skill whose content differs between the two folders: `init` keeps `.claude/skills/` as a directory, skips the symlink and names the differing skills. Keep one version of each, then run `npx hewpin init` again.

On Windows, creating the symlink needs Developer Mode or an administrator terminal. Without either, `init` warns, leaves `.claude/skills/` as it was, and still installs hooks and the manifest. Run `npx hewpin update` once symlinks work.

In a repo without `.hewpin/` (a global install, or a fresh clone, since `.hewpin/` ignores itself), the first task start creates it: `.gitignore`, `tasks/`, `state/` and a `config.json` seeded from `~/.config/hewpin/config.json` if that exists, else the defaults.

Global install writes the equivalents to `~/.agents/skills`, `~/.claude/skills` (copies, not a symlink), `~/.claude/agents`, `~/.codex/agents`, `~/.pi/agent/agents`, `~/.pi/agent/extensions/hewpin`, `~/.claude/settings.json`, `~/.codex/config.toml`, and `~/.config/hewpin/` (hooks, prompts, schemas, `manifest.json`). It does not create `~/.config/hewpin/config.json`; that file is optional (see Configuration).

## Update and uninstall

Run `npx hewpin update` to refresh or `npx hewpin uninstall` to remove the installation. Add `--global` for user tools. Preview either with `--dry-run`.

- `update` re-applies the current version using the manifest. A file you edited is kept (with a warning), not overwritten. It reuses the `--no-hook`/`--no-symlink` choices recorded at `init` unless you pass them again. `update` and `init` also delete files that the manifest lists from an earlier version and this version no longer ships, and the folders that leave empty. A listed file you edited is asked about first like an overwrite and, if you keep it, stays in the manifest; `--dry-run` only reports it. Files the manifest never listed are never touched.
- `uninstall` removes only manifest files whose content still matches what was installed, plus Hewpin's own hook entries and Codex block (from the manifest's records and always from the target's `.claude/settings.json` and `.codex/config.toml`). Modified files are kept. `.claude/settings.json` and `.codex/config.toml` are never deleted, only cleaned of Hewpin entries. `.hewpin/tasks/` and config are never touched.
- A pi that is already open keeps running the extension it loaded, and `/new` and `/reload` do not replace it or unload it. Quit pi and start it again after an `update` (or a repeated `init`) that changed or removed files of the extension, and after an `uninstall` that removed them; each of these prints a warning that says so.
- Both accept `--global`, `--dry-run` and `--force` (`--force` skips confirmation prompts; for `update` it also overwrites, and deletes when no longer shipped, files you edited).

## What Hewpin never touches

- `AGENTS.md` and `CLAUDE.md`: `init` never edits them. The Done stage may propose edits, applied only with your approval (if `CLAUDE.md` lacks `@AGENTS.md` it proposes the import rather than duplicating content).
- Your `.gitignore`: `.hewpin/` ignores itself.
- Your remote: the agent makes a local commit only after you approve it, and pushes, opens a PR or changes anything else on the remote only when you ask and say yes.
- Anything under `.hewpin/tasks/` on update or uninstall.

## Run the state tool

`hewpin` manages the installation. `hewpin.mjs` manages tasks and isn't on your `PATH`. Run it with Node from the **worktree root**, even for a global install. In Bash, set `HEWPIN` once per shell using the line for your install:

- Repository: `HEWPIN=".agents/hewpin/hooks/hewpin.mjs"`
- Global: `HEWPIN="$HOME/.config/hewpin/hooks/hewpin.mjs"`

In the guides, replace `hewpin.mjs` with `node "$HEWPIN"`. For example, `hewpin.mjs tasks` lists open tasks across worktrees without changing anything:

```bash
node "$HEWPIN" tasks
```

## Worktrees

Each worktree keeps its own tasks and state in its own `.hewpin/` (`tasks/` and `state/`), so one task can run per worktree, each in its own session. Worktrees read `config.json` from the main checkout. With bare Git storage there is no main checkout, so each worktree keeps its own configuration and manifest. See [Workflow](workflow.md#running-tasks-in-parallel-worktrees) for how a session hands a new goal to a new worktree.

Deleting a worktree deletes its tasks. Before removing a linked worktree, [set up the state tool](#run-the-state-tool) there and run `node "$HEWPIN" carry` to move its parked stubs to the main checkout (Done offers this). It doesn't move active or paused tasks.

Tasks written before this layout sit in the main checkout and name their worktree in the header. Run `node "$HEWPIN" tasks` and look under `olderLayout` (`worktreeGone` if the worktree is missing). In the linked worktree it names, run `node "$HEWPIN" adopt "tasks/example.md"`, replacing `tasks/example.md` with the listed `task` path. This copies the task and its state into that worktree and marks the original `status: moved`, which moves it to `tasks/completed/`. No task is adopted or deleted automatically.

The first `update` in a linked worktree inherits the install options from the main checkout's `.hewpin/manifest.json`. Both `init` and `update` record the linked worktree's own options and file hashes in its ignored `.hewpin/worktree-install.json`. Later updates reuse those options. Changing the profile or uninstalling in one checkout leaves the others alone.

A new worktree has no repo-mode install unless the files are committed: `hewpin.mjs worktree` flags that. Run `npx hewpin update` in the new folder. `git worktree remove` refuses to remove a worktree that contains untracked, non-ignored files; `.hewpin/` ignores itself so it does not trigger that, but your own stray files can.

## Build the local command

To test changes to Hewpin, build the CLI in a source checkout with Node 22.14+, npm and Bash:

```bash
npm ci --ignore-scripts && npm run build || exit 1
HEWPIN_CLI="$PWD/dist/cli.js"
hewpin() { node "$HEWPIN_CLI" "$@"; }
```

Keep this shell open and move to a scratch repo. Use an isolated home. Run `hewpin` in place of `npx hewpin` to test your build instead of the published package.
