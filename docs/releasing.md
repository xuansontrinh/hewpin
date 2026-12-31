# Releasing (maintainers)

**First release candidate: Hewpin 0.2.0.** The package is ready for local checks, not published. Keep the [local build instructions](installation.md#build-the-local-command) until the public install is verified.

Get separate approval for **each** remote operation below, including pushes, PRs, merges, settings changes, staging, publication, tags and announcements. Approval to prepare a release isn't approval to perform any of them. Stop on any failed check.

## Check the candidate locally

- [ ] Require a whole-branch naming review before publication. Review the exceptions in `test/hewpin-naming.test.ts` and check scripts, test discovery, generated files and the packed CLI. Keep old names only for migration, legacy examples and historical evidence.
- [ ] In a clean checkout run `npm ci --ignore-scripts`, `npm run format:check`, `npm run typecheck`, `npx tsc --noEmit --noUnusedLocals` and `npm test`. Inspect `npm pack --dry-run` for `dist/cli.js`, `content/` and no local task data.
- [ ] Repeat the [quick start](../README.md#quick-start) and [migration checklist](installation.md#migrate-from-loopwright) in isolated homes and scratch repos only. Check both install modes, linked worktrees, refusal and recovery, then restart and verify paused and active tasks. Never rehearse on a live installation.

## Rename the existing repository

- [ ] Confirm the destination is free. With approval, [rename the existing GitHub repository](https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository) from `xuansontrinh/loopwright` to `xuansontrinh/hewpin`. Don't make a new repository, rewrite history or reuse the old name. Preserve issues, pull requests, releases and tags.
- [ ] Verify commit history, old links, open PRs, protections, Actions and integrations. Update clone remotes, the README CI badge and the local demo's GitHub link in `scripts/demo-pages.mjs` once the destination resolves. Check the `repository` URL in `package.json`. Don't assume redirects cover Pages or an npm trusted publisher.

## Stage a version, then publish it

1. Verify sign-in, publishing access and 2FA on the existing maintainer account. Check public name availability, ownership and pending stages with npm. A missing registry entry isn't a reservation. Stop on a collision or uncertain ownership. Choose and approve a version not used by an existing tag, release, staged package or public version. Preserve old tags even on a conflict.
2. In an approved release PR, set the exact version in `package.json` and `package-lock.json` (`npm version` with the approved version and `--no-git-tag-version`). Remove `private: true` only in the approved first release PR. Update the version assertions and keep the checks against automatic publication. Repeat the local checks. Merge through review and require successful push CI on the exact `main` commit. A merge alone doesn't stage anything.
3. **First registration:** get separate approvals to register the name and to stage the package. From that clean, built commit a signed-in maintainer can use [staged publishing](https://docs.npmjs.com/cli/v11/commands/npm-stage/) (`npm stage publish --access public`, npm 11.15+). Staging can create a new package. Don't rely on a trust relationship for the old name.
4. **Later versions instead:** with approval configure [trusted publishing](https://docs.npmjs.com/trusted-publishers/) for `xuansontrinh/hewpin`, `publish.yml`, staging only. Check `npm stage list hewpin` before each dispatch or retry. With separate approval, run [Stage Hewpin on npm](../.github/workflows/publish.yml) manually on `main` with the approved version. It checks CI, package identity, privacy, version, public registry and tag before staging. If it fails, check pending stages before retrying; public metadata doesn't list them.
5. Inspect the staged tarball and version against the reviewed build. Staged is **not installable**. Get explicit publication approval, then approve that stage on npmjs.com with 2FA. The workflow can't approve it or create a release.

## Verify availability before switching users

- [ ] Run `npm view hewpin name version dist-tags repository.url bin --registry=https://registry.npmjs.org/` and check `latest`, the repository and executable against the approved release. In a clean temporary home and repo outside the checkout, use an empty npm cache and the public registry to check `npx hewpin --version`, `npx hewpin init --dry-run` and the full first task. Rehearse migration from a disposable old install with the published CLI. Stop if anything differs.
- [ ] Only after verification, switch the public install instructions and their tests to the verified package. Check that the demo points to that quick start. Separately approve the version tag on the tested commit and the GitHub release linking the migration guide. Check each link from a signed-out browser.
- [ ] With separate approval, deprecate `loopwright` on npm with migration guidance: “Renamed to Hewpin. Stop sessions, helpers and reviews. Preview `hewpin migrate --dry-run` once per repo and `hewpin migrate --global --dry-run` separately. See https://github.com/xuansontrinh/hewpin/blob/main/docs/installation.md#migrate-from-loopwright for confirmation, recovery and restart.” Verify the notice. Keep all old versions available.

## Switch the demo separately

Keep Pages set to **Settings → Pages → Build and deployment → GitHub Actions**. Get separate approval for any Pages settings change or manual deployment. Follow the [demo deployment and verification guide](writing-documentation-guidelines.md#deploy-and-verify-the-demo) at `https://xuansontrinh.github.io/hewpin/`. Automatic demo deployments do not stage or publish npm packages.

## Formatting bot setup

`format.yml` pushes a `style: run prettier` commit to same-repo PR branches (not Dependabot's) when `npm run format` changes files. It needs a repo secret `FORMAT_PUSH_TOKEN`: a fine-grained personal access token limited to this repository with **Contents: Read and write**. A push made with the built-in `GITHUB_TOKEN` would not trigger CI, which is why a PAT is used. Without the secret the job only prints a warning, and `ci.yml` still fails on `format:check`. When the PR's branch is already deleted, as after a merge right after opening, the job skips its steps and passes.
