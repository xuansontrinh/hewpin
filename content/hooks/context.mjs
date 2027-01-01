// The starting context `hewpin.mjs context <role>` prints: what a role needs from its task, instead of the whole task file.
import {
  CODEX_REVIEW_WAIT,
  CODEX_REVIEW_WAIT_NOTE,
  FRESH_SESSION_OFFER,
  GOAL_INTAKE_WAIT,
  ICON_PREFIX,
  HEWPIN_COMMAND,
  OVERRIDE_WAIT,
  REMOTE_WAIT,
  TIDY_WAIT,
  TRIAGE_WAIT,
  openWait,
  promptFile,
  setAsideWaits,
  settingValue,
} from './lib.mjs';
import {
  FINISHED_ITEM,
  HEADING_LINES,
  ID_SECTIONS,
  LATER_PICK,
  SETTING_KEYS,
  TESTER_ITEM,
  decisionsOf,
  entriesOf,
  header,
  logScope,
  reaches,
  repeatedSections,
  replacedBy,
  replacementIn,
  roundOf,
  sectionBody,
  sectionsText,
  withoutLabel,
  withoutLockIcons,
} from './task-file.mjs';

const answeredGoBack = (target) =>
  `Continue /hewpin-review with the go-back to ${target} the user chose for an undecided finding (reopen ${target.toLowerCase()}), without a new review before it`;

/** The next steps the user chose, which run directly after `resume`. */
const CHOSEN = {
  picked:
    'Continue /hewpin-review with the picked minor findings still to be sent on, without a new review before their go-back or Build',
  goBack:
    'Continue /hewpin-review with the go-back to Plan the user chose (reopen plan), without a new review before it',
  goBackPlan: answeredGoBack('Plan'),
  goBackTest: answeredGoBack('Test'),
  doneGoBack:
    'Continue /hewpin-done with the go-back the user chose (reopen plan or test), before anything else in Done',
};

const NEXT = {
  plan: 'Continue /hewpin-plan: finish the assumption ledger and confirm the tier.',
  test: 'Continue /hewpin-test.',
  build: 'Continue /hewpin-build; locked tests must not be edited.',
  review: 'Continue /hewpin-review.',
  reviewAgain:
    'The passing verdict is stale. Take the "Fresh session offer" steps in hewpin-flow with Review as the next stage before entering /hewpin-review.',
  reviewPassed: 'Continue /hewpin-review at "After a pass" for the reopened slices, without running another review.',
  done: 'Run /hewpin-done.',
};

/** A report outlives a session that ended before the main thread dealt with it; Review has no step for these. */
const REPORT_SAVED =
  "The implementer's report is saved, but Build may not have dealt with it yet: go on at step 3 of the Build skill (root cause, deviations no recorded decision or work item settles, blocked checks), then continue /hewpin-review.";
export const PLAN_PROPOSAL_WAIT = 'the plan proposal';

/** The waits of the fix-round cap: a plain `resume` loses the answer, because a new session then goes on with Build. */
const handFix = 'the hand fix, then /hewpin-review again';
const legacyHandFix = 'the hand fix, then /loopwright-review again';
export const CAP_WAITS = ['the fix-round cap is reached', handFix, legacyHandFix];

/** Interruptions whose yes the next session still acts on, before `resume` ends them. */
const YES_GIVEN = {
  [OVERRIDE_WAIT]: `The user's yes to an override is recorded as a decision: act on it first, unless that is done, as ${promptFile('user-overrides')} says after a yes.`,
  [REMOTE_WAIT]: `The user's yes to a remote operation is saved, see "Saved answers" below: act on it first, as "A saved yes in a new session" in ${promptFile('remote-operations')} says. Its resume comes last, because it drops the yes.`,
};
const yesGiven = (wait) => wait.answered && YES_GIVEN[wait.awaitingUser];

