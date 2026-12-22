// RAVEN-1 concept rig: a side-elevation kinematic sketch. Units are centimetres, drawn at SC px per cm.
// Limbs hang off one chain: wheel -> shin -> thigh -> hip -> torso -> neck -> phone. Poses are joint angles;
// the head is solved each frame to point the phone camera at a target on the bench.
const NS = 'http://www.w3.org/2000/svg';
const SC = 2.3, FLOOR = 384;            // px per cm, floor y, wheel x
const R = 8, L = 38, TORSO = 40, NECK = 4, PHONE = 19;
const TARGET = { x: 530, y: FLOOR - 82 * SC };      // object on a bench, 82 cm up

const POSES = {
  //          shin  thigh torso  arm1  arm2
  stand: { s: 0,  t: 0,  q: 0,   a1: 8,   a2: 34 },
  squat: { s: 50, t: 60, q: 28,  a1: 40,  a2: 78 },
  sit:   { s: 72, t: 78, q: 2,   a1: 25,  a2: 70 },
  lay:   { s: 82, t: 88, q: -88, a1: 92,  a2: 92 },
};
const ORDER = ['stand', 'squat', 'sit', 'lay'];
const poseAt = u => { const i = Math.min(2, Math.floor(u)), f = u - i, a = POSES[ORDER[i]], b = POSES[ORDER[i + 1]], o = {}; for (const k in a) o[k] = a[k] + (b[k] - a[k]) * f; return o; };
let cur = { ...POSES.stand }, goal = POSES.stand, head = 0;
let bx = 200, bxGoal = 200, roll = 0, uGoal = 0;       // drive position (px), wheel roll (deg), posture 0..3
const X_MIN = 90, X_MAX = 400;

const scene = document.getElementById('scene');
const el = (n, a = {}, p = scene) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p.appendChild(e); return e; };
const rad = d => d * Math.PI / 180;

// static scene
el('line', { x1: 40, x2: 610, y1: FLOOR, y2: FLOOR, stroke: 'rgba(190,215,235,.3)' });
for (let x = 60; x < 610; x += 40) el('line', { x1: x, x2: x - 14, y1: FLOOR, y2: FLOOR + 12, stroke: 'rgba(190,215,235,.08)' });
el('rect', { x: 490, y: TARGET.y + 8, width: 110, height: 6, fill: '#1d2833', stroke: 'rgba(190,215,235,.3)' });      // bench top
el('line', { x1: 500, x2: 500, y1: TARGET.y + 14, y2: FLOOR, stroke: 'rgba(190,215,235,.2)' });
el('line', { x1: 590, x2: 590, y1: TARGET.y + 14, y2: FLOOR, stroke: 'rgba(190,215,235,.2)' });
const tgt = el('g', { transform: `translate(${TARGET.x} ${TARGET.y + 8})` });
el('rect', { x: -9, y: -22, width: 18, height: 22, rx: 3, fill: 'none', stroke: '#8ff3ff', 'stroke-width': 1.2 }, tgt);
el('path', { d: 'M-9 -22 h18', stroke: '#8ff3ff' }, tgt);
const tl = el('text', { x: TARGET.x, y: TARGET.y - 24, fill: '#8a97a6', 'font-family': 'ui-monospace,Consolas,monospace', 'font-size': 9, 'text-anchor': 'middle', 'letter-spacing': '.14em' }); tl.textContent = 'TARGET';
const sight = el('polygon', { fill: 'url(#sight)', opacity: .22 });
const sightLine = el('line', { stroke: '#8ff3ff', 'stroke-width': 1, 'stroke-dasharray': '4 5', opacity: .8 });

// the robot: far limbs first (dimmer), then body, then near limbs
const mk = (cls, dim) => el('g', { 'data-mod': cls, opacity: dim ? .38 : 1, class: 'part' });
const farArm = mk('arm', 1), farLeg = mk('leg', 1);
const legG = mk('leg'), torsoG = mk('torso'), armG = mk('arm'), headG = mk('head');

