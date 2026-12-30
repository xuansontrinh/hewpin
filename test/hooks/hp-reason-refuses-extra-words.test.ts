import { describe, expect, it } from 'vitest';
import { runHp } from './helpers.js';
import { refusesWith, taskRepo } from './refusal-helpers.js';

function repoPastBuild(): string {
  const repo = taskRepo();
  runHp(repo, ['stage', 'test']);
  runHp(repo, ['lock', 'a.txt']);
  runHp(repo, ['stage', 'build']);
  return repo;
}

const state = (repo: string) => JSON.parse(runHp(repo, ['status', '--history']).stdout);

describe('await-user takes its reason as one quoted word', () => {
  it('an extra word is named and nothing is written', () => {
    refusesWith(taskRepo(), ['await-user', 'why', '--resolve'], /await-user: unused --resolve/);
  });

  it.each(['pick a profile', '--odd reason'])('stores the reason "%s" whole', (reason) => {
    const repo = taskRepo();
    expect(runHp(repo, ['await-user', reason]).code).toBe(0);
    expect(state(repo).awaitingUser).toBe(reason);
  });
});

describe('reopen takes its reason as one quoted word', () => {
  it('an extra word is named and nothing is written', () => {
    refusesWith(repoPastBuild(), ['reopen', 'test', 'why', '--force'], /reopen: unused --force/);
  });

  it.each(['tests missed a case', '--odd reason'])('stores the reason "%s" whole', (reason) => {
    const repo = repoPastBuild();
    expect(runHp(repo, ['reopen', 'test', reason]).code).toBe(0);
    expect(state(repo).history.at(-1)).toMatchObject({ event: 'reopen', reason });
  });
});
