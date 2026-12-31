import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { readRepoFile, repoPath } from './helpers.js';
import { git, makeBareRepo } from './hooks/helpers.js';
import { cloneOfNewOrigin } from './hooks/origin-helpers.js';
import { fillExpressions } from './workflow-expression.js';
import { ciGates, runScript, stepScript } from './workflow-step-script.js';

const workflow = ciGates['publish.yml'].workflow;
const version = '0.2.1';
const ref = `refs/tags/v${version}`;
const body = '### Highlights\n\n- Review the new default.\n- See [setup](docs/setup.md).';
const changelog = `# Changelog\n\n## 0.2.2\n\nFuture notes.\n\n## ${version}\n\n${body}\n\n## 0.1.9\n\nOlder notes.\n`;
const notesModule = pathToFileURL(repoPath('scripts/release-notes.mjs')).href;

const values = (text: string, indent: number) =>
  Object.fromEntries(
    [...text.matchAll(new RegExp(`^ {${indent}}([\\w-]+): *(.*)$`, 'gm'))].map(([, key, value]) => [
      key!,
      value!.replace(/ +#.*$/, '').replace(/^(['"])(.*)\1$/, '$2'),
    ]),
  );

const block = (text: string, indent: number, key: string) =>
  new RegExp(`^ {${indent}}${key}:[^\\n]*\\n((?:^ {${indent + 1}}[^\\n]*\\n|^\\n)*)`, 'm').exec(`${text}\n`)?.[1] ?? '';

function condition(text: string, indent: number) {
  const value = values(text, indent).if;
  return value?.startsWith('>')
    ? block(text, indent, 'if')
        .trim()
        .replace(/\s*\n\s*/g, ' ')
    : value;
}

function job(name: 'publish' | 'tag') {
  const text = block(block(workflow, 0, 'jobs'), 2, name);
  expect(text, `publish.yml must define the ${name} job`).not.toBe('');
  return text;
}

type Outputs = Record<string, string>;
type JobResult = { result: string; outputs: Outputs; message: string };
const actionsOutput = (entries: Outputs = {}) =>
  new Proxy(entries, { get: (record, key: string) => record[key] ?? '' });

function releaseRepo(notes: string | null = changelog) {
  const source = makeBareRepo();
  cpSync(repoPath('scripts'), join(source, 'scripts'), { recursive: true });
  writeFileSync(join(source, '.gitattributes'), readRepoFile('.gitattributes'));
  const commitVersion = (value: string) => {
    writeFileSync(join(source, 'package.json'), JSON.stringify({ name: 'hewpin', version: value }));
    git(source, ['add', '.']);
    git(source, ['commit', '-qm', value]);
    return git(source, ['rev-parse', 'HEAD']);
  };
  const before = commitVersion('0.2.0');
  if (notes !== null) writeFileSync(join(source, 'CHANGELOG.md'), notes);
  const sha = commitVersion(version);
  const work = cloneOfNewOrigin(source);
  writeFileSync(join(source, 'CHANGELOG.md'), '## 0.2.2\n\nDifferent main tip.\n');
  const tip = commitVersion('0.2.2');
  git(source, ['push', '-q', 'origin', 'main']);
  git(work, ['fetch', '-q', 'origin', 'main']);
  const origin = git(work, ['remote', 'get-url', 'origin']);
  const log = mkdtempSync(join(tmpdir(), 'hp-release-'));
  const bin = join(log, 'bin');
  mkdirSync(bin);
  const commands = join(log, 'commands');
  writeFileSync(commands, '');
  for (const [command, script] of Object.entries({
    npm: `case "$*" in
  'view hewpin@latest versions --json') printf '%s\\n' "$PUBLIC_VERSIONS" ;;
  'ci --ignore-scripts'|'run build'|'install -g npm@'*) ;;
  'stage publish'*)
    git rev-parse HEAD > "$RELEASE_TEST_LOG/staged-sha"
    cp CHANGELOG.md "$RELEASE_TEST_LOG/staged-changelog"
    exit "$STAGE_STATUS" ;;
  *) exit 99 ;;
esac`,
    gh: `case "$*" in
  'run list '*' --workflow ci.yml --branch main --commit '*) printf '%s\\n' "$CI_RESULT" ;;
  *) exit 99 ;;
esac`,
    npx: 'exit 99',
  })) {
    const path = join(bin, command);
    writeFileSync(path, `#!/bin/sh\nprintf '%s %s\\n' '${command}' "$*" >> "$RELEASE_TEST_LOG/commands"\n${script}\n`);
    chmodSync(path, 0o755);
  }
  return { before, sha, tip, work, origin, log, bin, commands, transport: {} as Record<string, string> };
}

// Model only the Actions wiring this workflow uses; Bash and Git still run for real.
function runJob(
  repo: ReturnType<typeof releaseRepo>,
  name: 'publish' | 'tag',
  options: {
    attempt?: number;
    before?: string;
    ci?: string;
    publicVersions?: string[];
    stageStatus?: number;
    publish?: JobResult;
    failCheckoutOf?: string;
  } = {},
): JobResult {
  const text = job(name);
  const steps = block(text, 4, 'steps').split(/\n(?= {6}- )/);
  const outputs = Object.fromEntries(
    steps.map((step) => [values(step, 8).id, { outputs: actionsOutput(), outcome: 'skipped' }]),
  );
  const upstream = options.publish;
  let failed = false;
  const github = {
    repository: 'xuansontrinh/hewpin',
    ref: 'refs/heads/main',
    sha: repo.sha,
    token: 'stand-in',
    event_name: 'push',
    event: { before: options.before ?? repo.before },
    run_attempt: options.attempt ?? 1,
  };
  const contexts = {
    github,
    inputs: { version: '' },
    secrets: { GITHUB_TOKEN: github.token },
    steps: outputs,
    needs: { publish: upstream && { ...upstream, outputs: actionsOutput(upstream.outputs) } },
    success: () => !failed && (!upstream || upstream.result === 'success'),
    always: () => true,
    failure: () => failed || upstream?.result === 'failure',
    cancelled: () => upstream?.result === 'cancelled',
    env: {} as Outputs,
  };
  const expand = (value: string) => fillExpressions(value, contexts);
  // https://docs.github.com/en/actions/reference/workflows-and-actions/expressions#status-check-functions
  const enabled = (condition = '') => {
    const hasStatusCheck = /\b(?:success|always|failure|cancelled)\s*\(/.test(condition);
    if (!hasStatusCheck && !contexts.success()) return false;
    if (!condition) return true;
    return expand(condition.startsWith('${{') ? condition : `\${{ ${condition} }}`) === 'true';
  };
  const expandMap = (entries: Outputs) => Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, expand(v)]));
  if (!enabled(condition(text, 4))) return { result: 'skipped', outputs: {}, message: '' };
  let work = repo.work;
  if (name === 'tag') {
    work = mkdtempSync(join(tmpdir(), 'hp-tag-runner-'));
    git(work, ['clone', '-q', '--no-tags', '--no-checkout', repo.origin, '.']);
    for (const [option, value] of Object.entries(repo.transport)) {
      git(work, ['config', `remote.origin.${option}`, value]);
    }
  }
  const jobEnv = expandMap(values(block(text, 4, 'env'), 6));
  const output = join(repo.log, 'output');
  const messages: string[] = [];
  const finish = (result: string) => ({
    result,
    outputs: expandMap(values(block(text, 4, 'outputs'), 6)),
    message: messages.join(''),
  });
  for (const step of steps) {
    const stepFields = values(step, 8);
    contexts.env = jobEnv;
    if (!enabled(condition(step, 8))) continue;
    if (/^ {6}- uses: actions\/checkout@/m.test(step)) {
      const checkout = expand(values(block(step, 8, 'with'), 10).ref ?? github.sha) || github.sha;
      const target = ['main', 'refs/heads/main'].includes(checkout) ? 'origin/main' : checkout;
      if (target === options.failCheckoutOf) writeFileSync(join(work, '.git', 'index.lock'), '');
      const result = spawnSync('git', ['checkout', '-q', '--detach', target], { cwd: work, encoding: 'utf8' });
      expect(result.error).toBeUndefined();
      if (stepFields.id) outputs[stepFields.id]!.outcome = result.status === 0 ? 'success' : 'failure';
      if (result.status !== 0) {
        messages.push(result.stderr);
        failed = true;
        continue;
      }
    }
    if (stepFields.run === undefined) continue;
    const stepName = /^ {6}- name: (.+)$/m.exec(step)?.[1];
    const script =
      stepFields.run.startsWith('|') && stepName
        ? stepScript(step.replace(/^ {8}run: \|[-+]$/m, '        run: |'), stepName)
        : stepFields.run;
    writeFileSync(output, '');
    const result = runScript(
      `export PATH="$(cd "$RELEASE_TEST_BIN" && pwd):$PATH"\n${expand(script)}`,
      {
        ...jobEnv,
        ...expandMap(values(block(step, 8, 'env'), 10)),
        GITHUB_REPOSITORY: github.repository,
        GITHUB_REF: github.ref,
        GITHUB_SHA: github.sha,
        GITHUB_EVENT_NAME: github.event_name,
        GITHUB_RUN_ATTEMPT: String(github.run_attempt),
        GITHUB_WORKSPACE: work,
        GITHUB_OUTPUT: output,
        RELEASE_TEST_BIN: repo.bin,
        RELEASE_TEST_LOG: repo.log,
        CI_RESULT: options.ci ?? 'success',
        PUBLIC_VERSIONS: JSON.stringify(options.publicVersions ?? ['0.2.0']),
        STAGE_STATUS: String(options.stageStatus ?? 0),
        GIT_ALLOW_PROTOCOL: 'file',
      },
      work,
    );
    messages.push(result.message);
    if (stepFields.id) {
      outputs[stepFields.id]!.outcome = result.status === 0 ? 'success' : 'failure';
      outputs[stepFields.id]!.outputs = actionsOutput(
        Object.fromEntries([...readFileSync(output, 'utf8').matchAll(/^([\w-]+)=(.*)$/gm)].map(([, k, v]) => [k!, v!])),
      );
    }
    failed ||= result.status !== 0;
  }
  return finish(failed ? 'failure' : 'success');
}

