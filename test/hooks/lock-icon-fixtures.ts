import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lines } from '../helpers.js';
import { copiedTask } from './copied-task.js';
import { LARGE_BODY, built, passed, plannedTask, runIn } from './finished-work-fixtures.js';
import { sessionCopy, trailSession } from './progress-trail-fixtures.js';

export const WIDGET = 'test/widget.test.ts';

/** The `test:` lines of the criteria in `text`, without their indentation. */
export const testLines = (text: string): string[] => lines(text, /^ *- test:/).map((l) => l.trim());

export function writeTestFiles(repo: string, ...paths: string[]): void {
  mkdirSync(join(repo, 'test'), { recursive: true });
  for (const path of paths) writeFileSync(join(repo, path), 'expects the name\n');
}

/** A session on a task in Test with the widget test locked, copied for each test. */
export const widgetLockedSession = () =>
  sessionCopy('widget locked', () => {
    const s = trailSession();
    writeTestFiles(s.repo, WIDGET);
    s.hp('stage', 'test');
    s.hp('lock', WIDGET);
    return s;
  });

/**
 * A large task in Test for its second slice. The criterion of `test/one.test.ts` has moved to the task folder with the
 * passed first slice, that of `test/two.test.ts` is in the main file. `locked` files were locked before that pass.
 */
export const passedSliceTask = (...locked: string[]): string =>
  copiedTask(`passed slice ${locked.join(' ')}`, () => {
    const repo = plannedTask(LARGE_BODY.replace('  - interface: src/two.ts', '$&\n  - test: test/two.test.ts'));
    const run = runIn(repo);
    writeTestFiles(repo, 'test/one.test.ts', 'test/two.test.ts');
    run(['stage', 'test']);
    if (locked.length) run(['lock', ...locked]);
    built(run, 'S1');
    passed(run, 'S1');
    run(['stage', 'test']);
    return repo;
  });
