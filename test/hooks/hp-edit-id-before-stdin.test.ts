import { describe, expect, it } from 'vitest';
import { sectionOf, taskText, write, writerTask } from './hp-write-helpers.js';
import { runHpWithOpenStdin } from './open-stdin.js';

async function expectRefusedAtOnce(repo: string, args: string[], message: RegExp): Promise<void> {
  const before = taskText(repo);
  const r = await runHpWithOpenStdin(repo, args);
  expect(r.finished, `${args.join(' ')} waited for stdin`).toBe(true);
  expect(r.code, r.stdout).toBe(1);
  expect(r.stderr).toMatch(message);
  expect(taskText(repo)).toBe(before);
}

describe('edit with a stdin that stays open', () => {
  it.each([
    ['without an id', ['edit'], /expected an id|\bid\b/i],
    ['with --help', ['edit', '--help'], /--help|expected an id/],
    ['with a word that is no id', ['edit', 'bogus'], /bogus|expected an id/],
  ])('is refused at once %s', async (_name, args, message) => {
    await expectRefusedAtOnce(writerTask().repo, args, message);
  });

  it('refuses an id no entry has at once, while a known one still takes its new text from stdin', async () => {
    const { repo } = writerTask();
    await expectRefusedAtOnce(repo, ['edit', 'D99'], /D99/);
    expect(sectionOf(write(repo, ['edit', 'D1'], 'new wording\n'), 'Decisions')).toContain('[asked] new wording');
  });
});
