// Shared by RAVEN-1 Run and Moon Pit: the robot's body, part damage and repair costs, the HUD monitor, and sound.
export const R = 8, L = 38, TORSO = 40, NECK = 4, PHONE = 19;
export const rad = d => d * Math.PI / 180;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- poses ----------
export const POSES = [
  { s: 0, t: 0, q: 0, a1: 8, a2: 34 },       // 0 stand
  { s: 50, t: 60, q: 28, a1: 40, a2: 78 },   // 1 squat
  { s: 72, t: 78, q: 2, a1: 25, a2: 70 },    // 2 sit
  { s: 82, t: 88, q: -88, a1: 92, a2: 92 },  // 3 lay
];
export function poseAt(u) {
  u = clamp(u, 0, 3); const i = Math.min(2, Math.floor(u)), f = u - i, a = POSES[i], b = POSES[i + 1], o = {};
  for (const k in a) o[k] = a[k] + (b[k] - a[k]) * f; return o;
}
export const HANG = { s: -6, t: -6, q: 0, a1: 176, a2: 180 };
export const lerpPose = (a, b, f) => { const o = {}; for (const k in a) o[k] = a[k] + (b[k] - a[k]) * f; return o; };

// ---------- parts, damage and cost ----------
// Replacement prices are the RAVEN-1 target module costs from the homepage.
export const PARTS = {
  head:  { name: 'Head dock',  cost: 55 },
  torso: { name: 'Torso core', cost: 165 },
  armR:  { name: 'Right arm',  cost: 70 },
  armL:  { name: 'Left arm',   cost: 70 },
  legR:  { name: 'Right leg',  cost: 95 },
  legL:  { name: 'Left leg',   cost: 95 },
};
export const newHealth = () => ({ head: 100, torso: 100, armR: 100, armL: 100, legR: 100, legL: 100 });
export const repairBill = h => Object.keys(PARTS).reduce((s, k) => s + (100 - h[k]) / 100 * PARTS[k].cost, 0);
/** Applies pct damage to a part and returns what it cost, for popups. */
export function hurt(h, part, pct) {
  const was = h[part]; h[part] = Math.max(0, was - pct); const lost = was - h[part];
  return { part, lost, cost: lost / 100 * PARTS[part].cost, replace: PARTS[part].cost, broken: h[part] <= 0 };
}
export const armsWork = h => (h.armR > 0) + (h.armL > 0);
export const legsFactor = h => .4 + .3 * ((h.legR > 0) + (h.legL > 0));      // jump power: 1 / .7 / .4
export const isDown = h => h.torso <= 0 || h.head <= 0 || (h.legR <= 0 && h.legL <= 0);

const hcol = v => v > 60 ? 'rgba(190,215,235,.55)' : v > 30 ? '#ffb454' : v > 0 ? '#ff6b6b' : '#7a3030';

