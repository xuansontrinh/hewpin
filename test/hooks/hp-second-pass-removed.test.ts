import { describe, expect, it } from 'vitest';
import { context, contextTask } from './context-fixtures.js';
import { makeRepo } from './helpers.js';
import { hp } from './hp-save-helpers.js';
import { settingsOf, taskText } from './hp-write-helpers.js';
import { KEPT_AT_COMPACTION, activeTask, precompact } from './precompact-helpers.js';
import { refusesWith } from './refusal-helpers.js';
import { TASK, layoutTask, startedTask } from './task-file-fixtures.js';

describe('state tool without the second pass', () => {
  it('context refuses the second pass as an unknown pass, listing the blind pass and the change review', () => {
    refusesWith(
      contextTask('review').repo,
      ['context', 'reviewer', '--pass', 'second'],
      /context: unknown pass 'second' \(one of blind, change\)$/m,
    );
  });

  it.each(['on', '--unset'])('set two-pass %s is refused as an unknown setting that is not listed', (value) => {
    const { repo } = startedTask(layoutTask({ settings: { 'two-pass': 'off' } }));
    refusesWith(
      repo,
      ['set', 'two-pass', value],
      /set: unknown setting 'two-pass' \(one of kind, (?:(?!two-pass)[^\n])*fix-round cap(?:(?!two-pass)[^\n])*\)$/m,
    );
  });

  it('start writes a task file without a two-pass line', () => {
    const repo = makeRepo();
    hp(repo, ['start', TASK, '--profile', 'thorough'], 'Widget builder\n');
    const settings = settingsOf(taskText(repo));
    expect(settings.join('\n')).toContain('tier: pending');
    expect(settings.filter((l) => /two-pass|👀/.test(l))).toEqual([]);
  });
});

describe.each(['👀 two-pass: on', 'two-pass: on'])('an older task file whose header holds "%s"', (line) => {
  const olderTask = () =>
    startedTask(layoutTask({ settings: { 'two-pass': null } }).replace(/^.*profile: thorough$/m, `$&\n${line}`));
  const twoPassLines = (repo: string) =>
    taskText(repo)
      .split('\n')
      .filter((l) => l.includes('two-pass'));

  it('keeps the line word for word through stage, brief, status, set, await-user and resume', () => {
    const { repo } = olderTask();
    for (const args of [
      ['stage', 'test'],
      ['stage', 'build'],
      ['stage', 'review'],
      ['brief', 'reviewer'],
      ['status'],
      ['set', 'fix-round cap', '4'],
      ['await-user', 'commit the work'],
      ['resume'],
    ]) {
      hp(repo, args);
      expect(twoPassLines(repo), args.join(' ')).toEqual([line]);
    }
  });

  it.each([[['main']], [['reviewer', '--pass', 'blind']], [['reviewer', '--pass', 'change']]])(
    'does not show it under Settings in context %j and leaves it in the file',
    (args) => {
      const { repo } = olderTask();
      hp(repo, ['stage', 'review']);
      const settings = context(repo, ...args)
        .split(/^## /m)
        .find((part) => part.startsWith('Settings'));
      expect(settings).toContain('profile: thorough');
      expect(settings).not.toContain('two-pass');
      expect(twoPassLines(repo)).toEqual([line]);
    },
  );
});

describe('compaction instructions without the second pass', () => {
  it('ask to keep no implementer report, and everything else as before', () => {
    const kept = precompact(activeTask('review'))
      .stdout.split('\n')
      .filter((l) => l.startsWith('- '));
    expect(kept).toEqual(KEPT_AT_COMPACTION);
  });
});