function stage(repo: ReturnType<typeof releaseRepo>) {
  const result = runJob(repo, 'publish');
  expect(result.result, result.message).toBe('success');
  expect(Object.values(result.outputs), 'publish job outputs must include the staged version and SHA').toEqual(
    expect.arrayContaining([version, repo.sha]),
  );
  return result;
}

const remoteTags = (repo: ReturnType<typeof releaseRepo>) =>
  git(repo.origin, ['for-each-ref', '--format=%(refname)', 'refs/tags']);
const remoteTarget = (repo: ReturnType<typeof releaseRepo>) => git(repo.origin, ['rev-parse', `${ref}^{commit}`]);

function remoteTag(repo: ReturnType<typeof releaseRepo>, commit: string, annotated: boolean, race = false) {
  const args = annotated ? `-a -m release v${version}` : `v${version}`;
  if (!race) {
    git(repo.origin, ['-c', 'tag.gpgsign=false', 'tag', ...args.split(' '), commit]);
    return;
  }
  // Advertise the competing ref to the push so a forced refspec could overwrite it.
  const receive = join(repo.log, 'race-receive');
  writeFileSync(
    receive,
    `#!/bin/sh
if ! git -C "$1" show-ref --verify --quiet ${ref}; then
  git -C "$1" -c user.name=Racer -c user.email=race@example.com -c tag.gpgsign=false tag ${args} ${commit} || exit 2
  git -C "$1" rev-parse ${ref} > "$(dirname "$0")/raced-tag"
fi
exec git receive-pack "$@"
`,
  );
  chmodSync(receive, 0o755);
  repo.transport.receivepack = `'${receive.replaceAll('\\', '/').replaceAll("'", "'\\''")}'`;
}

