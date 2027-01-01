import { expect, it } from 'vitest';
import { expectSavedBeforeResume } from './answer-order.js';
import { expectFreshSessionWait } from './fresh-session-skill-helpers.js';
import { lines, readSkill } from './helpers.js';
import { itemsOf, sectionOf } from './skill-text.js';

const review = readSkill('review');
const done = readSkill('done');
const routes = [
  {
    route: 'a Build deviation',
    step: itemsOf(sectionOf(readSkill('build'), 'Steps')).find((item) =>
      item.includes('await-user "deviations in build"'),
    ),
    save: /\badd decision\b/,
  },
  {
    route: 'an undecided Review finding',
    step: itemsOf(sectionOf(review, 'Outcome')).find((item) => item.includes('await-user "an undecided finding"')),
    save: /\badd finding\b/,
  },
  {
    route: 'a correction at Done',
    step: itemsOf(sectionOf(done, 'Going back')).find((item) => item.includes('add scope-change')),
    save: /\badd scope-change\b/,
  },
];

const sharedOffer = /fresh session offer/i;
const enterTest = /\/hewpin-test\b|\b(?:enter|launch|start|spawn|run) (?:the )?(?:Test skill|tester)\b/i;

it.each(routes)('records the go-back for $route and waits at the shared handoff before Test', ({ step, save }) => {
  expectSavedBeforeResume(step, save, 'reopen <plan|test>');
  const routeToTest = step!.slice(step!.search(/\bresume && .*?\breopen <plan\|test>/));
  expect(routeToTest.split(enterTest)[0]).toMatch(sharedOffer);
  expectFreshSessionWait();
});

it('takes a resumed Review answer through the same handoff without repeating the question or review', () => {
  const [step] = lines(sectionOf(review, 'Setup'), /go-back/i, /undecided finding/i, /recorded/i);
  expect(step).toMatch(/recorded (?:target|answer|reason)/i);
  expect(step).toMatch(/(?:ask nothing again|(?:no|without) (?:another |a second )?question)/i);
  expect(step).toMatch(/(?:no|without|skip) (?:a new )?review pass/i);
  if (!sharedOffer.test(step!.split(enterTest)[0]!)) {
    expect(step).toContain('Outcome');
    expect(step).not.toMatch(enterTest);
  }
});

it('takes a resumed correction through Going back and its Test handoff without asking for the same decision again', () => {
  const [step] = lines(sectionOf(done, 'Setup'), /go-back the user chose/i);
  expect(step).toMatch(/recorded decision/i);
  expect(step).toMatch(/ask (?:the user )?only when it is not recorded|(?:without|do not) ask(?:ing)? again/i);
  expect(step!.split(enterTest)[0]).toMatch(/"Going back"|fresh session offer/i);
});
