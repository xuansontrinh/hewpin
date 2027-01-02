import { describe, expect, it } from 'vitest';
import { docSection, tableRows } from './docs-text.js';
import { docPages, lines, readRepoFile } from './helpers.js';

const STATUS = 'Tested on Claude Code and used on real tasks in pi. Codex support is work in progress.';

it('links tool support and states each tool’s status before the demo', () => {
  const opening = readRepoFile('README.md').split('docs/assets/demo.gif')[0]!;
  expect(lines(opening, STATUS, '](docs/support.md')).toHaveLength(1);
  expect(docSection('README.md', 'Learn more')).toContain('](docs/support.md');
});

describe('support page', () => {
  const page = () => readRepoFile('docs/support.md');

  it('opens with the status of each tool', () => {
    expect(page().split('\n|')[0]).toContain(STATUS);
  });

  it('compares the features in Claude Code, Codex and pi', () => {
    const [header, ...rows] = tableRows(page());
    expect(header!.slice(1)).toEqual(['Claude Code', 'Codex', 'pi']);
    expect(rows.map(([feature]) => feature)).toEqual(
      [
        'Skills install',
        'Subagents',
        'Hook enforcement',
        'Plain-words rules',
        'Structured questions',
        'Codex as the reviewer',
        'Cross-agent review',
        'Global install',
      ].map((feature) => expect.stringMatching(new RegExp(`^${feature}`))),
    );
  });

  it('names the question check as a Claude Code protection', () => {
    const [feature, claudeCode, codex, pi] = tableRows(page()).find(([cell]) => cell!.startsWith('Hook enforcement'))!;
    expect(`${feature} ${claudeCode}`).toMatch(/question check/i);
    expect(`${codex} ${pi}`).not.toMatch(/question check/i);
  });

  it('says how to start in pi, from which version and with which extension', () => {
    expect(page()).toContain('/skill:hewpin-flow');
    expect(lines(page(), /\bpi\b/, '1.11.0')).not.toEqual([]);
    expect(page()).toContain('https://github.com/xuansontrinh/pi-extensions');
  });

  it('says which Codex version ran single helpers and that no whole task has run there', () => {
    expect(page()).toContain('0.179.0');
    expect(page()).toMatch(/no whole task has (?:yet )?(?:been )?run in a real Codex session/i);
  });

  it('links its neighbor pages relative to docs/', () => {
    expect(page()).toContain('](enforcement.md#pi-protections)');
    expect(page()).toContain('](configuration.md#helper-models-in-pi)');
    expect(page()).not.toContain('](docs/');
  });
});

describe('status of pi in the README and docs', () => {
  const pagesWith = (pattern: RegExp, text: (page: string) => string = readRepoFile) =>
    ['README.md', ...docPages()].flatMap((page) => lines(text(page), pattern).map(() => page));
  it('is labelled work in progress only for the pi launches', () => {
    // Without link addresses, so that `#pi-launches-wip` cannot stand in for the visible label.
    const visible = (page: string) => readRepoFile(page).replace(/\]\([^)]*\)/g, ']');
    expect(pagesWith(/\bpi\b[^.,;|()\[\]]{0,30}\(WIP\)|\bpi support is\b/i, visible)).toEqual([
      'README.md',
      'docs/headless-launch.md',
      'docs/headless-launch.md',
    ]);
    expect(pagesWith(/\bpi[\w-]*-wip\b/i)).toEqual(['docs/headless-launch.md']);
  });

  it('is labelled work in progress in the pi column only for the cross-agent review', () => {
    const rows = tableRows(readRepoFile('docs/support.md'));
    const labelled = rows.filter((row) => /\bWIP\b/.test(row[3]!)).map(([feature]) => feature);
    expect(labelled).toEqual([expect.stringMatching(/^Cross-agent review/)]);
  });
});