it('returns only the selected version’s Markdown body, including nested headings', async () => {
  const { releaseNotesFor } = await import(notesModule);
  expect(releaseNotesFor(changelog, version).trim()).toBe(body);
});

it.each([
  ['the changelog is missing', null],
  ['the exact version entry is missing', '## 0.2.11\n\nNot the requested version.\n'],
  ['the version entry is empty', `## ${version}\n \n\n## 0.1.9\n\nOlder notes.\n`],
  ['the version entry is duplicated', `${changelog}\n## ${version}\n\nSecond body.\n`],
  ['a duplicate entry has no body', `${changelog}\n## ${version}\n`],
])('rejects a new staging candidate before invoking npm staging when %s', (_case, notes) => {
  const repo = releaseRepo(notes);
  const result = runJob(repo, 'publish');
  expect(readFileSync(repo.commands, 'utf8')).not.toContain('npm stage publish');
  expect(result).toMatchObject({ result: 'failure', message: expect.stringMatching(/changelog|release notes/i) });
  expect(workflow).toContain('- name: Validate release notes');
});

it.each(['unchanged', 'already public'])(
  'skips an %s version without changelog notes and does not authorize tagging',
  (kind) => {
    const repo = releaseRepo(null);
    const publish = runJob(
      repo,
      'publish',
      kind === 'unchanged' ? { before: repo.sha } : { publicVersions: [version] },
    );
    expect(publish.result, publish.message).toBe('success');
    expect(readFileSync(repo.commands, 'utf8')).not.toContain('npm stage publish');
    expect(runJob(repo, 'tag', { publish }).result).toBe('skipped');
    expect(remoteTags(repo)).toBe('');
  },
);

