import { describe, expect, it } from 'vitest';
import { lines } from '../helpers.js';
import { context, contextTask } from './context-fixtures.js';
import { LABEL, addPickedItem } from './locked-pick-fixtures.js';
import { sectionOf, write } from './hp-write-helpers.js';
import { addFixItem, firstPick } from './minor-fixes-fixtures.js';
import { sessionCopy } from './progress-trail-fixtures.js';

const openItems = (text: string) => sectionOf(text, 'Open work items') ?? '';

const LABEL_READERS = [['tester'], ['reviewer', '--pass', 'blind'], ['reviewer', '--pass', 'change'], ['main']];

describe.each([
  ['a task without slices', false],
  ['a large task', true],
])('the starting context with a labeled work item open on %s', (_name, large) => {
  const inBuild = () =>
    sessionCopy(`picks in build ${large}`, () => {
      const s = firstPick(large);
      addPickedItem(s, 'locked-fix-item');
      addFixItem(s, 'source-fix-item');
      s.hp('stage', 'build');
      return s;
    });

  it('keeps it out of the open work items of the implementer and names it as left out', () => {
    const text = context(inBuild().repo, 'implementer');
    expect(openItems(text)).toContain('source-fix-item');
    expect(openItems(text)).not.toContain('locked-fix-item');
    expect(sectionOf(text, 'Left out')).toMatch(/\bW1\b/);
  });

  it.each(LABEL_READERS)('lists it with its label for %s', (...role) => {
    const item = lines(openItems(context(inBuild().repo, ...role)), 'locked-fix-item');
    expect(item).toHaveLength(1);
    expect(item[0]).toContain(`W1 ⬜ ${LABEL}`);
  });
});

it('the implementer of a slice is not given a labeled work item of that slice', () => {
  const { repo } = contextTask('build');
  write(repo, ['edit', 'W3', '--tag', 'locked-test']);
  const text = context(repo, 'implementer');
  expect(openItems(text)).not.toContain('second-open-item');
  expect(sectionOf(text, 'Left out')).toMatch(/\bW3\b/);
  expect(openItems(context(repo, 'tester'))).toContain('second-open-item');
});

it('the tester of a slice is also given a labeled work item of another slice', () => {
  const { repo } = contextTask('test');
  write(repo, ['edit', 'W4', '--tag', 'locked-test']);
  const item = lines(openItems(context(repo, 'tester')), 'third-open-item');
  expect(item).toHaveLength(1);
  expect(item[0]).toContain(`W4 ⬜ ${LABEL}`);
});
