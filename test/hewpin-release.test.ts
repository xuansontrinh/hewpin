import { expect, it } from 'vitest';
import { docSection } from './docs-text.js';
import { lines, readRepoFile } from './helpers.js';
import { itemsOf } from './skill-text.js';

const release = readRepoFile('docs/releasing.md');
const migration = docSection('docs/installation.md', 'Migrate from loopwright');
const workflow = readRepoFile('.github/workflows/publish.yml').replace(/ *#.*$/gm, '');
const stage = workflow.indexOf('npm stage publish --access public');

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
  expect(lines(workflow, /: write$/)).toEqual(['  id-token: write']);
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
  expect(selection).toBeGreaterThan(-1);
  expect(ci).toBeGreaterThan(selection);
  expect(registry).toBeGreaterThan(ci);
  expect(stage).toBeGreaterThan(registry);
  for (const step of [workflow.slice(ci, registry), workflow.slice(registry, stage)]) {
    expect(step).toContain("if: steps.candidate.outputs.version != ''");
  }
  expect(workflow.slice(registry, stage)).toContain('npm view hewpin@latest');
  expect(workflow.slice(registry, stage)).toContain("if: steps.check.outputs.release == 'true'");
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
