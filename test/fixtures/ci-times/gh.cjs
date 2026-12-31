// Stand-in for the GitHub CLI, answering from the JSON file FAKE_GH_STATE names. It answers
//   gh api [-X GET] [-f key=value] repos/{owner}/{repo}/actions/…   (runs, a run, its jobs, a job's log)
//   gh issue list|view|create|edit|comment
//   gh label list|create
// Every other call fails and is listed under `unanswered` in the state file.
// JSON shapes follow real output of gh 2.46.0 and the REST API, cut to the fields a script can need.
const fs = require('node:fs');
const { parseArgs } = require('node:util');

const STATE = process.env.FAKE_GH_STATE;
const world = JSON.parse(fs.readFileSync(STATE, 'utf8'));
const argv = process.argv.slice(2);
const save = () => fs.writeFileSync(STATE, JSON.stringify(world));

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function unanswered(why) {
  world.unanswered.push(`gh ${argv.join(' ')} (${why})`);
  save();
  fail(`stand-in gh does not answer this: ${why}`);
}

const print = (value) => process.stdout.write(typeof value === 'string' ? value : `${JSON.stringify(value)}\n`);

function options(args, spec) {
  try {
    return parseArgs({ args, options: { repo: { type: 'string', short: 'R' }, ...spec }, allowPositionals: true });
  } catch (e) {
    return unanswered(e.message);
  }
}

const string = (short) => ({ type: 'string', ...(short && { short }) });
const strings = (short) => ({ ...string(short), multiple: true });

const URL = 'https://github.com/octo/hewpin';
const at = (runId, seconds = 0) => new Date(Date.UTC(2026, 0, 1, 0, 0, 0) + runId * 3_600_000 + seconds * 1000);
const iso = (date) => date.toISOString().replace('.000Z', 'Z');

const runObject = (run) => ({
  id: run.id,
  name: run.workflow,
  path: run.workflow === 'CI' ? '.github/workflows/ci.yml' : '.github/workflows/publish.yml',
  workflow_id: run.workflow === 'CI' ? 411383937 : 411383938,
  event: run.event,
  status: run.status,
  conclusion: run.conclusion,
  head_branch: run.branch,
  head_sha: `${run.id}`.padStart(40, '0'),
  run_number: run.id,
  run_attempt: 1,
  html_url: `${URL}/actions/runs/${run.id}`,
  created_at: iso(at(run.id)),
  run_started_at: iso(at(run.id)),
  updated_at: iso(at(run.id, Math.max(0, ...run.jobs.map((job) => job.seconds)))),
});

const jobObject = (run, job, index) => ({
  id: run.id * 100 + index,
  run_id: run.id,
  run_attempt: 1,
  name: job.name,
  status: run.status,
  conclusion: run.conclusion,
  created_at: iso(at(run.id)),
  started_at: iso(at(run.id, 5)),
  completed_at: iso(at(run.id, 5 + job.seconds)),
  html_url: `${URL}/actions/runs/${run.id}/job/${run.id * 100 + index}`,
});

const findRun = (id) => world.runs.find((run) => run.id === Number(id)) ?? fail('gh: Not Found (HTTP 404)');

function api(args) {
  const { values, positionals } = options(args, {
    method: string('X'),
    'raw-field': strings('f'),
    field: strings('F'),
    header: strings('H'),
    paginate: { type: 'boolean' },
    'allow-escape-sequences': { type: 'boolean' },
  });
  const fields = [...(values['raw-field'] ?? []), ...(values.field ?? [])];
  const method = values.method ?? (fields.length ? 'POST' : 'GET');
  if (method !== 'GET' || positionals.length !== 1) return unanswered('only GET requests of one path');
  const [path, query = ''] = positionals[0].split('?');
  const params = new URLSearchParams(query);
  for (const field of fields) params.append(field.slice(0, field.indexOf('=')), field.slice(field.indexOf('=') + 1));
  const rest = /^\/?repos\/[^/]+\/[^/]+\/actions\/(.*)$/.exec(path)?.[1] ?? unanswered('unknown path');

  let found;
  if ((found = /^jobs\/(\d+)\/logs$/.exec(rest))) {
    const run = findRun(Math.floor(found[1] / 100));
    const { log } = run.jobs[found[1] % 100];
    // As gh 2.106.0 does, which GitHub's runners have; 2.46.0 prints the log and does not know the option.
    if (log.includes('\x1b') && !values['allow-escape-sequences']) {
      fail('the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway');
    }
    return print(log);
  }
  if ((found = /^runs\/(\d+)\/(?:attempts\/\d+\/)?jobs$/.exec(rest))) {
    const run = findRun(found[1]);
    return print({ total_count: run.jobs.length, jobs: run.jobs.map((job, i) => jobObject(run, job, i)) });
  }
  if ((found = /^runs\/(\d+)$/.exec(rest))) return print(runObject(findRun(found[1])));
  found = /^(?:workflows\/(ci\.yml|411383937)\/)?runs$/.exec(rest) ?? unanswered('unknown path');

  let runs = world.runs.filter((run) => !found[1] || run.workflow === 'CI').sort((a, b) => b.id - a.id);
  let perPage = 30;
  let page = 1;
  for (const [key, value] of params) {
    if (key === 'branch') runs = runs.filter((run) => run.branch === value);
    else if (key === 'event') runs = runs.filter((run) => run.event === value);
    else if (key === 'status') runs = runs.filter((run) => run.status === value || run.conclusion === value);
    else if (key === 'per_page') perPage = Number(value);
    else if (key === 'page') page = Number(value);
    else if (key !== 'exclude_pull_requests') return unanswered(`unknown parameter ${key}`);
  }
  print({ total_count: runs.length, workflow_runs: runs.slice((page - 1) * perPage, page * perPage).map(runObject) });
}

