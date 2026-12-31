import { readFileSync } from 'node:fs';

export function loadTimeline() {
  const story = JSON.parse(readFileSync(new URL('story.json', import.meta.url), 'utf8'));
  const scenes = {};
  let durationMs = 0;
  for (const scene of story.scenes) {
    scenes[scene.id] = { ...scene, startMs: durationMs };
    durationMs += scene.durationMs;
  }
  return { ...story, scenes, durationMs };
}

export function frameAt(elapsed, { scenes, durationMs }) {
  const position = elapsed % durationMs;
  const scene = Object.values(scenes).findLast(({ startMs }) => startMs <= position);
  return { scene, offset: position - scene.startMs, position };
}
