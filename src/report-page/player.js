// Plays the night back on the page. Everything it shows is read from the page itself.
(() => {
  const PLAY_MS = 26000;
  const DARK_MS = 2600;
  const tv = document.querySelector('.tv');
  const slider = tv?.querySelector('input');
  if (!slider) return;
  const button = tv.querySelector('.play');
  const screen = tv.querySelector('.screen');
  const part = (name) => tv.querySelector(`.${name}`);
  const tapes = [...document.querySelectorAll('.shelf .tape')].map((el) => ({
    el,
    start: Number(el.dataset.start),
    end: Number(el.dataset.end),
    passed: !el.classList.contains('thrown-away'),
  }));
  const kills = [...tv.querySelectorAll('[data-killed]')].map((el) => ({
    at: Number(el.dataset.killed),
    text: el.textContent,
  }));
  const first = Number(slider.min);
  const last = Number(slider.max);
  let time = last;
  let playing = false;
  let darkUntil = 0;
  let previous = 0;

  const hhmm = (ms) => new Date(ms).toISOString().slice(11, 16);

  function describe(running, done) {
    const kill = kills.findLast((item) => time >= item.at && time < item.at + 240000);
    if (kill) return kill.text;
    if (running) return `Working on ${running.el.title}`;
    if (time >= last) return 'Shift over. The report is below.';
    return done.length > 0 ? 'Picking the next bug.' : 'Reading the open bug reports.';
  }

  function draw() {
    const done = tapes.filter((tape) => tape.end <= time);
    const running = tapes.find((tape) => tape.start <= time && tape.end > time);
    for (const tape of tapes) {
      tape.el.classList.toggle('later', tape.end > time && tape !== running);
      tape.el.classList.toggle('current', tape === running);
    }
    const passed = done.filter((tape) => tape.passed).length;
    const dark = darkUntil > 0;
    screen.classList.toggle('off', dark);
    part('clock').textContent = hhmm(time);
    part('now').textContent = dark ? 'The plug was pulled. Replay is dead.' : describe(running, done);
    part('passed-count').textContent = `Passed ${passed}`;
    part('thrown-count').textContent = `Thrown away ${done.length - passed}`;
    part('mode').textContent = playing ? 'PLAY ▶' : 'STOP ■';
    button.textContent = playing ? 'Pause' : 'Play';
    slider.value = String(time);
    slider.setAttribute('aria-valuetext', hhmm(time));
  }

  function step(now) {
    if (!playing) return;
    const delta = Math.min(now - previous, 500);
    previous = now;
    if (darkUntil > 0) {
      if (now >= darkUntil) darkUntil = 0;
    } else {
      const next = Math.min(last, time + (delta * (last - first)) / PLAY_MS);
      const kill = kills.find((item) => item.at > time && item.at <= next);
      time = kill ? kill.at : next;
      if (kill) darkUntil = now + DARK_MS;
      if (time >= last) playing = false;
    }
    draw();
    if (playing) requestAnimationFrame(step);
  }

  function play() {
    if (time >= last) time = first;
    playing = true;
    previous = performance.now();
    requestAnimationFrame(step);
  }

  button.addEventListener('click', () => {
    if (playing) {
      playing = false;
      darkUntil = 0;
      draw();
    } else {
      play();
    }
  });
  slider.addEventListener('input', () => {
    playing = false;
    darkUntil = 0;
    const picked = Number(slider.value);
    time = last - picked < Number(slider.step) ? last : picked;
    draw();
  });

  part('controls').hidden = false;
  draw();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) play();
})();
