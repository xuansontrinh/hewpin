import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lines, readRepoFile } from './helpers.js';

const TOPIC_PAGES = resolve(__dirname, '../docs/agents');
const topicPages = () => (existsSync(TOPIC_PAGES) ? readdirSync(TOPIC_PAGES).sort() : []);
const claudeMd = readRepoFile('CLAUDE.md');

describe("Hewpin's own CLAUDE.md", () => {
  it('is smaller than 16 KiB', () => {
    expect(Buffer.byteLength(claudeMd)).toBeLessThan(16_384);
  });

  it('says for each page in docs/agents/ when to read it', () => {
    const pages = topicPages();
    expect(pages).not.toEqual([]);
    const linked = [...claudeMd.matchAll(/^(?:[-*] )?Read `docs\/agents\/([^`/]+\.md)` when \S/gm)].map(
      ([, page]) => page,
    );
    expect(linked.sort()).toEqual(pages);
  });

  it('names only pages in docs/agents/ that exist', () => {
    const named = [...claudeMd.matchAll(/docs\/agents\/([\w.-]+\.md)/g)].map(([, page]) => page);
    expect(named).not.toEqual([]);
    expect(topicPages()).toEqual(expect.arrayContaining(named));
  });

  it('says that hook scripts are tried out by hand only in a throwaway repository, and why', () => {
    const rule = lines(claudeMd, /\bhook scripts?\b/i, /\bthrowaway repositor(y|ies)\b/i).join('\n');
    expect(rule).toMatch(/\bonly in a throwaway repository\b/i);
    expect(rule).toMatch(/\bby hand\b/i);
    expect(rule).toMatch(/\bstate\b.*\brunning task\b|\brunning task\b.*\bstate\b/i);
  });
});
