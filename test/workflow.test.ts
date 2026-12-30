import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  other: string;
  origin: string;
  stubs: string;
}

function setup(): Setup {
  const root = mkdtempSync(join(tmpdir(), 'lw-wf-'));
  dirs.push(root);
  const origin = join(root, 'origin.git');
  const work = join(root, 'work');
  const stubs = join(root, 'stubs');
  mkdirSync(work);
  mkdirSync(stubs);
  git(root, 'init', '--bare', '-q', origin);
  git(work, 'init', '-q');
  git(work, 'config', 'user.email', 't@example.com');
  git(work, 'config', 'user.name', 't');
  git(work, 'config', 'commit.gpgsign', 'false');
  git(work, 'config', 'tag.gpgsign', 'false');
  writeFileSync(join(work, 'package.json'), JSON.stringify({ name: 'hewpin', version: '0.1.5' }));
  git(work, 'add', '.');
  git(work, 'commit', '-q', '-m', 'one');
  const other = git(work, 'rev-parse', 'HEAD');
  writeFileSync(join(work, 'a.txt'), 'x');
  git(work, 'add', '.');
  git(work, 'commit', '-q', '-m', 'two');
  const sha = git(work, 'rev-parse', 'HEAD');
  git(work, 'remote', 'add', 'origin', origin);
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  // npm view is-even@latest versions --json (https://docs.npmjs.com/cli/v11/commands/npm-view/)
  const npm = join(stubs, 'npm');
  writeFileSync(npm, `#!/bin/sh\necho '["0.1.0", "0.1.1", "0.1.2", "1.0.0"]'\n`);
  chmodSync(npm, 0o755);
  return { work, sha, other, origin, stubs };
}

function runDetect(s: Setup, version = '0.1.5') {
  const out = join(s.work, '..', 'gh-output');
  writeFileSync(out, '');
  const r = spawnSync('bash', ['-e', '-c', stepScript(PUBLISH, 'Detect unreleased version')], {
    cwd: s.work,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${s.stubs}:${process.env.PATH}`,
      SHA: s.sha,
      GITHUB_OUTPUT: out,
      APPROVED_VERSION: version,
    },
  });
  return { status: r.status, output: readFileSync(out, 'utf8'), stderr: r.stderr + r.stdout };
}

describe('publish.yml staging guard', () => {
  it.each([
    { name: 'hewpin', private: true, version: '0.1.5' },
    { name: 'other', version: '0.1.5' },
    { name: 'hewpin', version: '0.1.6' },
  ])('refuses a package outside the approval: %j', (pkg) => {
    const s = setup();
    writeFileSync(join(s.work, 'package.json'), JSON.stringify(pkg));
    const result = runDetect(s);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('approved version');
    expect(result.output).not.toContain('release=true');
  });

  it('skips a version already published, including one older than latest', () => {
    const s = setup();
    writeFileSync(join(s.work, 'package.json'), JSON.stringify({ name: 'hewpin', version: '0.1.1' }));
    const result = runDetect(s, '0.1.1');
    expect(result.status).toBe(0);
    expect(result.output).toContain('release=false');
  });

  it('does not stage on a registry error', () => {
    const s = setup();
    writeFileSync(join(s.stubs, 'npm'), '#!/bin/sh\nexit 1\n');
    const result = runDetect(s);
    expect(result.status).not.toBe(0);
    expect(result.output).not.toContain('release=true');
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
