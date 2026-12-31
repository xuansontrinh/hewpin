import { expect, it } from 'vitest';
import { lines, readRepoFile } from './helpers.js';
import { itemsOf } from './skill-text.js';

const release = readRepoFile('docs/releasing.md');
const install = readRepoFile('docs/installation.md');
const workflow = readRepoFile('.github/workflows/publish.yml').replace(/ *#.*$/gm, '');
const [beforeStage, afterStage] = workflow.split(/\bnpm stage publish\b/);

it('records the Hewpin 0.2.0 release candidate in the package and lockfile', () => {
  const pkg = JSON.parse(readRepoFile('package.json'));
  const lock = JSON.parse(readRepoFile('package-lock.json'));
  const candidate = { name: 'hewpin', version: '0.2.0' };
  expect(pkg).toMatchObject({
    ...candidate,
    bin: { hewpin: './dist/cli.js' },
    repository: { url: 'https://github.com/xuansontrinh/hewpin.git' },
  });
  expect(pkg).not.toHaveProperty('private');
  expect(lock).toMatchObject(candidate);
  expect(lock.packages['']).toMatchObject(candidate);
});

it('checks the Hewpin package before staging and never publishes directly', () => {
  expect(lines(workflow, /npm|npx/i, /loopwright/i)).toEqual([]);
  expect(afterStage).toBeDefined();
  expect(beforeStage).toContain('npm view');
  expect(beforeStage).toMatch(/npm view .*hewpin@|package\.json['"]\)\.name/);
  expect(workflow).not.toMatch(/\bnpm (?:publish|deprecate|unpublish)\b/);
});

it('stages only on manual dispatch', () => {
  // https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax-for-github-actions#on
  const triggers = /^on:\n((?: +.*\n)+)/m.exec(workflow.replace(/^ *\n/gm, ''))?.[1] ?? '';
  expect(lines(triggers, /^ {2}\S/)).toEqual(['  workflow_dispatch:']);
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
  expect(install).not.toMatch(/^\s*(?:npx hewpin|npm (?:i|install) (?:-g )?hewpin)\b/m);
});

it('previews repository and global migration separately, then checks the restarted sessions and updated shortcuts', () => {
  expect(install).toMatch(/npm run build|\.\.\/README\.md#quick-start/);
  expect(install).toMatch(/(?:stop|close|quit|exit)[^\n]*(?:sessions|agents|tools)/i);
  expect(lines(install, /helpers/i, /review/i, /stop|end|finish|close|wait|quit/i)).not.toEqual([]);
  expect(install).toContain('hewpin migrate --dry-run');
  expect(install).toContain('hewpin migrate --global');
  expect(install).toMatch(/hewpin migrate(?:`| *$)/m);
  expect(install).toMatch(/linked worktrees/i);
  expect(install).toMatch(/confirm/i);
  for (const change of [/scripts/i, /shortcuts/i, /hewpin\.mjs/, /HEWPIN_/, /hewpin-flow/])
    expect(install).toMatch(change);
  expect(install).toMatch(/restart|reopen/i);
  const checks = itemsOf(install)
    .filter((item) => /resum|verify|check\b|confirm/i.test(item))
    .join('\n');
  for (const detail of [/stage/i, /decision/i, /lock/i, /saved answers/i, /paused/i]) expect(checks).toMatch(detail);
});

it('explains recovery after a failed or interrupted migration and the power-loss limit', () => {
  expect(install).toMatch(/recovery cop|backup/i);
  expect(install).toMatch(/interrupt|crash|Ctrl\+C/i);
  expect(install).toMatch(/full disk|disk (?:is )?full|out of (?:disk )?space/i);
  expect(install).toMatch(/power (?:loss|failure|cut)|lose power/i);
  expect(lines(install, /process|migration/i, /stopped|no longer running|not running|exited|dead/i)).not.toEqual([]);
  expect(install).toMatch(/retry|try again|(?:rerun|run)[^\n]*migrate[^\n]*again/i);
  expect(lines(install, '--force', /refuse|cannot|won['’]t|even|does not|doesn['’]t/i)).not.toEqual([]);
});
