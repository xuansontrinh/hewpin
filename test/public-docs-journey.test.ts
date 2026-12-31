import { expect, it } from 'vitest';
import { docSection, tableRows } from './docs-text.js';
import { lines, readRepoFile } from './helpers.js';
import { itemsOf } from './skill-text.js';

const workflow = readRepoFile('docs/workflow.md');
const enforcement = readRepoFile('docs/enforcement.md');
const support = readRepoFile('docs/support.md');

function guideOpening(name: string) {
  const path = `docs/${name}.md`;
  expect(docSection('README.md', 'Learn more')).toContain(`](${path}`);
  return readRepoFile(path).split('\n').slice(1, 11).join('\n');
}

it('takes readers from the README to a concrete first step or example in the guides', () => {
  const actions = {
    installation: /npx hewpin init --dry-run/,
    configuration: /config\.json|--profile/,
    workflow: /hewpin-(?:flow|fix)/,
    support: /hewpin-(?:flow|fix)|trust|approve|\]\((?:installation|\.\.\/README)\.md/i,
    'headless-launch': /claude -p|codex exec|preflight|claude-run/,
  };
  for (const [guide, example] of Object.entries(actions)) {
    expect.soft(guideOpening(guide), guide).toMatch(example);
  }
});

it('links to migration before public setup and keeps the source build for contributors', () => {
  const quickStart = docSection('README.md', 'Quick start');
  const setup = docSection('docs/installation.md', 'Choose where to install');
  expect(quickStart.split('```')[0]).toContain('](docs/installation.md#migrate-from-loopwright)');
  expect(guideOpening('installation').split('## Choose where to install')[0]).toContain('](#migrate-from-loopwright)');
  for (const flags of ['', ' --global']) {
    expect(setup).toMatch(new RegExp(`\`npx hewpin init${flags} --dry-run\`[^\n]*\`npx hewpin init${flags}\``));
  }
  expect(quickStart + setup).not.toMatch(/npm (?:ci|run build)|unpublished|isn['’]t published/i);
  expect(docSection('README.md', 'Contributing')).toContain('](docs/installation.md#build-the-local-command)');
  expect(docSection('docs/installation.md', 'Build the local command')).toContain('npm run build');
});

it('explains why to keep the local task file while working and what can be discarded after Done', () => {
  const reading = docSection('docs/workflow.md', 'Reading the task file');
  for (const mark of ['.hewpin/tasks/', 'progress', '🔒', 'decision']) expect(reading).toContain(mark);
  const guidance = itemsOf(workflow).filter((item) => /task file|\.hewpin\/tasks|task folder/i.test(item));
  const active = guidance.filter((item) => /active|unfinished|in progress|until|while you work/i.test(item));
  expect(active).toContainEqual(expect.stringMatching(/keep|need|required|restore|resume/i));
  expect(guidance).toContainEqual(
    expect.stringMatching(/(?:no |not |never |n['’]t ).{0,35}commit|gitignored|ignored by git|no commit/i),
  );
  const finished = guidance.filter((item) => /after Done|once .*done|complet|finish|closed/i.test(item));
  expect(finished).toContainEqual(expect.stringMatching(/discard|delet|remov|throw away|no longer need/i));
});

it('shows how to resume with the next step or question and explains the limits of selective context', () => {
  const resume = workflow
    .split(/^## /m)
    .find((section) => section.includes('/hewpin-flow') && /starting context/i.test(section));
  expect(resume).toMatch(/(?:fresh|new) (?:session|conversation|chat)/i);
  for (const topic of [
    /goal/i,
    /decision/i,
    /progress|already done|completed|finished/i,
    /next (?:step|action)/i,
    /question/i,
    /compact/i,
  ])
    expect(resume).toMatch(topic);
  const context = docSection('docs/enforcement.md', 'Starting context and saved texts');
  for (const role of ['main', 'tester', 'implementer', 'reviewer']) expect(context).toContain(role);
  expect(context).toMatch(/left out|omit|instead of the whole/i);
  const limits = itemsOf([workflow, enforcement, readRepoFile('docs/configuration.md')].join('\n\n'))
    .filter((item) => /starting context|context restore|re-?read|recall|recover|fresh session/i.test(item))
    .join('\n');
  expect(limits).toMatch(
    /(?:no |not |n['’]t |never )[^.!?\n]{0,65}(?:recall|remember|memory|every detail|everything)|(?:can|may|might) (?:still )?(?:miss|lose|forget)|imperfect recall/i,
  );
  expect(limits).toMatch(/(?:no |not |n['’]t |never ).{0,65}(?:cheaper|sav|cost|tokens)|cost more|more tokens/i);
});

it('weighs a direct edit against extra questions, tests and review, including the small-feature exception', () => {
  const cost = docSection('README.md', 'FAQ')
    .split(/^### /m)
    .find((answer) => /cost|tokens/i.test(answer.split('\n')[0]!));
  for (const topic of [/questions/i, /time/i, /tokens/i, /review/i, /skip|typo|direct edit/i])
    expect(cost).toMatch(topic);
  const profiles = tableRows(docSection('docs/configuration.md', 'Effort profiles'));
  expect(profiles).toContainEqual(expect.arrayContaining(['`balanced`', expect.stringMatching(/default/i)]));
  const exception = itemsOf(workflow).filter((item) => /small feature/i.test(item) && !item.includes('```'));
  expect(exception).toContainEqual(
    expect.stringMatching(/skip|straight to Build|directly to Build|no (?:separate )?Test|without (?:the )?Test/i),
  );
  expect(workflow).toMatch(/(?:small fix|even (?:a )?small)[^\n]*?(?:repro|test)/i);
});

it('links to an enforcement example and distinguishes blocked edits from shell changes caught by Review', () => {
  expect(guideOpening('enforcement')).toMatch(
    /check-locks|shell|\b(?:Edit|Write|apply_patch)\b|locked test.*(?:try|run|check)/,
  );
  expect(lines(enforcement, /Build/i, /locked test/i, /edit/i, /block|prevent|refuse/i)).not.toEqual([]);
  const shell = itemsOf(enforcement).filter((item) => /\b(?:shell|bash)\b/i.test(item) && /\block|guard/i.test(item));
  expect(shell).toContainEqual(
    expect.stringMatching(
      /cannot|can['’]t|does not|doesn['’]t|bypass|outside|not (?:block|stop|cover|intercept)|can (?:still )?(?:write|change|edit)/i,
    ),
  );
  expect(shell).toContainEqual(expect.stringMatching(/review.*(?:check|hash|detect|catch|fail)/i));
});

it('separates ordinary tool prerequisites and whole-task evidence from headless helper launches', () => {
  expect(support).toMatch(/tested (?:on|with) Claude Code/i);
  expect(lines(support, /pi/i, /TaskCrew/, /extension/i)).not.toEqual([]);
  expect(support).toContain('/skill:hewpin-flow');
  expect(support).toContain('$hewpin-flow');
  expect(support).toMatch(/(?:trust|approve)[^\n]*hooks/i);
  expect(lines(support, /Codex/, /whole task|end.to.end/i, /not|no |yet|untested/i)).not.toEqual([]);
  const visible = support.replace(/\]\([^)]+\)/g, ']');
  expect(visible).toMatch(/\bheadless\b/i);
  expect(support).toContain('](headless-launch.md');
  const headless = readRepoFile('docs/headless-launch.md');
  for (const tool of [/pi/i, /Codex/]) expect(lines(headless, tool, /WIP|work in progress/i)).not.toEqual([]);
  expect(headless).toMatch(/claude -p .*--agent hewpin-/);
});
