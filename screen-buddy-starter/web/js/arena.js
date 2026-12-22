// RAVEN-1 Arena: Power Stone style free-roam brawler on one screen. The camera zooms to keep every robot in view.
// Offline for now: you against 1 to 3 bots. The same build and parts system will drive the online lobby.
import { rad, clamp, poseAt, drawRobot, newHealth, PARTS as BODY, sfx } from './rr-common.js';
import { SLOTS, SLOT_NAME, BUDGET, PARTS, byId, inSlot, cost, stats, bars, randomBuild, loadBuild, saveBuild, valid } from './rr-parts.js';
import { cloud, onUser, askSignIn } from './cloud.js';

const cv = document.getElementById('arena'), ctx = cv.getContext('2d'), W = 960, H = 560;
const BW = 1300, BH = 900, TILT = .72, ROBOT_K = .66, SC = 1.55;
const A = { mode: 'ready', t: 0, bots: 2, rs: [], shots: [], fx: [], pops: [], cores: [], items: [], cam: { x: BW / 2, y: BH / 2, z: .7 }, shake: 0, winner: null, wins: +(localStorage.getItem('rr_wins') || 0) };
const rocks = [{ x: 430, y: 330, r: 44 }, { x: 870, y: 330, r: 44 }, { x: 430, y: 590, r: 44 }, { x: 870, y: 590, r: 44 }, { x: 650, y: 460, r: 56 }];
const ptr = { x: W / 2, y: H / 2, down: false, has: false }, keys = {};
let build = loadBuild();

// ---------- robots ----------
function makeRobot(b, name, human, x, y, hue) {
  const st = stats(b);
  return { name, human, build: b, st, x, y, z: 0, vz: 0, vx: 0, vy: 0, kx: 0, ky: 0, hp: st.hp, face: x < BW / 2 ? 1 : -1, aim: { x: BW / 2, y: BH / 2 }, head: 0, roll: 0,
    lcd: 0, pcd: 0, punchT: 0, dashT: 0, dashCd: 0, inv: 0, cores: 0, od: 0, health: newHealth(), flash: null, flashT: 0, alive: true, ai: { t: 0, tx: x, ty: y, strafe: 1, jump: 0 }, hue, hitT: 0, kills: 0 };
}
function start() {
  const spots = [[200, 240], [1100, 660], [1100, 240], [200, 660]];
  A.rs = [makeRobot(build, 'You', true, spots[0][0], spots[0][1], 190)];
  for (let i = 0; i < A.bots; i++) A.rs.push(makeRobot(randomBuild(), 'Bot ' + (i + 1), false, spots[i + 1][0], spots[i + 1][1], 0));
  Object.assign(A, { mode: 'play', t: 0, shots: [], fx: [], pops: [], cores: [], items: [], winner: null, shake: 0, coreT: 3 });
  A.cam = { x: BW / 2, y: BH / 2, z: .7 }; sfx.blip();
}
const P = () => A.rs[0];

// ---------- helpers ----------
const proj = (x, y, z = 0) => ({ x: (x - A.cam.x) * A.cam.z * ROBOT_K / ROBOT_K + W / 2, y: (y - A.cam.y) * A.cam.z * TILT + H / 2 - z * A.cam.z * TILT * 1.3 });
const unproj = (sx, sy) => ({ x: (sx - W / 2) / A.cam.z + A.cam.x, y: (sy - H / 2) / (A.cam.z * TILT) + A.cam.y });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const burst = (x, y, z, n, col, v = 180) => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, s = 30 + Math.random() * v; A.fx.push({ x, y, z, vx: Math.cos(a) * s, vy: Math.sin(a) * s * .6, vz: 60 + Math.random() * 160, life: .35 + Math.random() * .5, col }); } };
const pop = (x, y, z, text, col = '#ffb454') => A.pops.push({ x, y, z, text, life: 1.1, col });

function damage(r, dmg, from, kind, kb = 1) {
  if (!r.alive || r.inv > 0 || r.dashT > 0) return false;
  const real = dmg * (from && from.od > 0 ? 1.4 : 1) * (1 - r.st.armor);
  r.hp -= real; r.hitT = .25; r.inv = .12;
  const part = ['head', 'torso', 'armR', 'armL', 'legR', 'legL'][(Math.random() * 6) | 0]; r.health[part] = Math.max(0, r.health[part] - real / r.st.hp * 55); r.flash = part; r.flashT = .5;
  const dx = r.x - (from?.x ?? r.x - 1), dy = r.y - (from?.y ?? r.y), d = Math.hypot(dx, dy) || 1, k = 160 * kb * (kind === 'punch' ? 1.7 : 1) / (1 + r.st.mass * .25);
  r.kx += dx / d * k; r.ky += dy / d * k;
  burst(r.x, r.y, 80, 8, '#ff9b9b', 140); pop(r.x, r.y, 190, '-' + Math.round(real), '#ffb454'); A.shake = Math.max(A.shake, kind === 'punch' ? .2 : .08);
  kind === 'punch' ? sfx.clang() : sfx.spark();
  if (r.hp <= 0) ko(r, from); return true;
}
function ko(r, from) {
  r.alive = false; r.hp = 0; burst(r.x, r.y, 90, 40, '#ffb454', 300); burst(r.x, r.y, 90, 16, '#8ff3ff', 220); A.shake = .5; sfx.boom(); sfx.partBreak();
  if (from) from.kills++; pop(r.x, r.y, 220, r.name + ' down', '#ff6b6b');
  const left = A.rs.filter(x => x.alive);
  if (!P().alive) { A.mode = 'over'; A.winner = left[0] || null; sfx.over(); }
  else if (left.length === 1) { A.mode = 'over'; A.winner = P(); A.wins++; localStorage.setItem('rr_wins', String(A.wins)); sfx.win(); }
}

