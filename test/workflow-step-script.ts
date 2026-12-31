import { spawnSync } from 'node:child_process';
import { expect } from 'vitest';
import { readRepoFile, repoPath } from './helpers.js';

export const ciGates = {
  'pages.yml': {
    workflow: readRepoFile('.github/workflows/pages.yml'),
    step: 'Require passing push CI for this commit',
    action: 'deploying',
  },
  'publish.yml': {
    workflow: readRepoFile('.github/workflows/publish.yml'),
    step: 'Require passing CI for this commit',
    action: 'staging',
  },
};

/** The `run: |` script of the step named `name` in the workflow text `yml`. */
export function stepScript(yml: string, name: string): string {
  const lines = yml.split('\n');
  const start = lines.findIndex((l) => l.trim() === `- name: ${name}`);
  if (start < 0) throw new Error(`step not found: ${name}`);
  const runIdx = lines.findIndex((l, i) => i > start && /^\s+run: \|\s*$/.test(l));
  if (runIdx < 0) throw new Error(`no run script in step: ${name}`);
  const indent = /^(\s*)/.exec(lines[runIdx + 1]!)![1]!.length;
  const body: string[] = [];
  for (let i = runIdx + 1; i < lines.length; i++) {
    const l = lines[i]!;
    if (l.trim() !== '' && !(/^(\s*)/.exec(l)![1]!.length >= indent)) break;
    body.push(l.slice(indent));
  }
  return body.join('\n');
}

export function runScript(script: string, env: Record<string, string>, cwd?: string) {
  const result = spawnSync('bash', ['-eo', 'pipefail', '-c', script], {
    cwd,
    encoding: 'utf8',
    timeout: 4_000,
    env: { ...process.env, ...env },
  });
  expect(result.error).toBeUndefined();
  return { status: result.status, message: result.stdout + result.stderr };
}

export function runCiGate(
  { workflow, step }: { workflow: string; step: string },
  event: string,
  conclusion: string,
  pending: boolean,
) {
  const standIns = `
sleep() { waited=1; }
gh() {
  [[ "$*" == 'run list --repo xuansontrinh/hewpin --workflow ci.yml --branch main --commit ci-revision --event push --limit 1 --json conclusion --jq .[0].conclusion // ""' ]] || return 99
  if [[ "$WAIT_FOR_CI" == yes && "\${waited:-0}" == 0 ]]; then return 0; fi
  if [[ "$CONCLUSION" == api-error ]]; then return 7; fi
  printf '%s\\n' "$CONCLUSION"
}
export -f gh sleep
`;
  return runScript(
    `${standIns}\n${stepScript(workflow, step)}`,
    {
      GITHUB_EVENT_NAME: event,
      GITHUB_REPOSITORY: 'xuansontrinh/hewpin',
      GITHUB_SHA: 'ci-revision',
      WAIT_FOR_CI: pending ? 'yes' : 'no',
      CONCLUSION: conclusion,
    },
    repoPath('.'),
  );
}