// ---------- skeleton (px, y down, robot faces +x) ----------
export function skeleton(p, wx, wy, SC, head = 0, dx = 0) {
  const Wc = { x: wx + dx, y: wy };
  const knee = { x: Wc.x + L * SC * Math.sin(rad(p.s)), y: Wc.y - L * SC * Math.cos(rad(p.s)) };
  const hip = { x: knee.x - L * SC * Math.sin(rad(p.t)), y: knee.y - L * SC * Math.cos(rad(p.t)) };
  const sh = { x: hip.x + TORSO * SC * Math.sin(rad(p.q)), y: hip.y - TORSO * SC * Math.cos(rad(p.q)) };
  const neck = { x: sh.x + NECK * SC * Math.sin(rad(p.q)), y: sh.y - NECK * SC * Math.cos(rad(p.q)) };
  const s0 = { x: sh.x - 5 * Math.sin(rad(p.q)), y: sh.y + 5 * Math.cos(rad(p.q)) };
  const e = { x: s0.x + 17 * SC * Math.sin(rad(p.a1)), y: s0.y + 17 * SC * Math.cos(rad(p.a1)) };
  const h = { x: e.x + 15 * SC * Math.sin(rad(p.a2)), y: e.y + 15 * SC * Math.cos(rad(p.a2)) };
  const top = { x: neck.x + PHONE * SC * Math.sin(rad(head)), y: neck.y - PHONE * SC * Math.cos(rad(head)) };
  const cam = { x: neck.x + PHONE * SC * .9 * Math.sin(rad(head)) + 6, y: neck.y - PHONE * SC * .9 * Math.cos(rad(head)) };
  return { Wc, knee, hip, sh, neck, s0, e, h, top, cam };
}
/** Sample points per part, used for hit tests and for spark positions. */
export function partPoints(k, SC = 1) {
  const mid = (a, b, f) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
  const bottom = { x: k.Wc.x, y: k.Wc.y + R * SC };
  return {
    head: [k.top, mid(k.neck, k.top, .5), k.neck],
    torso: [k.hip, mid(k.hip, k.sh, .5), k.sh],
    armR: [k.e, k.h, mid(k.s0, k.e, .5)], armL: [mid(k.e, k.h, .5), k.s0],
    legR: [bottom, k.Wc, k.knee, mid(k.Wc, k.knee, .5), mid(k.knee, k.hip, .5)], legL: [{ x: bottom.x - 4, y: bottom.y }, mid(k.knee, k.hip, .3)],
  };
}