function limb(g, pts, w, fill = 'url(#limb)') {
  g.appendChild(Object.assign(document.createElementNS(NS, 'polyline'), {}));
  const p = g.lastChild; p.setAttribute('points', pts.map(q => q.join(',')).join(' '));
  p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'rgba(190,215,235,.5)'); p.setAttribute('stroke-width', w + 2); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round');
  g.appendChild(document.createElementNS(NS, 'polyline'));
  const q = g.lastChild; q.setAttribute('points', pts.map(v => v.join(',')).join(' '));
  q.setAttribute('fill', 'none'); q.setAttribute('stroke', '#16212b'); q.setAttribute('stroke-width', w); q.setAttribute('stroke-linecap', 'round'); q.setAttribute('stroke-linejoin', 'round');
}
const joint = (g, x, y, r = 4.5) => { el('circle', { cx: x, cy: y, r: r + 2, fill: '#04060a', stroke: '#8ff3ff', 'stroke-width': 1 }, g); el('circle', { cx: x, cy: y, r: 1.6, fill: '#8ff3ff' }, g); };

function wheel(g, x, y) {
  el('circle', { cx: x, cy: y, r: R * SC, fill: '#0c141b', stroke: 'rgba(190,215,235,.55)' }, g);
  const rg = el('g', { transform: `rotate(${roll} ${x} ${y})` }, g);
  el('circle', { cx: x, cy: y, r: R * SC * .62, fill: 'none', stroke: 'rgba(143,243,255,.55)', 'stroke-dasharray': '3 4' }, rg);
  for (let a = 0; a < 360; a += 60) el('line', { x1: x, y1: y, x2: x + R * SC * .62 * Math.cos(rad(a + 45)), y2: y + R * SC * .62 * Math.sin(rad(a + 45)), stroke: 'rgba(143,243,255,.45)' }, rg);
  el('circle', { cx: x, cy: y, r: 2.5, fill: '#8ff3ff' }, g);
}

function pos(p, dx) {
  const W = { x: bx + dx, y: FLOOR - R * SC };
  const knee = { x: W.x + L * SC * Math.sin(rad(p.s)), y: W.y - L * SC * Math.cos(rad(p.s)) };
  const hip = { x: knee.x - L * SC * Math.sin(rad(p.t)), y: knee.y - L * SC * Math.cos(rad(p.t)) };
  const sh = { x: hip.x + TORSO * SC * Math.sin(rad(p.q)), y: hip.y - TORSO * SC * Math.cos(rad(p.q)) };
  return { W, knee, hip, sh };
}
const arm = (sh, p) => {
  const s = { x: sh.x - 7 * Math.sin(rad(p.q)), y: sh.y + 7 * Math.cos(rad(p.q)) };
  const e = { x: s.x + 17 * SC * Math.sin(rad(p.a1)), y: s.y + 17 * SC * Math.cos(rad(p.a1)) };
  const h = { x: e.x + 15 * SC * Math.sin(rad(p.a2)), y: e.y + 15 * SC * Math.cos(rad(p.a2)) };
  return [s, e, h];
};

