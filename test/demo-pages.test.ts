import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { readRepoFile } from './helpers.js';
import { stepScript } from './workflow-step-script.js';

const workflow = readRepoFile('.github/workflows/pages.yml').replace(/ *#.*$/gm, '');

it('documents the shared source, offline builds and signed-out checks for the public demo', () => {
  const guide = readRepoFile('docs/writing-documentation-guidelines.md');
  for (const source of ['scripts/demo/story.json', 'durationMs', '.css']) expect(guide).toContain(source);
  for (const output of ['index.html', 'demo.gif', 'demo-session.txt']) expect(guide).toContain(output);
  for (const script of ['demo-preview', 'demo-pages', 'record-demo'])
    expect(guide).toContain(`node scripts/${script}.mjs`);
  expect(guide).toContain('https://xuansontrinh.github.io/hewpin/');
  expect(guide).toContain('push CI passes for that exact commit');
  expect(guide).toContain('dispatch **Publish the Hewpin demo** on `main`');
});

it('accepts manual retries and only triggers automatically for demo changes pushed to main', () => {
  // https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax-for-github-actions#on
  const triggers = /^on:\n((?: +.*\n)+)/m.exec(workflow)?.[1] ?? '';
  expect([...triggers.matchAll(/^ {2}(\w+):/gm)].map(([, event]) => event).sort()).toEqual([
    'push',
    'workflow_dispatch',
  ]);
  expect(triggers).toMatch(/^ {4}branches: \[main\]$/m);
  expect([...triggers.matchAll(/^ {6}- '([^']+)'$/gm)].map(([, path]) => path).sort()).toEqual([
    '.github/workflows/pages.yml',
    'scripts/demo-pages.mjs',
    'scripts/demo-preview.mjs',
    'scripts/demo/**',
  ]);
  expect(workflow).toContain("if: github.ref == 'refs/heads/main'");
});

it('builds the gated revision and uploads only its demo site before deploying', () => {
  const gate = workflow.indexOf('name: Require passing push CI for this commit');
  const checkout = workflow.indexOf('uses: actions/checkout@');
  expect(gate).toBeGreaterThan(-1);
  expect(checkout).toBeGreaterThan(gate);
  expect(workflow).toContain('ref: ${{ github.sha }}');
  expect(workflow).toMatch(/^ {2}deploy:\n {4}needs: build$/m);
  // https://github.com/actions/upload-pages-artifact#inputs
  const upload = workflow.split(/\n +-(?= )/).find((step) => step.includes('actions/upload-pages-artifact@'));
  expect(upload).toMatch(/^ +path: demo-site$/m);
});

it.skipIf(process.platform === 'win32').each(['success', 'failure', 'cancelled', 'api-error'])(
  'waits for the exact main push CI revision and handles %s',
  (conclusion) => {
    const script = stepScript(workflow, 'Require passing push CI for this commit');
    const result = spawnSync(
      'bash',
      [
        '-eo',
        'pipefail',
        '-c',
        `
GITHUB_REPOSITORY=owner/hewpin
GITHUB_SHA=ci-revision
waited=0
sleep() { waited=1; }
gh() {
  [[ " $* " == *' --repo owner/hewpin --workflow ci.yml --branch main --commit ci-revision --event push '* ]] || return 99
  if [[ "$waited" == 1 ]]; then
    if [[ "$CI_CONCLUSION" == api-error ]]; then return 7; fi
    printf '%s\\n' "$CI_CONCLUSION"
  fi
}
${script}
`,
      ],
      { encoding: 'utf8', timeout: 2_000, env: { ...process.env, CI_CONCLUSION: conclusion } },
    );
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(conclusion === 'success' ? 0 : conclusion === 'api-error' ? 7 : 1);
    if (conclusion === 'failure' || conclusion === 'cancelled')
      expect(result.stdout).toContain(`concluded: ${conclusion}`);
  },
);