const AUTHOR = 'app/github-actions';

function pick(issue, json) {
  const all = {
    ...issue,
    url: `${URL}/issues/${issue.number}`,
    closed: issue.state === 'CLOSED',
    labels: issue.labels.map((name) => ({ name })),
    author: { login: issue.author, is_bot: issue.author === AUTHOR },
    createdAt: iso(at(issue.number)),
    updatedAt: iso(at(issue.number)),
    comments: issue.comments.map((body) => ({ body, author: { login: AUTHOR } })),
  };
  const keys = json ?? unanswered('only --json output');
  return Object.fromEntries(
    keys.split(',').map((key) => [key, key in all ? all[key] : fail(`Unknown JSON field: "${key}"`)]),
  );
}

/** A small part of GitHub's issue search: qualifiers, then words and quoted phrases that must all appear. */
function matches(issue, search) {
  const where = [];
  const terms = [];
  for (const [, qualifier, phrase, word] of search.matchAll(/([\w-]+:(?:"[^"]*"|\S+))|"([^"]*)"|(\S+)/g)) {
    if (!qualifier) terms.push((phrase ?? word).toLowerCase());
    else {
      const [key, value] = qualifier.replaceAll('"', '').split(/:(.*)/);
      if (key === 'in') where.push(...value.split(','));
      else if (key === 'state' || (key === 'is' && value !== 'issue')) {
        if (issue.state !== value.toUpperCase()) return false;
      } else if (key === 'author') {
        if (issue.author !== value) return false;
      } else if (key === 'label') {
        if (!issue.labels.includes(value)) return false;
      } else if (key !== 'is') unanswered(`unknown search qualifier ${key}`);
    }
  }
  const text = (where.length ? where : ['title', 'body']).map((key) => issue[key].toLowerCase()).join('\n');
  return terms.every((term) => text.includes(term));
}

const split = (names = []) => names.flatMap((name) => name.split(','));

function issue(command, args) {
  const { values, positionals } = options(args, {
    title: string('t'),
    body: string('b'),
    'body-file': string('F'),
    label: strings('l'),
    'add-label': strings(),
    state: string('s'),
    search: string('S'),
    author: string('A'),
    limit: string('L'),
    json: string(),
  });
  const body = () => {
    const file = values['body-file'];
    return file === undefined ? values.body : fs.readFileSync(file === '-' ? 0 : file, 'utf8');
  };
  const known = (names) => {
    for (const name of names) if (!world.labels.includes(name)) fail(`could not add label: '${name}' not found`);
    return names;
  };
  const one = () => {
    const number = Number(positionals[0]?.split('/').pop());
    return world.issues.find((i) => i.number === number) ?? fail('GraphQL: Could not resolve to an issue');
  };
  const wrote = (target) => {
    world.writes.push(`${command} ${target.number}`);
    save();
    print(`${URL}/issues/${target.number}\n`);
  };

  if (command === 'list') {
    const state = (values.state ?? 'open').toUpperCase();
    const found = world.issues
      .filter((i) => state === 'ALL' || i.state === state)
      .filter((i) => split(values.label).every((name) => i.labels.includes(name)))
      .filter((i) => !values.author || i.author === values.author)
      .filter((i) => !values.search || matches(i, values.search))
      .sort((a, b) => b.number - a.number)
      .slice(0, Number(values.limit ?? 30));
    return print(found.map((i) => pick(i, values.json)));
  }
  if (command === 'view') return print(pick(one(), values.json));
  if (command === 'create') {
    const text = body();
    if (!values.title || text === undefined) fail('must provide `--title` and `--body` when not running interactively');
    const created = {
      number: Math.max(0, ...world.issues.map((i) => i.number)) + 1,
      title: values.title,
      body: text,
      state: 'OPEN',
      labels: known(split(values.label)),
      comments: [],
      author: AUTHOR,
    };
    world.issues.push(created);
    return wrote(created);
  }
  const target = one();
  if (command === 'edit') {
    target.title = values.title ?? target.title;
    target.body = body() ?? target.body;
    target.labels.push(...known(split(values['add-label'])));
    return wrote(target);
  }
  if (command === 'comment') {
    target.comments.push(body() ?? unanswered('a comment needs --body or --body-file'));
    return wrote(target);
  }
  unanswered('unknown issue command');
}

function label(command, args) {
  const { values, positionals } = options(args, {
    color: string('c'),
    description: string('d'),
    force: { type: 'boolean', short: 'f' },
    json: string(),
    limit: string('L'),
    search: string('S'),
  });
  if (command === 'list') return print(world.labels.map((name) => ({ name })));
  if (command !== 'create') return unanswered('unknown label command');
  const [name] = positionals;
  if (!world.labels.includes(name)) world.labels.push(name);
  else if (!values.force) fail(`label with name "${name}" already exists; use \`--force\` to update its color`);
  save();
}

if (argv[0] === 'api') api(argv.slice(1));
else if (argv[0] === 'issue') issue(argv[1], argv.slice(2));
else if (argv[0] === 'label') label(argv[1], argv.slice(2));
else unanswered('unknown command');
