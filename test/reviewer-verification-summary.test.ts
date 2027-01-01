import { expect, it } from 'vitest';
import { clauses, lines, readContent, readSkill } from './helpers.js';
import { itemsOf, sectionOf } from './skill-text.js';

it('reports verification pending for blocked checks and minor findings alone, with all finding counts', () => {
  const output = sectionOf(readContent('prompts/reviewer.md'), 'Output');
  const [summary = ''] =
    output
      .split(/\n\nDo not save\b/)[0]!
      .replace(/[*`]/g, '')
      .match(/\b(?:one|single)[ -](?:short )?line\b[\s\S]*/i) ?? [];
  expect(summary).not.toMatch(/^.*\bline:\s*pass or fail\b/i);
  expect(summary).not.toBe('');

  const outcomes = [
    [/\bFail\b/, /\bblocking\b/i],
    [/\bDecision needed\b/, /\bundecided\b/i],
    [/\bVerification pending\b/, /\bblocked(?:Checks)?\b/i],
    [/\bPass\b/, /\b(?:otherwise|none|only minor|minor findings alone)\b/i],
  ] as const;
  const rules = clauses(summary.replace(/\botherwise\b/gi, '\notherwise'));
  const precedence = outcomes.map(([label, condition]) =>
    rules.findIndex((rule) => label.test(rule) && condition.test(rule)),
  );
  expect(precedence).not.toContain(-1);
  expect(precedence).toEqual([...new Set(precedence)].sort((a, b) => a - b));

  const mixed = clauses(summary).filter((rule) => /\b(?:append|add)\b.*\bVerification pending\b/i.test(rule));
  expect(mixed).toContainEqual(
    expect.stringMatching(/^(?=.*\bblocked(?:Checks)?\b)(?=.*\bFail\b)(?=.*\bDecision needed\b)/i),
  );

  const counts = clauses(summary).filter((rule) =>
    /\b(?:counts?|how many|numbers? of)\b|(?:<[^>]+>|\d+)\s+blocking\b/i.test(rule),
  );
  expect(counts).toContainEqual(expect.stringMatching(/^(?=.*\bblocking\b)(?=.*\bundecided\b)(?=.*\bminor\b)/i));
});

it('treats verification pending as intermediate and uses saved results before recording the verdict', () => {
  const review = readSkill('review');
  const pending = itemsOf(review).find((item) => item.includes('Verification pending')) ?? '';
  expect(pending).toMatch(/\bintermediate\b/i);
  for (const effect of [
    /\b(?:not|never|neither)\b[^.!?]*\bfail(?:ure|ed)?\b/i,
    /\b(?:not|never|neither)\b[^.!?]*\bfix round\b/i,
  ]) {
    expect(pending).toMatch(effect);
  }

  const outcome = sectionOf(review, 'Outcome');
  const [merge] = lines(outcome, 'Merge all passes:', '`saved findings`', '`blockedChecks`');
  expect(merge).toBeDefined();
  expect(`${pending}\n${merge}`).toMatch(
    /\b(?:not|never|rather than|instead of|ignore)\s+(?:(?:parse|parsing|use|using|read|reading|from|on)\s+)?(?:the\s+)?(?:(?:reviewer's|one-line|human-readable)\s+)*summary\b/i,
  );
  expect(lines(outcome, /^\*\*Blocked checks\b/, /\bhost\b/i, /\bbefore\b[^.]*`verdict`/)).not.toEqual([]);
});