const PI_RULES = promptFile('pi-sessions');
/** The waits of a stop that a repair outside the task ends, not an answer: a new session looks at the cause itself. */
const CAUSE_CHECKS = {
  'unprotected helpers': `A pi session stopped before a helper ran unprotected: check whether that is fixed. It is when echo "$HEWPIN_PI" prints helpers-protected, or when this is no pi session: run hewpin.mjs resume and go on. Otherwise name the cause and its fix and ask about unprotected helpers again, as ${PI_RULES} says; run resume only when the user goes on.`,
  'a helper could not start': `A helper could not start: check whether that is fixed. The session had no tool to start helpers: it is when this one has such a tool; otherwise tell the user what to install, as "Start a helper" in ${PI_RULES} says. The helper could not load its starting context: it is when hewpin.mjs context with its role prints that context here; otherwise tell the user why it fails. Fixed: run hewpin.mjs resume and start the helper; when it still cannot load its context, that is a new stop, so tell the user its reason. Not fixed: end the turn without resume.`,
};
const causeCheck = (wait) => !wait.answered && CAUSE_CHECKS[wait.awaitingUser];

const SETTING_LINE = new RegExp(`^${ICON_PREFIX}(?:${SETTING_KEYS.join('|')}):`);
/** The sub-lines of a decision that only a lookup prints. */
const DETAIL = /^ +- (?:reason|rejected):/;

export const findingsOf = (verdict) => [...verdict.blocking, ...verdict.undecided];

function keptFindings(results, keep = () => true) {
  const open = (list) => list.filter((f) => !f.dismissed);
  const shown = results.map((v) => ({ ...v, blocking: open(v.blocking), undecided: open(v.undecided).filter(keep) }));
  return JSON.stringify(shown, null, 2);
}

/** The saved review results, the dismissed findings listed apart so no one takes them up again. */
export function findingsText(results) {
  const dismissed = results
    .flatMap(findingsOf)
    .filter((f) => f.dismissed)
    .map((f) => `Dismissed by the user, do not fix or raise again: ${f.location} — ${f.expectation}`);
  return [keptFindings(results), ...new Set(dismissed)].join('\n');
}

export const answersText = ({ answers }) =>
  answers.map(({ wait, text }) => `Answer${wait ? ` to "${wait}"` : ''}:\n${text}`).join('\n\n');

export const savedTitle = (kind, { slice, round }) =>
  `Saved ${kind} (${slice ? `${slice}, ` : ''}review round ${round})`;

const unlabelled = ({ lines: [first, ...subs] }) => [withoutLabel(first), ...subs];

const part = (title, body) => (body ? [`## ${title}\n\n${body}`] : []);

/** Whether the user answered "fix" for a location in the review round that raised `findings`. */
function approvedIn(text, { slice, round }) {
  const logged = entriesOf(text, ID_SECTIONS.R, `R${round}`).find(
    (r) => roundOf(r.lines[0])?.scope === logScope(slice),
  );
  return ({ location }) => !!logged?.lines.some((l) => l.replace(/^ {2}- U\d+ /, '').startsWith(`${location}: fix`));
}

/** `shown`: the decisions that apply somewhere in `scope` (slice ids; none for the whole branch). */
function decisionsFor(text, scope) {
  const all = decisionsOf(text);
  const applies = (d) =>
    (scope ? scope.filter((s) => reaches(d, s)) : [d.slice]).some((s) => !replacementIn(all, d.id, s));
  return { all, shown: all.filter(applies) };
}

/** `await-user` would drop the question a waiting task has saved, and the stop gate already lets the turn end. */
const missingFile = (task, waiting) =>
  `Stop: the task file .hewpin/${task} is missing. Do nothing else on this task: ${waiting ? '' : 'run hewpin.mjs await-user "the missing task file" and '}ask the user to restore the file. Once it is back, run ${waiting ? '' : 'hewpin.mjs resume and '}hewpin.mjs context main again.`;

