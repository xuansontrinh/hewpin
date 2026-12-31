import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readRepoFile } from './helpers.js';
import { stepScript } from './workflow-step-script.js';

const PUBLISH = readRepoFile('.github/workflows/publish.yml');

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
  return { work, sha, before, other };
}

function runScript(script: string, env: Record<string, string>, cwd?: string) {
  const result = spawnSync('bash', ['-eo', 'pipefail', '-c', script], {
    cwd,
    encoding: 'utf8',
    timeout: 4_000,
    env: { ...process.env, ...env },
  });
  expect(result.error).toBeUndefined();
  return { status: result.status, message: result.stdout + result.stderr };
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
    expect(runSelect(s, 'push', s.other)).toMatchObject({ status: 0, output: '' });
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

describe('publish.yml CI gate', () => {
  const script = `
waited=0
sleep() { waited=1; }
gh() {
  [[ " $* " == *' --repo xuansontrinh/hewpin --workflow ci.yml --branch main --commit release-sha --event push '* ]] || return 99
  if [[ "$WAIT_FOR_CI" == yes && "$waited" == 0 ]]; then return 0; fi
  if [[ "$CONCLUSION" == api-error ]]; then return 7; fi
  printf '%s\\n' "$CONCLUSION"
}
${stepScript(PUBLISH, 'Require passing CI for this commit')}`;

  it.each([
    ['push', 'success', 'yes', 0],
    ['push', 'failure', 'yes', 1],
    ['push', 'cancelled', 'yes', 1],
    ['push', 'api-error', 'no', 7],
    ['workflow_dispatch', 'success', 'no', 0],
    ['workflow_dispatch', '', 'yes', 1],
  ])('gates %s on exact push CI with conclusion %j (initially pending: %s)', (event, conclusion, wait, status) => {
    const result = runScript(script, {
      GITHUB_EVENT_NAME: event,
      GITHUB_REPOSITORY: 'xuansontrinh/hewpin',
      SHA: 'release-sha',
      WAIT_FOR_CI: wait,
      CONCLUSION: conclusion,
    });
    expect(result.status).toBe(status);
    if (status === 1) expect(result.message).toMatch(/not staging/i);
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
  it('references git ls-remote and the peeled tag in the detect step', () => {
    const script = stepScript(PUBLISH, 'Detect unreleased version');
    expect(script).toContain('ls-remote');
    expect(script).toContain('^{}');
  });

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
