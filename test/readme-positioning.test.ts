import { expect, it } from 'vitest';
import { docSection, fencedBlocks } from './docs-text.js';
import { readRepoFile } from './helpers.js';

const readme = readRepoFile('README.md');
const quickStart = docSection('README.md', 'Quick start');
const transcript = readRepoFile('docs/assets/demo-session.txt').trimEnd();
const prose = readme.replace(transcript, '');

it('takes a first task from local installation to an observable result and gives an undo command', () => {
  const requirements = quickStart.split('```')[0]!;
  expect(requirements).toMatch(/Node[^\n]*22\.14/i);
  expect(requirements).toMatch(/\bgit\b/i);
  expect(quickStart).toContain('npm run build');
  expect(quickStart).not.toContain('npx hewpin');
  const installed = quickStart.split(/\b(?:hewpin|cli\.js) init\b/)[1] ?? '';
  const task = /(?:\/(?:skill:)?|\$)hewpin-(?:flow|fix) +[^`\n]+/i.exec(installed);
  expect(task, 'example goal').not.toBeNull();
  const result = installed.slice(task!.index + task![0].length);
  expect(result).toMatch(/\b(?:pass(?:es|ed|ing)?|green|reviewed|done|completed)\b|\bgit (?:diff|show|log)\b/i);
  expect(quickStart).toContain('.hewpin/');
  expect(quickStart).toMatch(/\b(?:hewpin|cli\.js) uninstall\b/);
  expect(quickStart).toContain('](docs/installation.md');
});

it('connects the quick start to tool-specific invocations and the limits of Codex support', () => {
  expect(quickStart).toContain('](docs/support.md');
  const instructions = `${quickStart}\n${readRepoFile('docs/support.md')}`;
  for (const command of ['/hewpin-flow', '/skill:hewpin-flow', '$hewpin-flow']) expect(instructions).toContain(command);
  expect(instructions).toMatch(/Codex[^\n]*(?:WIP|work in progress|untested|not (?:yet )?(?:tested|verified))/i);
});

it('explains what a fresh session recovers from the local task record instead of the chat', () => {
  const opening = prose.split('docs/assets/demo.gif')[0]!;
  expect(opening).toContain('Stop repeating yourself to your coding agent.');
  const continuity = prose.split('Pick up exactly where you left off.')[1]?.split('\n## ')[0] ?? '';
  for (const topic of [
    /decision|agreed/i,
    /progress|done|finished|completed/i,
    /next|open question/i,
    /chat|conversation/i,
  ]) {
    expect(continuity).toMatch(topic);
  }
  expect(prose).toContain('.hewpin/tasks');
  expect(prose).toMatch(/assum|guess/i);
  expect(prose).toMatch(/(?:lock|protect)\w*[^.\n]*test|test[^.\n]*(?:lock|protect)/i);
  expect(prose).toMatch(/(?:separate|independent|different)[^.\n]*review/i);
});

it('pairs the fictional GIF with its exact text and local viewing instructions, not a future deployment', () => {
  const [before, after] = readme.split(
    /!\[[^\]]+\]\(docs\/assets\/demo\.gif\)|<img\b[^>]*docs\/assets\/demo\.gif[^>]*>/i,
  );
  expect(after).toBeDefined();
  const intro = before + after!.split('<details')[0];
  expect(intro).toMatch(/fiction|made[- ]up|reenactment/i);
  expect(intro).toMatch(/\[[^\]]*(?:demo|play|interactive|watch|view|local)[^\]]*\]\((?!https?:)[^)]+\)/i);
  expect(readme).not.toContain('https://xuansontrinh.github.io/hewpin');
  const fold = after!.match(/<details\b[^>]*>[\s\S]*?<\/details>/i)?.[0] ?? '';
  expect(fencedBlocks(fold).map(({ body }) => body.trimEnd())).toContain(transcript);
});

it('cites the historical loopwright and TaskCrew findings outside the fictional transcript', () => {
  expect(prose).toMatch(/https:\/\/github\.com\/xuansontrinh\/(?:loopwright|hewpin)\/(?:pull\/312\b|commit\/256d009)/);
  expect(prose).toContain('https://github.com/xuansontrinh/pi-extensions/commit/470b35a');
  expect(prose).toMatch(/\bTaskCrew\b/i);
  expect(transcript).not.toMatch(/github\.com|\b(?:loopwright|TaskCrew)\b/i);
});
