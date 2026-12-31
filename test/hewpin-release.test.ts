import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { docSection, fencedBlocks } from './docs-text.js';
import { lines, readRepoFile, repoPath } from './helpers.js';
import { git, makeBareRepo } from './hooks/helpers.js';
import { cloneOfNewOrigin } from './hooks/origin-helpers.js';
import { itemsOf } from './skill-text.js';

const release = readRepoFile('docs/releasing.md');
const migration = docSection('docs/installation.md', 'Migrate from loopwright');
const workflow = readRepoFile('.github/workflows/publish.yml').replace(/ *#.*$/gm, '');
const stage = workflow.indexOf('npm stage publish --access public');
const notesModule = pathToFileURL(repoPath('scripts/release-notes.mjs')).href;

it('records the same Hewpin release version in the package and lockfile', () => {
  const pkg = JSON.parse(readRepoFile('package.json'));
  const lock = JSON.parse(readRepoFile('package-lock.json'));
  expect(pkg.version).toMatch(/^\d+\.\d+\.\d+/);
  expect(pkg.version).not.toBe('0.0.0');
  const candidate = { name: 'hewpin', version: pkg.version };
  expect(pkg).toMatchObject({
    ...candidate,
    bin: { hewpin: './dist/cli.js' },
    repository: { url: 'https://github.com/xuansontrinh/hewpin.git' },
  });
  expect(pkg).not.toHaveProperty('private');
  expect(lock).toMatchObject(candidate);
  expect(lock.packages['']).toMatchObject(candidate);
});

it('uses staging-only trust without approving, publishing or changing dist-tags', () => {
  expect(lines(workflow, /npm|npx/i, /loopwright/i)).toEqual([]);
  expect(stage).toBeGreaterThan(-1);
  expect(workflow).not.toMatch(/\bnpm (?:publish|deprecate|unpublish|dist-tag|stage (?:approve|reject))\b/);
  expect(workflow).not.toMatch(/^ +environment:/m);
  expect(lines(workflow, /: write$/)).toEqual(['      id-token: write', '      contents: write']);
  expect(
    lines(release, /publish\.yml/, /staging only/, /no environment/, /no direct publishing or dist-tag/),
  ).not.toEqual([]);
  expect(lines(release, /approve that stage/, /2FA/)).not.toEqual([]);
});

it('allows main pushes and manual retries with a required version in the official repository only', () => {
  // https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax-for-github-actions#on
  const triggers = /^on:\n((?: +.*\n)+)/m.exec(workflow.replace(/^ *\n/gm, ''))?.[1] ?? '';
  expect(lines(triggers, /^ {2}\S/)).toEqual(['  push:', '  workflow_dispatch:']);
  expect(triggers).toMatch(/^ {4}branches: \[main\]$/m);
  expect(triggers).toMatch(/workflow_dispatch:\n {4}inputs:\n {6}version:[\s\S]*?required: true/);
  expect(workflow).toContain("if: github.repository == 'xuansontrinh/hewpin' && github.ref == 'refs/heads/main'");
  expect(lines(release, /npm stage list hewpin/, /retrying/)).not.toEqual([]);
});

it('checks out the push or dispatch commit and requires version selection, CI and registry checks before staging', () => {
  expect(workflow).toContain('SHA: ${{ github.sha }}');
  expect(workflow).toContain('ref: ${{ env.SHA }}');
  expect(workflow).toContain('BEFORE: ${{ github.event.before }}');
  expect(workflow).toContain('APPROVED_VERSION: ${{ inputs.version }}');
  const selection = workflow.indexOf('name: Select staging version');
  const ci = workflow.indexOf('name: Require passing CI for this commit');
  const registry = workflow.indexOf('name: Detect unreleased version');
  const notes = workflow.indexOf('name: Validate release notes');
  const build = workflow.indexOf('name: Build and stage on npm');
  expect(selection).toBeGreaterThan(-1);
  expect(ci).toBeGreaterThan(selection);
  expect(registry).toBeGreaterThan(ci);
  expect(notes).toBeGreaterThan(registry);
  expect(build).toBeGreaterThan(notes);
  expect(stage).toBeGreaterThan(build);
  for (const step of [workflow.slice(ci, registry), workflow.slice(registry, notes)]) {
    expect(step).toContain("if: steps.candidate.outputs.version != ''");
  }
  expect(workflow.slice(registry, notes)).toContain('npm view hewpin@latest');
  for (const step of [workflow.slice(notes, build), workflow.slice(build, stage)]) {
    expect(step).toContain("if: steps.check.outputs.release == 'true'");
  }
});

it('takes the notes from the release PR and retries a tag failure without staging again', () => {
  expect(lines(release, /Open one maintainer release PR/, /CHANGELOG\.md/, /## <version>/)).not.toEqual([]);
  expect(lines(release, /releases\/generate-notes/)).not.toEqual([]);
  expect(lines(release, /Re-run job/, /Tag staged version/, /original successful staging result/)).not.toEqual([]);
});

function releaseNotesCommand() {
  const instructions = docSection('docs/releasing.md', 'Verify availability before switching users');
  const command = fencedBlocks(instructions.replace(/^ {2}/gm, '')).find(({ language }) => language === 'bash');
  expect(command, 'release checklist includes a command to read the tagged changelog').toBeDefined();
  return command!.body;
}

it.each(['no local tag', 'a conflicting local tag'])('runs the release checklist with %s', (localTag) => {
  const version = '0.2.1';
  const ref = `refs/tags/v${version}`;
  const notes = `## ${version}\n\nStaged notes.\n`;
  const source = makeBareRepo();
  const changelog = join(source, 'CHANGELOG.md');
  writeFileSync(changelog, notes);
  git(source, ['add', 'CHANGELOG.md']);
  git(source, ['commit', '-qm', 'staged']);
  const stagedSha = git(source, ['rev-parse', 'HEAD']);
  writeFileSync(changelog, '## 0.2.2\n\nDifferent main tip.\n');
  git(source, ['commit', '-qam', 'later']);
  const checkout = cloneOfNewOrigin(source);
  git(source, ['-c', 'tag.gpgsign=false', 'tag', '-am', 'release', `v${version}`, stagedSha]);
  git(source, ['-c', 'tag.gpgsign=false', 'tag', 'other-tag', stagedSha]);
  git(source, ['push', '-q', 'origin', ref, 'refs/tags/other-tag']);
  const conflict = localTag === 'a conflicting local tag';
  if (conflict) git(checkout, ['-c', 'tag.gpgsign=false', 'tag', `v${version}`]);
  expect(git(checkout, ['tag', '--list'])).toBe(conflict ? `v${version}` : '');

  const run = spawnSync('bash', ['-c', releaseNotesCommand()], {
    cwd: checkout,
    encoding: 'utf8',
    env: { ...process.env, version, staged_sha: stagedSha, GIT_ALLOW_PROTOCOL: 'file', LC_ALL: 'C' },
  });
  expect(run.error).toBeUndefined();
  expect(run.status, run.stderr).toBe(conflict ? 1 : 0);
  expect(run.stdout).toBe(conflict ? '' : notes);
  expect(git(checkout, ['tag', '--list'])).toBe(`v${version}`);
  expect(git(checkout, ['rev-parse', `${ref}^{commit}`])).toBe(
    conflict ? git(checkout, ['rev-parse', 'HEAD']) : stagedSha,
  );
  if (conflict) expect(run.stderr).toContain('would clobber existing tag');
});

it.each([
  { failure: 'fetch', calls: ['fetch'] },
  { failure: 'rev-parse', calls: ['fetch', 'rev-parse'] },
  { failure: 'mismatch', calls: ['fetch', 'rev-parse'] },
  { failure: 'show', calls: ['fetch', 'rev-parse', 'show'] },
])('stops the release checklist on $failure under bash and bash -e', ({ failure, calls }) => {
  const script = `
    git() {
      printf 'git %s\\n' "$1" >&2
      if [ "$1" = "$failure" ]; then return 7; fi
      if [ "$1" = rev-parse ]; then printf '%s\\n' "$tagged_sha_fixture"; fi
    }
    ${releaseNotesCommand()}
    echo continued
  `;
  for (const flags of [[], ['-e']]) {
    const run = spawnSync('bash', [...flags, '-c', script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        version: '0.2.1',
        staged_sha: 'abc',
        tagged_sha_fixture: failure === 'mismatch' ? 'def' : 'abc',
        failure,
      },
    });
    expect(run.error).toBeUndefined();
    expect(run.status, run.stderr).toBe(1);
    expect(run.stdout).toBe('');
    expect(lines(run.stderr, /^git /)).toEqual(calls.map((call) => `git ${call}`));
    if (failure === 'mismatch') expect(run.stderr).toContain('not staged commit abc');
  }
});

it('keeps all generated sections in the documented changelog example without taking the next version', async () => {
  const { releaseNotesFor } = await import(notesModule);
  const instructions = docSection('docs/releasing.md', 'Prepare the release PR').replace(/^ {3}/gm, '');
  const example = fencedBlocks(instructions).find(({ language }) => language === 'markdown');
  expect(example, 'release PR instructions include a changelog example').toBeDefined();
  const [heading, , ...body] = example!.body.trimEnd().split('\n');
  expect(heading).toMatch(/^## \d+\.\d+\.\d+$/);
  expect(releaseNotesFor(`${example!.body}\n## 0.1.19\n\nOlder notes.\n`, heading!.slice(3))).toBe(body.join('\n'));
});

it.each(['```', '~~~~'])('preserves fenced and indented Markdown with CRLF changelog entries (%s)', async (fence) => {
  const { releaseNotesFor } = await import(notesModule);
  const notes = `    $ hewpin init\n\n${fence}md\n<!--\n## 0.2.1\n### Heading in the example\n${fence}`;
  const changelog = `# Changelog\n\n## 0.2.1\n\n${notes}\n\n## 0.1.19\n\nOlder notes.\n`;
  expect(releaseNotesFor(changelog.replaceAll('\n', '\r\n'), '0.2.1')).toBe(notes);
});

it.each([
  ['a backtick code span', '```hewpin init```\n\nMore notes.'],
  ['headings and fences in an HTML comment', '<!--\n## Draft heading\n```\n-->\n\nMore notes.'],
  ['notes after an HTML comment ends on the same line', '<!-- Draft\n--> Released.'],
  ['literal comment text in an inline code span', '`<!-- example -->`'],
  ['literal comment text in an indented code block', '    <!-- example -->'],
  ['literal comment text in a fenced code block', '```html\n<!-- example -->\n```'],
])('preserves %s without including the next version', async (_case, notes) => {
  const { releaseNotesFor } = await import(notesModule);
  const changelog = `## 0.2.1\n\n${notes}\n\n## 0.1.19\n\nOlder notes.\n`;
  expect(releaseNotesFor(changelog, '0.2.1')).toBe(notes);
});

it.each([
  ['the version heading is inside a comment', '<!--\n## 0.2.1\n\nDraft notes.\n-->'],
  ['the body contains only one comment', '## 0.2.1\n\n<!--\n## 0.2.1\n\nDraft notes.\n-->'],
  ['the body contains only adjacent comments', '## 0.2.1\n\n <!-- Draft --> <!--\n\nMore draft notes.\n-->'],
])('rejects a version entry when %s', async (_case, entry) => {
  const { releaseNotesFor } = await import(notesModule);
  const changelog = `${entry}\n\n## 0.1.19\n\nOlder notes.\n`;
  expect(() => releaseNotesFor(changelog, '0.2.1')).toThrow('CHANGELOG.md needs a nonempty ## 0.2.1 entry.');
});

it('preserves the existing GitHub project and separates approvals for the version, remote steps and Pages', () => {
  expect(release).toContain('xuansontrinh/hewpin');
  expect(release).toMatch(/rename/i);
  expect(release).toMatch(/history/i);
  expect(release).toMatch(/issues/i);
  expect(release).toMatch(/pull requests|PRs/);
  expect(release).toMatch(
    /(?:each|separate|every|one at a time).{0,80}(?:approv|permission)|approv.{0,80}(?:each|separate|every)/i,
  );
  expect(lines(release, /version/i, /approv|decide|choose|separate/i)).not.toEqual([]);
  expect(release).toContain('https://xuansontrinh.github.io/hewpin/');
  expect(lines(release, /Pages/i, /approv|permission/i)).not.toEqual([]);
  expect(release).toMatch(/format:check/);
  expect(release).toContain('typecheck');
  expect(release).toContain('npm test');
});

it('verifies public availability before recommending the install or deprecating the old package with migration guidance', () => {
  const verified = release.split(/npm view ["']?hewpin\b/);
  expect(verified.length, 'verify hewpin in the registry').toBeGreaterThan(1);
  expect(verified[0]).not.toMatch(/npm deprecate ["']?loopwright/);
  const after = verified.slice(1).join(' ');
  expect(after).toMatch(/npx hewpin|public install|install instructions|quick start/i);
  const notice = itemsOf(after).find((item) => /deprecat/i.test(item) && /loopwright/.test(item));
  expect(notice).toMatch(/hewpin migrate|migration|installation\.md/i);
  expect(lines(release, /versions|releases/i, /keep|retain|leave|remain|stay|available|never unpublish/i)).not.toEqual(
    [],
  );
  expect(release).not.toMatch(/^\s*npm unpublish\b/m);
});

it('previews repository and global migration separately, then checks the restarted sessions and updated shortcuts', () => {
  expect(migration).toMatch(/(?:stop|close|quit|exit)[^\n]*(?:sessions|agents|tools)/i);
  expect(lines(migration, /helpers/i, /review/i, /stop|end|finish|close|wait|quit/i)).not.toEqual([]);
  for (const flags of ['', ' --global']) {
    expect(migration).toContain(`\`npx hewpin migrate${flags} --dry-run\``);
    expect(migration).toContain(`\`npx hewpin migrate${flags}\``);
  }
  expect(migration).toMatch(/linked worktrees/i);
  expect(migration).toMatch(/confirm/i);
  for (const change of [/scripts/i, /shortcuts/i, /hewpin\.mjs/, /HEWPIN_/, /hewpin-flow/])
    expect(migration).toMatch(change);
  expect(migration).toMatch(/restart|reopen/i);
  const checks = itemsOf(migration)
    .filter((item) => /resum|verify|check\b|confirm/i.test(item))
    .join('\n');
  for (const detail of [/stage/i, /decision/i, /lock/i, /saved answers/i, /paused/i]) expect(checks).toMatch(detail);
});

it('explains recovery after a failed or interrupted migration and the power-loss limit', () => {
  expect(migration).toMatch(/recovery cop|backup/i);
  expect(migration).toMatch(/interrupt|crash|Ctrl\+C/i);
  expect(migration).toMatch(/full disk|disk (?:is )?full|out of (?:disk )?space/i);
  expect(migration).toMatch(/power (?:loss|failure|cut)|lose power/i);
  expect(lines(migration, /process|migration/i, /stopped|no longer running|not running|exited|dead/i)).not.toEqual([]);
  expect(migration).toMatch(/retry|try again|(?:rerun|run)[^\n]*migrate[^\n]*again/i);
  expect(lines(migration, '--force', /refuse|cannot|won['’]t|even|does not|doesn['’]t/i)).not.toEqual([]);
});
