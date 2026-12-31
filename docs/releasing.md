# Releasing (maintainers)

The initial rollout release is [Hewpin 0.2.0 on npm](https://www.npmjs.com/package/hewpin/v/0.2.0).

Get separate approval for **each** manual remote operation below, including pushes, PRs, merges, settings changes, manual staging, publication, tags and announcements. Call out automatic staging when asking to merge a version bump. Approval to prepare a release isn't approval to merge or publish it. Stop on any failed check.

## Check the candidate locally

- [ ] Require a whole-branch naming review before publication. Review the exceptions in `test/hewpin-naming.test.ts` and check scripts, test discovery, generated files and the packed CLI. Keep old names only for migration, legacy examples and historical evidence.
- [ ] In a clean checkout run `npm ci --ignore-scripts`, `npm run format:check`, `npm run typecheck`, `npx tsc --noEmit --noUnusedLocals` and `npm test`. Inspect `npm pack --dry-run` for `dist/cli.js`, `content/` and no local task data.
- [ ] Use the [local build](installation.md#build-the-local-command) to repeat the [quick start](../README.md#quick-start) and [migration checklist](installation.md#migrate-from-loopwright) in isolated homes and scratch repos only. Check both install modes, linked worktrees, refusal and recovery, then restart and verify paused and active tasks. Never rehearse on a live installation.

## Rename the existing repository

- [ ] Confirm the destination is free. With approval, [rename the existing GitHub repository](https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository) from `xuansontrinh/loopwright` to `xuansontrinh/hewpin`. Don't make a new repository, rewrite history or reuse the old name. Preserve issues, pull requests, releases and tags.
- [ ] Verify commit history, old links, open PRs, protections, Actions and integrations. Update clone remotes, the README CI badge and the local demo's GitHub link in `scripts/demo-pages.mjs` once the destination resolves. Check the `repository` URL in `package.json`. Don't assume redirects cover Pages or an npm trusted publisher.

## Stage a version, then publish it

1. Verify sign-in, publishing access and 2FA on the existing maintainer account. Check ownership and pending stages with `npm stage list hewpin`. Choose and approve a version not used by an existing tag, release, staged package or public version. Preserve old tags even on a conflict.
2. Before merging a release PR, recheck the [trusted publisher](https://docs.npmjs.com/trusted-publishers/) for `xuansontrinh/hewpin` and `publish.yml`: no environment, staging only, no direct publishing or dist-tag management. An unused trust configuration can expire before its first successful publication. If it needs renewal, get separate approval before changing npm settings.
3. In an approved release PR, set the exact version in `package.json` and `package-lock.json` (`npm version` with the approved version and `--no-git-tag-version`). Repeat the local checks. Merge through review. [Stage Hewpin on npm](../.github/workflows/publish.yml) automatically stages a new version only after push CI passes for that exact commit on `main`. PRs and unchanged or already public versions don't stage. The workflow checks the package identity, privacy, version, registry and remote tag before staging.
4. **Retry:** if staging fails, fix the cause and check `npm stage list hewpin` before retrying; public metadata doesn't list pending stages. With separate approval, rerun staging for the tested commit or dispatch **Stage Hewpin on npm** manually on `main` with the approved version. A dispatch doesn't need a version change but still requires successful push CI for its exact commit and runs the same package, registry and tag checks.
5. Inspect the staged tarball and version against the reviewed build. Staged is **not installable**. Get explicit publication approval, then approve that stage on npmjs.com with 2FA. The workflow can't approve a stage, publish it, change dist-tags, create a tag or create a GitHub release.

For the first registration, the maintainer staged from the tested commit with a signed-in npm account using [staged publishing](https://docs.npmjs.com/cli/v11/commands/npm-stage/) (`npm stage publish --access public`, npm 11.15+). Staging can create a new package; it doesn't inherit trust from the old name.

## Verify availability before switching users

- [ ] Run `npm view hewpin name version dist-tags repository.url bin --registry=https://registry.npmjs.org/` and check `latest`, the repository and executable against the approved release. In a clean temporary home and repo outside the checkout, use an empty npm cache and the public registry to check `npx hewpin --version`, the preview and install in both modes, and the full first task. Rehearse migration from a disposable old install with the published CLI. Stop if anything differs.
- [ ] Verify the public install instructions and the demo link to Quick start. With separate approvals, tag the tested release commit, not a later docs commit, and create its GitHub release linking the migration guide. Check each link from a signed-out browser.
- [ ] Hand off the [migration checklist](installation.md#migrate-from-loopwright) for a separate session after the rollout task is closed. Verify backups, closed sessions, recovery copies and the restarted tools before deprecating the old package.
- [ ] With separate approval, deprecate `loopwright` on npm with migration guidance: “Renamed to Hewpin. Stop sessions, helpers and reviews. Preview `npx hewpin migrate --dry-run` once per repo and `npx hewpin migrate --global --dry-run` separately. See https://github.com/xuansontrinh/hewpin/blob/main/docs/installation.md#migrate-from-loopwright for confirmation, recovery and restart.” Verify the notice. Keep all old versions available.

## Switch the demo separately

Keep Pages set to **Settings → Pages → Build and deployment → GitHub Actions**. Get separate approval for any Pages settings change or manual deployment. Follow the [demo deployment and verification guide](writing-documentation-guidelines.md#deploy-and-verify-the-demo) at `https://xuansontrinh.github.io/hewpin/`. Automatic demo deployments do not stage or publish npm packages.

## Formatting bot setup

`format.yml` pushes a `style: run prettier` commit to same-repo PR branches (not Dependabot's) when `npm run format` changes files. It needs a repo secret `FORMAT_PUSH_TOKEN`: a fine-grained personal access token limited to this repository with **Contents: Read and write**. A push made with the built-in `GITHUB_TOKEN` would not trigger CI, which is why a PAT is used. Without the secret the job only prints a warning, and `ci.yml` still fails on `format:check`. When the PR's branch is already deleted, as after a merge right after opening, the job skips its steps and passes.