let hl = 'none';
function draw() {
  for (const g of [farArm, farLeg, legG, torsoG, armG, headG]) g.replaceChildren();
  const f = pos(cur, 0), fx = pos(cur, 9);
  // far leg + near leg
  for (const [g, k] of [[farLeg, fx], [legG, f]]) {
    wheel(g, k.W.x, k.W.y);
    limb(g, [[k.W.x, k.W.y], [k.knee.x, k.knee.y], [k.hip.x, k.hip.y]], 20);
    joint(g, k.knee.x, k.knee.y); joint(g, k.hip.x, k.hip.y, 5);
  }
  // torso: a rounded slab with a battery window and the connector plate
  const ang = cur.q;
  const tg = el('g', { transform: `translate(${f.hip.x} ${f.hip.y}) rotate(${ang})` }, torsoG);
  el('rect', { x: -19, y: -TORSO * SC, width: 38, height: TORSO * SC, rx: 11, fill: '#0f1820', stroke: 'rgba(190,215,235,.55)' }, tg);
  el('rect', { x: -12, y: -TORSO * SC + 18, width: 24, height: 44, rx: 3, fill: 'none', stroke: 'rgba(143,243,255,.45)' }, tg);
  el('text', { x: 0, y: -TORSO * SC + 68, fill: '#8ff3ff', 'font-family': 'ui-monospace,Consolas,monospace', 'font-size': 6.5, 'text-anchor': 'middle', 'letter-spacing': '.1em' }, tg).textContent = 'ESP32';
  el('rect', { x: -12, y: -TORSO * SC + 76, width: 24, height: 38, rx: 3, fill: 'rgba(143,243,255,.06)', stroke: 'rgba(143,243,255,.3)' }, tg);
  // arms
  for (const [g, off] of [[farArm, 7], [armG, 0]]) {
    const [s, e, h] = arm({ x: f.sh.x + off * Math.cos(rad(cur.q)) * .0 + (off ? 6 : 0), y: f.sh.y }, cur);
    limb(g, [[s.x, s.y], [e.x, e.y], [h.x, h.y]], 14);
    joint(g, s.x, s.y, 4); joint(g, e.x, e.y, 3.5);
    el('circle', { cx: h.x, cy: h.y, r: 5, fill: '#0f1820', stroke: '#8ff3ff' }, g);
  }
  // neck + head: aim phone camera at the target
  const neck = { x: f.sh.x + NECK * SC * Math.sin(rad(cur.q)), y: f.sh.y - NECK * SC * Math.cos(rad(cur.q)) };
  const cam = { x: neck.x + PHONE * SC * .9 * Math.sin(rad(head)), y: neck.y - PHONE * SC * .9 * Math.cos(rad(head)) };
  const hg = el('g', { transform: `translate(${neck.x} ${neck.y}) rotate(${head})` }, headG);
  el('rect', { x: -9, y: -6, width: 18, height: 10, rx: 4, fill: '#0f1820', stroke: 'rgba(190,215,235,.55)' }, hg);          // dock
  el('rect', { x: -4.5, y: -PHONE * SC, width: 9, height: PHONE * SC, rx: 3.5, fill: '#05080c', stroke: 'rgba(190,215,235,.7)' }, hg); // phone body
  el('rect', { x: 2, y: -PHONE * SC + 3, width: 2, height: PHONE * SC - 8, rx: 1, fill: '#8ff3ff', opacity: .9 }, hg);             // screen glow (faces +x)
  el('circle', { cx: 3, cy: -PHONE * SC + 5, r: 1.3, fill: '#fff' }, hg);                                                          // camera
  joint(headG, neck.x, neck.y, 3);
  // sight cone
  const dx = TARGET.x - cam.x, dy = TARGET.y - cam.y, d = Math.hypot(dx, dy), nx = -dy / d, ny = dx / d, sp = 14;
  sight.setAttribute('points', `${cam.x},${cam.y} ${TARGET.x + nx * sp},${TARGET.y + ny * sp} ${TARGET.x - nx * sp},${TARGET.y - ny * sp}`);
  sightLine.setAttribute('x1', cam.x); sightLine.setAttribute('y1', cam.y); sightLine.setAttribute('x2', TARGET.x); sightLine.setAttribute('y2', TARGET.y);
  readEl.innerHTML = `Camera height <b>${Math.round((FLOOR - cam.y) / SC)} cm</b>`;
  paintHl();
  return cam;
}
function paintHl() {
  for (const g of scene.querySelectorAll('.part')) {
    const m = g.getAttribute('data-mod'), on = hl === 'none' || hl === 'all' || hl === m;
    g.style.opacity = on ? (g === farArm || g === farLeg ? .38 : 1) : .12;
    g.style.filter = hl === m ? 'drop-shadow(0 0 7px #8ff3ff)' : '';
  }
}

