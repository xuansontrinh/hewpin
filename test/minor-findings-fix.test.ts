import { describe, expect, it } from 'vitest';
import { lines, readSkill } from './helpers.js';

const review = readSkill('review');
const build = readSkill('build');

describe('minor findings the user picks', () => {
  it('become work items', () => {
    expect(lines(build, /pick/i, /minor/i, /work item/i)).not.toEqual([]);
  });

  it('go through Build and get one change review', () => {
    expect(lines(review, /pick/i, /hewpin-build/, /one change review/i)).not.toEqual([]);
  });

  it('go back to Test when they sit inside a locked test, which the list says next to them', () => {
    expect(lines(review, /pick/i, /locked test/i, /back to Test/, /next to/i)).not.toEqual([]);
    expect(lines(review, /pick/i, /locked test/i, /reopen test/)).not.toEqual([]);
  });
});

describe('after the user answered the list', () => {
  it('records the answer', () => {
    expect(lines(review, /hewpin\.mjs" add minor-answer/)).not.toEqual([]);
  });

  it('asks about the minor findings reported since that answer', () => {
    expect(lines(review, /hewpin\.mjs" log new-minor/, /since the user's last answer/i, /one question/i)).not.toEqual(
      [],
    );
  });
});
