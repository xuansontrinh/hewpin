import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { readJson, readRepoFile, repoPath } from './helpers.js';

const { scenes } = readJson(repoPath('scripts/demo/story.json'));
const recording = 'docs/assets/demo.gif';

it('reports missing rendering tools without needing an old transcript or damaging the last GIF', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'hewpin-record-'));
  const assets = join(cwd, 'docs/assets');
  await mkdir(assets, { recursive: true });
  for (const path of ['scripts', 'README.md', 'package.json', recording]) {
    await cp(repoPath(path), join(cwd, path), { recursive: true });
  }
  const result = spawnSync(process.execPath, ['scripts/record-demo.mjs'], {
    cwd,
    env: { SystemRoot: process.env.SystemRoot, PATH: cwd, HOME: cwd, USERPROFILE: cwd },
    encoding: 'utf8',
    timeout: 4_000,
  });
  expect(result.error).toBeUndefined();
  expect(result.status).toBeGreaterThan(0);
  expect(result.stderr).toMatch(
    /not found|missing|install|requires?|needed|on (?:your )?PATH|unavailable|could not find/i,
  );
  expect(result.stderr).not.toMatch(/ENOENT.*demo-session\.txt/);
  expect(await readdir(assets)).toEqual(['demo.gif']);
  const saved = await readFile(join(cwd, recording));
  expect(saved.equals(await readFile(repoPath(recording)))).toBe(true);
});

it('carries the six scenes into the accessible text in playback order', () => {
  const [misfire, reminders, plan, locked, fresh, payoff] = scenes;
  const transcript = readRepoFile('docs/assets/demo-session.txt').replace(/\s+/g, ' ');
  let from = 0;
  for (const text of [
    misfire.message,
    reminders.messages[0].text,
    plan.question,
    locked.fixed,
    fresh.caption,
    payoff.secondLine,
  ]) {
    const at = transcript.indexOf(text, from);
    expect(at, text).toBeGreaterThanOrEqual(0);
    from = at + text.length;
  }
});

// Skip length-prefixed data sub-blocks: compressed pixels can contain the same markers.
// https://www.w3.org/Graphics/GIF/spec-gif89a.txt
function frameEnds(gif: Buffer) {
  const paletteBytes = (flags: number) => (flags & 0x80 ? 3 * (2 << (flags & 7)) : 0);
  let offset = 13 + paletteBytes(gif[10]!);
  let elapsed = 0;
  const ends = [];
  while (gif[offset] !== 0x3b) {
    const marker = gif[offset++];
    if (marker === 0x21) {
      if (gif[offset++] === 0xf9) elapsed += 10 * gif.readUInt16LE(offset + 2);
    } else {
      expect(marker, `image at byte ${offset - 1}`).toBe(0x2c);
      offset += 10 + paletteBytes(gif[offset + 8]!);
      ends.push(elapsed);
    }
    while (gif[offset]) offset += 1 + gif[offset]!;
    offset++;
  }
  return ends;
}

it('ships an infinitely repeating GIF within the byte limit with frames throughout the shared 30-second timeline', async () => {
  const gif = await readFile(repoPath(recording));
  expect(gif.length).toBeLessThanOrEqual(2_000_000);
  expect(gif.toString('ascii', 0, 6)).toBe('GIF89a');
  // https://giflib.sourceforge.net/whatsinagif/bits_and_bytes.html#application_extension_block
  expect(gif.includes('NETSCAPE2.0\x03\x01\x00\x00\x00')).toBe(true);
  const ends = frameEnds(gif);
  expect(ends.at(-1)).toBe(30_000);
  let start = 0;
  for (const { id, durationMs } of scenes) {
    const end = start + durationMs;
    expect(
      ends.some((time) => time > start && time < end),
      id,
    ).toBe(true);
    start = end;
  }
  expect(start).toBe(ends.at(-1));
});
