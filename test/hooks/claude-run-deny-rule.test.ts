import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';

const { claudeArgs } = await import(pathToFileURL(resolve(__dirname, '../../content/hooks/claude-run.mjs')).href);

// On Windows a backslash separates folders.
it.skipIf(process.platform === 'win32')('matches a backslash in the folder name of the checkout with ?', () => {
  const args = claudeArgs('implementer', {
    hewpin: '/home/.config/hewpin/hooks/hewpin.mjs',
    checks: [],
    top: '/work/a\\b',
    locked: ['test/t.test.ts'],
  });
  expect(args.at(-1)).toBe('Edit(//work/a?b/test/t.test.ts)');
});
