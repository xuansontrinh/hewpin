import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readRepoFile } from './helpers.js';
import { ciGates, runCiGate, runScript, stepScript } from './workflow-step-script.js';

const publishGate = ciGates['publish.yml'];
const PUBLISH = publishGate.workflow;

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

interface Setup {
  work: string;
  sha: string;
  before: string;
  other: string;
}

function setup(): Setup {
  const root = mkdtempSync(join(tmpdir(), 'hp-wf-'));
  dirs.push(root);
  const origin = join(root, 'origin.git');
  const work = join(root, 'work');
  mkdirSync(work);
  git(root, 'init', '--bare', '-q', origin);
  git(work, 'init', '-q');
  git(work, 'config', 'user.email', 't@example.com');
  git(work, 'config', 'user.name', 't');
  git(work, 'config', 'commit.gpgsign', 'false');
  git(work, 'config', 'tag.gpgsign', 'false');
  writeFileSync(join(work, 'package.json'), JSON.stringify({ name: 'hewpin', version: '0.1.4' }));
  git(work, 'add', '.');
  git(work, 'commit', '-q', '-m', 'one');
  const before = git(work, 'rev-parse', 'HEAD');
  writeFileSync(join(work, 'package.json'), JSON.stringify({ name: 'hewpin', version: '0.1.5' }));
  git(work, 'commit', '-qam', 'bump version');
  const other = git(work, 'rev-parse', 'HEAD');
  writeFileSync(join(work, 'a.txt'), 'x');
  git(work, 'add', '.');
  git(work, 'commit', '-q', '-m', 'two');
  const sha = git(work, 'rev-parse', 'HEAD');
  git(work, 'remote', 'add', 'origin', origin);
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  mkdirSync(join(work, 'scripts'));
  writeFileSync(join(work, 'scripts', 'check-release-tag.sh'), readRepoFile('scripts/check-release-tag.sh'));
  return { work, sha, before, other };
}

function runGuard(s: Setup, script: string, env: Record<string, string>) {
  const out = join(s.work, '..', 'gh-output');
  writeFileSync(out, '');
  const result = runScript(script, { SHA: s.sha, GITHUB_OUTPUT: out, ...env }, s.work);
  return { ...result, output: readFileSync(out, 'utf8') };
}

function runSelect(s: Setup, event: 'push' | 'workflow_dispatch', before = s.before, approved = '') {
  return runGuard(s, stepScript(PUBLISH, 'Select staging version'), {
    GITHUB_EVENT_NAME: event,
    BEFORE: before,
    APPROVED_VERSION: approved,
  });
}

function runDetect(s: Setup, version = '0.1.5', versions = '["0.0.0-stage", "0.2.0"]') {
  // Output observed from npm view hewpin@latest versions --json (https://docs.npmjs.com/cli/v11/commands/npm-view/).
  const npm = `npm() {
    [ "$*" = 'view hewpin@latest versions --json' ] || return 99
    [ "$VERSIONS" != api-error ] || return 7
    printf '%s\\n' "$VERSIONS"
  }`;
  return runGuard(s, `${npm}\n${stepScript(PUBLISH, 'Detect unreleased version')}`, {
    VERSION: version,
    VERSIONS: versions,
  });
}

describe('publish.yml version selection', () => {
  it.each([
    { name: 'hewpin', private: true, version: '0.1.5' },
    { name: 'other', version: '0.1.5' },
    { name: 'hewpin', version: '0.0.0' },
    { name: 'hewpin', version: '0.1.5\nversion=0.1.6' },
  ])('rejects an invalid release package: %j', (pkg) => {
    const s = setup();
    writeFileSync(join(s.work, 'package.json'), JSON.stringify(pkg));
    expect(runSelect(s, 'push')).toMatchObject({
      status: 1,
      message: expect.stringContaining('Expected a non-private hewpin package with a release version'),
      output: '',
    });
  });

  it('compares the whole push and finds a version bump before the tip', () => {
    const s = setup();
    expect(runSelect(s, 'push')).toMatchObject({ status: 0, output: 'version=0.1.5\n' });
  });

  it('skips a push with no version change and refuses to guess if the prior commit cannot be fetched', () => {
    const s = setup();
    expect(runSelect(s, 'push', s.other)).toMatchObject({ status: 0, output: 'unchanged=true\n' });
    const missing = runSelect(s, 'push', 'f'.repeat(40));
    expect(missing.status).not.toBe(0);
    expect(missing.output).toBe('');
  });

  it('allows manual retries on an unchanged version only when it matches the approved version', () => {
    const s = setup();
    expect(runSelect(s, 'workflow_dispatch', s.other, '0.1.5')).toMatchObject({ status: 0, output: 'version=0.1.5\n' });
    expect(runSelect(s, 'workflow_dispatch', s.other, '0.1.6')).toMatchObject({
      status: 1,
      message: expect.stringContaining('approved version'),
      output: '',
    });
  });
});

