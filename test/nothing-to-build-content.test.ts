import { describe, expect, it } from 'vitest';
import { lines, readRepoFile, readSkill } from './helpers.js';
import { itemsOf, sectionOf } from './skill-text.js';

const FIELD = '`nothingToBuild`';

describe('Build with nothing to build', () => {
  const steps = sectionOf(readSkill('build'), 'Steps');

  /** The first line of Steps that names the field, with the bullets and deeper lines under it. */
  const path = () => {
    const all = steps.split('\n');
    const start = all.findIndex((l) => l.includes(FIELD));
    expect(start, `a line of Steps that names ${FIELD}`).toBeGreaterThan(-1);
    const indent = (l: string) => l.search(/\S/);
    const first = all[start]!;
    const isBullet = (l: string) => /^\s*- /.test(l);
    const rest = all.slice(start + 1);
    const end = rest.findIndex(
      (l) => indent(l) < indent(first) || (indent(l) === indent(first) && (isBullet(first) || !isBullet(l))),
    );
    return [first, ...(end < 0 ? rest : rest.slice(0, end))].join('\n');
  };
  const sentences = () => path().split(/[.;]\s+|\n/);

  it('is decided after `stage build` and before the implementer is spawned', () => {
    const at = steps.indexOf(FIELD);
    expect(at).toBeGreaterThan(steps.indexOf('hewpin.mjs" stage build`'));
    expect(at).toBeLessThan(steps.indexOf('spawn the `hewpin-implementer` subagent'));
  });

  it('does not spawn the implementer', () => {
    expect(path()).toMatch(/\b(do not|don't|never|no|without|skip)\b[^.;]{0,40}\bimplementer\b/i);
  });

  it('has the main thread run every check command of the task header', () => {
    expect(path()).toMatch(/\brun\b[^.;]{0,40}\b(every|each|all)\b[^.;]{0,40}\bcheck(s| commands?)\b/i);
    expect(path()).toMatch(/\btask (file )?header\b/i);
    expect(path()).toMatch(/\byourself\b|\b(this|main) thread\b/i);
  });

  it('goes on to Review when all checks pass', () => {
    expect(path()).toMatch(/\b(all|every|each)\b[^.;]{0,40}\bpass(es)?\b[^.;]{0,120}\bstep 6\b/i);
    expect(itemsOf(steps).find((i) => i.startsWith('6. '))).toContain('/hewpin-review');
  });

  it('adds one work item for a failed check, on the whole branch of a large task', () => {
    expect(path()).toMatch(/\bfails?\b/i);
    expect(path()).toMatch(/\bone work item\b/i);
    expect(path()).toMatch(/add work-item[^`]*--from "Main thread"/);
    expect(path()).toMatch(/--slice whole`?[^.;]{0,60}\blarge\b|\blarge\b[^.;]{0,60}--slice whole\b/i);
  });

  it('then spawns the implementer with the work item id, the command and its output', () => {
    const added = path().indexOf('add work-item');
    expect(added).toBeGreaterThan(-1);
    expect(path().slice(added)).toMatch(/\bspawn\b[^.;]{0,80}\bimplementer\b/i);
    expect(sentences().filter((s) => [/\bid\b/i, /\bcommand\b/i, /\boutput\b/i].every((n) => n.test(s)))).not.toEqual(
      [],
    );
  });

  it('runs a blocked check on the host before it counts as passed or failed', () => {
    expect(path()).toMatch(/\bblocked\b[^;]{0,200}\bhost\b/i);
    expect(path()).toMatch(/\bstep 5\b|"Blocked checks"/i);
    expect(path()).toMatch(/\bbefore\b[^.;]{0,60}\b(pass(ed|es)?|fail(ed|s)?)\b/i);
  });
});

describe('docs on Build with nothing to build', () => {
  it('the workflow doc says the checks run without the implementer, which starts only when one fails', () => {
    const found = lines(
      readRepoFile('docs/workflow.md'),
      /\bminor findings?\b/i,
      /\b(every|all|only)\b[^.]{0,80}\blocked tests?\b/i,
      /\bchecks\b[^.]{0,60}\bwithout\b[^.]{0,20}\bimplementer\b|\bimplementer\b[^.]{0,40}\b(not|skipped)\b[^.]{0,80}\bchecks\b/i,
      /\bonly (when|if)\b[^.]{0,30}\bfails?\b/i,
    );
    expect(found).not.toEqual([]);
  });

  it('the enforcement doc names the field and when `brief` prints it', () => {
    const output = sectionOf(readRepoFile('docs/enforcement.md'), 'State output');
    expect(lines(output, FIELD, /`brief\b/, /\bminor findings?\b/i, /\blocked tests?\b/i)).not.toEqual([]);
  });
});
