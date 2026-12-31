import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { repoPath } from './helpers.js';

type Timeline = { scenes: Record<string, { startMs: number }>; durationMs: number };
const {
  frameAt,
  loadTimeline,
}: {
  frameAt(elapsed: number, timeline: Timeline): unknown;
  loadTimeline(): Timeline;
} = await import(pathToFileURL(repoPath('scripts/demo/timeline.mjs')).href);
const timeline = loadTimeline();
const [opening, second] = Object.values(timeline.scenes);

it('advances to the next scene exactly at its start', () => {
  const at = second.startMs;
  expect(frameAt(at - 1, timeline)).toEqual({ scene: opening, offset: at - 1, position: at - 1 });
  expect(frameAt(at, timeline)).toEqual({ scene: second, offset: 0, position: at });
});

it('wraps to the opening frame and preserves time past the loop boundary', () => {
  const { durationMs } = timeline;
  expect(frameAt(durationMs, timeline)).toEqual({ scene: opening, offset: 0, position: 0 });
  const position = second.startMs + 1;
  expect(frameAt(2 * durationMs + position, timeline)).toEqual({ scene: second, offset: 1, position });
});
