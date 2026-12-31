import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { readJson, repoPath } from './helpers.js';

const script = 'scripts/demo-preview.mjs';
const storyPath = 'scripts/demo/story.json';
type Scene = { id: string; caption: string; durationMs: number };

function cleanCheckout() {
  const cwd = realpathSync.native(mkdtempSync(join(tmpdir(), 'hewpin-demo-preview-')));
  for (const path of ['scripts', 'package.json', 'README.md', 'docs']) {
    cpSync(repoPath(path), join(cwd, path), {
      recursive: true,
      filter: (source) => source !== repoPath('docs/superpowers'),
    });
  }
  return cwd;
}

const publicDocs = (cwd: string) => {
  const paths = [
    join(cwd, 'README.md'),
    ...readdirSync(join(cwd, 'docs'), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name)),
  ];
  return paths.sort().map((path) => [path, readFileSync(path)]);
};

function generate(cwd: string) {
  // https://nodejs.org/api/permissions.html#permission-model
  const run = (...args: string[]) =>
    execFileSync(process.execPath, ['--permission', `--allow-fs-read=${cwd}`, ...args], {
      cwd,
      env: { SystemRoot: process.env.SystemRoot, HOME: cwd, USERPROFILE: cwd },
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      timeout: 4_000,
    });
  const html = run(
    '--input-type=module',
    '-e',
    `import { buildPreview } from './${script}'; process.stdout.write(buildPreview());`,
  );
  run(`--allow-fs-write=${cwd}`, script);
  const research = join(cwd, 'research');
  const files = readdirSync(research).filter((name) => name.endsWith('.html'));
  expect(files, 'CLI preview in research/').not.toHaveLength(0);
  return [html, ...files.map((name) => readFileSync(join(research, name), 'utf8'))];
}

const checkout = cleanCheckout();
const before = publicDocs(checkout);
const previews = generate(checkout);

it('builds standalone Hewpin previews without private files or changes to the README, docs or GIF', () => {
  expect(readdirSync(join(checkout, 'research'))).toContain('hewpin-demo.html');
  expect(publicDocs(checkout)).toEqual(before);
  for (const html of previews) {
    expect(html).toMatch(/^\s*<!doctype html>/i);
    expect(html).toMatch(/<script\b[^>]*>\s*\S[\s\S]*?<\/script>/i);
    const dependencies = [
      ...html.matchAll(
        /<(?:script|img|source|video|audio|iframe|embed|track)\b[^>]*\s(?:src|srcset|poster)\s*=\s*["']?([^\s"'>]+)|<(?:link|image|use|object)\b[^>]*\s(?:href|data)\s*=\s*["']?([^\s"'>]+)|\burl\(\s*["']?([^\s"')]+)/gi,
      ),
    ].map((match) => match.slice(1).find(Boolean)!);
    expect(dependencies.filter((url) => !/^(?:data:|#)/i.test(url))).toEqual([]);
    expect(html).not.toMatch(/@import\s*["']|\b(?:fetch\s*\(|import\s*(?:\(|[^;"']*?\bfrom\s*)?)\s*["'](?!data:)/i);
  }
});

it('shows the shared story with Hewpin in the tab title and a fictional story footer in both previews', () => {
  const { command, scenes } = readJson(join(checkout, storyPath));
  const [misfire, reminders, plan, locked, fresh, payoff] = scenes;
  expect(command).toBe('/hewpin-flow');
  const copy = [
    'Hewpin',
    command,
    misfire.channel,
    misfire.message,
    misfire.manager,
    ...reminders.messages.map(({ text }: { text: string }) => text),
    plan.question,
    ...plan.decision,
    locked.blocked,
    locked.fixed,
    fresh.recap,
    fresh.title,
    fresh.progress,
    fresh.next,
    payoff.secondLine,
    payoff.accent,
  ];
  for (const html of previews) {
    expect(html).toContain('<title>Hewpin — Story preview</title>');
    expect(html).toContain('<footer><b>“I quit” · A fictional illustration, not a recording.</b>');
    expect(/loopwright/i.test(html), 'legacy branding').toBe(false);
    for (const text of copy) expect(html.includes(text), text).toBe(true);
  }
});

function expectStory(html: string, scenes: Scene[]) {
  const data = /\}\)\((\{.*\}),\s*[^)]*\);\s*<\/script>/.exec(html)?.[1];
  expect(data, 'timeline passed to the preview player').toBeDefined();
  const timeline = JSON.parse(data!);
  expect(Object.keys(timeline.scenes)).toEqual(scenes.map(({ id }) => id));
  let startMs = 0;
  for (const { id, caption, durationMs } of scenes) {
    expect(id.trim()).not.toBe('');
    expect(caption.trim()).not.toBe('');
    expect(durationMs).toBeGreaterThan(0);
    expect(timeline.scenes[id]).toMatchObject({ id, caption, durationMs, startMs });
    startMs += durationMs;
  }
  expect(timeline.durationMs).toBe(startMs);
}

it('includes the six story captions in order and their chapter boundaries over a 30-second loop', () => {
  const { scenes }: { scenes: Scene[] } = readJson(join(checkout, storyPath));
  expect(scenes).toHaveLength(6);
  expect(new Set(scenes.map(({ id }) => id)).size).toBe(6);
  expect(scenes.reduce((sum, scene) => sum + scene.durationMs, 0)).toBe(30_000);
  for (const html of previews) expectStory(html, scenes);
});

it('picks up a caption change and shifts later chapters and the loop end after a duration edit', () => {
  const cwd = cleanCheckout();
  const path = join(cwd, storyPath);
  const story: { scenes: Scene[] } = readJson(path);
  const scene = story.scenes[1];
  scene.caption = 'A reminder: <Enter> & send';
  scene.durationMs += 731;
  writeFileSync(path, JSON.stringify(story));

  for (const html of generate(cwd)) {
    expectStory(html, story.scenes);
    const reminders = /<section id="stack"[^>]*>\s*<p>(.*?)<\/p>/.exec(html)?.[1];
    expect(reminders).toMatch(/^A reminder: &lt;Enter(?:>|&gt;) &amp; send$/);
  }
});