// ---------- actions ----------
function shoot(r, tx, ty) {
  if (r.lcd > 0 || !r.alive) return; r.lcd = r.st.lcd * (r.od > 0 ? .7 : 1);
  const hx = r.x + r.face * 10, dx = tx - hx, dy = ty - r.y, d = Math.hypot(dx, dy) || 1, sp = 760;
  A.shots.push({ x: hx, y: r.y, z: 120, vx: dx / d * sp, vy: dy / d * sp, dmg: r.st.laser, o: r, life: r.st.range / sp, big: r.st.laser > 14 });
  r.face = dx >= 0 ? 1 : -1; r.recoil = .12; sfx.laser(); burst(hx, r.y, 130, 3, '#ff9b9b', 60);
}
const CHARGE_FULL = 1.3;
function superBlast(r, c) {
  if (!r.alive || r.lcd > 0) return; const f = clamp(c / CHARGE_FULL, .25, 1); r.lcd = r.st.lcd * 1.8;
  const hx = r.x + r.face * 10, dx = r.aim.x - hx, dy = r.aim.y - r.y, d = Math.hypot(dx, dy) || 1, sp = 980;
  A.shots.push({ x: hx, y: r.y, z: 120, vx: dx / d * sp, vy: dy / d * sp, dmg: r.st.laser * (1.2 + 4.4 * f), o: r, life: r.st.range * (1.2 + .5 * f) / sp, big: true, w: 10 + 16 * f, pierce: true, hit: new Set(), kb: 1.5 + 2 * f });
  r.face = dx >= 0 ? 1 : -1; r.recoil = .3; A.shake = Math.max(A.shake, .1 + .22 * f); sfx.superBlast(f); burst(hx, r.y, 130, 12 + (f * 22) | 0, '#ffb454', 200);
  r.kx -= dx / d * 120 * f; r.ky -= dy / d * 120 * f; if (f > .9) pop(r.x, r.y, 230, 'SUPER BLAST', '#ffb454');
}
function punch(r) {
  if (r.pcd > 0 || !r.alive) return; r.pcd = r.st.pcd; r.punchT = .22; sfx.jump();
  for (const o of A.rs) if (o !== r && o.alive) {
    const dx = o.x - r.x, dy = o.y - r.y, d = Math.hypot(dx, dy);
    if (d < 74 && (dx * r.face > -10) && Math.abs(o.z - r.z) < 60) damage(o, r.st.punch, r, 'punch', 1 + (r.st.knock || 0) * .8);
  }
}
function jump(r) { if (r.z <= .5 && r.alive) { r.vz = 340 * r.st.jump; sfx.jump(); } }
function dash(r, dx, dy) {
  if (r.dashCd > 0 || !r.alive) return; const d = Math.hypot(dx, dy); if (d < .1) { dx = r.face; dy = 0; } else { dx /= d; dy /= d; }
  r.dashT = .17; r.dashCd = 1.4 / r.st.dash; r.dvx = dx * 780 * r.st.dash; r.dvy = dy * 780 * r.st.dash; sfx.flip(); burst(r.x, r.y, 20, 8, '#8ff3ff', 90);
}

