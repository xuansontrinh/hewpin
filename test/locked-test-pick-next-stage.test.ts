import { describe, expect, it } from 'vitest';
import { lines, readRepoFile, readSkill } from './helpers.js';

const review = readSkill('review');

// "Test" is matched case-sensitively: it is the stage name, not the word in "locked test".
const TEST_FOR_A_LOCKED_TEST = /\bTest\b[^.;]{0,60}locked test|locked test[^.;]{0,60}\bTest\b/;

describe('the next stage after picked minor findings', () => {
  const opening = review.split('\n## After a pass')[1]!.trim().split('\n\n')[0]!;
  const outside = lines(review, /^\s*- Picked, outside locked tests/)[0]!.split('→')[1]!;
  const overview = lines(readSkill('flow'), /^- A failed review returns to/)[0]!;
  const checklist = lines(readRepoFile('docs/dogfood-checklist.md'), /^- \[ \] Minor review findings/)[0]!;

  it('is Test for a pick inside a locked test and Build otherwise when a passed review is wrapped up', () => {
    expect(opening).toMatch(TEST_FOR_A_LOCKED_TEST);
    expect(opening).toMatch(/(otherwise|else|only)[^.;]{0,40}\bBuild\b|\bBuild\b[^.;]{0,40}(otherwise|only)/);
  });

  it('has already gone back to Test by the time of the fresh session offer', () => {
    expect(opening).toMatch(/(`reopen test`|go-back)[^.;]{0,40}\b(has already|already (moved|run|ran))\b/i);
    expect(opening).not.toMatch(/(offer|fresh session)[^.;]{0,60}\bbefore\b[^.;]{0,40}(`reopen|go-back)/i);
  });

  it('is Done rather than Test or Build when no fixes were picked', () => {
    expect(lines(review, /^- A final pass with no picked fixes/, /Done as the next stage/)).toHaveLength(1);
  });

  it('is Build with one change review only when no picked finding is inside a locked test', () => {
    expect(outside).toMatch(
      /\b(no|none|unless|without|only|if|when)\b[^.]{0,80}inside a locked test|inside a locked test[^.]{0,80}\botherwise\b/i,
    );
    expect(outside).toMatch(/\bTest\b/);
    expect(outside).toMatch(/one change review/);
  });

  it('is Test first for a pick inside a locked test in the workflow overview', () => {
    expect(overview).toMatch(TEST_FOR_A_LOCKED_TEST);
  });

  it('gets a review of the changed lines for a pick inside a locked test in the manual checklist', () => {
    expect(checklist).toMatch(/changed lines[^.;]{0,80}locked test[^.;]{0,80}\bTest\b/);
  });
});
