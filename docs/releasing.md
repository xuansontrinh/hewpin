# Releasing (maintainers)

The initial rollout release is [Hewpin 0.2.0 on npm](https://www.npmjs.com/package/hewpin/v/0.2.0).

Get separate approval for **each** manual remote operation below, including pushes, PRs, merges, settings changes, manual staging, publication, tags and announcements. Call out automatic staging and tagging when asking to merge a version bump. Approval to prepare a release isn't approval to merge or publish it. Stop on any failed check.

## Check the candidate locally

- [ ] Require a whole-branch naming review before publication. Review the exceptions in `test/hewpin-naming.test.ts` and check scripts, test discovery, generated files and the packed CLI. Keep old names only for migration, legacy examples and historical evidence.
- [ ] In a clean checkout run `npm ci --ignore-scripts`, `npm run format:check`, `npm run typecheck`, `npx tsc --noEmit --noUnusedLocals` and `npm test`. Inspect `npm pack --dry-run --json` for `dist/cli.js`, `content/`, `README.md`, `CHANGELOG.md` and no local task data.
- [ ] Use the [local build](installation.md#build-the-local-command) to repeat the [quick start](../README.md#quick-start) and [migration checklist](installation.md#migrate-from-loopwright) in isolated homes and scratch repos only. Check both install modes, linked worktrees, refusal and recovery, then restart and verify paused and active tasks. Never rehearse on a live installation.

## Prepare the release PR

1. Verify sign-in, publishing access and 2FA on the existing maintainer account. Check ownership and pending stages with `npm stage list hewpin`. Choose and approve a version not used by an existing tag, release, staged package or public version.
2. Use GitHub's [Generate release notes API](https://docs.github.com/en/rest/releases/releases#generate-release-notes-content-for-a-release) to draft the notes without creating a tag or GitHub Release. Set `version` to the approved version without `v` and `previous_tag` to the previous release tag on GitHub (including `v`). From the current `main`, run:

   ```bash
   gh api --method POST repos/xuansontrinh/hewpin/releases/generate-notes \
     -f tag_name="v$version" -f target_commitish=main \
     -f previous_tag_name="$previous_tag" --jq .body || exit 1
   ```

   If there is no previous release tag to compare against, omit `-f previous_tag_name="$previous_tag"` and review the draft against the changes since the last npm release. Don't create a tag or changelog entry for 0.2.0 to fill the gap.
3. Open one maintainer release PR with the exact version in `package.json` and `package-lock.json` (`npm version` with the approved version and `--no-git-tag-version`) and the reviewed notes in `CHANGELOG.md` under `## <version>` without `v`.

   Nest the draft's headings under the version. Change GitHub's `##` section headings to `###` and shift their subheadings down one level. Keep `##` for version headings; another `##` ends the entry. Keep the notes and links. For example:

   ```markdown
   ## 0.2.1

   ### What's Changed

   - Explain how to resume a paused task.

   ### New Contributors

   - @example made their first contribution.
   ```

4. Repeat the local checks. Before merging through review, recheck the [trusted publisher](https://docs.npmjs.com/trusted-publishers/) for `xuansontrinh/hewpin` and `publish.yml`: no environment, staging only, no direct publishing or dist-tag management. An unused trust configuration can expire before its first successful publication. If it needs renewal, get separate approval before changing npm settings.

## Stage, tag and publish

1. [Stage Hewpin on npm](../.github/workflows/publish.yml) stages a new version only after push CI passes for that exact commit on `main`. PRs and unchanged or already public versions don't stage automatically. The staging job checks the candidate's registry status, remote tag and single nonempty changelog entry, then packs the notes from that commit. After npm accepts the stage, the separate **Tag staged version** job creates `v<version>` at that same commit. A matching lightweight or annotated tag is already done. A conflicting tag blocks the run and must not be moved or replaced.
2. **If tagging fails:** with separate approval, use **Re-run job** on **Tag staged version** in the original run. It uses the original successful staging result and doesn't call npm. Don't rerun all jobs or dispatch staging to fix a tag failure. If the run can't verify the staged version and commit, stop and inspect `npm stage list hewpin` and the original run before taking another action.
3. **If staging fails:** fix the cause and check `npm stage list hewpin` before retrying; public metadata doesn't list pending stages. If nothing was staged, get separate approval to rerun staging for the tested commit or manually dispatch **Stage Hewpin on npm** on `main` with the approved version. A dispatch doesn't need a version change but still requires successful push CI for its exact commit and runs the same candidate checks.
4. Verify the tag, staged tarball and bundled `CHANGELOG.md` against the reviewed commit. Staged is **not installable**. Get explicit publication approval, then approve that stage on npmjs.com with 2FA. The workflow can't approve a stage, publish it, change dist-tags or create a GitHub Release.

For the first registration, the maintainer staged from the tested commit with a signed-in npm account using [staged publishing](https://docs.npmjs.com/cli/v11/commands/npm-stage/) (`npm stage publish --access public`, npm 11.15+). Staging can create a new package; it doesn't inherit trust from the old name.

## Verify availability before switching users

- [ ] Run `npm view hewpin name version dist-tags repository.url bin --registry=https://registry.npmjs.org/` and check `latest`, the repository and executable against the approved release. In a clean temporary home and repo outside the checkout, use an empty npm cache and the public registry to check `npx hewpin --version`, the preview and install in both modes, and the full first task. Rehearse migration from a disposable old install with the published CLI. Stop if anything differs.
- [ ] Verify the public install instructions and the demo link to Quick start.
- [ ] Prepare the notes for the GitHub Release from the existing `v<version>` tag. In a Hewpin checkout with `origin` pointing to the Hewpin repository, set `version` to the approved version without `v` and `staged_sha` to the full commit SHA of the original Actions run that staged it. Run in Bash:

  ```bash
  ref="refs/tags/v$version"
  git fetch --no-tags --no-prune origin "$ref:$ref" || exit 1
  tagged_sha=$(git rev-parse --verify "$ref^{commit}") || exit 1
  if [ "$tagged_sha" != "$staged_sha" ]; then
    printf '%s points at %s, not staged commit %s.\n' "$ref" "$tagged_sha" "$staged_sha" >&2
    exit 1
  fi
  git show "$ref:CHANGELOG.md" || exit 1
  ```

  If a check fails, stop and inspect the original run and tag. Use only that version's Markdown body, not notes from the current `main` or a fresh generated draft. With separate approval, create the GitHub Release for the existing tag. Check each link from a signed-out browser.
- [ ] Hand off the [migration checklist](installation.md#migrate-from-loopwright) for a separate session after the rollout task is closed. Verify backups, closed sessions, recovery copies and the restarted tools before deprecating the old package.
- [ ] With separate approval, deprecate `loopwright` on npm with migration guidance: “Renamed to Hewpin. Stop sessions, helpers and reviews. Preview `npx hewpin migrate --dry-run` once per repo and `npx hewpin migrate --global --dry-run` separately. See https://github.com/xuansontrinh/hewpin/blob/main/docs/installation.md#migrate-from-loopwright for confirmation, recovery and restart.” Verify the notice. Keep all old versions available.

## Switch the demo separately

Keep Pages set to **Settings → Pages → Build and deployment → GitHub Actions**. Get separate approval for any Pages settings change or manual deployment. Follow the [demo deployment and verification guide](writing-documentation-guidelines.md#deploy-and-verify-the-demo) at `https://xuansontrinh.github.io/hewpin/`.

## Rollout history: repository rename

The existing GitHub repository was [renamed in place](https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository) from `xuansontrinh/loopwright` to `xuansontrinh/hewpin`, preserving history, issues, pull requests, releases and tags. The rollout verified old links, branch protections, Actions and integrations, and updated the origin remote, README CI badge, local demo links and package repository URL.

Keep the original repository and its history, and don't reuse the old name. Don't rely on redirects for Pages or npm trusted publishing.

## Formatting bot setup

`format.yml` pushes a `style: run prettier` commit to same-repo PR branches (not Dependabot's) when `npm run format` changes files. It needs a repo secret `FORMAT_PUSH_TOKEN`: a fine-grained personal access token limited to this repository with **Contents: Read and write**. A push made with the built-in `GITHUB_TOKEN` would not trigger CI, which is why a PAT is used. Without the secret the job only prints a warning, and `ci.yml` still fails on `format:check`. When the PR's branch is already deleted, as after a merge right after opening, the job skips its steps and passes.
