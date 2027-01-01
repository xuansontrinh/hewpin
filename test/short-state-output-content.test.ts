import { describe, expect, it } from 'vitest';
import { listContent } from '../src/core/content.js';
import { lines, readContent, readRepoFile, readSkill } from './helpers.js';
import { sectionOf } from './skill-text.js';

describe('instructions read the locked files from the command that prints them', () => {
  it('every instruction that reads lockedTests reads it from status', () => {
    const readers = ['skills', 'agents', 'prompts']
      .flatMap((folder) => listContent(folder).map((file) => readContent(`${folder}/${file}`)))
      .flatMap((text) => lines(text, 'lockedTests'));
    expect(readers.length).toBeGreaterThan(0);
    for (const line of readers) expect(line).toMatch(/hewpin\.mjs" status\b/);
  });

  it('the Test skill compares the reported files with the locked files in status', () => {
    const [check, ...more] = lines(readSkill('test'), 'every test file and fixture the report lists');
    expect(more).toEqual([]);
    expect(check).toContain('hewpin.mjs" status');
    expect(check).toContain('`lockedTests`');
    expect(check).not.toContain('hewpin.mjs" brief');
  });

  it.each([
    ['its setup call', 'hewpin.mjs" brief implementer', '`slice`'],
    ['a standard or large task', 'a slice in `slice` is still `[todo]`', '/hewpin-test'],
    ['a fix', 'insists on going on without a repro test', 'same Test handoff'],
  ])('the Build skill reads the number of locked files for %s', (_name, ...step) => {
    const found = lines(sectionOf(readSkill('build'), 'Setup'), ...step);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('`lockedTestCount`');
  });

  it('the tester reports the files the lock command names', () => {
    const [locked, ...more] = lines(sectionOf(readContent('agents/tester.md'), 'Report'), /^Locked:/);
    expect(more).toEqual([]);
    expect(locked).toMatch(/\bfiles\b/);
    expect(locked).toMatch(/\block command\b/);
  });
});

describe('the state output reference describes what each command prints', () => {
  const section = sectionOf(readRepoFile('docs/enforcement.md'), 'State output');

  it.each([
    ['start', ['`task`', '`stage`', '`awaitingUser`', '`baseCommit`', '`worktree`', '`branch`']],
    ['await-user', ['`task`', '`stage`', '`awaitingUser`']],
    ['resume', ['`task`', '`stage`', '`awaitingUser`']],
    ['done', ['`task`', '`stage`']],
    ['lock', ['`files`', '`lockedTestCount`']],
    ['unlock', ['`files`', '`lockedTestCount`']],
    ['approve-edit', ['`files`', '`lockedTestCount`']],
    ['brief', ['`lockedTestCount`']],
    ['status', ['`lockedTests`', '`path`', '`approved`']],
    ['status --history', ['fingerprint']],
  ])('%s', (command, fields) => {
    expect(lines(section, new RegExp(`\`(hewpin\\.mjs )?${command}\``), ...fields)).not.toEqual([]);
  });
});
