import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { expect, it } from 'vitest';
import { newTask, oldTask, snapshot, text } from './hewpin-migrate-fixtures.js';
import { checkouts, inject, recoveryCopies, settings } from './hewpin-migrate-runs.js';

it('refuses the whole repository before changing originals if a linked filesystem lacks no-overwrite publication', () => {
  const run = checkouts();
  const { repo, linked, home, saved } = run;
  const before = snapshot(repo, linked, home);
  const result = inject(run, { action: 'unsupported', path: linked, originals: [...saved.keys()] });
  expect(result.stderr).not.toContain('Touched original');
  expect(result.exitCode, result.stdout.slice(-300)).not.toBe(0);
  expect(result.stdout + result.stderr).toMatch(/unsupported|not supported|ENOTSUP|ownership|no.overwrite|hard link/i);
  expect(snapshot(repo, linked, home)).toEqual(before);
});

function reportedCopy(copies: string[], output: string, repo: string) {
  expect(copies.length, 'separate recovery copy').toBeGreaterThan(0);
  expect(
    copies.some((copy) => {
      for (let dir = dirname(copy); dir !== repo && dir !== dirname(dir); dir = dirname(dir)) {
        if (dir !== join(repo, '.git') && output.includes(dir)) return true;
      }
      return false;
    }),
    output,
  ).toBe(true);
}

const editedSettings = '{"model":"editor save"}\n';

it.each([
  ['replacement', settings, 'save', editedSettings],
  ['removal', oldTask, 'save', 'Changed task\n'],
  ['removal of an identical replacement', oldTask, 'save', text],
  ['rollback', settings, 'save', editedSettings],
  ['recovery', settings, 'save', editedSettings],
  ['publication to a newly occupied path', newTask, 'save', text],
  ['an in-place edit immediately after publication', newTask, 'edit', 'Edited the new task\n'],
] as const)(
  'keeps the competing save during %s and reports how to recover the displaced versions',
  (operation, file, action, contents) => {
    const run = checkouts();
    const { repo } = run;
    const path = join(repo, file);
    const save = { action, path, contents };
    if (operation === 'recovery') expect(inject(run, { action: 'kill', path: settings }).exitCode).not.toBe(0);
    const result = operation === 'rollback' ? inject(run, { action: 'fail', path: settings }, save) : inject(run, save);
    const report = result.stdout.split(/\[y\/n\]|\(y\/n\)/i).at(-1) + result.stderr;
    expect(existsSync(path) && readFileSync(path, 'utf8') === contents, `editor save lost at ${path}`).toBe(true);
    expect(result.exitCode, report).not.toBe(0);
    expect(report).toMatch(/conflict|changed|exists|competing|ownership/i);
    expect(report.replaceAll('\\', '/')).toContain(relative(repo, path).split(sep).join('/'));
    expect(report).toMatch(
      /\b(?:recover|restore|compare|resolve|inspect|review|retry|rerun|move|merge)\b|run .*migrate/i,
    );
    if (file === newTask) expect(readFileSync(join(repo, oldTask), 'utf8')).toBe(text);
    else reportedCopy(recoveryCopies(run)(run.saved.get(path)!), report, repo);
  },
);

it('retains the actual displaced task separately when another save takes its place before restoration', () => {
  const run = checkouts();
  const path = join(run.repo, oldTask);
  const first = 'First unscheduled save\n';
  const last = 'Last unscheduled save\n';
  const result = inject(run, { action: 'save', path, contents: first }, { action: 'occupy', path, contents: last });
  expect(readFileSync(path, 'utf8')).toBe(last);
  const copies = recoveryCopies(run);
  for (const version of [first, text])
    reportedCopy(copies(Buffer.from(version)), result.stdout + result.stderr, run.repo);
  expect(result.exitCode).not.toBe(0);
});
