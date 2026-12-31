import { posix } from 'node:path';
import { expect, it } from 'vitest';
import { readRepoFile } from './helpers.js';

it('documents the shared source, local builds and live check before linking the Pages demo', () => {
  const guide = readRepoFile('docs/writing-documentation-guidelines.md');
  for (const source of ['scripts/demo/story.json', 'durationMs', '.css']) expect(guide).toContain(source);
  for (const output of ['index.html', 'demo.gif', 'demo-session.txt']) expect(guide).toContain(output);
  expect(guide).toContain('node scripts/record-demo.mjs');
  expect(guide).toContain('https://xuansontrinh.github.io/hewpin/');
  expect(guide).toMatch(/GitHub Actions/i);
});

it('packages a dedicated demo directory for Pages only on manual dispatch', () => {
  const workflow = readRepoFile('.github/workflows/pages.yml').replace(/ *#.*$/gm, '');
  // https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax-for-github-actions#on
  const triggers = /^on:(.*(?:\n +.*)*)/m.exec(workflow.replace(/^ *\n/gm, ''))?.[1];
  expect(triggers?.replace(/[\s[\]{}:'"]/g, '')).toBe('workflow_dispatch');
  // https://github.com/actions/upload-pages-artifact#inputs
  const upload = workflow.split(/\n +-(?= )/).find((step) => step.includes('actions/upload-pages-artifact@'));
  const path = /^ +path: +['"]?([\w./-]+)['"]? *$/m.exec(upload ?? '')?.[1];
  expect(path, 'Pages artifact directory').toBeDefined();
  expect(posix.normalize(path!).replace(/\/$/, '')).not.toMatch(/^(?:\.|docs)?$|^\/|^\.\./);
});