/** What the session goes on with. `waits`: the user's answer is recorded, but `resume` has not run yet. */
function nextLines(state, next, waits, answers) {
  const lines = [];
  if (CHOSEN[next])
    lines.push(
      `${CHOSEN[next]}${waits ? '. The task still waits: run hewpin.mjs resume and that command as one call.' : ' and without a second hewpin.mjs resume (it already ran after the answer).'}`,
    );
  else lines.push(state.stage === 'build' && next === 'review' ? REPORT_SAVED : (NEXT[next] ?? NEXT.plan));
  if (answers)
    lines.push(
      `The user's answer is saved, see "Saved answers" below: ${waits && !CHOSEN[next] ? 'run hewpin.mjs resume, then ' : ''}act on it as the skill's Setup says and ask only about what it leaves open.`,
    );
  return lines;
}

function opening(role, task, state, slice, next, fileGone, answers, skipOffer, offerEstimate, proposal, switchPending) {
  const lines = [
    role === 'main' ? `hewpin: active task ${task}` : `hewpin: starting context for the ${role}, task ${task}`,
    `Stage: ${state.stage}${slice ? `, scope ${slice}` : ''}`,
  ];
  if (role !== 'main') return lines;
  const open = openWait(state, skipOffer);
  const { awaitingUser: wait, question, answered, during } = open;
  const others = answers?.answers.some((a) => a.wait !== REMOTE_WAIT);
  if (fileGone) lines.push(missingFile(task, wait));
  if (wait === CODEX_REVIEW_WAIT)
    lines.push(
      `${CODEX_REVIEW_WAIT_NOTE} Then read the result from the task output; if the notice was lost, check whether the review result is in the background task output, then run hewpin.mjs resume.`,
    );
  else if (causeCheck(open)) {
    if (!fileGone) lines.push(causeCheck(open), ...nextLines(state, next, true, others));
  } else if (!fileGone && proposal && (!wait || wait === PLAN_PROPOSAL_WAIT)) {
    lines.push('Continue /hewpin-plan at Confirm with the saved answer to the proposal; do not ask again.');
  } else if (wait && !answered) {
    let then = 'run hewpin.mjs resume';
    if (wait === FRESH_SESSION_OFFER) then = 'follow "Fresh session offer" in hewpin-flow for the stage above';
    else if (wait === PLAN_PROPOSAL_WAIT) then = 'follow Proposal in hewpin-plan';
    else if (CAP_WAITS.includes(wait))
      then =
        'follow Setup of the Review skill, which says what ends this wait, and run no hewpin.mjs resume before that';
    lines.push(
      `Waiting on the user: ${wait === legacyHandFix ? handFix : wait} — do not proceed until they answer; then ${then}.`,
    );
  } else if (!fileGone && wait === FRESH_SESSION_OFFER) {
    lines.push(
      'Act on the saved answer to the fresh session offer as hewpin-flow says, before entering the stage above.',
    );
  } else if (!fileGone && !wait && switchPending) {
    lines.push('The user chose a fresh session. Follow hewpin-flow to tell them how to switch; do not ask again.');
  } else if (!fileGone) {
    if (skipOffer && state.awaitingUser === FRESH_SESSION_OFFER)
      lines.push(
        'If this handoff is still waiting, run hewpin.mjs resume before entering the stage below; no answer is needed.',
      );
    lines.push(...nextLines(state, next, !!wait && !yesGiven(open), others));
  }
  const approved = (state.lockedTests ?? []).filter((l) => l.approved).map((l) => l.path);
  if (approved.length && !fileGone)
    lines.push(
      `The user approved an edit of ${approved.join(', ')}: finish it, then lock the file again (hewpin.mjs lock <path>, or unlock <path> for a deleted test).`,
    );
  // A goal intake is never resumed: the `resume` after the answer above ends it too.
  const interruptions = (yesGiven(open) ? [open, ...during] : during).filter(
    (w) => w.awaitingUser !== GOAL_INTAKE_WAIT,
  );
  const ownLine = (w) => yesGiven(w) || causeCheck(w);
  const ownAt = interruptions.findLastIndex(ownLine);
  const unfinished = interruptions.slice(ownAt + 1).map((w) => w.awaitingUser);
  if (unfinished.length)
    lines.push(
      `Interrupted by: ${unfinished.join(', then ')}. Still doing that in this conversation? Finish it: its own hewpin.mjs resume brings back the wait before it. Otherwise first run hewpin.mjs resume ${unfinished.length === 1 ? 'once' : `${unfinished.length} times`} to end it, then go on with the ${ownAt === -1 ? 'wait above' : yesGiven(interruptions[ownAt]) ? 'yes below' : 'check below'}.`,
    );
  if (ownAt !== -1 && !fileGone) lines.push(ownLine(interruptions[ownAt]));
  // Compaction can also come in the middle of other work, which must not turn to this task.
  const waits = [...setAsideWaits(state), state].map((w) => w.awaitingUser);
  for (const work of [GOAL_INTAKE_WAIT, TIDY_WAIT, TRIAGE_WAIT].filter((w) => waits.includes(w)))
    lines.push(`Still ${work} in this conversation? Finish that and leave this task alone.`);
  if (wait === FRESH_SESSION_OFFER && !answered && offerEstimate) {
    const { currentTokensUsed, expectedTokensUsed, compactsAt, reason } = offerEstimate;
    lines.push(
      reason
        ? `Conversation size unknown: ${reason}.`
        : `Current size: ${currentTokensUsed} tokens; projected size: ${expectedTokensUsed} tokens; compacts at ${compactsAt} tokens.`,
      'Ask whether to continue here or in a fresh session.',
    );
  } else if (wait && question && !answered)
    lines.push(
      'The question asked, with its options:',
      ...question.flatMap((q) => [q.question, ...(q.options ?? []).map((o) => `- ${o.label}: ${o.description}`)]),
    );
  return lines;
}