describe.each(Object.entries(ciGates))('%s push CI gate', (workflow, gate) => {
  it.skipIf(process.platform === 'win32' && workflow === 'pages.yml').each([
    ['success', 0],
    ['failure', 1],
    ['cancelled', 1],
    ['api-error', 7],
  ])('waits for the exact main push CI revision and handles %s', (conclusion, status) => {
    const result = runCiGate(gate, 'push', conclusion, true);
    expect(result.status).toBe(status);
    if (status === 1) expect(result.message).toContain(`concluded: ${conclusion}. Not ${gate.action}.`);
  });
});

it('only accepts a manual staging retry if push CI has already passed', () => {
  expect(runCiGate(publishGate, 'workflow_dispatch', 'success', false).status).toBe(0);
  expect(runCiGate(publishGate, 'workflow_dispatch', 'success', true)).toMatchObject({
    status: 1,
    message: expect.stringContaining('No successful CI run for a push of ci-revision; not staging.'),
  });
});

describe('publish.yml registry guard', () => {
  it('skips a version already published, including one older than latest', () => {
    expect(runDetect(setup(), '0.0.0-stage')).toMatchObject({ status: 0, output: 'release=false\n' });
  });

  it.each(['api-error', 'not json', '"0.2.0"'])('does not stage on an invalid registry response: %s', (versions) => {
    const result = runDetect(setup(), '0.1.5', versions);
    expect(result.status).not.toBe(0);
    expect(result.output).toBe('');
  });
});

describe('publish.yml tag guard', () => {
  it('allows staging with no remote tag', () => {
    const r = runDetect(setup());
    expect(r.status).toBe(0);
    expect(r.output).toContain('release=true');
  });

  it('lightweight remote tag at the release SHA passes', () => {
    const s = setup();
    git(s.work, 'tag', 'v0.1.5', s.sha);
    git(s.work, 'push', '-q', 'origin', 'v0.1.5');
    const r = runDetect(s);
    expect(r.status).toBe(0);
    expect(r.output).toContain('release=true');
  });

  it('annotated remote tag peeling to the release SHA passes', () => {
    const s = setup();
    git(s.work, 'tag', '-a', 'v0.1.5', '-m', 'v0.1.5', s.sha);
    git(s.work, 'push', '-q', 'origin', 'v0.1.5');
    const r = runDetect(s);
    expect(r.status).toBe(0);
    expect(r.output).toContain('release=true');
  });

  it('lightweight remote tag at another commit fails', () => {
    const s = setup();
    git(s.work, 'tag', 'v0.1.5', s.other);
    git(s.work, 'push', '-q', 'origin', 'v0.1.5');
    const r = runDetect(s);
    expect(r.status).not.toBe(0);
    expect(r.output).not.toContain('release=true');
  });

  it('annotated remote tag peeling to another commit fails', () => {
    const s = setup();
    git(s.work, 'tag', '-a', 'v0.1.5', '-m', 'old', s.other);
    git(s.work, 'push', '-q', 'origin', 'v0.1.5');
    const r = runDetect(s);
    expect(r.status).not.toBe(0);
    expect(r.output).not.toContain('release=true');
  });

  it('ignores a branch whose name ends with the tag ref', () => {
    const s = setup();
    git(s.work, 'push', '-q', 'origin', `${s.other}:refs/heads/archive/refs/tags/v0.1.5`);
    expect(runDetect(s)).toMatchObject({ status: 0, output: 'release=true\n' });
  });

  it('fails when git ls-remote fails', () => {
    const s = setup();
    git(s.work, 'remote', 'set-url', 'origin', join(s.work, '..', 'does-not-exist.git'));
    const r = runDetect(s);
    expect(r.status).not.toBe(0);
    expect(r.output).not.toContain('release=true');
  });
});

describe('publish.yml npm pin', () => {
  it('pins npm@11.15.0 and no longer installs npm@latest', () => {
    expect(PUBLISH).toContain('npm@11.15.0');
    expect(PUBLISH).not.toContain('npm@latest');
  });
});
