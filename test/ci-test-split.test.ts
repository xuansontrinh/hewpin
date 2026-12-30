import { describe, expect, it } from 'vitest';
import { CI, steps, testJob, testStep } from './ci-test-job.js';
import { readRepoFile } from './helpers.js';
import { fillExpressions } from './workflow-expression.js';

const NODE_VERSIONS = ['22.14', '24', '26'];

type Job = Record<string, string>;

const matrix = testJob.slice(testJob.indexOf('      matrix:'), testJob.indexOf('    steps:'));

/** The jobs GitHub starts: every combination of the matrix lists, minus the `exclude` entries. */
function jobs(): Job[] {
  // https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idstrategymatrix
  const [lists = '', excluded = ''] = matrix.split(/\n +exclude:/);
  let all: Job[] = [{}];
  for (const [, key, values] of lists.matchAll(/^ +([\w-]+): \[(.*)\]$/gm)) {
    const options = values!.split(',').map((v) => v.trim().replace(/^'|'$/g, ''));
    all = all.flatMap((job) => options.map((value) => ({ ...job, [key!]: value })));
  }
  const excludes = excluded
    .split(/\n +- /)
    .slice(1)
    .map((entry) => [...entry.matchAll(/([\w-]+): *'?([^',}\s]+)/g)]);
  return all.filter((job) => !excludes.some((pairs) => pairs.every(([, key, value]) => job[key!] === value)));
}

const fill = (text: string, job: Job) => fillExpressions(text, { matrix: job });
const shard = (job: Job) => /--shard[= ](\d+\/\d+)/.exec(fill(steps[testStep()] ?? '', job))?.[1];

describe('CI test jobs', () => {
  it.each(NODE_VERSIONS)('Node %s runs the test files in four Windows jobs and two Linux jobs', (version) => {
    const started = jobs()
      .filter((job) => job['node-version'] === version)
      .map((job) => `${job['os']} ${shard(job)}`);
    expect(started.sort()).toEqual([
      'ubuntu-latest 1/2',
      'ubuntu-latest 2/2',
      'windows-latest 1/4',
      'windows-latest 2/4',
      'windows-latest 3/4',
      'windows-latest 4/4',
    ]);
  });

  it('starts 18 test jobs, each with its own name that shows its shard, and no other test job', () => {
    const name = /^ {4}name: (.*)$/m.exec(testJob)![1]!;
    const names = jobs().map((job) => {
      const filled = fill(name, job);
      expect(filled).toContain(shard(job));
      return filled;
    });
    expect(names).toHaveLength(NODE_VERSIONS.length * 6);
    expect(new Set(names).size).toBe(names.length);
    // `include` entries and a second step or job that runs the tests would add test jobs the matrix lists do not show.
    expect(matrix).not.toMatch(/\binclude:/);
    expect(CI.replace(/^\s*#.*$/gm, '').match(/\bnpm (run )?test\b|\bvitest\b/g)).toHaveLength(1);
  });
});

/** The concurrency group of one run of `workflow`, and whether the run cancels the one already running in it. */
function concurrency(workflow: string, github: object) {
  const block = /^concurrency:\n((?:[ \t]+.*\n|\n)+)/m.exec(workflow.replace(/^\s*#.*\n/gm, ''))?.[1];
  expect(block, 'no concurrency block').toBeDefined();
  const value = (key: string) =>
    fillExpressions(new RegExp(`^ +${key}: *(.*?) *$`, 'm').exec(block!)?.[1] ?? '', { github });
  return { group: value('group'), cancels: value('cancel-in-progress') === 'true' };
}

/** The `github` context of a CI run: a push to main, or a pull request when `pull` is given. */
function context(runId: number, pull?: { number: number; branch: string }) {
  const sha = `sha-${runId}`;
  const ref = pull ? `refs/pull/${pull.number}/merge` : 'refs/heads/main';
  return {
    workflow: 'CI',
    repository: 'octo/hewpin',
    event_name: pull ? 'pull_request' : 'push',
    ref,
    ref_name: pull ? `${pull.number}/merge` : 'main',
    head_ref: pull?.branch ?? '',
    base_ref: pull ? 'main' : '',
    sha,
    run_id: runId,
    run_number: runId,
    run_attempt: 1,
    event: pull
      ? { number: pull.number, pull_request: { number: pull.number, head: { ref: pull.branch, sha } } }
      : { ref, after: sha },
  };
}

it('only a new push to the same pull request cancels a CI run, so runs of main never cancel or replace each other', () => {
  const group = (github: object) => concurrency(CI, github).group;
  const first = context(1, { number: 7, branch: 'patch-1' });
  const second = context(2, { number: 7, branch: 'patch-1' });
  expect(group(second)).toBe(group(first));
  expect(concurrency(CI, second).cancels).toBe(true);
  // Two forks can use the same branch name, and one can be called main.
  expect(group(context(3, { number: 8, branch: 'patch-1' }))).not.toBe(group(first));
  // GitHub keeps only one waiting run per group, so each push to main needs a group of its own.
  const main = [4, 5, 6].map((runId) => group(context(runId)));
  expect(new Set(main).size).toBe(main.length);
  expect(main).not.toContain(group(context(7, { number: 9, branch: 'main' })));
  // Groups are shared by all workflows of the repository.
  expect(concurrency(readRepoFile('.github/workflows/format.yml'), first).group).not.toBe(group(first));
});