const readEl = document.getElementById('rig-read');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
function aim() {
  // solve the head angle for the current body, clamped to what a pan/tilt dock could reach relative to the torso
  const f = pos(cur, 0);
  const neck = { x: f.sh.x + NECK * SC * Math.sin(rad(cur.q)), y: f.sh.y - NECK * SC * Math.cos(rad(cur.q)) };
  let n = Math.atan2(TARGET.y - (neck.y - PHONE * SC * .5), TARGET.x - neck.x) * 180 / Math.PI;
  n = Math.max(cur.q - 105, Math.min(cur.q + 55, n));
  return n;
}
let raf = 0;
function tick() {
  let moving = false;
  for (const k in goal) { const dv = goal[k] - cur[k]; if (Math.abs(dv) > .05) { cur[k] += dv * .12; moving = true; } else cur[k] = goal[k]; }
  bxGoal = Math.max(bxGoal, X_MIN + 95 * Math.max(0, uGoal - 2));   // lying needs room for the torso
  const dxp = bxGoal - bx; if (Math.abs(dxp) > .1) { const st = dxp * .28; bx += st; roll += st / (R * SC) * 180 / Math.PI; moving = true; } else bx = bxGoal;
  const hd = aim(); if (Math.abs(hd - head) > .05) { head += (hd - head) * .2; moving = true; } else head = hd;
  draw();
  raf = moving ? requestAnimationFrame(tick) : 0;
}
function setU(u, snapName) {
  uGoal = Math.max(0, Math.min(3, u)); goal = poseAt(uGoal);
  const near = Math.round(uGoal), exact = Math.abs(uGoal - near) < .02;
  document.querySelectorAll('[data-pose]').forEach(b => b.setAttribute('aria-pressed', String(exact && ORDER[near] === b.dataset.pose)));
  if (reduce) { cur = { ...goal }; bx = bxGoal; head = aim(); draw(); } else if (!raf) raf = requestAnimationFrame(tick);
}
function go(name) {
  setU(ORDER.indexOf(name)); return;
  goal = POSES[name];
  document.querySelectorAll('[data-pose]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pose === name)));
  if (reduce) { cur = { ...goal }; head = aim(); draw(); } else if (!raf) raf = requestAnimationFrame(tick);
}
document.querySelectorAll('[data-pose]').forEach(b => b.addEventListener('click', () => go(b.dataset.pose)));
const mods = [...document.querySelectorAll('#mods button')];
mods.forEach(b => {
  const set = on => { hl = on ? b.dataset.mod : 'none'; paintHl(); };
  b.addEventListener('mouseenter', () => set(true)); b.addEventListener('mouseleave', () => mods.every(x => x.getAttribute('aria-pressed') !== 'true') && set(false));
  b.addEventListener('focus', () => set(true));
  b.addEventListener('click', () => { const was = b.getAttribute('aria-pressed') === 'true'; mods.forEach(x => x.setAttribute('aria-pressed', 'false')); b.setAttribute('aria-pressed', String(!was)); hl = was ? 'none' : b.dataset.mod; paintHl(); });
});
head = aim(); draw();

// pointer control: press and drag on the rig. Left/right drives, up/down moves through stand, squat, sit, lay.
const svg = document.getElementById('rig');
svg.style.cursor = 'grab'; svg.style.touchAction = 'pan-y'; svg.setAttribute('tabindex', '0');
const hint = document.createElement('p'); hint.className = 'mono rig-hint'; hint.textContent = 'Drag to drive ← →  ·  up ↓ to stand, squat, sit, lay'; svg.parentNode.insertBefore(hint, svg.nextSibling);
const inSvg = e => { const r = svg.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * 640, y: (e.clientY - r.top) / r.height * 420 }; };
let drag = null;
function drive(e) {
  const p = inSvg(e);
  bxGoal = Math.max(X_MIN, Math.min(X_MAX, p.x));
  if (e.pointerType !== 'touch') setU((p.y - 70) / (FLOOR - 70) * 3.4 - .1);   // pointer height -> posture
  else if (!raf) raf = requestAnimationFrame(tick);
}
svg.addEventListener('pointerdown', e => { drag = e.pointerId; svg.setPointerCapture(e.pointerId); svg.style.cursor = 'grabbing'; hint.classList.add('off'); drive(e); });
svg.addEventListener('pointermove', e => { if (drag === e.pointerId) drive(e); });
const end = e => { if (drag === e.pointerId) { drag = null; svg.style.cursor = 'grab'; } };
svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
svg.addEventListener('keydown', e => {
  const k = e.key; if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k)) return; e.preventDefault();
  if (k === 'ArrowLeft') bxGoal = Math.max(X_MIN, bxGoal - 30); if (k === 'ArrowRight') bxGoal = Math.min(X_MAX, bxGoal + 30);
  if (k === 'ArrowUp') setU(Math.round(uGoal) - 1); if (k === 'ArrowDown') setU(Math.round(uGoal) + 1);
  if (!raf) raf = requestAnimationFrame(tick);
});
