#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPreview } from './demo-preview.mjs';
import { capture } from './demo/capture.mjs';
import { loadTimeline } from './demo/timeline.mjs';
import { transcript } from './demo/transcript.mjs';

const assets = fileURLToPath(new URL('../docs/assets/', import.meta.url));
const stepMs = 80;

function encode(folder, count, durationMs) {
  const gif = join(folder, 'demo.gif');
  // GIF stores delays in hundredths of a second. Only the last frame needs rounding after a timing edit.
  const lastDelay = Math.round((durationMs - (count - 1) * stepMs) / 10);
  // https://ffmpeg.org/ffmpeg-filters.html#paletteuse — dithering the gradients costs more than the motion.
  const filter =
    'split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle';
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-xerror',
    '-framerate',
    String(1000 / stepMs),
    '-i',
    join(folder, '%d.png'),
    '-filter_complex',
    filter,
    '-loop',
    '0',
    '-final_delay',
    String(lastDelay),
    gif,
  ]);
  const size = statSync(gif).size;
  if (size > 2_000_000) throw new Error(`GIF is ${size} bytes; limit is 2,000,000`);
  const probe = execFileSync('ffprobe', [
    '-v',
    'error',
    '-count_frames',
    '-show_entries',
    'stream=duration,nb_read_frames',
    '-of',
    'json',
    gif,
  ]);
  const [stream] = JSON.parse(probe).streams;
  if (Number(stream.nb_read_frames) !== count || Math.round(stream.duration * 100) !== Math.round(durationMs / 10)) {
    throw new Error(`Incomplete GIF: expected ${count} frames over ${durationMs} ms`);
  }
  return size;
}

async function record() {
  for (const tool of ['geckodriver', 'ffmpeg', 'ffprobe']) {
    execFileSync(tool, [tool === 'geckodriver' ? '--version' : '-version']);
  }
  const timeline = loadTimeline();
  const count = Math.round(timeline.durationMs / stepMs);
  mkdirSync(assets, { recursive: true });
  const folder = mkdtempSync(join(assets, '.render-'));
  try {
    writeFileSync(join(folder, 'demo-session.txt'), transcript(timeline));
    await capture(buildPreview(timeline), folder, count, stepMs);
    const size = encode(folder, count, timeline.durationMs);
    const text = join(assets, 'demo-session.txt');
    const backup = join(folder, 'previous.txt');
    if (existsSync(text)) copyFileSync(text, backup);
    renameSync(join(folder, 'demo-session.txt'), text);
    try {
      renameSync(join(folder, 'demo.gif'), join(assets, 'demo.gif'));
    } catch (error) {
      if (existsSync(backup)) renameSync(backup, text);
      else rmSync(text);
      throw error;
    }
    console.log(`Wrote docs/assets/demo.gif (${size} bytes, ${timeline.durationMs} ms) and demo-session.txt`);
  } finally {
    rmSync(folder, { recursive: true });
  }
}

try {
  await record();
} catch (error) {
  console.error(`Demo recording failed: ${error.message}`);
  console.error('Requires Firefox, geckodriver, ffmpeg and ffprobe on PATH.');
  process.exitCode = 1;
}
