// Raven on the ScreenBuddy AI landing page: a silent preview of the same face the app uses.
// Expression photos set the mood, real mouth frames from video are blended over the mouth for lip sync,
// and a real closed-eye frame is blended over the eyes for blinks. No audio is played here.

const DIR = 'img/raven/';
const MOOD_FRAME = {
  neutral: 'neutral', happy: 'greeting', curious: 'puzzled', thinking: 'thinking',
  surprised: 'surprised', concerned: 'empathetic', skeptical: 'skeptical', determined: 'determined',
};
const canvas = document.getElementById('rv');
const bubble = document.getElementById('rv-say');
const talkBtn = document.getElementById('rv-talk');
const chips = [...document.querySelectorAll('.rv-chips button')];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const img = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

async function start() {
  const kit = await (await fetch(DIR + 'face.json')).json();
  const names = [...new Set(Object.values(MOOD_FRAME))];
  const [frames, mouths, blink] = await Promise.all([
    Promise.all(names.map(n => img(DIR + n + '.webp'))).then(a => Object.fromEntries(names.map((n, i) => [n, a[i]]))),
    Promise.all(kit.mouth.frames.map(f => img(DIR + f.file))),
    img(DIR + kit.eyes.frames[0]),
  ]);
  const opens = kit.mouth.frames.map(f => f.O);
  const ctx = canvas.getContext('2d');
  const tmp = document.createElement('canvas'); const tctx = tmp.getContext('2d');

  let mood = 'neutral', prev = 'neutral', fade = 1, talking = false, auto = !reduced;
  let mA = -1, mB = -1, mFade = 1, nextPick = 0, speak = 0, level = 0, blinkT = -1, nextBlink = 1.6;

  function setMood(m) {
    if (m === mood) return;
    prev = mood; mood = m; fade = 0;
    chips.forEach(c => c.setAttribute('aria-pressed', String(c.dataset.mood === m)));
  }
  function say(text) { bubble.textContent = text || ''; bubble.classList.toggle('on', !!text); }
  function setTalk(on) { talking = on; talkBtn.setAttribute('aria-pressed', String(on)); talkBtn.textContent = on ? 'Stop talking' : 'Make her talk'; if (!on) say(''); }

  // a soft oval patch (mouth / eyes) over the face
  function patch(im, r, alpha) {
    if (alpha <= 0.01) return;
    tmp.width = r.w; tmp.height = r.h;
    tctx.globalCompositeOperation = 'source-over'; tctx.clearRect(0, 0, r.w, r.h);
    tctx.drawImage(im, 0, 0, r.w, r.h);
    tctx.globalCompositeOperation = 'destination-in';
    tctx.save(); tctx.translate(r.w / 2, r.h / 2); tctx.scale(1, r.h / r.w);
    const g = tctx.createRadialGradient(0, 0, 0, 0, 0, r.w / 2);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(.55, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    tctx.fillStyle = g; tctx.fillRect(-r.w, -r.w, r.w * 2, r.w * 2); tctx.restore();
    ctx.globalAlpha = alpha; ctx.drawImage(tmp, r.x, r.y); ctx.globalAlpha = 1;
  }

  // a short scripted conversation for the auto preview
  const script = [
    ['happy', 'Hey, I\u2019m Raven.', 2.6], ['neutral', '', 1.6], ['curious', 'What are you looking at?', 2.4], ['neutral', '', 1.4],
    ['thinking', '', 2.2], ['determined', 'Okay. Here\u2019s what I\u2019d do.', 2.6], ['neutral', '', 1.4],
    ['surprised', 'Oh, that\u2019s a good one!', 2.2], ['neutral', '', 1.2], ['skeptical', 'Hmm. Are you sure about that?', 2.6], ['neutral', '', 1.4],
    ['concerned', 'I\u2019m here if you need me.', 2.6], ['neutral', '', 1.8],
  ];
  let si = 0, sUntil = 0;

  let last = performance.now() / 1000, acc = 0, visible = true, t = 0;
  new IntersectionObserver(e => { visible = e[0].isIntersecting; }, { threshold: .05 }).observe(canvas);

  function frame(nowMs) {
    requestAnimationFrame(frame);
    const now = nowMs / 1000; let dt = Math.min(now - last, .1); last = now;
    if (!visible || document.hidden) return;
    acc += dt; if (acc < 1 / 30) return; dt = acc; acc = 0; t += dt;

    if (auto) {
      if (t > sUntil) {
        const [m, line, dur] = script[si % script.length]; si++;
        setMood(m); say(line); setTalk(!!line); auto = true; sUntil = t + dur;
      }
    }
    // lip sync driven by a synthetic voice level
    const lvTarget = talking ? Math.min(1, Math.max(0, Math.abs(Math.sin(t * 7.3) * Math.sin(t * 2.1 + 1)) * 1.5 - 0.08)) : 0;
    speak += ((talking ? 1 : 0) - speak) * Math.min(1, dt * 9);
    level += (lvTarget - level) * (lvTarget > level ? .7 : .4);
    if (t > nextPick) {
      const target = 70 + level * 880;
      const c = opens.map((o, i) => [Math.abs(o - target), i]).sort((a, b) => a[0] - b[0]).slice(0, 3);
      const pick = c[(Math.random() * c.length) | 0][1];
      if (pick !== mA) { mB = mA; mA = pick; mFade = 0; }
      nextPick = t + .05 + Math.random() * .07;
    }
    mFade = Math.min(1, mFade + dt / .06);
    if (blinkT < 0 && t > nextBlink) { blinkT = 0; nextBlink = t + 2.4 + Math.random() * 3.6; }
    let bl = 0;
    if (blinkT >= 0) { blinkT += dt; const q = blinkT / .18; bl = q < .4 ? q / .4 : Math.max(0, 1 - (q - .4) / .6); if (q >= 1) blinkT = -1; }
    fade = Math.min(1, fade + dt / .35);

    const sway = Math.sin(t * .8) * .5 * Math.PI / 180;
    const W = canvas.width, H = canvas.height;
    ctx.save(); ctx.clearRect(0, 0, W, H);
    ctx.translate(W / 2, H * .9); ctx.rotate(sway); ctx.scale(1 + Math.sin(t * 1.6) * .004, 1 + Math.sin(t * 1.6) * .004); ctx.translate(-W / 2, -H * .9);
    ctx.drawImage(frames[MOOD_FRAME[prev]], 0, 0, W, H);
    ctx.globalAlpha = fade; ctx.drawImage(frames[MOOD_FRAME[mood]], 0, 0, W, H); ctx.globalAlpha = 1;
    const keep = ['neutral', 'happy', 'curious', 'surprised', 'determined'].includes(mood) ? 1 : .8;
    if (speak > .02 && mA >= 0) {
      if (mB >= 0 && mFade < 1) patch(mouths[mB], kit.mouth, speak * keep);
      patch(mouths[mA], kit.mouth, speak * keep * (mB >= 0 ? mFade : 1));
    }
    patch(blink, kit.eyes, bl);
    ctx.restore();
  }
  requestAnimationFrame(frame);

  chips.forEach(c => c.addEventListener('click', () => { auto = false; setMood(c.dataset.mood); say(''); }));
  talkBtn.addEventListener('click', () => { auto = false; setTalk(!talking); if (talking) say('\u2026'); });
  setMood('neutral'); chips[0].setAttribute('aria-pressed', 'true');
  if (reduced) { ctx.drawImage(frames.neutral, 0, 0, canvas.width, canvas.height); }
}
start().catch(() => { /* page still reads fine without the preview */ });
