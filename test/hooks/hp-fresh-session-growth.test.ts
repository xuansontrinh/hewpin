import { describe, expect, it } from 'vitest';
import {
  claudeSession,
  COMPACTION,
  expectedGrowth,
  NO_CONVERSATION,
  piShellAt,
  reply,
} from './conversation-fixtures.js';
import { failedReview, inBuild, largeSession, trailSession } from './progress-trail-fixtures.js';
import { passSlice } from './reopen-slice-fixtures.js';
import { hp } from './session-fixtures.js';

/** Moves the task through `stages`, each with the shell of a session at the given size, and returns each expected growth. */
const growths = (repo: string, stages: [stage: string, env: () => NodeJS.ProcessEnv][]): number[] =>
  stages.map(([stage, env]) => expectedGrowth(repo, stage, env()));

/** Marks the first slice passed, as a passing review of it would, without moving on to another stage. */
function passFirstSlice(repo: string) {
  hp(repo, ['verdict', 'pass', '--round', '1'], NO_CONVERSATION);
  hp(repo, ['mark', 'S1', 'passed'], NO_CONVERSATION);
}

describe('the expected growth before three stages are measured', () => {
  it.each(['large', 'standard'])('is 20,000 tokens for each stage a %s task has left', (tier) => {
    const { repo } = tier === 'large' ? largeSession() : trailSession();
    const session = claudeSession();
    const at = () => session.at(100_000);
    expect(
      growths(repo, [
        ['test', at],
        ['build', at],
        ['review', at],
      ]),
    ).toEqual([60_000, 40_000, 20_000]);
  });

  it('counts the stages of the next slice when a slice has just passed', () => {
    const s = largeSession();
    passSlice(s, 1);
    expect(expectedGrowth(s.repo, 'test', claudeSession().at(100_000))).toBe(60_000);
  });

  it('counts Build and Review for the fix round after a failed review', () => {
    const s = largeSession();
    inBuild(s);
    failedReview(s, 1);
    expect(expectedGrowth(s.repo, 'build', claudeSession().at(100_000))).toBe(40_000);
  });

  it('counts the one review of the whole branch after the last slice', () => {
    const s = largeSession();
    passSlice(s, 1);
    passSlice(s, 2);
    expect(expectedGrowth(s.repo, 'review', claudeSession().at(100_000))).toBe(20_000);
  });
});

describe('the expected growth once three stages are measured', () => {
  it('uses their average for each stage left', () => {
    const { repo } = largeSession();
    const session = claudeSession();
    const at = (tokens: number) => () => session.at(tokens);
    expect(
      growths(repo, [
        ['test', at(100_000)],
        ['build', at(140_000)],
        ['review', at(170_000)],
      ]),
    ).toEqual([60_000, 40_000, 20_000]);
    passFirstSlice(repo);
    expect(
      growths(repo, [
        ['test', at(220_000)],
        ['build', at(260_000)],
      ]),
    ).toEqual([120_000, 80_000]);
  });

  it('measures a stage once when the stage command is run again in it', () => {
    const { repo } = largeSession();
    const session = claudeSession();
    const at = (tokens: number) => () => session.at(tokens);
    expect(
      growths(repo, [
        ['test', at(100_000)],
        ['test', at(100_000)],
        ['build', at(130_000)],
        ['build', at(130_000)],
        ['review', at(170_000)],
        ['review', at(170_000)],
      ]),
    ).toEqual([60_000, 60_000, 40_000, 40_000, 20_000, 20_000]);
    passFirstSlice(repo);
    expect(expectedGrowth(repo, 'test', session.at(220_000))).toBe(120_000);
  });

  it('measures the stages of a pi session', () => {
    const { repo } = largeSession();
    const at = (tokens: number) => () => piShellAt(tokens);
    growths(repo, [
      ['test', at(10_000)],
      ['build', at(40_000)],
      ['review', at(80_000)],
    ]);
    passFirstSlice(repo);
    expect(expectedGrowth(repo, 'test', piShellAt(130_000))).toBe(120_000);
  });

  it('does not measure a stage that began in another session', () => {
    const { repo } = largeSession();
    const [first, second] = [claudeSession('session-1'), claudeSession('session-2')];
    const at = (tokens: number) => () => second.at(tokens);
    growths(repo, [
      ['test', () => first.at(100_000)],
      ['build', at(150_000)],
      ['review', at(180_000)],
    ]);
    passFirstSlice(repo);
    expect(
      growths(repo, [
        ['test', at(210_000)],
        ['build', at(270_000)],
      ]),
    ).toEqual([60_000, 80_000]);
  });

  it('does not measure a stage in which the conversation was compacted', () => {
    const { repo } = largeSession();
    const session = claudeSession();
    const at = (tokens: number) => () => session.at(tokens);
    growths(repo, [['test', at(100_000)]]);
    session.add(...COMPACTION, reply(30_000));
    growths(repo, [
      ['build', at(150_000)],
      ['review', at(180_000)],
    ]);
    passFirstSlice(repo);
    expect(expectedGrowth(repo, 'test', session.at(210_000))).toBe(60_000);
  });

  it('does not measure a stage in which the size of a pi conversation went down', () => {
    const { repo } = largeSession();
    const at = (tokens: number) => () => piShellAt(tokens);
    growths(repo, [
      ['test', at(100_000)],
      ['build', at(40_000)],
      ['review', at(85_000)],
    ]);
    passFirstSlice(repo);
    expect(expectedGrowth(repo, 'test', piShellAt(130_000))).toBe(60_000);
  });
});
