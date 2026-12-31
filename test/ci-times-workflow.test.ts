import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ciRun, duration, fakeGitHub, WINDOWS_JOB } from './ci-times-helpers.js';
import { lines, readRepoFile } from './helpers.js';
import { fillExpressions } from './workflow-expression.js';

const ROOT = resolve(__dirname, '..');
const NAME = 'ci-times.yml';

const workflow = (name: string) => readRepoFile(`.github/workflows/${name}`).replace(/^\s*#.*\n/gm, '');

/** The entries of every `permissions:` block of a workflow, workflow-level or of a job. */
const permissions = (yml: string) =>
  [...yml.matchAll(/^( *)permissions:(.*)\n((?:\1 +.*\n)*)/gm)].flatMap(([, , inline, block]) =>
    [inline!, ...block!.split('\n')].map((entry) => entry.replace(/#.*/, '').trim()).filter(Boolean),
  );

/** The scripts of the workflow's steps that run the time report or write the run summary. */
const reportScripts = (yml: string) =>
  yml
    .split(/\n(?= +- )/)
    .flatMap((step) => {
      const found = /^( *(?:- )?)run: *(\|.*\n)?([\s\S]*)/m.exec(step);
      if (!found) return [];
      const [, indent, block, rest] = found;
      if (!block) return [rest!.split('\n')[0]!];
      const body = rest!.split('\n');
      const end = body.findIndex((line) => line.trim() && line.search(/\S/) <= indent!.length);
      return [body.slice(0, end < 0 ? body.length : end).join('\n')];
    })
    .filter((script) => /ci-times\.mjs|GITHUB_STEP_SUMMARY/.test(script));

describe('CI time report workflow', () => {
  it('runs after each completed CI run, whatever its result', () => {
    const yml = workflow(NAME);
    const on = /^on:\n((?: +.*\n|\n)+)/m.exec(yml)![1]!;
    const triggers = [...on.matchAll(/^ {2}(\w+):/gm)].map((found) => found[1]);
    expect(triggers).toContain('workflow_run');
    expect(triggers.filter((t) => t !== 'workflow_run' && t !== 'workflow_dispatch')).toEqual([]);
    expect(on).toMatch(/workflows: *(\[ *['"]?CI['"]? *\]|\n +- ['"]?CI['"]? *\n)/);
    expect(on).toMatch(/types: *(\[ *completed *\]|\n +- completed *\n)/);
    expect(on).not.toContain('branches');
    expect(yml).not.toMatch(/workflow_run\.conclusion *==/);
  });

  it('runs the script of the main branch and never code from a pull request', () => {
    const yml = workflow(NAME);
    expect(yml).toContain('actions/checkout@');
    // Without a `ref`, a workflow_run workflow checks out the default branch.
    // https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run
    for (const line of lines(yml, /^\s*ref:/)) {
      expect(line).toMatch(/ref: *['"]?(main|\$\{\{ *github\.event\.repository\.default_branch *\}\})['"]? *$/);
    }
    expect(yml).not.toMatch(/^\s*repository:/m);
    expect(yml).not.toContain('download-artifact');
    expect(yml).not.toMatch(/workflow_run\.(head_|pull_requests)/);
    expect(yml).not.toMatch(/\b(gh pr checkout|git (checkout|fetch|pull|switch))\b/);
  });

  // The stand-in gh is a shell script, which Windows cannot start by the name `gh`.
  it.skipIf(process.platform === 'win32')('puts the report in the run summary', () => {
    const yml = workflow(NAME);
    const github = fakeGitHub({ runs: [ciRun(3, 717)] });
    const contexts = {
      github: {
        token: 'stand-in',
        repository: 'octo/hewpin',
        server_url: 'https://github.com',
        run_id: 99,
        event_name: 'workflow_run',
        event: {
          repository: { default_branch: 'main' },
          workflow_run: { id: 3, event: 'push', head_branch: 'main', conclusion: 'success', status: 'completed' },
        },
      },
      secrets: { GITHUB_TOKEN: 'stand-in' },
    };
    const env = { ...github.env };
    // The entries of an `env:` block are the lines indented like its first one.
    for (const [, block] of yml.matchAll(/env:\n(( +)\w+:.*\n(?:\2\w+:.*\n)*)/g)) {
      for (const [, key, value] of block!.matchAll(/^ +(\w+): *(.*?) *$/gm)) {
        env[key!] = fillExpressions(value!.replace(/^(['"])(.*)\1$/, '$2'), contexts);
      }
    }
    // What the checkout gives the job.
    const checkout = mkdtempSync(join(tmpdir(), 'hp-checkout-'));
    for (const path of ['scripts', 'package.json']) cpSync(join(ROOT, path), join(checkout, path), { recursive: true });

    const scripts = reportScripts(yml);
    expect(scripts.length).toBeGreaterThan(0);
    for (const script of scripts) {
      // https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idstepsshell
      const r = spawnSync('bash', ['-eo', 'pipefail', '-c', fillExpressions(script, contexts)], {
        cwd: checkout,
        env,
        encoding: 'utf8',
      });
      expect(r.status, r.stderr).toBe(0);
    }
    const summary = github.summary().replace(/[*`]/g, '');
    expect(github.read().unanswered).toEqual([]);
    expect(lines(summary, WINDOWS_JOB).join('\n')).toMatch(duration(717_000));
  });

  it('is the only workflow that may write issues, while ci.yml keeps contents: read only', () => {
    const granted = permissions(workflow(NAME));
    expect(granted).toEqual(expect.arrayContaining(['actions: read', 'issues: write']));
    expect(granted.filter((p) => !['actions: read', 'issues: write', 'contents: read'].includes(p))).toEqual([]);
    expect(permissions(workflow('ci.yml'))).toEqual(['contents: read']);
    for (const other of readdirSync(join(ROOT, '.github/workflows')).filter((f) => f !== NAME)) {
      expect(permissions(workflow(other)), other).not.toContain('issues: write');
    }
  });
});
