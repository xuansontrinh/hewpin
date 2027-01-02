import { describe, expect, it } from 'vitest';
import { docSection, fencedBlocks, headingsOf, tableRows } from './docs-text.js';
import { lines, readRepoFile } from './helpers.js';
import { itemsOf } from './skill-text.js';

const readme = readRepoFile('README.md');

describe('README opening', () => {
  const [title, badges = ''] = readme.split('\n').filter((line) => line.trim() !== '');

  it('links directly to CI and npm and has a license badge', () => {
    expect(title).toBe('# Hewpin');
    expect(badges).toMatch(/^(?:\[!\[[^\]]+\]\([^)]+\)\]\([^)]+\)\s*){3}$/);
    const workflow = 'https://github.com/xuansontrinh/hewpin/actions/workflows/ci.yml';
    expect(badges).toContain(`[![CI status](${workflow}/badge.svg)](${workflow})`);
    expect(badges).toContain(
      '[![npm version](https://img.shields.io/npm/v/hewpin)](https://www.npmjs.com/package/hewpin)',
    );
    expect(badges).toMatch(/!\[license[^\]]*\]/i);
  });

  it('links straight to the quick start before the animation', () => {
    expect(readme.split('docs/assets/demo.gif')[0]).toContain('](#quick-start)');
  });

  it('is followed by the sections in reading order', () => {
    expect(headingsOf(readme).filter((heading) => heading.startsWith('## '))).toEqual([
      '## Why',
      '## Quick start',
      '## How it works',
      '## How it compares',
      '## FAQ',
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
    // init uses git worktree list --porcelain -z: https://github.com/git/git/blob/v2.36.0/Documentation/RelNotes/2.36.0.txt#L110-L112
    expect(lines(quickStart.split('```')[0]!, '22.14', 'Git 2.36+', /\bgit repo/i)).not.toEqual([]);
  });

  it('previews the published package before installing it and starting a task', () => {
    const commands = fencedBlocks(quickStart)
      .flatMap((block) => block.body.split('\n'))
      .filter((line) => /^(?:npx hewpin|\/hewpin-flow)/.test(line));
    expect(commands).toEqual([
      expect.stringMatching(/^npx hewpin init --dry-run\b/),
      expect.stringMatching(/^npx hewpin init(?:$| \|\|| &&)/),
      expect.stringMatching(/^\/hewpin-flow /),
    ]);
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

  it('shows the review loop and small-feature shortcut before linking the full workflow', () => {
    const charts = fencedBlocks(howItWorks).filter((block) => block.language === 'mermaid');
    expect(charts).toHaveLength(1);
    expect(charts[0]!.body).toContain('review -->|Needs fixes| build');
    expect(charts[0]!.body).toContain('plan -.->|Small feature| build');
    expect(howItWorks).toContain('](docs/workflow.md');
  });

  it('lists every command once in the commands table', () => {
    const [primary, more] = (howItWorks.split('\n### Commands\n')[1] ?? '').split('<details>');
    const rows = tableRows(primary!).slice(1);
    expect(rows.map(([command]) => command)).toEqual(['`/hewpin-flow`', '`/hewpin-fix`']);
    rows.push(...tableRows(more!).slice(1));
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

  it.each(['README.md', 'docs/support.md'])('%s never says Hewpin is for one tool', (file) => {
    expect(readRepoFile(file)).not.toMatch(/other than Claude Code|Claude Code only|only (?:for|on) Claude Code/i);
  });
});

describe('README FAQ', () => {
  const faq = docSection('README.md', 'FAQ');

  it('says what the install writes and which files it never edits', () => {
    expect(faq).toContain('.hewpin/');
    expect(lines(faq, /\bnever edits?\b/i, 'AGENTS.md', 'CLAUDE.md', '.gitignore')).not.toEqual([]);
    expect(faq).toContain('](docs/installation.md');
  });

  it('says how to undo the install and that your edited files and tasks stay', () => {
    expect(faq).toContain('npx hewpin uninstall');
    expect(lines(faq, /\bkeeps?\b/i, /\bedited\b/i, /\btasks\b/i)).not.toEqual([]);
  });

  it('links to the limits of enforcement', () => {
    expect(faq).toContain('](docs/enforcement.md');
  });

  const answers = () => faq.split(/^### /m).slice(1);

  it('answers seven questions in order', () => {
    const questions = answers().map((answer) => answer.split('\n')[0]!.trim());
    expect(questions).toEqual(
      [/repo/i, /cost/i, /commit or push|push or commit/i, /overrule/i, /enforce/i, /installation/i, /remove/i].map(
        (topic) => expect.stringMatching(topic),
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
    expect(answers()[6]).toContain('npx hewpin uninstall');
  });
});