// ---------- input ----------
const toScreen = e => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H }; };
cv.addEventListener('pointermove', e => { const p = toScreen(e); ptr.x = p.x; ptr.y = p.y; ptr.has = true; });
cv.addEventListener('pointerdown', e => { sfx.unlock(); cv.focus({ preventScroll: true }); if (A.mode !== 'play') { start(); return; } if (e.button === 2) punch(P()); else ptr.down = true; });
addEventListener('pointerup', e => { if (e.button !== 2) ptr.down = false; });
cv.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  const k = e.key.toLowerCase(); keys[k] = true;
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k) && document.activeElement === cv) e.preventDefault();
  if (A.mode !== 'play') { if ((k === ' ' || k === 'enter') && document.activeElement === cv) start(); return; }
  if (e.repeat) return; if (k === ' ') jump(P()); if (k === 'e' || k === 'q') punch(P()); if (k === 'shift') dash(P(), mvx(), mvy());
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
const mvx = () => (keys['d'] || keys['arrowright'] ? 1 : 0) - (keys['a'] || keys['arrowleft'] ? 1 : 0), mvy = () => (keys['s'] || keys['arrowdown'] ? 1 : 0) - (keys['w'] || keys['arrowup'] ? 1 : 0);
const pad = { prev: [], on: false };
function readPad() {
  const g = (navigator.getGamepads?.() || []).find(x => x && x.connected); pad.on = !!g; const o = { mx: 0, my: 0, ax: 0, ay: 0, fire: false };
  if (!g) { pad.prev = []; return o; }
  const dz = v => Math.abs(v) < .2 ? 0 : v; o.mx = dz(g.axes[0] || 0); o.my = dz(g.axes[1] || 0); o.ax = dz(g.axes[2] || 0); o.ay = dz(g.axes[3] || 0);
  const b = i => g.buttons[i] && g.buttons[i].pressed, was = i => pad.prev[i]; o.fire = b(7) || b(5);
  if (A.mode !== 'play') { if ((b(0) || b(9)) && !was(0)) { pad.prev = g.buttons.map(x => x.pressed); start(); return o; } }
  else { if (b(0) && !was(0)) jump(P()); if ((b(2) || b(3)) && !was(2)) punch(P()); if ((b(1) || b(4)) && !was(1)) dash(P(), o.mx, o.my); }
  pad.prev = g.buttons.map(x => x.pressed); return o;
}
const bind = (id, down) => { const b = document.getElementById(id); if (b) b.addEventListener('pointerdown', e => { e.preventDefault(); sfx.unlock(); if (A.mode !== 'play') start(); else down(); }); };
bind('b-jump', () => jump(P())); bind('b-punch', () => punch(P())); bind('b-dash', () => dash(P(), mvx(), mvy())); let btnFire = false; { const b = document.getElementById('b-fire'); b.addEventListener('pointerdown', e => { e.preventDefault(); sfx.unlock(); if (A.mode !== 'play') start(); else btnFire = true; }); for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => { btnFire = false; }); }
const sb = document.getElementById('b-sound'); sb.addEventListener('click', () => { const v = sb.getAttribute('aria-pressed') !== 'true'; sfx.setOn(v); sfx.unlock(); sb.setAttribute('aria-pressed', String(v)); sb.textContent = v ? 'Sound on' : 'Sound off'; });

// ---------- AI ----------
function think(r, dt) {
  const foes = A.rs.filter(o => o !== r && o.alive); if (!foes.length) return { mx: 0, my: 0 };
  const T = foes.reduce((a, b) => dist(r, a) < dist(r, b) ? a : b), d = dist(r, T), ai = r.ai; ai.t -= dt;
  r.aim = { x: T.x + T.vx * .15, y: T.y + T.vy * .15 }; r.face = T.x >= r.x ? 1 : -1;
  const want = r.st.punch / r.st.pcd > r.st.laser / r.st.lcd * 1.1 ? 60 : Math.min(r.st.range * .7, 240);
  let mx = 0, my = 0;
  if (ai.t <= 0) { ai.t = .6 + Math.random() * .9; ai.strafe = Math.random() < .5 ? -1 : 1; ai.jump = Math.random() < .18; }
  const nx = (T.x - r.x) / (d || 1), ny = (T.y - r.y) / (d || 1);
  const core = A.cores[0]; if (core && dist(r, core) < 380 && r.cores < 3 && d > 120) { const cx = core.x - r.x, cy = core.y - r.y, cd = Math.hypot(cx, cy) || 1; mx = cx / cd; my = cy / cd; }
  else if (d > want + 25) { mx = nx; my = ny; } else if (d < want - 40) { mx = -nx; my = -ny; }
  mx += -ny * ai.strafe * .7; my += nx * ai.strafe * .7;
  if (ai.jump && r.z <= 0) { jump(r); ai.jump = false; }
  if (r.botCharge > 0) { r.botCharge -= dt; r.charge = (r.charge || 0) + dt; if (r.botCharge <= 0) { superBlast(r, r.charge); r.charge = 0; } }
  else if (d > 140 && d < r.st.range * 1.1 && r.lcd <= 0 && Math.random() < dt * .35) r.botCharge = .7 + Math.random() * .6;
  else if (d < r.st.range * .9 && Math.random() < dt * 3.2) shoot(r, r.aim.x, r.aim.y);
  if (d < 64 && Math.random() < dt * 3) punch(r);
  if (r.hp < r.st.hp * .4 && Math.random() < dt * .8) dash(r, -nx, -ny);
  return { mx, my };
}

