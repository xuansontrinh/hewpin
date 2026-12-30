import { describe, expect, it } from 'vitest';
import { body, itemsWith, sentencesWith } from './triage-text.js';

describe('the suggestions of hewpin-triage', () => {
  it('are at most five, the best first', () => {
    expect(itemsWith(/\bat most (five|5)\b/i, /\bbest first\b/i)).not.toEqual([]);
  });

  it('are one issue or a group each, with the reason, a rough effort and what the reason is based on', () => {
    expect(
      itemsWith(
        /\bsuggestion/i,
        /\bone issue or\b/i,
        /\bgroup\b/i,
        /\breason\b/i,
        /\brough\b[^.]*\beffort\b/i,
        /\bbased on\b/i,
      ),
    ).not.toEqual([]);
  });

  it('rank a problem by harm and likelihood and a feature by how much it helps', () => {
    expect(itemsWith(/\bharm/i, /\blikel/i, /\bfeature\b/i, /\bhelps?\b/i)).not.toEqual([]);
  });

  it('put problems seen in real use before those found only by reading code', () => {
    expect(
      sentencesWith(/\breal use\b/i, /\breading\b[^.]*\bcode\b/i, /\bbefore\b|\babove\b|\bahead of\b/i),
    ).not.toEqual([]);
  });

  it('do not let effort decide the order', () => {
    expect(sentencesWith(/\beffort\b/i, /\bnot\b|\bnever\b/i, /\border\b|\brank/i)).not.toEqual([]);
  });

  it('group only what one change could reasonably cover', () => {
    expect(sentencesWith(/\bgroup/i, /\bonly\b/i, /\bone change\b/i, /\breasonably\b/i)).not.toEqual([]);
  });

  it('come with the note that the issues were not checked against the code', () => {
    expect(sentencesWith(/\bcheck/i, /\bagainst the code\b/i, /\bnot\b/i, /\b(say|tell)/i)).not.toEqual([]);
  });

  it('are saved to no file', () => {
    expect(body()).toMatch(
      /\b(save|write)s? no file\b|\bnever (save|write)s?\b[^.\n]*\bfile\b|\b(do not|don't) (save|write)\b[^.\n]*\bfile\b|\bnot saved (to|in) a(ny)? file\b/i,
    );
  });
});

const pickQuestion = () => itemsWith(/\bone question\b/i, /\bwhich suggestion\b/i)[0];

describe('the pick in hewpin-triage', () => {
  it('is asked for with one question which suggestion to work on', () => {
    expect(pickQuestion()).toBeDefined();
  });

  it('may change a group, be something not suggested or be nothing', () => {
    expect(
      itemsWith(/\bchange\b[^.]*\bgroup\b/i, /\bnot suggested\b|\bdid not suggest\b/i, /\bnothing\b/i),
    ).not.toEqual([]);
  });

  it('becomes one goal that names the issue numbers', () => {
    expect(sentencesWith(/\bone goal\b/i, /\bissue numbers?\b/i)).not.toEqual([]);
  });

  it('that groups a bug and a feature is pointed out with the suggestion to split it', () => {
    expect(itemsWith(/\bbug\b/i, /\bfeature\b/i, /\bsplit/i, /\b(say|tell|point)/i)).not.toEqual([]);
  });

  it('goes on in the flow skill from the folder next to this one', () => {
    const [follow] = itemsWith(
      /\bhewpin-flow\b/,
      /SKILL\.md/,
      /\bnext to\b|\bbeside\b|\.\.\/hewpin-flow\//i,
      /\bfollow/i,
      /\bgoal\b/i,
    );
    expect(follow).toBeDefined();
    expect(pickQuestion()).toBeDefined();
    expect(body().indexOf(follow!)).toBeGreaterThanOrEqual(body().indexOf(pickQuestion()!));
  });

  it('of a stub, a paused task or a task in another worktree is handled as the flow skill says', () => {
    expect(
      sentencesWith(/\bstub\b/i, /\bpaused\b/i, /\banother worktree\b/i, /\bas\b[^.]*(that skill|hewpin-flow)/i),
    ).not.toEqual([]);
  });
});
