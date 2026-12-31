// Motion follows the playhead rather than timers so a seek also restores in-flight transitions.
export function createRenderer({ misfire, reminders, plan, locked, fresh, payoff }) {
  const $ = (id) => document.getElementById(id);
  const rows = [...document.querySelectorAll('#stack .row')];
  const dots = [...document.querySelectorAll('.dots i')];
  const message = document.querySelector('#post .post');
  const chatWindow = document.querySelector('.chat');
  const terminal = document.querySelector('.terminal');
  let reduced;

  const clamp = (n) => Math.min(1, Math.max(0, n));
  const ease = (n) => (reduced ? Number(n >= 0) : 1 - (1 - clamp(n)) ** 3);
  function smooth(n) {
    const t = clamp(n);
    return reduced ? Number(t >= 0.5) : t * t * (3 - 2 * t);
  }
  function layer(id, alpha, shift = 0, scale = 1) {
    const node = $(id);
    node.hidden = alpha <= 0;
    if (node.hidden) return;
    node.style.opacity = alpha;
    node.style.transform = reduced ? '' : `translateY(${shift}em) scale(${scale})`;
  }
  function reveal(node, age, distance = 0.5) {
    const p = ease(age / 270);
    node.style.opacity = p;
    node.style.transform = reduced ? '' : `translateY(${distance * (1 - p)}em)`;
  }
  function typed(value, beats, t) {
    if (reduced) return value;
    let length = 0;
    // The last beat takes the rest of the line, even after a copy edit.
    for (const { atMs, durationMs, characters = value.length - length } of beats) {
      length += Math.floor(characters * clamp((t - atMs) / durationMs));
    }
    return value.slice(0, length);
  }
  function text(id, value) {
    if ($(id).textContent !== value) $(id).textContent = value;
  }

  function chat(t, after) {
    const press = misfire.enterMs;
    const send = after ? payoff.sendMs : press;
    const posted = t >= send;
    text('firstLine', typed(misfire.message, misfire.beats, t));
    const push = ease((t - send) / 545);
    const emphasis = after ? 0 : smooth((t - press - 380) / 1060);
    chatWindow.style.transform = reduced ? '' : `scale(${1 + 0.046 * emphasis})`;
    // The two rows share one scroll offset so they never pass through one another.
    layer('greeting', 1 - push, -5.25 * push);
    layer('post', ease((t - send) / 185), (1 - push) * 5.25);
    message.style.setProperty(
      '--highlight',
      reduced || after ? 0 : 0.95 * smooth((t - press - 460) / 300) * (1 - smooth((t - misfire.typingMs - 910) / 470)),
    );
    $('second').hidden = !after;
    $('composer').style.transform = reduced
      ? ''
      : `translateY(${0.09 * Math.sin(Math.PI * smooth((t - press + 75) / 180))}em)`;
    const line = after ? ease((t - press) / 235) * (1 - ease((t - send) / 225)) : 0;
    $('composer').style.setProperty('--line', line);
    $('composer').classList.toggle('empty', posted);
    $('draft').hidden = posted;
    $('more').hidden = line <= 0;
    layer('empty', ease((t - send - 90) / 310));
    if (after) text('punchline', typed(payoff.secondLine, payoff.beats, t));
    const reaction = ease((t - payoff.reactionMs) / 360);
    const pop = reduced ? 0 : Math.sin(smooth((t - payoff.reactionMs) / 330) * Math.PI);
    layer('eyes', after ? reaction : 0, 0.65 * (1 - reaction), 0.38 + 0.62 * reaction + 0.2 * pop);
    const typing = ease((t - misfire.typingMs) / 360);
    layer('typing', after ? 0 : typing, 0.65 * (1 - typing));
    if (!after && typing) {
      for (const [i, dot] of dots.entries()) {
        const beat = reduced ? 0 : Math.max(0, Math.sin(((t - misfire.typingMs + 140 - 115 * i) * Math.PI) / 435));
        dot.style.transform = `translateY(${-beat * 0.24}em)`;
        dot.style.opacity = 0.62 + 0.38 * beat;
      }
    }
    const ctrl = after && t >= payoff.ctrlMs;
    const keyAge = t - (ctrl ? send : press);
    const keyIn = ctrl ? ease((t - payoff.ctrlMs) / 270) : ease((t - misfire.keyMs) / 250);
    const opacity = keyIn * (1 - smooth((keyAge - 140) / 190));
    layer('key', opacity, (1 - opacity) * 0.7, 0.82 + 0.18 * opacity);
    $('ctrl').hidden = !ctrl;
    for (const id of ['ctrl', 'enter']) {
      const age = keyAge + (id === 'ctrl' ? 100 : 0);
      $(id).style.setProperty('--press', smooth((age + 125) / 105) * (1 - smooth((age - 30) / 150)));
    }
    const oops = ease((t - misfire.captionMs) / 330);
    layer('oops', after ? 0 : oops, (1 - oops) * 0.35);
  }

  function stack(t) {
    const arrivals = reminders.messages.map(({ atMs }) => ease((t - atMs) / 415));
    const collapse = smooth((t - reminders.collapseMs) / 610);
    for (const [i, row] of rows.entries()) {
      const { atMs, typeMs } = reminders.messages[i];
      const age = t - atMs;
      const p = arrivals[i];
      row.hidden = age < 0;
      const above = arrivals.slice(i + 1).reduce((sum, n) => sum + n, 0);
      const top = 52 + i * 10 - 9 * above;
      const axis = i % 2 ? 1 : -1;
      const fraction = reduced ? 0 : 1 - clamp((age - 30) / typeMs);
      row.style.top = `${top + (50 - top) * collapse}%`;
      row.style.opacity = p * (1 - collapse);
      row.style.setProperty('--fraction', fraction);
      row.style.setProperty('--typing', Number(fraction > 0));
      row.style.transform = reduced
        ? ''
        : `translate(${axis * (4 + 16 * (1 - p))}%, ${1.6 * (1 - p)}em)
        rotate(${axis * (1 + above * 0.65) * (1 - collapse)}deg)
        scale(${(0.88 + 0.12 * p) * (1 - 0.035 * above) * (1 - 0.6 * collapse)})`;
    }
    const question = t - reminders.questionMs;
    layer('enough', smooth(question / 400));
    reveal($('enough').firstElementChild, question, 0.7);
    reveal($('enough').querySelector('em'), question - 260, 0.3);
  }

  function planning(t) {
    const lift = smooth((t - plan.saveMs + 230) / 230);
    text('taskName', typed(plan.task, plan.beats, t));
    layer('goal', 1 - lift, -0.45 * lift);
    const choiceIn = ease((t - plan.questionMs) / 330);
    layer('plan', choiceIn * (1 - lift), 0.45 * (1 - choiceIn));
    const point = smooth((t - plan.pointMs) / (plan.selectMs - plan.pointMs));
    const click = Math.sin(Math.PI * smooth((t - plan.selectMs + 110) / 230));
    $('cursor').style.setProperty('--x', `${73 - point * 60}%`);
    $('cursor').style.setProperty('--y', `${43 + point * 35}%`);
    layer(
      'cursor',
      reduced ? 0 : smooth((t - plan.pointMs + 200) / 250) * (1 - smooth((t - plan.selectMs - 200) / 320)),
      0,
      1 - 0.2 * click,
    );
    $('choice').classList.toggle('selected', t >= plan.selectMs);
    $('choice').style.setProperty('--chosen', smooth((t - plan.selectMs) / 175));
  }

  function building(t, clear) {
    const failureIn = ease(t / 320);
    const failureOut = smooth((t - locked.passMs + 210) / 210);
    layer('fail', failureIn * (1 - failureOut), 0.45 * (1 - failureIn - failureOut));
    const editing = t >= locked.editMs && t < locked.restoreMs;
    $('expected').hidden = editing;
    $('wrong').hidden = $('replacement').hidden = !editing;
    $('wrong').style.setProperty('--strike', `${100 * smooth((t - locked.editMs) / 170)}%`);
    $('replacement').style.opacity =
      ease((t - locked.editMs - 100) / 170) * (1 - smooth((t - locked.restoreMs + 160) / 160));
    $('actual').hidden = t >= locked.editMs;
    $('blocked').hidden = t < locked.blockMs;
    reveal($('blocked'), t - locked.blockMs, 0.75);
    const reject = clamp((t - locked.blockMs + 40) / 480);
    $('diff').style.transform = reduced ? '' : `translateX(${Math.sin(reject * Math.PI * 4) * 0.36 * (1 - reject)}em)`;
    const passIn = ease((t - locked.passMs) / 280);
    layer('pass', passIn * (1 - clear), 0.45 * (1 - passIn) - 0.8 * clear);
  }

  function newChat(t) {
    $('remember').hidden = t < 0 || t >= fresh.resumeMs;
    const recap = typed(fresh.recap, fresh.beats, t);
    const erased = smooth((t - fresh.eraseMs) / 490);
    text('recap', recap.slice(0, Math.ceil(recap.length * (1 - erased))));
    layer('resume', ease((t - fresh.resumeMs) / 170));
    $('summary').hidden = t < fresh.summaryMs;
    for (const [i, child] of [...$('summary').children].entries()) reveal(child, t - fresh.summaryMs - 110 * i);
  }

  const captions = [
    [plan.startMs + plan.questionMs, plan.caption],
    [plan.startMs + plan.saveMs, plan.saved],
    [locked.startMs, locked.problem],
    [locked.startMs + locked.editMs, locked.caption],
    [locked.startMs + locked.restoreMs, locked.instruction],
    [locked.startMs + locked.passMs, locked.fixed],
    [fresh.startMs, fresh.again],
    [fresh.startMs + fresh.resumeMs, ''],
    [fresh.startMs + fresh.summaryMs, fresh.caption],
  ];
  function work(position) {
    const planningAge = position - plan.startMs;
    const freshAge = position - fresh.startMs;
    const clear = smooth((freshAge + 350) / 350);
    terminal.style.transform = reduced ? '' : `scale(${1 - 0.04 * Math.sin(Math.PI * smooth((freshAge + 410) / 810))})`;
    planning(planningAge);
    const save = planningAge - plan.saveMs;
    layer('decision', ease(save / 110) * (1 - clear), 7.7 * (1 - smooth(save / 560)) - 0.8 * clear);
    building(position - locked.startMs, clear);
    newChat(freshAge);
    text('caption', captions.findLast(([at]) => at <= position)?.[1] ?? '');
    const distance = Math.min(...captions.map(([at]) => Math.abs(at - position)));
    $('caption').style.opacity = reduced ? 1 : smooth(distance / 110);
  }

  return function render(position, reduceMotion) {
    reduced = reduceMotion;
    // Overlap adjacent shots, including the opening frame beneath the closing title.
    const pile = smooth((position - reminders.startMs + 220) / 400);
    const focus = smooth((position - plan.startMs + 250) / 480);
    const finalAge = position - payoff.startMs;
    const returnToChat = smooth((finalAge + 240) / 480);
    const end = smooth((finalAge - payoff.outroMs) / 400);
    const repeat = smooth((finalAge - payoff.durationMs + 400) / 400);
    const teamOpacity = 1 - pile + returnToChat - end + repeat;
    const workOpacity = focus - returnToChat;
    layer('team', teamOpacity, 0.7 * (1 - teamOpacity), 0.965 + 0.035 * teamOpacity);
    layer('stack', pile - focus);
    layer('work', workOpacity, (1 - focus - returnToChat) * 0.7, 0.97 + 0.03 * workOpacity);
    layer('end', end - repeat);
    if (teamOpacity) {
      const after = returnToChat > 0 && !repeat;
      chat(after ? Math.max(0, finalAge) : repeat ? 0 : position, after);
      text('sceneLabel', after ? payoff.label : misfire.label);
      $('sceneLabel').style.opacity = after ? smooth(finalAge / 215) * teamOpacity : teamOpacity;
    }
    if (pile > focus) stack(Math.max(0, position - reminders.startMs));
    if (workOpacity) {
      work(Math.max(plan.startMs, position));
      const scene = position < locked.startMs ? plan : position < fresh.startMs ? locked : fresh;
      const distance = Math.min(Math.abs(position - locked.startMs), Math.abs(position - fresh.startMs));
      const opacity = reduced ? 1 : smooth(distance / 155) * smooth(-finalAge / 215);
      text('stage', scene.stage);
      $('stage').style.opacity = opacity;
      if (finalAge < 0) {
        text('sceneLabel', scene.label);
        $('sceneLabel').style.opacity = opacity;
      }
    }
    if (end > repeat) reveal($('end').querySelector('h1'), finalAge - payoff.outroMs - 100);
  };
}
