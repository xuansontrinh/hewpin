import { expect, it } from 'vitest';
import { readRepoFile } from './helpers.js';
import { ciGates, runCiGate } from './workflow-step-script.js';

const pagesGate = ciGates['pages.yml'];
const workflow = pagesGate.workflow.replace(/ *#.*$/gm, '');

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
  const triggers = /^on:\n((?: +.*\n)+)/m.exec(workflow.replace(/^[ \t]*\n/gm, ''))?.[1] ?? '';
  expect([...triggers.matchAll(/^ {2}(\w+):/gm)].map(([, event]) => event).sort()).toEqual([
    'push',
    'workflow_dispatch',
  ]);
  const push = /^ {2}push:\n((?: {4}.*\n)+)/m.exec(triggers)?.[1] ?? '';
  expect(push).toMatch(/^ {4}branches: \[main\]$/m);
  const paths = /^ {4}paths:\n((?: {6}.*\n)+)/m.exec(push)?.[1] ?? '';
  expect(paths.trim().split(/\n +/).sort()).toEqual([
    "- '.github/workflows/pages.yml'",
    "- 'scripts/demo-pages.mjs'",
    "- 'scripts/demo-preview.mjs'",
    "- 'scripts/demo/**'",
    "- 'scripts/wait-for-push-ci.sh'",
  ]);
  expect(workflow).toContain("if: github.ref == 'refs/heads/main'");
});

it('builds the gated revision and uploads only its demo site before deploying', () => {
  const gate = workflow.indexOf(`name: ${pagesGate.step}`);
  const checkout = workflow.indexOf('uses: actions/checkout@');
  const build = workflow.indexOf('run: node scripts/demo-pages.mjs');
  expect(checkout).toBeGreaterThan(-1);
  expect(gate).toBeGreaterThan(checkout);
  expect(build).toBeGreaterThan(gate);
  expect(workflow).toContain('ref: ${{ github.sha }}');
  expect(workflow).toMatch(/^ {2}deploy:\n {4}needs: build$/m);
  // https://github.com/actions/upload-pages-artifact#inputs
  const upload = workflow.split(/\n +-(?= )/).find((step) => step.includes('actions/upload-pages-artifact@'));
  expect(upload).toMatch(/^ +path: demo-site$/m);
});

it.skipIf(process.platform === 'win32')('waits for passing push CI on a manual Pages retry', () => {
  expect(runCiGate(pagesGate, 'workflow_dispatch', 'success', true).status).toBe(0);
});
