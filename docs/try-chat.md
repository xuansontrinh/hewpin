# Try multiline chat in a fresh repo

You need Node 22.14 or later, npm, Bash, Git 2.36+ and a signed-in [coding tool](support.md). This exercise creates a temporary Git repository and a local commit for the installation.

```bash
repo=$(mktemp -d) && cd "$repo" && git init -q -b try-chat || exit 1
npx hewpin init --dry-run || exit 1
```

Check the preview, then install in the same folder and commit the setup.

```bash
npx hewpin init && git add .agents .claude .codex .pi || exit 1
git -c user.name=Demo -c user.email=demo@example.com commit -qm 'Install Hewpin locally' || exit 1
```

Open your tool in that new folder. Use this prompt in **Claude Code**.

```text
/hewpin-flow Add chat.mjs exporting actionFor(key, ctrlKey) for multiline chat. Test Enter, Ctrl+Enter and ordinary keys with node --test.
```

- **pi 1.11.0+** — Start at the repo root, trust the project and use `/skill:hewpin-flow` with the same goal. You need a compatible helper extension (tested with TaskCrew).
- **Codex (work in progress)** — Trust the project, approve hooks via `/hooks` and use `$hewpin-flow`. A whole task hasn’t been verified in Codex.

Confirm the goal and agree on `newline` for Enter, `send` for Ctrl+Enter and `ignore` for other keys. Choose the standard tier to see the separate tester. Approve the plan and continue through Review and Done. You can decline the commit.

Run `node --test` yourself. Check that all three cases ran and passed. Inspect `chat.mjs` and the review in `.hewpin/tasks/completed/`. These are the expected results.

**What changed?** The installer adds skills, helpers and protections under `.agents/`, `.claude/`, `.codex/` and `.pi/`. Local settings and tasks live in `.hewpin/`. It never edits your `AGENTS.md`, `CLAUDE.md` or root `.gitignore`.

**Undo** — Quit the tool and run `npx hewpin uninstall` in the same folder. It keeps edited files, tasks and configuration. The example commit stays in the scratch repo. See [installation and removal](installation.md) for the file list and other options.
