import { beforeAll, describe, it } from 'vitest';
import { expectNoSnapshot } from './helpers.js';
import { addFixItem, firstPick } from './minor-fixes-fixtures.js';

describe.each([
  ['a task without slices', false],
  ['a large task', true],
])('a go-back to Test from Build with every picked finding outside locked tests, on %s', (_name, large) => {
  beforeAll(() => {
    firstPick(large);
  }, 30_000);

  it('drops the snapshot, so the next review is a full one', () => {
    const s = firstPick(large);
    addFixItem(s, 'Show an empty name once [src/widget.ts]');
    s.hp('stage', 'build');
    s.hp('reopen', 'test', 'the empty name must be refused instead');
    expectNoSnapshot(s.repo, 'reviewer');
  });
});