/**
 * The starting context of `role` (`pass` for the reviewer). `slice` is the state tool's pick for the role's stage, for
 * the main thread for `next`, the stage it goes on with. `wentBack`: the task went back to Plan or Test after its last
 * review result. `point`: the `once:` label a decision gets now. `saved(kind)` reads a saved text, and `text` is the
 * task's text (`readTaskText`), empty when its file is missing.
 */
export function startingContext({
  role,
  pass,
  task,
  text,
  state,
  slice,
  next,
  wentBack,
  point,
  saved,
  skipOffer,
  offerEstimate,
  switchPending,
}) {
  const main = role === 'main';
  const seesFindings = main || role === 'implementer' || pass === 'change';
  let answers = main ? saved('answers') : undefined;
  const proposal = state.stage === 'plan' && answers?.answers.some((a) => a.wait === PLAN_PROPOSAL_WAIT);
  if (proposal) slice = undefined;
  const scope = /^S\d/.test(slice ?? '') ? slice.split(',') : null;
  const all = (letters) => entriesOf(text, ID_SECTIONS[letters], `${letters}\\d+`);

  const slices = all('S');
  const mine = scope ? slices.filter((s) => scope.includes(s.id)) : slices;
  const criteriaOf = (list) => new Set(list.flatMap((s) => s.lines[0].match(/\bAC\d+\b/g) ?? []));
  const [here, anywhere] = [criteriaOf(mine), criteriaOf(slices)];
  const isReplaced = (e) => replacedBy(e.lines[0]);
  const criteria = entriesOf(withoutLockIcons(text), ID_SECTIONS.AC, 'AC\\d+');
  const shownCriteria = criteria.filter((c) => !isReplaced(c) && (here.has(c.id) || !anywhere.has(c.id)));
  const items = all('W');
  const inScope = scope ? mine.flatMap((s) => s.lines) : sectionsText(text, ID_SECTIONS.W).split('\n');
  // The work items for picked findings inside locked tests are the tester's: it gets the open ones of every slice, the
  // implementer gets none.
  const testers = items.map((w) => w.lines[0]).filter((l) => TESTER_ITEM.test(l) && !FINISHED_ITEM.test(l));
  const testerOnly = (l) => role === 'implementer' && testers.includes(l);
  const added = role === 'tester' ? testers.filter((l) => !inScope.includes(l)) : [];
  const work = [...inScope, ...added].filter(
    (l) => l.trim() && l !== LATER_PICK && !FINISHED_ITEM.test(l) && !replacedBy(l) && !testerOnly(l),
  );
  const decisions = decisionsFor(text, scope);
  // A one-time step is over once the next stage or review round has begun; before that only the main thread can take it.
  const isPast = (d) => d.once && !(main && d.once === point);
  const [oneTime, shown] = [decisions.shown.filter(isPast), decisions.shown.filter((d) => !isPast(d))];

  if (skipOffer && answers) {
    const kept = answers.answers.filter((a) => a.wait !== FRESH_SESSION_OFFER);
    answers = kept.length ? { ...answers, answers: kept } : undefined;
  }
  const texts = [];
  const note = (main || role === 'implementer') && saved('note');
  if (note) texts.push(...part(savedTitle('note', note), note.text));
  // Findings from before a go-back are about a plan or tests that have changed since, so they are not work to do.
  const findings = seesFindings && !(role === 'implementer' && wentBack) && saved('findings');
  // A helper would take another slice's findings for its own work; the main thread only relays them.
  if (findings && (main || findings.slice === slice)) {
    const body = main
      ? findingsText(findings.results)
      : keptFindings(
          // A minor finding is work only once the user picked it, and then it is a work item.
          findings.results.map(({ minor: _, ...v }) => v),
          // The implementer fixes an undecided finding only once the user said so.
          role === 'implementer' ? approvedIn(text, findings) : undefined,
        );
    texts.push(...part(savedTitle('findings', findings), body));
  }
  if (pass) texts.push('The implementer report is withheld from this pass: do not read it or ask for it.');

  const left = [
    ['decisions replaced or for other slices', decisions.all.filter((d) => !decisions.shown.includes(d))],
    ['decisions that were one-time steps', oneTime],
    ['reasons and rejected options of', shown.filter((d) => d.lines.some((l) => DETAIL.test(l)))],
    ['criteria of other slices', criteria.filter((c) => !isReplaced(c) && !shownCriteria.includes(c))],
    ['replaced criteria and work items', [...criteria, ...items].filter(isReplaced)],
    ['finished work items', items.filter((w) => FINISHED_ITEM.test(w.lines[0]))],
    ['open work items of the tester', items.filter((w) => testerOnly(w.lines[0]))],
    [
      'open work items of other slices',
      items.filter(({ lines: [l] }) => !FINISHED_ITEM.test(l) && !replacedBy(l) && !work.includes(l) && !testerOnly(l)),
    ],
    ['other slices', slices.filter((s) => !mine.includes(s))],
    ['assumptions', all('A')],
    ['review rounds', seesFindings ? all('R') : []],
  ]
    .filter(([, list]) => list.length)
    .map(([name, list]) => `- ${name}: ${[...new Set(list.map((e) => e.id))].join(', ')}`);
  if (main && saved('report')) left.push(`- the implementer report: ${HEWPIN_COMMAND} saved report`);

  let writtenSlices;
  let openWork = work;
  if (proposal) {
    const itemLines = new Set(items.flatMap((w) => w.lines));
    const sliceIds = new Map(slices.map(({ id, lines: [line] }) => [line, id]));
    writtenSlices = slices
      .flatMap(unlabelled)
      .filter((l) => !itemLines.has(l))
      .join('\n');
    openWork = work.flatMap((l) => {
      const id = sliceIds.get(l);
      if (id) return [`${id}:`];
      return itemLines.has(l) || HEADING_LINES.includes(l) ? [l] : [];
    });
  }
  const fix = settingValue(header(text), 'kind') === 'fix';
  return [
    opening(role, task, state, slice, next, !text, answers, skipOffer, offerEstimate, proposal, switchPending).join(
      '\n',
    ),
    ...(text || main ? [] : ['The task file is missing.']),
    ...repeatedSections(text).map(
      (name) =>
        `Warning: the task file holds the "## ${name}" section more than once; only the first one is read, so move what the others hold into it.`,
    ),
    ...(answers ? part('Saved answers', answersText(answers)) : []),
    ...(main ? part('Open questions', sectionBody(text, 'Open questions')) : []),
    ...part(
      'Settings',
      header(text)
        .split('\n')
        .filter((l) => SETTING_LINE.test(l))
        .join('\n'),
    ),
    ...part('Goal', sectionBody(text, 'Goal')),
    ...(fix
      ? [...part('Bug report', sectionBody(text, 'Bug report')), ...part('Root cause', sectionBody(text, 'Root cause'))]
      : []),
    ...part('Acceptance criteria', shownCriteria.flatMap(unlabelled).join('\n')),
    ...part('Slices', writtenSlices),
    ...part('Open work items', openWork.join('\n')),
    ...part('Decisions', shown.flatMap((d) => unlabelled(d).filter((l) => !DETAIL.test(l))).join('\n')),
    ...texts,
    ...part(
      'Left out',
      left.length ? [`Print any of these ids in full with ${HEWPIN_COMMAND} show <id>…`, ...left].join('\n') : '',
    ),
  ].join('\n\n');
}