// ---------- drawing ----------
function limb(c, pts, w, col) {
  c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); c.moveTo(pts[0].x, pts[0].y); for (const q of pts.slice(1)) c.lineTo(q.x, q.y);
  c.strokeStyle = col; c.lineWidth = w + 2; c.stroke(); c.strokeStyle = '#16212b'; c.lineWidth = w; c.stroke();
}
function joint(c, p, r = 4, col = '#8ff3ff') { c.beginPath(); c.arc(p.x, p.y, r + 2, 0, 7); c.fillStyle = '#04060a'; c.fill(); c.strokeStyle = col; c.lineWidth = 1; c.stroke(); c.beginPath(); c.arc(p.x, p.y, 1.5, 0, 7); c.fillStyle = col; c.fill(); }
function wheel(c, x, y, SC, roll, col) {
  c.beginPath(); c.arc(x, y, R * SC, 0, 7); c.fillStyle = '#0c141b'; c.fill(); c.strokeStyle = col; c.lineWidth = 1; c.stroke();
  c.save(); c.translate(x, y); c.rotate(rad(roll)); c.strokeStyle = 'rgba(143,243,255,.55)'; c.setLineDash([3, 4]); c.beginPath(); c.arc(0, 0, R * SC * .62, 0, 7); c.stroke(); c.setLineDash([]);
  for (let a = 0; a < 360; a += 60) { c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(rad(a + 45)) * R * SC * .62, Math.sin(rad(a + 45)) * R * SC * .62); c.stroke(); } c.restore();
}
/** o: { p pose, wx, wy (wheel centre px), SC, head deg, roll deg, health, alpha, t (seconds, for flicker) } */
export function drawRobot(c, o) {
  const { SC } = o, h = o.health || newHealth(), A = o.alpha ?? 1;
  const draw = (off, dim) => {
    const near = !dim, p = { ...o.p };
    const arm = near ? 'armR' : 'armL', leg = near ? 'legR' : 'legL';
    if (h[arm] <= 0) { p.a1 = 8; p.a2 = 2; }                                  // a broken arm hangs limp
    const g = skeleton(p, o.wx, o.wy, SC, o.head || 0, off);
    c.globalAlpha = A * (dim ? .45 : 1);
    wheel(c, g.Wc.x, g.Wc.y, SC, o.roll || 0, hcol(h[leg]));
    limb(c, [g.Wc, g.knee, g.hip], 15, hcol(h[leg])); joint(c, g.knee, 4, h[leg] > 60 ? '#8ff3ff' : '#ff9b9b'); joint(c, g.hip, 5);
    limb(c, [g.s0, g.e, g.h], 10, hcol(h[arm])); joint(c, g.s0, 3.5); joint(c, g.e, 3);
    if (near) { c.beginPath(); c.arc(g.h.x, g.h.y, 4.5, 0, 7); c.fillStyle = '#0f1820'; c.fill(); c.strokeStyle = '#8ff3ff'; c.lineWidth = 1; c.stroke(); }
  };
  draw(7, true); draw(0, false);
  const g = skeleton(o.p, o.wx, o.wy, SC, o.head || 0, 0);
  c.globalAlpha = A;
  c.save(); c.translate(g.hip.x, g.hip.y); c.rotate(rad(o.p.q));                                              // torso
  c.beginPath(); c.roundRect(-16, -TORSO * SC, 32, TORSO * SC, 11); c.fillStyle = '#0f1820'; c.fill(); c.strokeStyle = hcol(h.torso); c.lineWidth = 1.2; c.stroke();
  c.strokeStyle = 'rgba(143,243,255,.45)'; c.strokeRect(-10, -TORSO * SC + 14, 20, 36); c.fillStyle = h.torso > 30 ? '#8ff3ff' : '#ff6b6b'; c.font = '6px ui-monospace,Consolas,monospace'; c.textAlign = 'center'; c.fillText('ESP32', 0, -TORSO * SC + 58);
  c.restore();
  c.save(); c.translate(g.neck.x, g.neck.y); c.rotate(rad(o.head || 0));                                      // head = the phone
  c.beginPath(); c.roundRect(-8, -5, 16, 9, 4); c.fillStyle = '#0f1820'; c.fill(); c.strokeStyle = hcol(h.head); c.lineWidth = 1.2; c.stroke();
  c.beginPath(); c.roundRect(-4, -PHONE * SC, 8, PHONE * SC, 3); c.fillStyle = '#05080c'; c.fill(); c.strokeStyle = hcol(h.head); c.stroke();
  const flick = h.head <= 0 ? ((o.t || 0) * 9 % 1 < .5) : h.head < 35 ? ((o.t || 0) * 13 % 1 < .8) : true;
  if (flick) { c.fillStyle = h.head > 30 ? '#8ff3ff' : '#ff6b6b'; c.fillRect(1.5, -PHONE * SC + 3, 2, PHONE * SC - 8); }
  c.beginPath(); c.arc(3, -PHONE * SC + 5, 1.8 + (o.glow ? 1.4 : 0), 0, 7); c.fillStyle = o.glow ? '#ff6b6b' : '#fff'; c.fill();
  c.restore(); joint(c, g.neck, 3); c.globalAlpha = 1;
}