// ---------- update ----------
function update(dt) {
  const pdt = Math.min(dt, .05); A.shake = Math.max(0, A.shake - dt);
  for (const f of A.fx) { f.life -= dt; f.x += f.vx * dt; f.y += f.vy * dt; f.z = Math.max(0, f.z + f.vz * dt); f.vz -= 500 * dt; } A.fx = A.fx.filter(f => f.life > 0);
  for (const p of A.pops) { p.life -= dt; p.z += 40 * dt; } A.pops = A.pops.filter(p => p.life > 0);
  const gp = readPad();
  if (A.mode === 'play') {
    A.t += pdt;
    // power cores
    A.coreT -= pdt; if (A.coreT <= 0 && A.cores.length < 2) { A.cores.push({ x: 300 + Math.random() * (BW - 600), y: 200 + Math.random() * (BH - 400), ph: Math.random() * 6 }); A.coreT = 7; }
    if (A.t > 25 && !A.items.length && Math.random() < pdt * .08) A.items.push({ x: 300 + Math.random() * (BW - 600), y: 200 + Math.random() * (BH - 400) });
    // player intent
    const p = P();
    if (p.alive) {
      let mx = mvx() + gp.mx, my = mvy() + gp.my; const m = Math.hypot(mx, my); if (m > 1) { mx /= m; my /= m; } p.in = { mx, my };
      if (gp.ax || gp.ay) { p.aim = { x: p.x + gp.ax * 400, y: p.y + gp.ay * 400 }; p.face = gp.ax >= 0 ? 1 : -1; }
      else if (ptr.has) {
        // The cursor sits on the robot's drawn body, which is above its feet. Aim at the ground point under the body, and snap to an enemy when the cursor is on it.
        const half = 95 * A.cam.z, w = unproj(ptr.x, ptr.y + half); let best = null, bd = 1e9;
        for (const o of A.rs) if (o !== p && o.alive) { const sp = proj(o.x, o.y, o.z), d = Math.hypot(ptr.x - sp.x, ptr.y - (sp.y - half)); if (d < 80 * A.cam.z + 20 && d < bd) { bd = d; best = o; } }
        p.aim = best ? { x: best.x, y: best.y } : { x: clamp(w.x, 0, BW), y: clamp(w.y, 0, BH) }; p.face = p.aim.x >= p.x ? 1 : -1; }
      const fireDown = ptr.down || gp.fire || keys['f'] || btnFire;
      if (fireDown) { p.charge = (p.charge || 0) + pdt * (p.od > 0 ? 1.6 : 1); if (p.charge > .3 && p.charge - pdt * 1.6 <= .3) sfx.pull(); if (p.charge > .3 && Math.floor(p.charge * 9) !== Math.floor((p.charge - pdt) * 9)) sfx.charge(Math.min(1, p.charge / 1.3)); }
      else if (p.charge) { if (p.charge < .3) shoot(p, p.aim.x, p.aim.y); else superBlast(p, p.charge); p.charge = 0; }
      if (!p.alive) p.charge = 0;
    }
    for (const r of A.rs) if (r.alive && !r.human) r.in = think(r, pdt);
    for (const r of A.rs) {
      if (!r.alive) continue;
      r.lcd = Math.max(0, r.lcd - pdt); r.pcd = Math.max(0, r.pcd - pdt); r.punchT = Math.max(0, r.punchT - pdt); r.inv = Math.max(0, r.inv - pdt); r.hitT = Math.max(0, r.hitT - pdt); r.flashT = Math.max(0, r.flashT - pdt);
      r.dashCd = Math.max(0, r.dashCd - pdt); r.od = Math.max(0, r.od - pdt); r.recoil = Math.max(0, (r.recoil || 0) - pdt); if (r.od > 0) r.hp = Math.min(r.st.hp, r.hp + 6 * pdt);
      const sp = 235 * r.st.spd * (r.od > 0 ? 1.2 : 1), mx = r.in?.mx || 0, my = r.in?.my || 0;
      if (r.dashT > 0) { r.dashT -= pdt; r.vx = r.dvx; r.vy = r.dvy; } else { r.vx += (mx * sp - r.vx) * Math.min(1, pdt * 9); r.vy += (my * sp - r.vy) * Math.min(1, pdt * 9); }
      r.kx *= Math.pow(.02, pdt); r.ky *= Math.pow(.02, pdt);
      r.x += (r.vx + r.kx) * pdt; r.y += (r.vy + r.ky) * pdt;
      if (r.z > 0 || r.vz > 0) { r.vz -= 1000 * pdt; r.z += r.vz * pdt; if (r.z <= 0) { r.z = 0; r.vz = 0; sfx.land(.4); burst(r.x, r.y, 0, 5, '#8a97a6', 60); } }
      r.x = clamp(r.x, 40, BW - 40); r.y = clamp(r.y, 50, BH - 40);
      for (const k of rocks) if (r.z < 55) { const dx = r.x - k.x, dy = (r.y - k.y), d = Math.hypot(dx, dy), m = k.r + 20; if (d < m) { r.x = k.x + dx / d * m; r.y = k.y + dy / d * m; } }
      for (const o of A.rs) if (o !== r && o.alive) { const d = dist(r, o); if (d < 46 && d > .1) { const push = (46 - d) * .5; r.x += (r.x - o.x) / d * push; r.y += (r.y - o.y) / d * push; } }
      r.roll += (r.vx + r.kx) * pdt / 8 * 57.3 * r.face;
      for (const c of A.cores) if (dist(r, c) < 40) { c.got = true; r.cores++; sfx.grab(); pop(c.x, c.y, 120, 'CORE ' + r.cores + '/3', '#8ff3ff'); burst(c.x, c.y, 40, 14, '#8ff3ff', 120); if (r.cores >= 3) { r.cores = 0; r.od = 9; sfx.win(); pop(r.x, r.y, 230, 'OVERDRIVE', '#ffb454'); } }
      for (const it of A.items) if (dist(r, it) < 40) { it.got = true; r.hp = Math.min(r.st.hp, r.hp + r.st.hp * .4); sfx.grab(); pop(r.x, r.y, 190, '+REPAIR', '#8ff3ff'); for (const k in r.health) r.health[k] = Math.min(100, r.health[k] + 40); }
    }
    A.cores = A.cores.filter(c => !c.got); A.items = A.items.filter(c => !c.got);
    for (const s of A.shots) {
      s.life -= pdt; s.x += s.vx * pdt; s.y += s.vy * pdt;
      for (const k of rocks) if (Math.hypot(s.x - k.x, s.y - k.y) < k.r && s.z < 60 + 1000) { s.life = 0; burst(s.x, s.y, s.z, 6, '#ffb454', 90); sfx.spark(); }
      for (const r of A.rs) if (r !== s.o && r.alive && Math.hypot(s.x - r.x, s.y - r.y) < 26 && r.z < 90) { if (s.hit && s.hit.has(r)) continue; if (damage(r, s.dmg, s.o, 'laser', s.kb || 1)) { if (s.pierce) s.hit.add(r); else s.life = 0; } }
      if (s.x < 0 || s.x > BW || s.y < 0 || s.y > BH) s.life = 0;
    }
    A.shots = A.shots.filter(s => s.life > 0);
  }
  // camera: frame every living robot, zoom out as they spread
  const alive = A.rs.filter(r => r.alive); const list = alive.length ? alive : A.rs;
  if (list.length) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const r of list) { x0 = Math.min(x0, r.x); x1 = Math.max(x1, r.x); y0 = Math.min(y0, r.y); y1 = Math.max(y1, r.y); }
    const padX = 260, padY = 190, z = clamp(Math.min(W / (x1 - x0 + padX * 2), H / ((y1 - y0 + padY * 2) * TILT)), .74, 1.75);
    const tx = clamp((x0 + x1) / 2, W / 2 / z - 30, BW - W / 2 / z + 30), ty = clamp((y0 + y1) / 2, H / 2 / (z * TILT) - 60, BH - H / 2 / (z * TILT) + 60), k = Math.min(1, dt * 3.4);
    A.cam.x += (tx - A.cam.x) * k; A.cam.y += (ty - A.cam.y) * k; A.cam.z += (z - A.cam.z) * k;
  }
  sfx.hum(A.mode === 'play' ? Math.min(1, Math.hypot(P().vx, P().vy) / 300) * .6 : 0);
}