it('packs a root changelog and links it from the npm README without backfilling the first release', () => {
  const pack = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['pack', '--dry-run', '--json'], {
    cwd: repoPath('.'),
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  expect(pack.status, pack.stderr).toBe(0);
  const packed = JSON.parse(pack.stdout);
  const { name } = JSON.parse(readRepoFile('package.json'));
  const pkg = Array.isArray(packed) ? packed[0] : packed[name];
  expect(pkg.files.map(({ path }: { path: string }) => path)).toEqual(
    expect.arrayContaining(['README.md', 'CHANGELOG.md']),
  );
  expect(readRepoFile('README.md')).toMatch(/\[[^\]\n]+\]\(<?[^\s)>]*CHANGELOG\.md(?:#[^\s)>]*)?>?\)/i);
  expect(readRepoFile('CHANGELOG.md')).not.toMatch(/^## +v?0\.2\.0\s*$/m);
});

it('isolates write permissions and keeps approval, publication, dist-tags and GitHub Releases out of CI', () => {
  expect(job('publish')).toMatch(/^ {6}id-token: write\b/m);
  const tag = job('tag');
  expect(tag).toMatch(/^ {6}contents: write\b/m);
  expect(`${values(tag, 4).needs} ${block(tag, 4, 'needs')}`).toMatch(/\bpublish\b/);
  expect(
    workflow
      .match(/^ +[\w-]+: write\b.*|^ *permissions: write-all\b.*/gm)
      ?.map((line) => line.trim().split(/ +#/)[0])
      .sort(),
  ).toEqual(['contents: write', 'id-token: write']);
  expect(workflow).not.toMatch(/\bnpm (?:publish|dist-tag|stage (?:approve|reject))\b|\bgh release create\b/);
});

it.each(['failure', 'cancelled', 'skipped'])(
  'never authorizes tagging when the staging result is %s even if outputs are present',
  (result) => {
    const repo = releaseRepo();
    const publish = { ...stage(repo), result };
    expect(runJob(repo, 'tag', { publish }).result).toBe('skipped');
    expect(remoteTags(repo)).toBe('');
  },
);

it.each([
  ['push CI fails', { ci: 'failure' }],
  ['npm rejects the stage', { stageStatus: 7 }],
] as const)('does not make the tag job eligible when %s', (_case, options) => {
  const repo = releaseRepo();
  const publish = runJob(repo, 'publish', options);
  expect(publish.result, publish.message).toBe('failure');
  expect(Object.values(publish.outputs)).not.toEqual(expect.arrayContaining([version, repo.sha]));
  expect(readFileSync(repo.commands, 'utf8').includes('npm stage publish')).toBe('stageStatus' in options);
  expect(runJob(repo, 'tag', { publish }).result).toBe('skipped');
  expect(remoteTags(repo)).toBe('');
});

it.each([
  ['existing lightweight', false, false],
  ['existing annotated', true, false],
  ['concurrent lightweight', false, true],
  ['concurrent annotated', true, true],
] as const)('accepts a matching %s tag and refuses to replace it at another commit', (_case, annotated, race) => {
  for (const matches of [true, false]) {
    const repo = releaseRepo();
    const target = matches ? repo.sha : repo.tip;
    if (matches && !race) remoteTag(repo, target, annotated);
    const publish = stage(repo);
    if (!matches || race) remoteTag(repo, target, annotated, race);
    const existing = race ? null : git(repo.origin, ['rev-parse', ref]);
    const tag = runJob(repo, 'tag', { publish });
    expect(tag.result, tag.message).toBe(matches ? 'success' : 'failure');
    if (!matches) expect(tag.message).toMatch(/conflict|points|different|already exists/i);
    expect(remoteTags(repo)).toBe(ref);
    expect(remoteTarget(repo)).toBe(target);
    expect(git(repo.origin, ['cat-file', '-t', ref])).toBe(annotated ? 'tag' : 'commit');
    expect(git(repo.origin, ['rev-parse', ref])).toBe(
      existing ?? readFileSync(join(repo.log, 'raced-tag'), 'utf8').trim(),
    );
  }
  expect(workflow).toContain('- name: Tag staged version');
});

it('fails without a tag write when the remote cannot be inspected', () => {
  const repo = releaseRepo();
  const publish = stage(repo);
  repo.transport.uploadpack = 'false';
  const tag = runJob(repo, 'tag', { publish });
  expect(tag.result, tag.message).toBe('failure');
  expect(remoteTags(repo)).toBe('');
});

it('retries only tagging after a write failure and reuses the staged commit and its changelog', async () => {
  const repo = releaseRepo();
  const publish = stage(repo);
  const commands = readFileSync(repo.commands, 'utf8');
  expect(commands).toContain(`--workflow ci.yml --branch main --commit ${repo.sha} --event push`);
  expect(readFileSync(join(repo.log, 'staged-sha'), 'utf8').trim()).toBe(repo.sha);
  const hook = join(repo.origin, 'hooks', 'pre-receive');
  writeFileSync(hook, '#!/bin/sh\nexit 1\n');
  chmodSync(hook, 0o755);
  expect(runJob(repo, 'tag', { publish }).result).toBe('failure');
  expect(remoteTags(repo)).toBe('');
  writeFileSync(hook, '#!/bin/sh\nexit 0\n');
  const retry = runJob(repo, 'tag', { publish, attempt: 2 });
  expect(retry.result, retry.message).toBe('success');
  expect(remoteTags(repo)).toBe(ref);
  expect(remoteTarget(repo)).toBe(repo.sha);
  expect(git(repo.origin, ['for-each-ref', '--format=%(refname) %(objectname)'])).toBe(
    `refs/heads/main ${repo.tip}\n${ref} ${git(repo.origin, ['rev-parse', ref])}`,
  );
  const stagedNotes = readFileSync(join(repo.log, 'staged-changelog'), 'utf8');
  const taggedNotes = git(repo.origin, ['show', `${ref}:CHANGELOG.md`]);
  expect(taggedNotes.trimEnd()).toBe(stagedNotes.trimEnd());
  const { releaseNotesFor } = await import(notesModule);
  expect(releaseNotesFor(taggedNotes, version).trim()).toBe(body);
  expect(readFileSync(repo.commands, 'utf8').match(/^npm .*$/gm)).toEqual(commands.match(/^npm .*$/gm));
});

const stageInspection = /npm stage list\b|(?:inspect|check)[^\n]*\bstag(?:e|ed|ing)\b/i;

it('directs the maintainer to inspect the npm stage when the exact staged commit cannot be checked out', () => {
  const repo = releaseRepo();
  const publish = stage(repo);
  const commands = readFileSync(repo.commands, 'utf8');
  const tag = runJob(repo, 'tag', { publish, attempt: 2, failCheckoutOf: repo.sha });
  expect(tag.result, tag.message).toBe('failure');
  expect(tag.message).toContain('index.lock');
  expect(tag.message).toMatch(stageInspection);
  expect(remoteTags(repo)).toBe('');
  expect(readFileSync(repo.commands, 'utf8').match(/^npm .*$/gm)).toEqual(commands.match(/^npm .*$/gm));
});

it.each(['missing version', 'invalid version', 'missing commit', 'unverifiable commit', 'different commit'] as const)(
  'blocks tagging on %s and directs the maintainer to inspect the npm stage',
  (problem) => {
    const repo = releaseRepo();
    const staged = stage(repo);
    const selected = problem.endsWith('version') ? version : repo.sha;
    const replacement = {
      'missing version': '',
      'invalid version': `${version}/unexpected`,
      'missing commit': '',
      'unverifiable commit': 'f'.repeat(40),
      'different commit': repo.tip,
    }[problem];
    const outputs = Object.fromEntries(
      Object.entries(staged.outputs).map(([key, value]) => [key, value === selected ? replacement : value]),
    );
    const commands = readFileSync(repo.commands, 'utf8');
    const tag = runJob(repo, 'tag', { publish: { ...staged, outputs } });
    expect(tag).toMatchObject({
      result: 'failure',
      message: expect.stringMatching(stageInspection),
    });
    expect(remoteTags(repo)).toBe('');
    expect(readFileSync(repo.commands, 'utf8').match(/^npm .*$/gm)).toEqual(commands.match(/^npm .*$/gm));
  },
);
