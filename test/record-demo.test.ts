import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { readRepoFile, repoPath } from './helpers.js';

it('keeps the published transcript and chapter times in sync with the player', async () => {
  const { transcript } = await import(pathToFileURL(repoPath('scripts/demo/transcript.mjs')).href);
  const { loadTimeline } = await import(pathToFileURL(repoPath('scripts/demo/timeline.mjs')).href);
  const timeline: { scenes: Record<string, { startMs: number }> } = loadTimeline();
  const text = readRepoFile('docs/assets/demo-session.txt');
  expect(text).toBe(transcript(timeline));
  const starts = [...text.matchAll(/^([\d.]+)s · /gm)].map((match) => match[1]);
  expect(starts).toEqual(Object.values(timeline.scenes).map((scene) => (scene.startMs / 1000).toFixed(2)));
});
