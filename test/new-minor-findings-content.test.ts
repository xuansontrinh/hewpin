import { describe, expect, it } from 'vitest';
import { lines, readSkill } from './helpers.js';
import { sectionOf } from './skill-text.js';

const review = readSkill('review');
const outcome = sectionOf(review, 'Outcome');

describe('the review skill question about new minor findings', () => {
  it('comes after every passed final review that has some, and never after a slice review', () => {
    expect(
      lines(
        outcome,
        /minor findings/i,
        /\b(every|each)\b[^.;]{0,30}\b(final (review|pass)|passed)/i,
        /(never|not) after a slice/i,
      ),
    ).not.toEqual([]);
  });

  it('takes the findings the user has not been asked about from log new-minor', () => {
    expect(lines(outcome, /hewpin\.mjs" log new-minor/)).not.toEqual([]);
  });

  it('shares one prompt with the siblings of a fix', () => {
    expect(lines(outcome, /siblings/i, /minor findings/i, /one prompt/i)).not.toEqual([]);
  });

  it('turns the ones not picked into follow-ups only once the user answered', () => {
    expect(lines(review, /without (another|a) question|without asking/i, /minor/i)).toEqual([]);
    expect(review).not.toMatch(/makes the new ones follow-ups/i);
    expect(lines(outcome, /(not|n't) pick|unpicked/i, /add followup/)).not.toEqual([]);
  });

  it('goes on to Done when there are no new ones or none is picked', () => {
    expect(lines(outcome, /no new|prints nothing/i, /\bDone\b/)).not.toEqual([]);
    expect(
      lines(sectionOf(review, 'After a pass'), /final pass with no picked fixes/i, /Done as the next stage/),
    ).not.toEqual([]);
  });

  it('is not limited to once per task', () => {
    expect(review).not.toMatch(/once in the whole task|once per task/i);
    expect(review).not.toMatch(/already answered → ask nothing/i);
  });
});
