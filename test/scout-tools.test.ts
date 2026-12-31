import { describe, expect, it } from 'vitest';
import { parseAgentSource, renderClaudeAgent } from '../src/generate/agents.js';
import { readContent } from './helpers.js';

const scout = () => parseAgentSource('scout', readContent('agents/scout.md'));
const toolList = (s: string | undefined) =>
  (s ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

describe('scout tools', () => {
  it('lists Bash, WebSearch and WebFetch next to the read tools', () => {
    const tools = toolList(scout().tools);
    for (const t of ['Read', 'Grep', 'Glob', 'Bash', 'WebSearch', 'WebFetch']) expect(tools).toContain(t);
  });

  it('limits Bash to read-only git and the existing test commands', () => {
    const body = scout().body;
    expect(body).toMatch(/git log/);
    expect(body).toMatch(/read-only/i);
    expect(body).toMatch(/existing test/i);
    for (const banned of ['edit', 'install', 'commit', 'network']) expect(body.toLowerCase()).toContain(banned);
  });

  it('limits web queries to public names and requires cited URLs', () => {
    const body = scout().body;
    expect(body).toMatch(/public/i);
    expect(body).toMatch(/secret/i);
    expect(body).toMatch(/URL/);
    expect(body).toMatch(/data/i);
  });
});

describe('agent tool rendering for Claude Code', () => {
  const src = () =>
    parseAgentSource(
      'scout',
      '---\nname: hewpin-scout\ndescription: d\ntools: Read, Grep, Glob, Bash, WebSearch, WebFetch\n---\nbody\n',
    );

  it('Claude keeps every tool label', () => {
    const out = renderClaudeAgent(src(), 'inherit');
    expect(out).toContain('tools: Read, Grep, Glob, Bash, WebSearch, WebFetch');
  });
});
