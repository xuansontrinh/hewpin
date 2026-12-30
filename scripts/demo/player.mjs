export function player(timeline, frameAt, createRenderer) {
  const $ = (id) => document.getElementById(id);
  const main = document.querySelector('main');
  const play = $('play');
  const seek = $('seek');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const render = createRenderer(timeline.scenes);
  const { durationMs } = timeline;
  let reduced;
  let position = 0;
  let start;
  let request = null;
  let active;

  function clock(ms) {
    return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
  }
  seek.max = durationMs - 1;
  $('duration').textContent = clock(durationMs);
  const chapters = new Map();
  Object.values(timeline.scenes).forEach((scene, index) => {
    const { name, startMs } = scene;
    const button = document.createElement('button');
    const number = document.createElement('span');
    number.textContent = String(index + 1).padStart(2, '0');
    button.append(number, name);
    button.title = `Play from ${name}`;
    button.onclick = () => playFrom(startMs);
    $('chapters').append(button);
    chapters.set(scene, button);
  });

  function draw(ms) {
    const frame = frameAt(ms, timeline);
    position = frame.position;
    if (active !== chapters.get(frame.scene)) {
      active = chapters.get(frame.scene);
      for (const button of chapters.values()) button.setAttribute('aria-pressed', String(button === active));
    }
    active.style.setProperty('--played', `${(100 * frame.offset) / frame.scene.durationMs}%`);
    render(position, reduced);
    seek.value = Math.floor(position);
    seek.style.setProperty('--progress', `${(100 * position) / durationMs}%`);
    const time = clock(position);
    if ($('time').value !== time) {
      $('time').value = time;
      seek.setAttribute('aria-valuetext', time);
    }
  }
  function tick(now) {
    draw(Math.max(0, now - start));
    request = requestAnimationFrame(tick);
  }
  function playing(on) {
    cancelAnimationFrame(request);
    start = performance.now() - position;
    request = on ? requestAnimationFrame(tick) : null;
    play.setAttribute('aria-label', on ? 'Pause' : 'Play');
    play.querySelector('use').setAttribute('href', on ? '#pauseIcon' : '#playIcon');
  }
  function playFrom(at) {
    draw(at);
    playing(true);
  }
  play.onclick = () => playing(request === null);
  $('replay').onclick = () => playFrom(0);
  seek.oninput = () => {
    playing(false);
    draw(seek.valueAsNumber);
  };
  document.addEventListener('keydown', (event) => {
    if (event.code === 'Space' && !event.repeat && !event.target.closest('button, summary, a')) {
      event.preventDefault();
      play.click();
    }
  });
  const sizes = [...document.querySelectorAll('header button')];
  sizes.forEach((button, index) => {
    button.onclick = () => {
      main.classList.toggle('small', index === 1);
      sizes.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
    };
  });
  function setMotion(value) {
    reduced = value;
    main.classList.toggle('reduced', reduced);
    $('motion').setAttribute('aria-pressed', String(reduced));
    $('motion').textContent = reduced ? 'Motion: reduced' : 'Motion: full';
    if (reduced) playing(false);
    draw(position);
  }
  motion.onchange = (event) => setMotion(event.matches);
  $('motion').onclick = () => setMotion(!reduced);
  setMotion(motion.matches);
  if (!reduced) playing(true);
}
