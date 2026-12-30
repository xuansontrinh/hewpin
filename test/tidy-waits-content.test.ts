import { describe, expect, it } from 'vitest';
import { expectSavedBeforeResume } from './answer-order.js';
import { readSkill } from './helpers.js';
import { itemsOf, sectionOf } from './skill-text.js';

const done = readSkill('done');
const WAIT = '"clean up the instruction files"';

describe("the answer to Done's offer of the cleanup", () => {
  const offer = itemsOf(sectionOf(done, '1. Knowledge (AGENTS.md)')).find((item) => item.includes('offer to run'))!;

  it('is waited for before the offer, and saved before the wait ends', () => {
    expect(offer.indexOf(`await-user ${WAIT}`)).toBeGreaterThan(-1);
    expect(offer.indexOf(`await-user ${WAIT}`)).toBeLessThan(offer.indexOf('offer to run'));
    expectSavedBeforeResume(offer, /save answer/);
  });

  it('is acted on by a new session, which does not ask again or repeat a finished cleanup', () => {
    expect(offer).toMatch(/On yes follow that skill, save "cleanup finished"/);
    const step = itemsOf(sectionOf(done, 'Setup').replace(/^ +- /gm, '- ')).find((item) => item.includes(WAIT));
    expect(step).toMatch(/`resume` when the next step says so/);
    expect(step).toMatch(/do not ask about the cleanup again/);
    expect(step).toMatch(/On a yes without a saved "cleanup finished" follow `hewpin-tidy` first/);
  });
});

it('the cleanup changes files only after a running Codex review has ended and its verdict is recorded', () => {
  const step = itemsOf(sectionOf(readSkill('tidy'), 'Steps')).find((item) =>
    item.includes('only the approved changes'),
  )!;
  const waiting = step.indexOf('`codex review running`');
  expect(waiting).toBeGreaterThan(-1);
  expect(waiting).toBeLessThan(step.indexOf('only the approved changes'));
  expect(step).toMatch(/change no file yet[^.]*make the changes once `\/hewpin-review` has recorded its verdict/);
});
