import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CI, steps, testStep } from './ci-test-job.js';
import { stepScript } from './workflow-step-script.js';

const gitStep = () => steps.findIndex((s) => s.includes('git --exec-path'));

/** Runs the git step the way GitHub runs a `shell: bash` step and returns the folders it puts on PATH. */
function runGitStep(env: Record<string, string> = {}) {
  const pathFile = join(mkdtempSync(join(tmpdir(), 'hp-github-path-')), 'path');
  writeFileSync(pathFile, '');
  const name = /name: (.*)/.exec(steps[gitStep()] ?? '')?.[1] ?? 'git --exec-path';
  // https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idstepsshell
  const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', stepScript(CI, name)], {
    encoding: 'utf8',
    env: { ...process.env, ...env, GITHUB_PATH: pathFile },
  });
  const added = readFileSync(pathFile, 'utf8').split(/\r?\n/).filter(Boolean);
  return { status: r.status, output: r.stdout + r.stderr, added };
}

/** A Git for Windows folder and a PATH whose `git` reports it. */
function fakeGitForWindows() {
  const root = join(mkdtempSync(join(tmpdir(), 'hp-git-for-windows-')), 'Program Files', 'Git', 'ucrt64');
  const bin = join(root, 'bin');
  const launcher = join(root, 'launcher');
  mkdirSync(join(root, 'libexec', 'git-core'), { recursive: true });
  mkdirSync(bin);
  mkdirSync(launcher);
  writeFileSync(
    join(launcher, 'git'),
    `#!/bin/sh\n[ "$1" = --exec-path ] && echo '${join(root, 'libexec', 'git-core')}'\n`,
  );
  chmodSync(join(launcher, 'git'), 0o755);
  return { bin, env: { PATH: `${launcher}${delimiter}${process.env['PATH']}` } };
}

describe('CI step that starts git without its launcher', () => {
  it('runs in bash on Windows only, before the tests', () => {
    const step = steps[gitStep()] ?? '';
    expect(step).toMatch(/^\s+(- )?if: .*(runner\.os == 'Windows'|matrix\.os == 'windows-latest')/m);
    expect(step).toMatch(/^\s+shell: bash$/m);
    expect(gitStep()).toBeLessThan(testStep());
  });

  // On Windows bash puts its own git folder first, so a stand-in git is never reached there.
  describe.skipIf(process.platform === 'win32')('with a stand-in git', () => {
    it('puts the folder of the real git.exe on PATH', () => {
      const { bin, env } = fakeGitForWindows();
      writeFileSync(join(bin, 'git.exe'), '');
      const r = runGitStep(env);
      expect(r.status, r.output).toBe(0);
      expect(r.added.map((folder) => resolve(folder))).toEqual([bin]);
    });

    it('prints a notice and leaves PATH alone when git.exe is not there', () => {
      const r = runGitStep(fakeGitForWindows().env);
      expect(r.status, r.output).toBe(0);
      expect(r.output).toContain('::notice');
      expect(r.added).toEqual([]);
    });
  });

  it.runIf(process.platform === 'win32')('adds a folder Windows programs can open, holding git.exe', () => {
    const r = runGitStep();
    expect(r.status, r.output).toBe(0);
    expect(r.added).toHaveLength(1);
    expect(existsSync(join(r.added[0]!, 'git.exe'))).toBe(true);
  });
});