// ---------- drawing ----------
const stars = Array.from({ length: 140 }, (_, i) => [((i * 97.3) % 1) * W, ((i * 53.7) % 1) * H, ((i * 31.1) % 1) * 1.4 + .3, (i * 7.7) % 1]);
function bg() {
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#02030a'); g.addColorStop(1, '#0a1220'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fff'; for (const s of stars) { ctx.globalAlpha = .2 + s[3] * .5; ctx.fillRect(((s[0] - A.cam.x * .04 + W * 4) % W), ((s[1] - A.cam.y * .02 + H * 4) % H), s[2], s[2]); } ctx.globalAlpha = 1;
  const px = 760 - A.cam.x * .06, py = 130 - A.cam.y * .03, pg = ctx.createRadialGradient(px - 30, py - 30, 10, px, py, 120);                  // a distant planet
  pg.addColorStop(0, '#6fb7d9'); pg.addColorStop(.55, '#1c4a72'); pg.addColorStop(1, '#050b14'); ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(px, py, 120, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(143,243,255,.25)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(px, py, 190, 36, -.35, 0, 7); ctx.stroke();
}
function board() {
  const a = proj(0, 0), b = proj(BW, BH), th = 26 * A.cam.z;
  ctx.fillStyle = '#05080d'; ctx.fillRect(a.x, b.y, b.x - a.x, th);                     // platform edge
  const f = ctx.createLinearGradient(0, a.y, 0, b.y); f.addColorStop(0, '#0d1620'); f.addColorStop(1, '#122030'); ctx.fillStyle = f; ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
  ctx.save(); ctx.beginPath(); ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.clip(); ctx.strokeStyle = 'rgba(143,243,255,.09)'; ctx.lineWidth = 1;
  for (let x = 0; x <= BW; x += 100) { const p = proj(x, 0), q = proj(x, BH); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); }
  for (let y = 0; y <= BH; y += 100) { const p = proj(0, y), q = proj(BW, y); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); }
  const c = proj(BW / 2, BH / 2); ctx.strokeStyle = 'rgba(143,243,255,.22)'; ctx.beginPath(); ctx.ellipse(c.x, c.y, 210 * A.cam.z, 210 * A.cam.z * TILT, 0, 0, 7); ctx.stroke(); ctx.restore();
  ctx.strokeStyle = 'rgba(143,243,255,.65)'; ctx.lineWidth = 2; ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
}
function drawRock(k) {
  const p = proj(k.x, k.y), rx = k.r * A.cam.z, ry = rx * TILT, h = 54 * A.cam.z * TILT * 1.3;
  ctx.fillStyle = '#1b2733'; ctx.beginPath(); ctx.ellipse(p.x, p.y, rx, ry, 0, 0, 7); ctx.fill(); ctx.fillRect(p.x - rx, p.y - h, rx * 2, h);
  ctx.strokeStyle = 'rgba(190,215,235,.35)'; ctx.lineWidth = 1; ctx.strokeRect(p.x - rx, p.y - h, rx * 2, h);
  ctx.fillStyle = '#2c3d4e'; ctx.beginPath(); ctx.ellipse(p.x, p.y - h, rx, ry, 0, 0, 7); ctx.fill(); ctx.stroke();
}
function drawBot(r) {
  const s = proj(r.x, r.y, r.z), k = A.cam.z * ROBOT_K;
  ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.beginPath(); ctx.ellipse(proj(r.x, r.y).x, proj(r.x, r.y).y + 2, 26 * A.cam.z * (1 - r.z / 400), 9 * A.cam.z, 0, 0, 7); ctx.fill();
  const spd = Math.hypot(r.vx, r.vy), lean = clamp(r.vx * r.face / 240, -1, 1) * 8, p = { ...poseAt(r.z > 4 ? .5 : 0) };
  p.q = lean; if (r.punchT > 0) { p.a1 = 100; p.a2 = 100; }
  const adx = Math.abs(r.aim.x - r.x) + 40, ady = (r.aim.y - r.y) * .9, want = clamp(Math.atan2(ady, adx) * 180 / Math.PI, -50, 50);
  r.headA = (r.headA || 0) + (want - (r.headA || 0)) * .35; const head = r.headA - (r.recoil ? 5 : 0);
  ctx.save(); ctx.translate(s.x, s.y); ctx.scale(k * r.face, k);
  if (r.dashT > 0) ctx.globalAlpha = .6; if (r.od > 0) { ctx.shadowColor = '#ffb454'; ctx.shadowBlur = 24; } if (r.hitT > 0) ctx.filter = 'brightness(2.2)';
  void spd;
  drawRobot(ctx, { p, wx: 0, wy: -8 * SC, SC, head, roll: r.roll, health: r.health, alpha: r.inv > 0 && !r.human ? .75 : 1, t: A.t, glow: r.lcd > r.st.lcd * .6 });
  ctx.restore();
  if (r.charge > .3) { const f = clamp(r.charge / CHARGE_FULL, 0, 1), hx = s.x + r.face * 8 * k * 3, hy = s.y - 165 * k; ctx.save(); ctx.globalCompositeOperation = 'lighter'; const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, (14 + 34 * f) * A.cam.z); g.addColorStop(0, f >= 1 ? 'rgba(255,245,220,.95)' : 'rgba(255,200,120,.85)'); g.addColorStop(1, 'rgba(255,120,60,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(hx, hy, (14 + 34 * f) * A.cam.z, 0, 7); ctx.fill(); ctx.restore();
    ctx.strokeStyle = f >= 1 ? '#fff3d6' : '#ffb454'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(s.x, s.y - 90 * k, (40 + 8 * Math.sin(A.t * 30)) * A.cam.z * f + 8, 0, 7); ctx.stroke(); }
  const bw = 50 * A.cam.z, bx = s.x - bw / 2, by = s.y - 170 * k - 12; ctx.fillStyle = 'rgba(190,215,235,.15)'; ctx.fillRect(bx, by, bw, 4);
  ctx.fillStyle = r.human ? '#8ff3ff' : '#ff9b9b'; ctx.fillRect(bx, by, bw * clamp(r.hp / r.st.hp, 0, 1), 4);
  ctx.font = '9px ui-monospace,Consolas,monospace'; ctx.textAlign = 'center'; ctx.fillStyle = r.od > 0 ? '#ffb454' : '#8a97a6'; ctx.fillText(r.name + (r.od > 0 ? '  OVERDRIVE' : r.cores ? '  ' + '◆'.repeat(r.cores) : ''), s.x, by - 4);
}
function draw() {
  ctx.save(); if (A.shake > 0) ctx.translate((Math.random() - .5) * 20 * A.shake, (Math.random() - .5) * 20 * A.shake);
  bg(); board();
  for (const c of A.cores) { const s = proj(c.x, c.y, 20 + Math.sin(A.t * 3 + c.ph) * 8); ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(A.t * 2); ctx.fillStyle = '#8ff3ff'; ctx.shadowColor = '#8ff3ff'; ctx.shadowBlur = 16; const q = 9 * A.cam.z; ctx.fillRect(-q, -q, q * 2, q * 2); ctx.restore(); }
  for (const it of A.items) { const s = proj(it.x, it.y, 18); ctx.fillStyle = '#4fdc90'; ctx.shadowColor = '#4fdc90'; ctx.shadowBlur = 12; const q = 8 * A.cam.z; ctx.fillRect(s.x - q, s.y - q / 3, q * 2, q * 2 / 3); ctx.fillRect(s.x - q / 3, s.y - q, q * 2 / 3, q * 2); ctx.shadowBlur = 0; }
  const draws = [...rocks.map(k => ({ y: k.y, f: () => drawRock(k) })), ...A.rs.filter(r => r.alive).map(r => ({ y: r.y, f: () => drawBot(r) }))].sort((a, b) => a.y - b.y); for (const d of draws) d.f();
  for (const s of A.shots) { const p = proj(s.x, s.y, s.z), q = proj(s.x - s.vx * (s.pierce ? .09 : .035), s.y - s.vy * (s.pierce ? .09 : .035), s.z); ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(255,107,107,.4)'; ctx.lineWidth = (s.w || (s.big ? 10 : 6)) * A.cam.z; if (s.pierce) ctx.strokeStyle = 'rgba(255,180,84,.55)'; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(p.x, p.y); ctx.stroke(); ctx.strokeStyle = s.pierce ? '#fff3d6' : '#fff'; ctx.lineWidth = (s.pierce ? s.w * .35 : s.big ? 3 : 2) * A.cam.z; ctx.stroke(); }
  for (const f of A.fx) { const p = proj(f.x, f.y, f.z); ctx.globalAlpha = clamp(f.life * 1.6, 0, 1); ctx.fillStyle = f.col; ctx.fillRect(p.x, p.y, 3, 3); } ctx.globalAlpha = 1;
  ctx.textAlign = 'center'; ctx.font = '600 12px ui-monospace,Consolas,monospace'; for (const q of A.pops) { const p = proj(q.x, q.y, q.z); ctx.globalAlpha = clamp(q.life * 1.5, 0, 1); ctx.fillStyle = q.col; ctx.fillText(q.text, p.x, p.y); } ctx.globalAlpha = 1;
  ctx.restore();
  // crosshair for the mouse
  if (A.mode === 'play' && ptr.has && !pad.on) { ctx.strokeStyle = 'rgba(255,155,155,.85)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(ptr.x, ptr.y, 9, 0, 7); ctx.moveTo(ptr.x - 15, ptr.y); ctx.lineTo(ptr.x - 5, ptr.y); ctx.moveTo(ptr.x + 5, ptr.y); ctx.lineTo(ptr.x + 15, ptr.y); ctx.moveTo(ptr.x, ptr.y - 15); ctx.lineTo(ptr.x, ptr.y - 5); ctx.moveTo(ptr.x, ptr.y + 5); ctx.lineTo(ptr.x, ptr.y + 15); ctx.stroke(); }
  // HUD
  ctx.textAlign = 'left'; ctx.font = '600 13px ui-monospace,Consolas,monospace'; ctx.fillStyle = '#eef3f7'; ctx.fillText(`ZOOM ${A.cam.z.toFixed(2)}x   ALIVE ${A.rs.filter(r => r.alive).length}/${A.rs.length}   WINS ${A.wins}`, 20, 28);
  ctx.fillStyle = '#8a97a6'; ctx.font = '11px ui-monospace,Consolas,monospace'; ctx.fillText(pad.on ? 'CONTROLLER CONNECTED' : 'KEYBOARD + MOUSE', 20, 46);
  const p = P(); if (p) { const bx = 20, by = H - 44, bw = 220; ctx.fillStyle = 'rgba(190,215,235,.14)'; ctx.fillRect(bx, by, bw, 8); ctx.fillStyle = p.hp / p.st.hp > .3 ? '#8ff3ff' : '#ff6b6b'; ctx.fillRect(bx, by, bw * clamp(p.hp / p.st.hp, 0, 1), 8);
    ctx.fillStyle = '#8a97a6'; ctx.fillText(`HULL ${Math.max(0, Math.round(p.hp))}/${Math.round(p.st.hp)}`, bx, by - 6); ctx.fillStyle = 'rgba(190,215,235,.14)'; ctx.fillRect(bx, by + 14, bw, 4); ctx.fillStyle = p.dashCd > 0 ? '#ffb454' : '#8ff3ff'; ctx.fillRect(bx, by + 14, bw * (1 - p.dashCd / (1.4 / p.st.dash)), 4); ctx.fillText('DASH', bx + bw + 8, by + 19);
    const cf = clamp((p.charge || 0) / CHARGE_FULL, 0, 1); ctx.fillStyle = 'rgba(190,215,235,.14)'; ctx.fillRect(bx, by + 26, bw, 6); ctx.fillStyle = cf >= 1 ? '#fff3d6' : (p.charge || 0) > .3 ? '#ffb454' : '#6b7a8a'; ctx.fillRect(bx, by + 26, bw * cf, 6); ctx.fillStyle = cf >= 1 ? '#ffb454' : '#8a97a6'; ctx.fillText(cf >= 1 ? 'SUPER BLAST READY: RELEASE' : 'HOLD FIRE TO CHARGE', bx + bw + 8, by + 32); }
  if (A.mode !== 'play') {
    ctx.fillStyle = 'rgba(4,6,10,.62)'; ctx.fillRect(0, 0, W, H); ctx.textAlign = 'center'; ctx.fillStyle = '#eef3f7'; ctx.font = '400 56px "Bodoni 72",Didot,Georgia,serif';
    ctx.fillText(A.mode === 'ready' ? 'RAVEN-1 Arena' : A.winner === P() ? 'Last one standing' : 'Knocked out', W / 2, H / 2 - 10); ctx.fillStyle = '#8ff3ff'; ctx.font = '12px ui-monospace,Consolas,monospace';
    ctx.fillText(A.mode === 'ready' ? 'CLICK OR PRESS A TO FIGHT  ·  BUILD YOUR ROBOT BELOW' : 'CLICK OR PRESS A FOR A REMATCH  ·  SWAP PARTS BELOW FIRST', W / 2, H / 2 + 28);
  }
}

// ---------- garage ----------
const gEl = document.getElementById('garage');
// ---- saved robot: signed-in players keep their build at users/{uid}/robot/main (rules: /firestore.rules)
let acct = { user: null, note: 'Sign in with Google to keep your robot on every device.', ok: false }, saveTimer = 0;
async function saveCloud() {
  if (!acct.user) return;
  try { const c = await cloud(); await c.F.setDoc(c.F.doc(c.db, 'users', acct.user.uid, 'robot', 'main'), { head: build.head, torso: build.torso, arms: build.arms, legs: build.legs, updatedAt: c.F.serverTimestamp() }); acct.note = 'Robot saved to your profile.'; acct.ok = true; }
  catch (e) { console.warn('Arena: could not save the robot', e); acct.note = 'Could not save to your profile just now. Your build is kept on this device.'; acct.ok = false; }
  renderGarage();
}
const queueSave = () => { if (!acct.user) return; clearTimeout(saveTimer); saveTimer = setTimeout(saveCloud, 700); };
onUser(async u => {
  acct.user = u;
  if (!u) { acct.note = 'Sign in with Google to keep your robot on every device.'; acct.ok = false; renderGarage(); return; }
  acct.note = 'Loading your robot...'; acct.ok = false; renderGarage();
  try {
    const c = await cloud(), snap = await c.F.getDoc(c.F.doc(c.db, 'users', u.uid, 'robot', 'main'));
    if (snap.exists()) { const d = snap.data(), b = { head: d.head, torso: d.torso, arms: d.arms, legs: d.legs }; if (valid(b)) { build = b; saveBuild(build); acct.note = 'Your saved robot is loaded.'; acct.ok = true; renderGarage(); return; } }
    await saveCloud();
  } catch (e) { console.warn('Arena: could not load the robot', e); acct.note = 'Could not reach your profile just now. Playing with the build on this device.'; renderGarage(); }
});

function renderGarage() {
  const c = cost(build), st = stats(build), left = BUDGET - c;
  gEl.innerHTML = `<p class="gar-note${acct.ok ? ' ok' : ''}"><span>${acct.user ? (acct.user.displayName || 'Signed in') + ': ' : ''}${acct.note}</span>${acct.user ? '' : '<button type="button" class="btn small" data-signin="1">Sign in with Google</button>'}</p>`
  gEl.innerHTML += `<div class="gar-head"><div><span class="mono">Chassis power</span><b>${c} / ${BUDGET}</b></div><div class="pw"><i style="width:${Math.min(100, c / BUDGET * 100)}%"></i></div><span class="mono">${left} left</span></div>
  <div class="gar-body"><div class="gar-slots">${SLOTS.map(s => `<fieldset><legend class="mono">${SLOT_NAME[s]}</legend>${inSlot(s).map(p => {
    const cur = build[s] === p.id, can = cur || c - byId[build[s]].cost + p.cost <= BUDGET;
    return `<button type="button" class="part${cur ? ' on' : ''}${can ? '' : ' no'}" data-s="${s}" data-p="${p.id}" ${can ? '' : 'aria-disabled="true"'}><b>${p.name}</b><em>${p.cost}</em><small>${p.desc}</small></button>`;
  }).join('')}</fieldset>`).join('')}</div>
  <div class="gar-stats"><span class="mono">Your robot</span>${bars(st).map(([n, v]) => `<div class="bar"><span>${n}</span><i><u style="width:${Math.round(v * 100)}%"></u></i></div>`).join('')}
  <div class="bots"><span class="mono">Bots</span>${[1, 2, 3].map(n => `<button type="button" class="chip${A.bots === n ? ' on' : ''}" data-b="${n}">${n}</button>`).join('')}</div>
  <p class="note">Every chassis has the same ${BUDGET} points. A part that is strong costs more, and heavy parts slow you down, so a top part in one slot means less in the others.</p></div></div>`;
}
gEl.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.p) { if (b.getAttribute('aria-disabled')) { sfx.alarm(); return; } build = { ...build, [b.dataset.s]: b.dataset.p }; saveBuild(build); queueSave(); sfx.blip(); }
  if (b.dataset.signin) { askSignIn(); return; }
  if (b.dataset.b) A.bots = +b.dataset.b; renderGarage();
});
renderGarage();

// ---------- loop ----------
let last = 0, visible = true; new IntersectionObserver(e => { visible = e[0].isIntersecting; }, { threshold: .1 }).observe(cv);
A.rs = [makeRobot(build, 'You', true, 360, 450, 190), makeRobot(build, 'Bot', false, 940, 450, 0)];
function frame(ms) { requestAnimationFrame(frame); const dt = Math.min(.05, (ms - last) / 1000 || 0); last = ms; if (!visible || document.hidden) { sfx.hum(0); return; } update(dt); draw(); }
requestAnimationFrame(frame);
window.__arena = A; void BODY; void rad;
