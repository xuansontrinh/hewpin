import { describe, expect, it } from 'vitest';
import { context } from './context-fixtures.js';
import { FLAT_BODY, built, pieceText, plannedTask, reviewed, runIn } from './finished-work-fixtures.js';
import { hp } from './hp-save-helpers.js';
import { taskText, write } from './hp-write-helpers.js';
import { olderTask } from './started-task-fixtures.js';

const FREE_TEXT = ['Goal', 'Bug report', 'Root cause', 'Evidence', 'Notes for Done'];

/** The lines of a section as they are written, spaces included, without the blank lines. */
const linesIn = (text: string, name: string): string[] =>
  text
    .split(/^## /m)
    .find((section) => section.split('\n')[0]!.endsWith(name))!
    .split('\n')
    .slice(1)
    .filter((line) => line !== '');

const quoteIn = (repo: string, name: string) => linesIn(taskText(repo), name);

describe.each([
  ['a task with a folder', false],
  ['a task in one file', true],
])('quoted free text of %s', (_name, oneFile) => {
  const task = () => plannedTask(FLAT_BODY, { oneFile });

  it.each(FREE_TEXT)('%s keeps the spaces at the end of its last line through --set and --append', (name) => {
    const repo = task();
    write(repo, ['section', name, '--set'], 'first line   \n');
    expect(quoteIn(repo, name)).toEqual(['> first line   ']);
    write(repo, ['section', name, '--append'], 'second line  \n');
    const added = quoteIn(repo, name).filter((line) => !line.startsWith('> [from '));
    expect(added).toEqual(['> first line   ', '> second line  ']);
  });

  it('keeps a last line of spaces only when more is appended', () => {
    const repo = task();
    write(repo, ['section', 'Evidence', '--set'], 'code\n    \n');
    write(repo, ['section', 'Evidence', '--append'], 'more\n');
    expect(quoteIn(repo, 'Evidence')).toEqual(['> code', '>     ', '> more']);
  });

  it.each(FREE_TEXT)('%s gets one blank line from an appended line break and none from empty input', (name) => {
    const repo = task();
    write(repo, ['section', name, '--set'], 'first line\n');
    write(repo, ['section', name, '--append'], '');
    expect(quoteIn(repo, name)).toEqual(['> first line']);
    write(repo, ['section', name, '--append'], '\n');
    expect(quoteIn(repo, name)).toEqual(['> first line', '>']);
    write(repo, ['section', name, '--append'], 'third line\n');
    expect(quoteIn(repo, name).filter((line) => !line.startsWith('> [from '))).toEqual([
      '> first line',
      '>',
      '> third line',
    ]);
  });

  it('keeps the spaces in what context main prints', () => {
    const repo = task();
    hp(repo, ['set', 'kind', 'fix']);
    const sections = ['Goal', 'Bug report', 'Root cause'];
    for (const name of sections) write(repo, ['section', name, '--set'], `${name} ends in spaces   \n`);
    const printed = context(repo, 'main').split('\n');
    for (const name of sections) expect(printed).toContain(`> ${name} ends in spaces   `);
  });
});

it('keeps the spaces when a task in one file switches to a task folder', () => {
  const goal = '> Ship the widget.   ';
  const note = '> the last note   ';
  const repo = olderTask(`${FLAT_BODY.replace('> Ship the widget.', goal)}\n## 🗒️ Notes for Done\n\n${note}\n`);
  const run = runIn(repo);
  built(run);
  reviewed(run, 'pass', undefined);
  pieceText(repo, 'task.md');
  expect(quoteIn(repo, 'Goal')).toEqual([goal]);
  expect(quoteIn(repo, 'Notes for Done')).toEqual([note]);
});