// ---------- HUD monitor ----------
const hudCol = v => v > 60 ? '#8ff3ff' : v > 30 ? '#ffb454' : '#ff6b6b';
/** A small schematic of the robot with each part coloured by health. Draw it at (x, y), about 78x120. */
export function hudSchematic(c, x, y, h, t = 0, flash = null) {
  c.save(); c.translate(x, y);
  c.fillStyle = 'rgba(4,10,16,.7)'; c.strokeStyle = 'rgba(190,215,235,.25)'; c.lineWidth = 1; c.beginPath(); c.roundRect(0, 0, 84, 132, 8); c.fill(); c.stroke();
  c.font = '8px ui-monospace,Consolas,monospace'; c.fillStyle = '#8a97a6'; c.textAlign = 'left'; c.fillText('INTEGRITY', 8, 13);
  const box = (k, bx, by, w, hh, r = 3) => {
    const v = h[k], on = flash === k && Math.floor(t * 10) % 2 === 0;
    c.beginPath(); c.roundRect(bx, by, w, hh, r); c.fillStyle = on ? '#ffffff' : v <= 0 ? '#2a1214' : 'rgba(4,10,16,.9)'; c.fill();
    c.strokeStyle = hudCol(v); c.lineWidth = 1.4; c.stroke();
    if (v > 0) { c.fillStyle = hudCol(v); c.globalAlpha = .5; c.fillRect(bx + 1.5, by + hh - 1.5 - (hh - 3) * v / 100, w - 3, (hh - 3) * v / 100); c.globalAlpha = 1; }
  };
  box('head', 33, 20, 18, 16, 5); box('torso', 28, 40, 28, 38, 6);
  box('armL', 12, 42, 12, 32); box('armR', 60, 42, 12, 32); box('legL', 29, 82, 11, 36); box('legR', 44, 82, 11, 36);
  c.restore();
}
export function renderTable(el, h, extra = '') {
  const rows = Object.keys(PARTS).map(k => {
    const v = Math.round(h[k]), dmg = (100 - h[k]) / 100 * PARTS[k].cost;
    return `<tr class="${v <= 0 ? 'bad' : v <= 30 ? 'warn' : ''}"><th scope="row">${PARTS[k].name}</th><td><i style="--v:${v}%"></i> ${v}%</td><td>$${dmg.toFixed(0)}</td><td>$${PARTS[k].cost}</td></tr>`;
  }).join('');
  const bill = repairBill(h);
  el.innerHTML = `<table><thead><tr><th>Part</th><th>Health</th><th>Damage cost</th><th>Replacement</th></tr></thead><tbody>${rows}</tbody>
    <tfoot><tr><th colspan="2">Repair bill so far${extra}</th><td colspan="2">$${bill.toFixed(0)} of the $600 build</td></tr></tfoot></table>`;
}