// Every tool has to show a part whole: characters, bytes and lines, each to stay under.
// https://code.claude.com/docs/en/tools-reference.md (Output limits: about 30,000 characters)
// https://github.com/earendil-works/pi/blob/main/packages/coding-agent/src/core/tools/truncate.ts (50 KB and 2,000 lines)
const PART_LIMITS = [30_000, 50 * 1024, 2_000];
const sizeOf = (text) => [text.length, Buffer.byteLength(text), text.split('\n').length - 1];
const isUnder = (size, limits) => size.every((n, i) => n < limits[i]);

/** Before each entry: a line that is not indented, or a finding in the JSON of a review; a heading stays with its first one. */
const ENTRY_BREAK = /(?<=\n)(?<!^## [^\n]*\n\n)(?=\S| *\{\n)/m;

/** `text`, a starting context, in the parts one tool output each can show; `command` prints it. */
export function contextParts(text, command) {
  if (isUnder(sizeOf(text), PART_LIMITS)) return [text];
  const [title] = text.split('\n', 1);
  const framed = (body, n, total) =>
    [
      n > 1 ? `${title}, part ${n} of ${total}\n\n` : '',
      body,
      body.endsWith('\n') ? '\n' : '\n\n',
      n < total
        ? `This is part ${n} of ${total} of the starting context. Read the next one before you go on: ${command} --part ${n + 1}\n`
        : `This is the last of ${total} parts of the starting context.\n`,
    ].join('');
  const frame = sizeOf(framed('', 998, 999));
  const room = PART_LIMITS.map((limit, i) => limit - frame[i]);
  const isWhole = (piece) => isUnder(sizeOf(piece), room);
  const pieces = text
    .split(ENTRY_BREAK)
    .flatMap((entry) => (isWhole(entry) ? [entry] : entry.split(/(?<=\n)/)))
    .flatMap((line) => (isWhole(line) ? [line] : line.match(/.{1,10000}/gsu)));

  const bodies = [];
  let size = room;
  for (const piece of pieces) {
    const added = sizeOf(piece);
    const grown = size.map((n, i) => n + added[i]);
    if (isUnder(grown, room)) {
      bodies[bodies.length - 1] += piece;
      size = grown;
    } else {
      bodies.push(piece);
      size = added;
    }
  }
  return bodies.map((body, i) => framed(body, i + 1, bodies.length));
}
