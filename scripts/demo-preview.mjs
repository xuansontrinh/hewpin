import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { frameAt, loadTimeline } from './demo/timeline.mjs';
import { createRenderer } from './demo/render.mjs';
import { player } from './demo/player.mjs';
import { transcript } from './demo/transcript.mjs';

const asset = (name, encoding = 'utf8') => readFileSync(new URL(`demo/${name}`, import.meta.url), encoding);
const icon = (id, cls = '') => `<svg aria-hidden="true" class="${cls}"><use href="#${id}"/></svg>`;
const text = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

function film({ scenes, command }, brand) {
  const { misfire, reminders, plan, locked, fresh, payoff } = scenes;
  const decision = plan.decision.map((line) => `<span>${text(line)}</span>`).join('');
  const manager = icon('cat', 'face manager');
  const you = icon('face', 'face you');
  return `<div id="film" aria-hidden="true">
    <div class="stamp">${brand}</div><div class="eyebrow" id="sceneLabel"></div>
    <section id="team">
      <div class="chat center surface">
        <div class="row channel">${icon('hash')}${text(misfire.channel)}
          <div class="faces">${manager}${you}${icon('bot', 'face bot')}</div>
        </div>
        <div class="row feed" id="greeting">${manager}<div><b>${text(misfire.manager)}</b><time>9:00 AM</time>
          <div class="post">${text(misfire.greeting)}</div></div>
        </div>
        <div class="row feed" id="post">${you}<div><b>You</b><time>just now</time>
          <div class="post">${text(misfire.message)}<small id="second">${text(payoff.secondLine)}</small></div>
          <div class="eyes" id="eyes">${icon('eyesIcon')}1</div></div>
        </div>
        <div class="row typing" id="typing"><div class="dots"><i></i><i></i><i></i></div>
          <span><b>${text(misfire.manager)}</b> is typing…</span>
        </div>
        <div class="row composer" id="composer">
          <div class="add"><svg viewBox="0 0 24 24"><path d="M4 12h16M12 4v16"/></svg></div>
          <div class="input" id="draft"><span id="firstLine"></span><i class="caret"></i><span id="more"><span id="punchline"></span><i class="caret"></i></span></div>
          <div class="placeholder" id="empty">Message #${text(misfire.channel)}</div>
          <div class="send">${icon('send')}</div>
        </div>
      </div>
      <div id="key" class="bottom"><kbd id="ctrl">Ctrl</kbd><kbd id="enter">Enter ${icon('return')}</kbd></div>
      <div class="bottom" id="oops">${text(misfire.caption)}</div>
    </section>
    <section id="stack" hidden>
      <p>${text(reminders.caption)}</p>
      ${reminders.messages.map(({ text: message }) => `<div class="row">${you}<span>${text(message)}</span></div>`).join('\n      ')}
      <h1 id="enough"><span>${text(reminders.question)} <em>${text(reminders.emphasis)}</em></span></h1>
    </section>
    <section id="work" hidden>
      <div class="center surface terminal">
        <div class="row topline">${brand}<span id="stage"></span></div>
        <div id="cursor"><svg viewBox="0 0 24 24"><path d="M3 2 21 14h-8l-4 7z" fill="currentColor" stroke="#1d1c1a"/></svg></div>
        <div class="content">
          <div id="goal" class="prompt"><b>${text(command)}</b> <span id="taskName"></span></div>
          <div id="plan"><h2 id="question">${text(plan.question)}</h2>
            <div class="choices"><div class="row"><i></i>${text(plan.options[0])}</div>
              <div id="choice" class="row"><i></i>${text(plan.options[1])}</div></div>
          </div>
          <div id="decision" class="decision row">${decision}</div>
          <div id="fail"><h2 class="bad">${text(locked.failure)}</h2>
            <div id="diff">Expected: <span id="expected">${text(locked.expected)}</span><del id="wrong">${text(locked.expected)}</del> <span class="bad" id="replacement">${text(locked.actual)}</span>
              <div id="actual">Received: ${text(locked.actual)}</div>
            </div>
            <div id="blocked" class="row">${icon('lock')}${text(locked.blocked)}</div>
          </div>
          <div id="pass"><h2 class="good">${text(locked.success)}</h2><div class="row">${text(locked.result)}</div></div>
          <div class="prompt" id="remember"><span id="recap"></span><i class="caret"></i></div>
          <div class="prompt" id="resume"><b>${text(command)}</b></div>
          <div id="summary"><h2>${text(fresh.title)}</h2><div class="decision row">${decision}</div>
            <div class="row">${icon('check')}${text(fresh.progress)}</div><div class="next">${text(fresh.next)}</div>
          </div>
        </div>
      </div>
      <div class="bottom" id="caption"></div>
    </section>
    <section id="end" hidden>
      <div class="brand">${brand}</div>
      <h1>${text(payoff.caption)}<br><span>${text(payoff.accent)}</span></h1>
      <img class="biscuit" src="data:image/png;base64,${asset('biscuit.png', 'base64')}" alt="Biscuit, the Hewpin beaver">
    </section>
  </div>`;
}

export function buildPreview(timeline = loadTimeline(), links) {
  const logo = `data:image/svg+xml;base64,${asset('hitch.svg', 'base64')}`;
  const brand = `<img class="mark" alt="" src="${logo}">hewpin`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Hewpin — ${links ? 'Interactive demo' : 'Story preview'}</title>
  <link rel="icon" type="image/svg+xml" href="${logo}">
  <style>${asset('player.css')}${asset('film.css')}</style>
</head>
<body>
  ${asset('icons.svg')}
  <main>
    <header>
      <div class="brand">${brand}</div>
      ${
        links
          ? `<nav aria-label="Hewpin">
        <a href="${links.repo}">GitHub</a>
        <a class="install" href="${links.install}">${links.label}</a>
      </nav>`
          : `<nav aria-label="Preview size">
        <button aria-pressed="true">${icon('pc')}Desktop</button>
        <button aria-pressed="false">${icon('phone')}Mobile</button>
      </nav>`
      }
    </header>
    ${film(timeline, brand)}
    <div class="transport">
      <button id="play" aria-label="Play">${icon('playIcon')}</button>
      <button id="replay" aria-label="Replay">${icon('replayIcon')}</button>
      <input id="seek" type="range" min="0" value="0" aria-label="Playback position">
      <span class="time"><output id="time" aria-live="off"></output> / <span id="duration"></span></span>
    </div>
    <nav id="chapters" aria-label="Play from a scene"></nav>
    <footer><b>“${text(timeline.scenes.misfire.message)}” · A fictional illustration, not a recording.</b>
      <span>Click a scene to play it. Drag the timeline to pause.</span>
      <button id="motion" aria-label="Reduce motion"></button>
    </footer>
    <details>
      <summary>Read the demo as text</summary>
      <pre>${text(transcript(timeline))}</pre>
    </details>
  </main>
  <script>
    ${frameAt.toString()}
    ${createRenderer.toString()}
    (${player.toString()})(${JSON.stringify(timeline).replaceAll('<', '\\u003c')}, frameAt, createRenderer);
  </script>
</body>
</html>
`;
}

const entry = process.argv[1];
if (entry && entry !== '-' && import.meta.url === pathToFileURL(realpathSync(entry)).href) {
  const folder = new URL('../research/', import.meta.url);
  mkdirSync(folder, { recursive: true });
  writeFileSync(new URL('hewpin-demo.html', folder), buildPreview());
  console.log('Wrote research/hewpin-demo.html');
}