// ---------- sound ----------
let AC = null, master = null, humNode = null, on = true;
function ctx() {
  if (!AC) {
    try {
      AC = new (window.AudioContext || window.webkitAudioContext)();
      const comp = AC.createDynamicsCompressor(); master = AC.createGain(); master.gain.value = .9; master.connect(comp).connect(AC.destination);
    } catch (e) { return null; }
  }
  if (AC.state === 'suspended') AC.resume(); return AC;
}
const out = () => (ctx() && on ? master : null);
function osc(type, f0, f1, dur, vol, { delay = 0, lp = 0, wobble = 0 } = {}) {
  const o = out(); if (!o) return; const t = AC.currentTime + delay, os = AC.createOscillator(), g = AC.createGain(); os.type = type;
  os.frequency.setValueAtTime(f0, t); os.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  let n = os; if (lp) { const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; os.connect(f); n = f; }
  if (wobble) { const l = AC.createOscillator(), lg = AC.createGain(); l.frequency.value = wobble; lg.gain.value = vol * .6; l.connect(lg).connect(g.gain); l.start(t); l.stop(t + dur); }
  n.connect(g).connect(o); os.start(t); os.stop(t + dur + .02);
}
function noise(dur, vol, { f0 = 2000, f1 = 300, type = 'lowpass', delay = 0, q = 1 } = {}) {
  const o = out(); if (!o) return; const t = AC.currentTime + delay, n = Math.floor(AC.sampleRate * dur), b = AC.createBuffer(1, n, AC.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain(); s.buffer = b; f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur); s.connect(f).connect(g).connect(o); s.start(t);
}
const servo = (a, b, d, v = .05, delay = 0) => { osc('sawtooth', a, b, d, v, { lp: 900, wobble: 38, delay }); osc('square', a * 2, b * 2, d * .8, v * .35, { lp: 1800, delay }); };
export const sfx = {
  setOn(v) { on = v; if (humNode) humNode.g.gain.value = v ? humNode.vol : 0; },
  unlock() { ctx(); },
  jump() { servo(160, 380, .2); noise(.08, .05, { f0: 3000, f1: 800, type: 'bandpass' }); },
  doubleJump() { servo(260, 640, .22, .055); osc('sine', 900, 1500, .14, .05, { delay: .03 }); },
  flip() { servo(200, 760, .5, .05); noise(.55, .09, { f0: 400, f1: 3500, type: 'bandpass', q: 2 }); },
  flipOk() { osc('triangle', 660, 660, .12, .06); osc('triangle', 990, 990, .18, .06, { delay: .1 }); osc('triangle', 1320, 1320, .24, .05, { delay: .2 }); },
  land(power = 1) { osc('sine', 120, 38, .2, .12 * power); noise(.12, .09 * power, { f0: 900, f1: 120 }); },
  laser() { osc('sawtooth', 2200, 180, .24, .06, { lp: 5000 }); osc('square', 1100, 90, .2, .03); noise(.05, .05, { f0: 6000, f1: 2000, type: 'highpass' }); },
  boom() { noise(.5, .16, { f0: 1500, f1: 80 }); osc('sine', 90, 28, .45, .14); },
  clang() { [520, 830, 1370, 2210].forEach((f, i) => osc('sine', f, f * .98, .45 - i * .06, .06 / (1 + i * .4))); noise(.1, .1, { f0: 5000, f1: 800, type: 'bandpass' }); osc('sawtooth', 140, 45, .3, .08, { lp: 600 }); },
  spark() { for (let i = 0; i < 4; i++) noise(.025, .06, { f0: 7000, f1: 4000, type: 'highpass', delay: i * .035 + Math.random() * .02 }); },
  partBreak() { sfx.clang(); servo(420, 50, .7, .07, .08); sfx.spark(); },
  blip() { osc('sine', 1250, 1250, .05, .035); },
  alarm() { osc('square', 880, 880, .12, .035); osc('square', 660, 660, .12, .035, { delay: .16 }); },
  grab() { osc('square', 420, 250, .06, .06); osc('square', 330, 200, .07, .05, { delay: .07 }); noise(.05, .06, { f0: 4000, f1: 1500, type: 'bandpass' }); },
  pull() { servo(120, 300, .55, .06); },
  charge(l) { osc('sawtooth', 220 + l * 900, 260 + l * 1000, .11, .035, { lp: 3000 }); },
  superBlast(f) { osc('sawtooth', 1400, 60, .5 + f * .4, .09, { lp: 4000 }); osc('square', 700, 40, .45 + f * .3, .06); noise(.6, .12 + f * .08, { f0: 3500, f1: 120 }); osc('sine', 80, 30, .6, .14); },
  crumble() { noise(.7, .12, { f0: 500, f1: 80 }); osc('sine', 60, 30, .6, .1); },
  tumble() { osc('sine', 150, 50, .25, .1); noise(.3, .1, { f0: 1500, f1: 200 }); sfx.clang(); },
  win() { [523, 659, 784, 1047].forEach((f, i) => osc('triangle', f, f, .3, .07, { delay: i * .12 })); },
  over() { servo(300, 40, 1.1, .08); osc('sawtooth', 200, 30, 1.2, .07, { lp: 500 }); },
  hum(level) {                                           // continuous motor whine that follows speed
    if (!ctx()) return;
    if (!humNode) {
      const o = AC.createOscillator(), o2 = AC.createOscillator(), f = AC.createBiquadFilter(), g = AC.createGain(); o.type = 'sawtooth'; o2.type = 'square'; o.frequency.value = 55; o2.frequency.value = 110.4;
      f.type = 'lowpass'; f.frequency.value = 260; g.gain.value = 0; o.connect(f); o2.connect(f); f.connect(g).connect(master); o.start(); o2.start(); humNode = { o, o2, f, g, vol: .028 };
    }
    const t = AC.currentTime, v = clamp(level, 0, 1);
    humNode.o.frequency.setTargetAtTime(48 + v * 70, t, .08); humNode.o2.frequency.setTargetAtTime(96 + v * 141, t, .08);
    humNode.f.frequency.setTargetAtTime(200 + v * 500, t, .1); humNode.g.gain.setTargetAtTime(on ? .01 + v * .03 : 0, t, .1);
  },
};
