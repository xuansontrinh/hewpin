import { describe, expect, it } from 'vitest';
import { docSection, fencedBlocks, headingsOf, tableRows } from './docs-text.js';
import { lines, readRepoFile } from './helpers.js';
import { itemsOf } from './skill-text.js';

const readme = readRepoFile('README.md');

describe('README opening', () => {
  const [title, badges = '', ...rest] = readme.split('\n').filter((line) => line.trim() !== '');

  it('has CI and license badges without pointing at an unpublished package', () => {
    expect(title).toBe('# Hewpin');
    expect(badges).toMatch(/^(?:\[!\[[^\]]+\]\([^)]+\)\]\([^)]+\)\s*){2}$/);
    const [ci, license] = [...badges.matchAll(/!\[([^\]]+)\]\(([^)]+)\)/g)];
    expect(readme).not.toMatch(/npmjs\.com\/package\/hewpin|npx hewpin/);
    expect(ci![2]).toContain('actions/workflows/ci.yml/badge.svg');
    expect(license![1]).toMatch(/license/i);
  });

  it.each([
    'like a careful team',
    'asks you before it assumes',
    'locked before the code',
    'commits only after you approve',
  ])('says "%s" in the paragraph after the badges', (phrase) => {
    expect(rest[0]).toContain(phrase);
  });

  it('is followed by the sections in reading order', () => {
    expect(headingsOf(readme).filter((heading) => heading.startsWith('## '))).toEqual([
      '## Why',
      '## Quick start',
      '## How it works',
      '## How it compares',
      '## FAQ',
      '## Support',
      '## Learn more',
      '## Contributing',
      '## License',
    ]);
  });
});

it('Why pairs four or five problems with their answers in one table, without a bullet list', () => {
  const why = docSection('README.md', 'Why');
  const [header = [], ...pairs] = tableRows(why);
  expect(header).toHaveLength(2);
  expect(why.match(/^\|[|\s:-]+\|$/gm)).toHaveLength(1);
  expect([4, 5]).toContain(pairs.length);
  for (const pair of pairs) expect(pair).toEqual([expect.stringMatching(/\w/), expect.stringMatching(/\w/)]);
  expect(why).not.toMatch(/^\s*[-*+] /m);
});

describe('README quick start', () => {
  const quickStart = docSection('README.md', 'Quick start');

  it('names the requirements before the first command', () => {
    expect(lines(quickStart.split('```')[0]!, '22.14', /\bgit repo/i)).not.toEqual([]);
  });

  it.each(['hewpin init', '/hewpin-flow'])('shows %s in a code block', (command) => {
    expect(
      fencedBlocks(quickStart)
        .map((block) => block.body)
        .join('\n'),
    ).toContain(command);
  });

  it('says what the install writes and which files it never edits', () => {
    expect(quickStart).toContain('.hewpin/');
    expect(lines(quickStart, /\bnever edits?\b/i, 'AGENTS.md', 'CLAUDE.md', '.gitignore')).not.toEqual([]);
    expect(quickStart).toContain('](docs/installation.md');
  });

  it('says how to undo the install and that your edited files and tasks stay', () => {
    expect(quickStart).toContain('hewpin uninstall');
    expect(lines(quickStart, /\bkeeps?\b/i, /\bedited\b/i, /\btasks\b/i)).not.toEqual([]);
  });

  it('leaves out the force push example', () => {
    expect(quickStart).not.toMatch(/force[ -]push/i);
  });
});

describe('README how it works', () => {
  const howItWorks = docSection('README.md', 'How it works');

  it('lists the five stages as short numbered steps', () => {
    const steps = itemsOf(howItWorks)
      .map((item) => item.trim())
      .filter((item) => /^\d+\. /.test(item));
    expect(steps.map((step) => /^\d+\. \*\*\w+\*\*/.exec(step)?.[0])).toEqual([
      '1. **Plan**',
      '2. **Test**',
      '3. **Build**',
      '4. **Review**',
      '5. **Done**',
    ]);
    for (const step of steps) expect(step.length, step).toBeLessThanOrEqual(240);
  });

  it('leaves the chart to the workflow page and links it', () => {
    expect(readme).not.toContain('```mermaid');
    expect(howItWorks).toContain('](docs/workflow.md');
  });

  it('lists every command once in the commands table', () => {
    const [, ...rows] = tableRows(howItWorks.split('\n### Commands\n')[1] ?? '');
    const names = ['flow', 'fix', 'park', 'explore', 'tidy', 'triage', 'plan', 'test', 'build', 'review', 'done'];
    expect(rows.map(([command]) => command).sort()).toEqual(names.map((name) => `\`/hewpin-${name}\``).sort());
  });
});

it('the workflow page opens with one overview chart of the tiers and stages', () => {
  const charts = fencedBlocks(docSection('docs/workflow.md', 'Overview')).filter(
    (block) => block.language === 'mermaid',
  );
  expect(charts).toHaveLength(1);
  for (const label of ['Tier', 'Build', 'small fix']) expect(charts[0]!.body).toContain(label);
});

describe('README comparison', () => {
  it.each([
    'https://github.com/obra/superpowers',
    'https://github.com/github/spec-kit',
    'https://github.com/Fission-AI/OpenSpec',
  ])('links %s', (url) => {
    expect(docSection('README.md', 'How it compares')).toContain(`](${url}`);
  });

  it.each(['Rules that hold', 'Separate agents check the work', 'You decide', 'Already use one of them?'])(
    'makes the point "%s"',
    (point) => {
      expect(docSection('README.md', 'How it compares')).toContain(point);
    },
  );

  it.each(['README.md', 'docs/support.md'])('%s never says Hewpin is for one tool', (file) => {
    expect(readRepoFile(file)).not.toMatch(/other than Claude Code|Claude Code only|only (?:for|on) Claude Code/i);
  });
});

describe('README FAQ', () => {
  const answers = () => docSection('README.md', 'FAQ').split(/^### /m).slice(1);

  it('answers six questions in order', () => {
    const questions = answers().map((answer) => answer.split('\n')[0]!.trim());
    expect(questions).toEqual(
      [/repo/i, /cost/i, /commit or push|push or commit/i, /overrule/i, /coding tools?/i, /remove/i].map((topic) =>
        expect.stringMatching(topic),
      ),
    );
    for (const question of questions) expect(question).toMatch(/\?$/);
  });

  it('says Plan restates the goal before it reads an existing repo, and follows its rules', () => {
    const repo = answers()[0]!;
    expect(repo).toMatch(/restates your goal\b.*\breads your repo before it asks you about the code/);
    expect(repo).toMatch(/conventions and check commands/);
  });

  it('explains the cost without a number and links the configuration page', () => {
    const cost = answers()[1];
    expect(cost).toContain('](docs/configuration.md');
    expect(cost).not.toMatch(/\d/);
  });

  it('gives the uninstall command as the way to remove it', () => {
    expect(answers()[5]).toContain('hewpin uninstall');
  });
});
