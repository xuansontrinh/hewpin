import { describe, expect, it } from 'vitest';
import { HEADLESS, sorted } from './headless-rules.js';
import { lines, readContent, readSkill } from './helpers.js';

const OTHERS_TEXTS = ['saved report', 'saved findings', 'saved note', 'context main', 'context implementer'];

const REVIEWER_NEEDS = ['context reviewer --pass blind', 'context reviewer --pass change', 'show R1 U1'];

type Role = keyof typeof HEADLESS;

const LAUNCHES: [Role, string[], string[]][] = [
  ['tester', ['context tester', 'show D1 AC2'], OTHERS_TEXTS],
  ['implementer', ['context implementer', 'show D1 W2', "save report <<'HEWPIN_TEXT'"], []],
  ['reviewer', REVIEWER_NEEDS, OTHERS_TEXTS],
];

describe('headless command rules for the starting context', () => {
  it.each(LAUNCHES)(
    "the %s may run what its role needs and nothing that prints another role's texts",
    (role, needed, forbidden) => {
      expect(sorted(HEADLESS[role], needed).allowed).toEqual(needed);
      expect(sorted(HEADLESS[role], forbidden).denied).toEqual(forbidden);
    },
  );

  it('the reviewer may not save findings, which its caller does', () => {
    const saves = ['save findings', "save findings <<'HEWPIN_TEXT'"];
    expect(sorted(HEADLESS.reviewer, saves).denied).toEqual(saves);
  });
});

describe('a reviewer whose output is held to the verdict schema and that has no starting context', () => {
  it('names the failed command in a finding, which Review does not count as a verdict', () => {
    const [rule] = lines(readContent('prompts/reviewer.md'), 'could not load your starting context', 'schema');
    expect(rule).toMatch(/`pass` false with one blocking finding: `location` is the command/);
    const [step] = lines(readSkill('review'), 'could not load its starting context');
    expect(step).toMatch(/only blocking finding[^;]*`location`[^;]*no verdict[^;]*out of the merge/);
  });
});

describe('a cross-agent reviewer that has no starting context', () => {
  it('is skipped, and the user is told the reason', () => {
    const [rule] = lines(readSkill('review'), 'unparseable output', 'missing starting context');
    expect(rule).toMatch(/missing starting context[^.]*→ skip and note it, and tell the user the reason\./);
  });
});
