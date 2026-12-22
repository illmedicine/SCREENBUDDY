// RAVEN-1 Moon Pit. A 2D climbing and balance game. World units are cm with y up; drawn at SC px per cm.
// Low gravity, an inverted-pendulum balance model, crumbling and moving ledges, and arms that hang and pull him up.
import { R, rad, clamp, poseAt, HANG, lerpPose, skeleton, drawRobot, newHealth, hurt, legsFactor, armsWork, isDown, hudSchematic, renderTable, PARTS, sfx } from './rr-common.js';

const cv = document.getElementById('pit'), ctx = cv.getContext('2d');
const W = 960, H = 540, SC = 1.35, WW = W / SC, G = 450, GOAL = 2800;
const tableEl = document.getElementById('repair');
const BOX_H = [147, 100, 80, 32], BOX_W = [13, 16, 18, 50];
const at = (arr, u) => { const i = Math.min(2, Math.floor(u)), f = u - i; return arr[i] + (arr[i + 1] - arr[i]) * f; };
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// ---------- level ----------
let plats = [], solids = [];
function jag(w, h, r) {                                   // a rocky outline, in local px, y down from top-left
  const pts = [], n = Math.max(4, Math.round(w / 22)); for (let i = 0; i <= n; i++) pts.push([w * i / n, (i === 0 || i === n ? 0 : r() * 3)]);
  for (let i = n; i >= 0; i--) pts.push([w * i / n, h * (.78 + r() * .22) + (i === 0 || i === n ? -h * .15 : 0)]); return pts;
}
function build(seed) {
  const r = rng(seed); plats = [];
  const add = (kind, l, w, t, h, extra = {}) => { const p = { kind, l, r: l + w, t, b: t - h, dx: 0, dy: 0, poly: jag(w * SC, h * SC, r), crumble: 0, fall: false, ...extra }; p.bl = p.l; p.bt = p.t; plats.push(p); return p; };
  add('rock', 0, WW, 0, 260);
  let x = WW / 2, y = 0, n = 0, prev = plats[0], lastCr = -9;
  while (y < GOAL - 160) {
    const band = y < 800 ? 1 : y < 1700 ? 2 : y < 2500 ? 3 : 4;
    const big = band === 4 && n % 2 === 1;
    const dy = big ? 170 + r() * 42 : band === 1 ? 55 + r() * 35 : band === 2 ? 70 + r() * 45 : 80 + r() * 45;
    y += dy; n++;
    let w = 92 + r() * 78, h = 26 + r() * 22; if (big) w = 120 + r() * 60;
    let kind = 'rock', xc;
    if (big) {                                            // a ledge up a sheer face: he has to hang from it and pull himself up
      const e = prev.l + 12 + r() * Math.max(10, prev.r - prev.l - 24), right = r() < .5;
      let l = right ? e + 18 : e - 18 - w; if (l < 6 || l + w > WW - 6) l = right ? e - 18 - w : e + 18;   // flip sides near a wall
      if (l < 6 || l + w > WW - 6) { l = clamp(l, 6, WW - 6 - w); }
      prev = add(band === 4 && r() < .5 ? 'rig' : 'rock', l, w, y, h); x = l + w / 2; continue;
    }
    xc = clamp(x + (r() - .5) * 2 * (band === 1 ? 170 : 220), w / 2 + 8, WW - w / 2 - 8);
    const roll = r();
    if (band === 1) kind = roll < .3 && n > 2 && n - lastCr > 2 ? 'crumble' : 'rock';
    else if (band === 2) kind = roll < .55 ? 'debris' : roll < .78 ? 'rock' : (n - lastCr > 2 ? 'crumble' : 'rock');
    else if (band === 3) kind = roll < .3 ? 'conveyor' : roll < .55 ? 'rig' : roll < .8 && xc > 240 && xc < 470 ? 'tunnel' : (n - lastCr > 2 ? 'crumble' : 'rock');
    else kind = roll < .45 ? 'rig' : roll < .7 ? 'rock' : (n - lastCr > 2 ? 'crumble' : 'debris');
    if (kind === 'crumble') lastCr = n;
    const l = xc - w / 2;
    if (kind === 'debris') { const horiz = r() < .6; const p = add('debris', l, w, y, h, { amp: 40 + r() * 50, per: 5 + r() * 3, ph: r() * 6, horiz }); prev = p; x = xc; continue; }
    if (kind === 'conveyor') { prev = add('conveyor', l, w, y, h + 4, { cvx: (r() < .5 ? -1 : 1) * 70 }); x = xc; continue; }
    if (kind === 'tunnel') {
      const tw = 200 + r() * 20, tl = clamp(xc - tw / 2, 10, WW - 10 - tw), dir = tl + tw / 2 > prev.l + (prev.r - prev.l) / 2 ? 1 : -1;
      const nextC = tl + tw / 2 + dir * (tw / 2 + 55);
      if (nextC < 60 || nextC > WW - 60) { prev = add('rock', l, w, y, h); x = xc; continue; }
      const t = add('rock', tl, tw, y, h + 6), low = r() < .5 ? 56 : 106;
      t.ceil = { kind: 'ceil', l: tl + 52, r: tl + tw - 52, b: y + low, t: y + low + 36, poly: null, dx: 0, dy: 0 }; t.ceil.poly = jag((tw - 104) * SC, 36 * SC, r); t.low = low; t.tunnel = true; plats.push(t.ceil);
      y += 85; const w2 = 90 + r() * 40; prev = add('rock', clamp(nextC - w2 / 2, 8, WW - 8 - w2), w2, y, 28); x = nextC; n++; continue;
    }
    prev = add(kind, l, w, y, h); x = xc;
  }
  y += 100; prev = add('rim', WW / 2 - 140, 280, y, 40); GOALY = y;
}
let GOALY = GOAL;

// ---------- state ----------
const S = { mode: 'ready', t: 0, x: WW / 2, y: 0, vx: 0, vy: 0, face: 1, u: 0, st: 'ground', ground: null, coyote: 0, usedDouble: false, flip: -1, flipDone: false,
  phi: 0, om: 0, stamina: 1, grab: false, pullT: 0, hang: null, tumbleT: 0, tumbleDir: 1, cam: 120, head: 0, roll: 0, shake: 0, inv: 0,
  health: newHealth(), flash: null, flashT: 0, parts: [], pops: [], clicks: 0, lastClick: 0, jumpAt: -9, jumpHeld: false, alarmT: 0, flips: 0, falls: 0, best: +(localStorage.getItem('rr_pit_best') || 0), maxY: 0, wasHangable: 0, noGrab: 0 };
const input = { left: false, right: false, sq: false, lay: false, ptrU: 0, tx: null, pwx: null, psy: null };
const HOOK_RANGE = 380;
const refresh = () => renderTable(tableEl, S.health);

function reset(seed = 7) {
  build(seed); Object.assign(S, { mode: 'play', t: 0, x: WW / 2, y: 0, vx: 0, vy: 0, face: 1, u: 0, st: 'ground', ground: plats[0], usedDouble: false, flip: -1, phi: 0, om: 0, stamina: 1, grab: false, hang: null,
    tumbleT: 0, cam: 120, head: 0, shake: 0, inv: 0, health: newHealth(), flash: null, parts: [], pops: [], flips: 0, falls: 0, maxY: 0, noGrab: 0, hook: null, hookCd: 0, dashT: 0, dashCd: 0, wall: 0, hookMiss: null }); input.tx = null; refresh(); sfx.blip();
}
const burst = (x, y, n, col, v = 150) => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, s = 20 + Math.random() * v; S.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s + 30, life: .4 + Math.random() * .6, col }); } };
const pop = (text, col = '#ff9b9b') => S.pops.push({ text, x: S.x, y: S.y + 190, life: 1.8, col });
function harm(part, pct) {
  const key = part === 'arm' || part === 'leg' ? part + (Math.random() < .5 ? 'R' : 'L') : part;
  const r = hurt(S.health, key, pct); S.flash = key; S.flashT = 1.2;
  pop(`${PARTS[key].name.toUpperCase()}  -${r.lost.toFixed(0)}%  -$${r.cost.toFixed(0)}  (new: $${r.replace})`, r.broken ? '#ff6b6b' : '#ffb454');
  if (r.broken) { sfx.partBreak(); pop(`${PARTS[key].name.toUpperCase()} DESTROYED`, '#ff6b6b'); } else { sfx.clang(); sfx.spark(); }
  refresh(); if (isDown(S.health) && S.mode === 'play') { S.mode = 'over'; sfx.over(); }
}

// ---------- geometry helpers ----------
const boxW = () => at(BOX_W, S.st === 'tumble' ? 3 : S.u), boxH = () => at(BOX_H, S.st === 'tumble' ? 3 : S.u);
const sx = x => x * SC, sy = y => H * .6 - (y - S.cam) * SC;
const solidsList = () => { const a = []; for (const p of plats) a.push(p); a.push({ kind: 'wall', l: -400, r: 0, b: -2000, t: 9000, dx: 0, dy: 0 }, { kind: 'wall', l: WW, r: WW + 400, b: -2000, t: 9000, dx: 0, dy: 0 }); return a; };
const overlapX = (s, hw) => S.x + hw > s.l && S.x - hw < s.r;

// ---------- input ----------
const toWorld = e => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * WW, y: (e.clientY - r.top) / r.height * H }; };
function aim(e) { const p = toWorld(e); input.tx = p.x; input.pwx = p.x; input.psy = p.y; input.ptrU = e.pointerType === 'touch' ? 0 : clamp((p.y / H - .6) / .34, 0, 1) * 3; }
cv.addEventListener('pointermove', aim);
cv.addEventListener('pointerdown', e => { aim(e); if (e.button === 2) { fireHook(); return; } cv.focus({ preventScroll: true }); jumpPress(); });
addEventListener('pointerup', e => { if (e.button === 2) S.grab = false; else if (S.jumpHeld) { S.jumpHeld = false; if (S.vy > 140 && S.t - S.jumpAt < .35 && !S.usedDouble) S.vy *= .62; } });
cv.addEventListener('pointerleave', () => { input.ptrU = 0; });
cv.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(k) && document.activeElement === cv) e.preventDefault();
  if (k === 'a' || k === 'arrowleft') input.left = true; if (k === 'd' || k === 'arrowright') input.right = true;
  if (k === 's' || k === 'arrowdown') input.sq = true; if (k === 'l') input.lay = true;
  if (k === 'shift' && !e.repeat) dash(); if ((k === 'e' || k === 'q') && !e.repeat) fireHook();
  if ((k === 'w' || k === 'arrowup' || k === ' ') && !e.repeat) jumpPress();
});
addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  if (k === 'a' || k === 'arrowleft') input.left = false; if (k === 'd' || k === 'arrowright') input.right = false;
  if (k === 's' || k === 'arrowdown') input.sq = false; if (k === 'l') input.lay = false; if (k === 'shift' || k === 'e') S.grab = false;
});
const hold = (id, down, up) => { const b = document.getElementById(id); b.addEventListener('pointerdown', e => { e.preventDefault(); down(); }); for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, up); };
hold('b-jump', jumpPress, () => {}); hold('b-hook', fireHook, () => {}); hold('b-dash', dash, () => {});
hold('b-squat', () => { input.sq = true; }, () => { input.sq = false; }); hold('b-lay', () => { input.lay = true; }, () => { input.lay = false; });
const sb = document.getElementById('b-sound'); sb.addEventListener('click', () => { const v = sb.getAttribute('aria-pressed') !== 'true'; sfx.setOn(v); sfx.unlock(); sb.setAttribute('aria-pressed', String(v)); sb.textContent = v ? 'Sound on' : 'Sound off'; });

function jumpPress() {
  sfx.unlock();
  if (S.mode !== 'play') { reset(); return; }
  if (S.st === 'hang') { startPull(); return; }
  if (S.st === 'reel') { releaseHook(); return; }
  if (S.st === 'air' && S.wall) { wallJump(); return; }
  if (S.st === 'tumble' || S.st === 'pull') return;
  const now = S.t; S.clicks = now - S.lastClick < .38 ? S.clicks + 1 : 1; S.lastClick = now;
  const power = legsFactor(S.health);
  if (S.clicks === 1) {
    if (!(S.st === 'ground' || S.coyote > 0)) S.jumpBuf = .15;
    if (S.st === 'ground' || S.coyote > 0) { S.vy = (340 + (S.u > .5 ? 150 * Math.min(1, (S.u - .5) / .5) : 0)) * power; S.st = 'air'; S.ground = null; S.coyote = 0; S.usedDouble = false; S.jumpAt = S.t; S.jumpHeld = true; S.om += (Math.random() - .5) * .8; sfx.jump(); burst(S.x, S.y, 6, '#8a97a6', 60); }
  } else if (S.clicks === 2) {
    if (S.st === 'air' && !S.usedDouble) { S.vy = 310 * power; S.usedDouble = true; S.jumpHeld = false; sfx.doubleJump(); burst(S.x, S.y, 10, '#8ff3ff', 90); }
  } else if (S.clicks === 3) {
    if (S.st === 'air' && S.flip < 0) { S.flip = 0; S.flipDone = false; S.vy = Math.max(S.vy, 330) * Math.max(.7, power); sfx.flip(); }
  }
}
function wallJump() {
  const side = S.wall; S.vy = 335 * legsFactor(S.health); S.vx = -side * 230; S.face = -side; S.wall = 0; S.usedDouble = false; S.noGrab = .25; S.clicks = 1; S.lastClick = S.t;
  sfx.jump(); burst(S.x + side * 8, S.y + 60, 8, '#8a97a6', 70); S.om = 0;
}
function dash() {
  if (S.mode !== 'play' || S.dashCd > 0 || (S.st !== 'ground' && S.st !== 'air')) return;
  const dir = input.right ? 1 : input.left ? -1 : S.face; S.dashT = .17; S.dashDir = dir; S.face = dir; S.dashCd = .9; sfx.flip(); burst(S.x, S.y + 40, 10, '#8ff3ff', 90);
}
function fireHook() {
  sfx.unlock();
  if (S.mode !== 'play' || S.hookCd > 0 || S.st === 'tumble' || S.st === 'pull' || S.st === 'reel') return;
  if (armsWork(S.health) === 0) { pop('NO ARMS TO FIRE THE HOOK', '#ffb454'); S.hookCd = .6; return; }
  const ox = S.x, oy = S.y + 110;
  const ax = input.pwx != null ? input.pwx : S.x + S.face * 60, ay = input.psy != null ? S.cam + (H * .6 - input.psy) / SC : S.y + 220;
  let dx = ax - ox, dy = ay - oy; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
  let hit = null;
  for (let s = 8; s <= HOOK_RANGE && !hit; s += 3) {
    const px = ox + dx * s, py = oy + dy * s; if (px < 0 || px > WW) break;
    for (const p of plats) { if (p.kind === 'ceil' || p === S.ground) continue; if (px >= p.l && px <= p.r && py <= p.t && py >= p.b) { hit = { p, px, py }; break; } }
  }
  if (!hit) {                                              // aim assist: snap to a ledge corner the line passes close to
    let best = null;
    for (const p of plats) { if (p.kind === 'ceil' || p === S.ground) continue; for (const cx of [p.l, p.r]) {
      const tt = clamp((cx - ox) * dx + (p.t - oy) * dy, 0, HOOK_RANGE), d = Math.hypot(ox + dx * tt - cx, oy + dy * tt - p.t);
      if (d < 48 && (!best || d < best.d)) best = { p, cx, d }; } }
    if (best) hit = { p: best.p, px: best.cx, py: best.p.t - 1, corner: true, cx: best.cx };
  }
  if (!hit) { S.hookMiss = { ox, oy, x: ox + dx * HOOK_RANGE * .8, y: oy + dy * HOOK_RANGE * .8, t: .3 }; S.hookCd = .45; sfx.blip(); return; }
  const p = hit.p, nearEdge = Math.min(hit.px - p.l, p.r - hit.px);
  let kind = 'side', dxx, dyy, cx = 0, side = 0;
  if (!hit.corner && (hit.py > p.t - 16 || (hit.py <= p.b + 3 && nearEdge > 30))) { kind = 'top'; dxx = hit.px; dyy = p.t; }
  else { cx = hit.corner ? hit.cx : (hit.px - p.l < p.r - hit.px ? p.l : p.r); side = cx === p.l ? 1 : -1; dxx = cx - side * 16; dyy = p.t - 150; }
  S.hook = { kind, p, tipx: hit.px, tipy: kind === 'top' ? p.t : hit.py, dx: dxx, dy: dyy, cx, side, t: 0 };
  S.st = 'reel'; S.ground = null; S.vx = S.vy = 0; S.flip = -1; S.usedDouble = false; sfx.grab(); sfx.pull();
}
function releaseHook() {
  const h = S.hook; S.hook = null; S.hookCd = .7; if (S.st !== 'reel') return; S.st = 'air'; S.noGrab = .12;
  if (h) { const dx = h.dx - S.x, dy = h.dy - S.y, d = Math.hypot(dx, dy) || 1; S.vx = dx / d * 160; S.vy = clamp(dy / d * 420, -200, 460); }
}
function finishReel() {
  const h = S.hook; S.hook = null; S.hookCd = .7;
  if (h.kind === 'top') { S.st = 'ground'; S.ground = h.p; S.x = h.dx; S.y = h.p.t; S.vx = S.vy = 0; S.phi = S.om = 0; sfx.land(.4); burst(S.x, S.y, 6, '#8a97a6', 50); }
  else { S.st = 'hang'; S.hang = { p: h.p, cx: h.cx }; S.hangT = 0; S.face = h.side; S.phi = S.om = 0; sfx.grab(); }
}
function startPull() {
  if (S.st !== 'hang') return; const work = armsWork(S.health); if (!work) return;
  S.st = 'pull'; S.pullT = 0; S.pullDur = work === 2 ? .75 : 1.25; sfx.pull();
}

// ---------- update ----------
function update(dt) {
  S.shake = Math.max(0, S.shake - dt); S.inv = Math.max(0, S.inv - dt); S.flashT = Math.max(0, S.flashT - dt); if (S.flashT <= 0) S.flash = null; S.noGrab = Math.max(0, S.noGrab - dt); S.jumpBuf = Math.max(0, (S.jumpBuf || 0) - dt); S.hookCd = Math.max(0, S.hookCd - dt); S.dashCd = Math.max(0, S.dashCd - dt); if (S.hookMiss) { S.hookMiss.t -= dt; if (S.hookMiss.t <= 0) S.hookMiss = null; }
  for (const q of S.parts) { q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vy -= 300 * dt; } S.parts = S.parts.filter(q => q.life > 0);
  for (const q of S.pops) { q.life -= dt; q.y += 14 * dt; } S.pops = S.pops.filter(q => q.life > 0);
  S.cam += ((S.y + 70) - S.cam) * Math.min(1, dt * 3.2); S.cam = Math.max(S.cam, 175);
  sfx.hum(S.mode === 'play' ? Math.min(1, Math.abs(S.vx) / 220 + (S.st === 'pull' ? .5 : 0)) : 0);
  if (S.mode !== 'play') return;
  S.t += dt;
  // moving and falling ledges
  for (const p of plats) {
    if (p.kind === 'debris') {
      const k = Math.sin(S.t * 6.283 / p.per + p.ph) * p.amp, nl = p.horiz ? p.bl + k : p.bl, nt = p.horiz ? p.bt : p.bt + k * .6;
      p.dx = nl - p.l; p.dy = nt - p.t; p.r += p.dx; p.l = nl; p.b += p.dy; p.t = nt;
    } else if (p.fall) { p.vy = (p.vy || 0) - G * 1.4 * dt; p.dx = 0; p.dy = p.vy * dt; p.t += p.dy; p.b += p.dy; }
    else if (p.kind === 'crumble' && p.crumble > 0 && S.ground !== p) { p.crumble = Math.max(0, p.crumble - dt * .5); }
  }
  plats = plats.filter(p => !(p.fall && p.t < S.cam - 900));
  const sol = solidsList();
  // ---- balance and posture
  const hanging = S.st === 'hang' || S.st === 'pull' || S.st === 'reel';
  const uWant = S.st === 'tumble' ? 3 : hanging ? 0 : S.st === 'air' ? (S.flip >= 0 ? 1.2 : .5) : Math.max(input.lay ? 3 : 0, input.sq ? 1 : 0, input.ptrU);
  const du = uWant - S.u; S.u += du * Math.min(1, dt * (uWant > S.u ? 13 : 10)); if (Math.abs(du) > .8 && S.st === 'ground') S.om += (Math.random() - .5) * .25;
  if (!hanging && S.st !== 'tumble') {
    const gain = (.45 + .55 * S.health.torso / 100) * (.45 + .55 * ((S.health.legR + S.health.legL) / 200)) * (S.st === 'air' ? .25 : 1.05);
    const unst = at([8, 5, 2.5, 0], S.u);
    // drive towards the pointer
    let tx = input.tx; if (input.left) tx = S.x - 120; if (input.right) tx = S.x + 120; if (input.left || input.right) input.tx = null; else if (tx === null) tx = S.x;
    let ax = 0; const dead = 6;
    if (S.st !== 'air' || true) { const e = tx - S.x; ax = Math.abs(e) < dead ? -2.6 * S.vx : clamp(5 * e - 2.4 * S.vx, -420, 420); }
    if (S.st === 'air') ax *= .9; if (S.u > 2) ax *= .35;
    if (S.st === 'ground' && S.ground && S.ground.cvx) S.vx += (S.ground.cvx - S.vx) * Math.min(1, dt * 1.2);
    S.vx = clamp(S.vx + ax * dt, -230, 230);
    if (Math.abs(tx - S.x) > 10) S.face = tx > S.x ? 1 : -1;
    const al = unst * Math.sin(S.phi) - 62 * gain * S.phi - 10 * gain * S.om - .004 * ax * S.face * Math.cos(S.phi) * 1;
    S.om += al * dt; S.phi += S.om * dt;
    if (S.ground && S.ground.kind === 'crumble' && S.ground.crumble > 0) S.om += (Math.random() - .5) * 2.2 * dt * 10;
    if (Math.abs(S.phi) > rad(64) && S.st !== 'air') startTumble();
    S.roll += S.vx * dt / (R) * 57.3;
  } else if (hanging) { S.phi += (0 - S.phi) * Math.min(1, dt * 6); S.om = 0; }
  // ---- states
  if (S.st === 'tumble') {
    S.tumbleT -= dt; S.phi += (S.tumbleDir * rad(84) - S.phi) * Math.min(1, dt * 7); S.vx *= Math.pow(.2, dt);
    if (S.tumbleT <= 0) { S.st = 'ground'; S.phi = 0; S.om = 0; }
  }
  if (S.st === 'reel') {
    const h = S.hook; h.t += dt;
    if (h.t > .09) {
      const work = armsWork(S.health), sp = work === 2 ? 470 : 300, dx = h.dx - S.x, dy = h.dy - S.y, d = Math.hypot(dx, dy);
      if (d < 16) finishReel(); else if (h.t > 2.2) releaseHook(); else { const st = Math.min(d, sp * dt); S.x += dx / d * st; S.y += dy / d * st; S.x = clamp(S.x, 14, WW - 14); }
    }
  } else if (S.st === 'hang') {
    const work = armsWork(S.health); S.hangT = (S.hangT || 0) + dt; S.stamina -= dt * (.08 * (work === 2 ? 1 : 2.2)); if (work === 0) S.stamina = 0; if (S.hangT > .22 && !input.sq) startPull();
    const c = S.hang; S.x = c.cx - S.face * 16; S.y = c.p.t - 150; S.vx = S.vy = 0;
    if (S.st === 'hang' && (input.sq || S.stamina <= 0)) { S.st = 'air'; S.vx = 0; S.vy = 0; S.noGrab = .5; S.hang = null; pop(S.stamina <= 0 ? 'GRIP LOST' : 'LET GO', '#ffb454'); }
  } else if (S.st === 'pull') {
    S.pullT += dt / S.pullDur; const f = clamp(S.pullT, 0, 1), c = S.hang, e = f * f * (3 - 2 * f), ex = clamp((f - .35) / .65, 0, 1), ee = ex * ex * (3 - 2 * ex);
    S.y = c.p.t - 150 + 150 * e; S.x = (c.cx - S.face * 16) + S.face * (16 + 22) * ee;
    if (S.pullT >= 1) { S.st = 'ground'; S.ground = c.p; S.y = c.p.t; S.x = c.cx + S.face * 22; S.vx = 0; S.vy = 0; S.hang = null; S.stamina = Math.min(1, S.stamina + .3); sfx.land(.4); }
  } else if (S.st === 'ground' || S.st === 'air' || S.st === 'tumble') {
    if (S.dashT > 0) { S.dashT -= dt; S.vx = S.dashDir * 560; if (S.st === 'air') S.vy = Math.max(S.vy, 0) * .0; }
    const hw = boxW(), h = boxH(), sub = 2, sdt = dt / sub;
    for (let i = 0; i < sub; i++) {
      const g = S.ground;
      if (S.st === 'ground' && g) { S.x += g.dx || 0; S.y = g.t; }
      if (S.st === 'air') S.vy -= G * sdt;
      const px = S.x, py = S.y;
      S.x += S.vx * sdt;
      for (const s of sol) {
        if (s.kind !== 'wall' && s.kind !== 'ceil') continue;
        if (S.y + .5 < s.t && S.y + h > s.b + .5 && S.x + hw > s.l && S.x - hw < s.r) { if (S.x < (s.l + s.r) / 2) { S.x = s.l - hw; } else S.x = s.r + hw; S.vx = 0; S.om += (Math.random() - .5) * .2; }
      }
      if (S.st === 'air') {
        S.y += S.vy * sdt;
        for (const s of sol) {
          if (!(S.x + hw > s.l && S.x - hw < s.r)) continue;
          if (S.vy <= 0 && py >= s.t - 1.5 && S.y <= s.t) { S.y = s.t; landed(s); break; }
          if ((s.kind === 'wall' || s.kind === 'ceil') && S.vy > 0 && py + h <= s.b + 1.5 && S.y + h >= s.b) { S.y = s.b - h; if (S.vy > 120) { harm('head', 4 + S.vy / 60); S.shake = .15; } S.vy = -20; }
        }
      } else if (S.st === 'ground' && g) {
        if (!(S.x + hw > g.l && S.x - hw < g.r) || g.fall) { S.st = 'air'; S.ground = null; S.coyote = .1; S.usedDouble = false; S.vy = (g.dy || 0) / sdt * .3; }
      }
    }
    if (S.st === 'ground' && S.ground) { const g = S.ground; if (g.kind === 'crumble' && !g.fall) { if (g.crumble === 0) sfx.crumble(); g.crumble += dt; if (g.crumble > .75) { g.fall = true; g.vy = 0; S.st = 'air'; S.ground = null; S.coyote = .06; S.usedDouble = false; } } if (g.kind === 'rim') win(); }
    S.coyote = Math.max(0, S.coyote - dt);
    S.wall = 0; if (S.st === 'air') { const hwx = boxW(); if (S.x - hwx <= 1.5) S.wall = -1; else if (S.x + hwx >= WW - 1.5) S.wall = 1; if (S.wall && S.vy < -110) { S.vy = -110; if (Math.random() < dt * 14) burst(S.x + S.wall * 8, S.y + 80, 1, '#8a97a6', 20); } }
    if (S.st === 'air' && S.flip >= 0) { S.flip += 360 / .85 * dt; if (S.flip >= 360 && !S.flipDone) { S.flipDone = true; S.flip = -1; S.flips++; sfx.flipOk(); pop('BACKFLIP', '#8ff3ff'); } }
    // auto-balance wobble in the air from momentum already in S.om
    // grab a ledge: hands reach up past the head, facing direction only
    if (S.st === 'air' && S.noGrab <= 0 && (S.grab || !input.sq) && armsWork(S.health) > 0) {
      const handY = S.y + 150;
      for (const s of plats) {
        if (s.kind === 'ceil' || s.kind === 'wall') continue;
        for (const side of [S.face, -S.face]) {
          const cx = side > 0 ? s.l : s.r, near = Math.abs((S.x + side * 16) - cx) < 34 && (side > 0 ? S.x < s.l + 4 : S.x > s.r - 4), vertOk = Math.abs(handY - s.t) < 50 && S.y < s.t - 40;
          if (near && vertOk) { S.face = side; S.st = 'hang'; S.hang = { p: s, cx }; S.hangT = 0; S.flip = -1; S.vx = S.vy = 0; S.phi = 0; S.om = 0; sfx.grab(); burst(cx, s.t, 6, '#ffd9b8', 50); break; }
        }
        if (S.st === 'hang') break;
      }
    }
  }
  S.maxY = Math.max(S.maxY, S.y);
  // fall: below the pit floor can't happen; deaths come from damage
  const worst = Math.min(...Object.values(S.health)); S.alarmT -= dt;
  if (worst <= 30 && worst > 0 && S.alarmT <= 0) { sfx.alarm(); S.alarmT = 1.8; }
  if (worst < 35 && Math.random() < dt * 4) { burst(S.x, S.y + 60, 3, '#ffd9b8', 60); if (Math.random() < .3) sfx.spark(); }
}
function landed(s) {
  const v = -S.vy; S.vy = 0; S.st = 'ground'; S.ground = s; S.usedDouble = false; S.coyote = 0; sfx.land(clamp(v / 500, .3, 1)); burst(S.x, S.y, 8, '#8a97a6', 60); S.jumpHeld = false;
  if (S.jumpBuf > 0 && S.flip < 0) { S.jumpBuf = 0; S.vy = (340 + (S.u > .7 ? 110 : 0)) * legsFactor(S.health); S.st = 'air'; S.ground = null; S.usedDouble = false; S.jumpAt = S.t; sfx.jump(); return; }
  if (S.flip >= 0 && S.flip < 320) { S.flip = -1; pop('BAD LANDING', '#ff9b9b'); harm('head', 8); startTumble(); return; }
  S.flip = -1;
  if (v > 150) S.om += (Math.random() < .5 ? -1 : 1) * clamp(v - 200, 0, 800) * .003;
  if (v > 520) { harm('leg', (v - 520) / 9); if (v > 800) harm('torso', (v - 800) / 18); S.shake = .25; if (v > 780) startTumble(); }
  if (s.kind === 'crumble') { }
}
function startTumble() {
  if (S.st === 'tumble') return; S.st = 'tumble'; S.tumbleT = 1.5; S.tumbleDir = S.phi >= 0 ? 1 : -1; S.vx += S.tumbleDir * S.face * 60; sfx.tumble(); S.shake = .2;
  harm(Math.random() < .5 ? 'arm' : 'head', 6); pop('TUMBLE', '#ffb454');
}
function win() {
  if (S.mode !== 'play') return; S.mode = 'won'; sfx.win(); if (!S.best || S.t < S.best) { S.best = S.t; localStorage.setItem('rr_pit_best', String(S.t)); }
}

// ---------- drawing ----------
const ICE = '#8ff3ff', bgR = rng(99), stars = Array.from({ length: 90 }, () => [bgR() * W, bgR() * 340, bgR() * 1.4 + .3, bgR()]), silh = Array.from({ length: 22 }, () => ({ x: bgR() * WW, y: bgR() * GOAL, w: 30 + bgR() * 80, h: 60 + bgR() * 160, d: .3 + bgR() * .4 }));
function drawBg() {
  const g = ctx.createLinearGradient(0, 0, 0, H); const alt = clamp(S.cam / GOALY, 0, 1);
  g.addColorStop(0, `rgb(${4 + alt * 6},${6 + alt * 10},${12 + alt * 26})`); g.addColorStop(1, `rgb(${8 + alt * 8},${12 + alt * 12},${20 + alt * 18})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  if (alt > .55) { ctx.fillStyle = '#fff'; for (const s of stars) { ctx.globalAlpha = (alt - .55) * 2.2 * (.4 + s[3] * .6); ctx.fillRect(s[0], s[1], s[2], s[2]); } ctx.globalAlpha = 1; }
  // far pit silhouettes (parallax) and mining rigs
  for (const s of silh) {
    const py = H * .6 - (s.y - S.cam * s.d) * SC * s.d - 200; if (py < -300 || py > H + 100) continue;
    ctx.fillStyle = `rgba(20,30,40,${.5 + s.d * .5})`; ctx.beginPath(); ctx.moveTo(sx(s.x), py + s.h * .6); ctx.lineTo(sx(s.x) + s.w * .4, py); ctx.lineTo(sx(s.x) + s.w, py + s.h * .6); ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(190,215,235,.06)'; ctx.lineWidth = 1;
  for (let yy = Math.floor((S.cam - 300) / 100) * 100; yy < S.cam + 300; yy += 100) { if (yy < 1700 || yy > 2500) continue; const y0 = sy(yy); ctx.beginPath(); ctx.moveTo(W * .15, y0); ctx.lineTo(W * .85, y0); ctx.moveTo(W * .15, y0); ctx.lineTo(W * .15 + 40, y0 - 100 * SC); ctx.moveTo(W * .85, y0); ctx.lineTo(W * .85 - 40, y0 - 100 * SC); ctx.stroke(); }
  // pit walls
  const wl = ctx.createLinearGradient(0, 0, 70, 0); wl.addColorStop(0, 'rgba(0,0,0,.65)'); wl.addColorStop(1, 'transparent'); ctx.fillStyle = wl; ctx.fillRect(0, 0, 70, H);
  const wr = ctx.createLinearGradient(W, 0, W - 70, 0); wr.addColorStop(0, 'rgba(0,0,0,.65)'); wr.addColorStop(1, 'transparent'); ctx.fillStyle = wr; ctx.fillRect(W - 70, 0, 70, H);
}
function drawPlat(p) {
  const x = sx(p.l), y = sy(p.t), w = (p.r - p.l) * SC, h = (p.t - p.b) * SC; if (y > H + 60 || y + h < -60) return;
  ctx.save(); ctx.translate(x, y);
  if (p.kind === 'crumble' && p.crumble > 0 && !p.fall) ctx.translate((Math.random() - .5) * 3, (Math.random() - .5) * 2);
  const poly = () => { ctx.beginPath(); p.poly.forEach(([a, b], i) => i ? ctx.lineTo(a, b) : ctx.moveTo(a, b)); ctx.closePath(); };
  const body = { rock: ['#161e27', '#34465a'], rim: ['#102a30', ICE], debris: ['#10161d', '#4a5a6c'], crumble: ['#1a1d20', '#ffb454'], conveyor: ['#12181f', '#ffb454'], rig: ['#0f161d', '#9fb6c8'], ceil: ['#0e141a', '#34465a'] }[p.kind] || ['#161e27', '#34465a'];
  poly(); ctx.fillStyle = body[0]; ctx.fill(); ctx.strokeStyle = body[1]; ctx.lineWidth = p.kind === 'rim' ? 2 : 1.3; ctx.stroke();
  if (p.kind === 'ceil') { ctx.beginPath(); ctx.moveTo(0, h); for (let i = 0; i <= 6; i++) { ctx.lineTo(w * i / 6, h + (i % 2 ? 7 : 0)); } ctx.strokeStyle = body[1]; ctx.stroke(); }
  if (p.kind === 'crumble') { ctx.strokeStyle = 'rgba(255,180,84,.7)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(w * .25, 2); ctx.lineTo(w * .32, h * .4); ctx.lineTo(w * .26, h * .7); ctx.moveTo(w * .66, 2); ctx.lineTo(w * .6, h * .5); ctx.lineTo(w * .7, h * .8); ctx.stroke(); }
  if (p.kind === 'rock' || p.kind === 'rim') { ctx.strokeStyle = 'rgba(143,243,255,.5)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(2, .5); ctx.lineTo(w - 2, .5); ctx.stroke(); }
  if (p.kind === 'rig') { ctx.strokeStyle = 'rgba(159,182,200,.45)'; ctx.lineWidth = 1; for (let i = 0; i < w; i += 22) { ctx.beginPath(); ctx.moveTo(i, 2); ctx.lineTo(i + 22, h * .8); ctx.moveTo(i + 22, 2); ctx.lineTo(i, h * .8); ctx.stroke(); } ctx.strokeStyle = 'rgba(255,107,107,.7)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, 1); ctx.lineTo(10, 1); ctx.moveTo(w - 10, 1); ctx.lineTo(w, 1); ctx.stroke(); }
  if (p.kind === 'conveyor') { ctx.fillStyle = 'rgba(255,180,84,.85)'; const off = (S.t * p.cvx * SC) % 24; for (let i = -24; i < w + 24; i += 24) { const cx = i + off; if (cx < 4 || cx > w - 8) continue; ctx.beginPath(); const d = Math.sign(p.cvx); ctx.moveTo(cx, 5); ctx.lineTo(cx + 6 * d, 8); ctx.lineTo(cx, 11); ctx.fill(); } }
  if (p.kind === 'debris') { ctx.fillStyle = 'rgba(143,243,255,.5)'; ctx.fillRect(w * .5 - 2, h - 5, 4, 2); }
  ctx.restore();
  if (p.tunnel) { /* ceiling is its own piece */ }
}
function drawRobotNow() {
  const feetX = sx(S.x), feetY = sy(S.y);
  let p, rot = S.phi, head = S.head;
  if (S.st === 'hang') { p = { ...HANG }; rot = Math.sin(S.t * 2.2) * .04; }
  else if (S.st === 'reel') { p = { ...HANG }; rot = 0; }
  else if (S.st === 'pull') { const f = clamp(S.pullT, 0, 1); p = lerpPose(HANG, poseAt(0), f * f * (3 - 2 * f)); rot = 0; }
  else p = poseAt(S.u);
  ctx.save(); ctx.translate(feetX, feetY); ctx.scale(S.face, 1);
  if (S.flip >= 0) { ctx.translate(0, -62 * SC); ctx.rotate(-rad(S.flip)); ctx.translate(0, 62 * SC); }
  ctx.rotate(rot);
  drawRobot(ctx, { p, wx: 0, wy: -R * SC, SC, head, roll: S.roll, health: S.health, alpha: S.inv > 0 && Math.floor(S.inv * 14) % 2 ? .4 : 1, t: S.t });
  ctx.restore();
}
function drawHook() {
  const h = S.hook, m = S.hookMiss; ctx.lineCap = 'round';
  if (h) {
    const f = clamp(h.t / .09, 0, 1), x0 = sx(S.x), y0 = sy(S.y + 110), x1 = sx(S.x + (h.tipx - S.x) * f), y1 = sy(S.y + 110 + (h.tipy - S.y - 110) * f);
    ctx.strokeStyle = 'rgba(255,180,84,.45)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.strokeStyle = '#ffd9a8'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#ffb454'; ctx.beginPath(); ctx.arc(x1, y1, 4, 0, 7); ctx.fill();
  } else if (m) { ctx.globalAlpha = clamp(m.t * 3, 0, 1); ctx.strokeStyle = '#ffd9a8'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(sx(m.ox), sy(m.oy)); ctx.lineTo(sx(m.x), sy(m.y)); ctx.stroke(); ctx.globalAlpha = 1; }
}
function hud() {
  ctx.fillStyle = '#eef3f7'; ctx.font = '600 15px ui-monospace,Consolas,monospace'; ctx.textAlign = 'left'; ctx.fillText(`${Math.max(0, S.y / 100).toFixed(1)} m`, 24, 34);
  ctx.fillStyle = '#8a97a6'; ctx.font = '11px ui-monospace,Consolas,monospace'; ctx.fillText(`RIM AT ${(GOALY / 100).toFixed(0)} m   TIME ${S.t.toFixed(1)}s   BEST ${S.best ? S.best.toFixed(1) + 's' : '--'}`, 24, 52);
  ctx.fillStyle = 'rgba(190,215,235,.15)'; ctx.fillRect(24, 62, 140, 5); ctx.fillStyle = ICE; ctx.fillRect(24, 62, 140 * clamp(S.maxY / GOALY, 0, 1), 5);
  // balance gauge
  const bx = 24, by = 90, bw = 140; ctx.fillStyle = '#8a97a6'; ctx.fillText('BALANCE', bx, by - 6);
  ctx.fillStyle = 'rgba(190,215,235,.12)'; ctx.fillRect(bx, by, bw, 6); ctx.fillStyle = 'rgba(255,107,107,.35)'; ctx.fillRect(bx, by, bw * .12, 6); ctx.fillRect(bx + bw * .88, by, bw * .12, 6);
  const m = clamp(S.phi / rad(55), -1, 1), bad = Math.abs(S.phi) > rad(30); ctx.fillStyle = bad ? '#ff6b6b' : ICE; ctx.fillRect(bx + bw / 2 + m * bw / 2 - 2, by - 3, 4, 12);
  if (S.st === 'hang' || S.st === 'pull') { ctx.fillStyle = '#8a97a6'; ctx.fillText('GRIP', bx, by + 26); ctx.fillStyle = 'rgba(190,215,235,.12)'; ctx.fillRect(bx, by + 32, bw, 6); ctx.fillStyle = S.stamina > .3 ? '#ffb454' : '#ff6b6b'; ctx.fillRect(bx, by + 32, bw * clamp(S.stamina, 0, 1), 6); }
  const bar = (label, v, y) => { ctx.fillStyle = '#8a97a6'; ctx.fillText(label, bx, y); ctx.fillStyle = 'rgba(190,215,235,.12)'; ctx.fillRect(bx + 44, y - 8, 96, 5); ctx.fillStyle = v >= 1 ? ICE : '#ffb454'; ctx.fillRect(bx + 44, y - 8, 96 * clamp(v, 0, 1), 5); };
  bar('HOOK', 1 - S.hookCd / .7, by + 52); bar('DASH', 1 - S.dashCd / .9, by + 68);
  hudSchematic(ctx, W - 96, 12, S.health, performance.now() / 1000, S.flash);
  ctx.fillStyle = 'rgba(138,151,166,.8)'; ctx.textAlign = 'center'; ctx.font = '11px ui-monospace,Consolas,monospace';
  if (S.st === 'air' && !S.grab) ctx.fillText('Reach a ledge and he grabs it. Right-click or E fires the hook. Shift dashes.', W / 2, H - 14);
  else if (S.st === 'hang') ctx.fillText('Pulling up...  hold S to let go', W / 2, H - 14);
}
function banner(a, b) {
  ctx.fillStyle = 'rgba(4,6,10,.66)'; ctx.fillRect(0, 0, W, H); ctx.textAlign = 'center';
  ctx.fillStyle = '#eef3f7'; ctx.font = '400 56px "Bodoni 72",Didot,Georgia,serif'; ctx.fillText(a, W / 2, H / 2 - 10);
  ctx.fillStyle = ICE; ctx.font = '12px ui-monospace,Consolas,monospace'; ctx.fillText(b, W / 2, H / 2 + 28);
}
function draw() {
  ctx.save(); if (S.shake > 0) ctx.translate((Math.random() - .5) * 36 * S.shake, (Math.random() - .5) * 36 * S.shake);
  drawBg(); for (const p of plats) if (p.kind !== 'ceil') drawPlat(p); drawRobotNow(); drawHook(); for (const p of plats) if (p.kind === 'ceil') drawPlat(p);
  for (const q of S.parts) { ctx.globalAlpha = clamp(q.life, 0, 1); ctx.fillStyle = q.col; ctx.fillRect(sx(q.x), sy(q.y), 3, 3); } ctx.globalAlpha = 1;
  ctx.restore(); hud();
  ctx.textAlign = 'center'; ctx.font = '600 12px ui-monospace,Consolas,monospace';
  for (const q of S.pops) { ctx.globalAlpha = clamp(q.life, 0, 1); ctx.fillStyle = q.col; ctx.fillText(q.text, clamp(sx(q.x), 200, W - 220), sy(q.y)); } ctx.globalAlpha = 1;
  const bill = Object.keys(PARTS).reduce((s, n) => s + (100 - S.health[n]) / 100 * PARTS[n].cost, 0).toFixed(0);
  if (S.mode === 'ready') banner('Moon Pit', 'CLICK TO START  ·  CLIMB OUT  ·  BALANCE  ·  GRAB LEDGES');
  if (S.mode === 'over') banner('Systems down', `REACHED ${(S.maxY / 100).toFixed(1)} m  ·  REPAIR BILL $${bill}  ·  CLICK TO RETRY`);
  if (S.mode === 'won') banner('Out of the pit', `${S.t.toFixed(1)} s  ·  REPAIR BILL $${bill}  ·  CLICK TO CLIMB AGAIN`);
}

// ---------- loop ----------
build(7);
let last = 0, visible = true; new IntersectionObserver(e => { visible = e[0].isIntersecting; }, { threshold: .1 }).observe(cv);
function frame(ms) { requestAnimationFrame(frame); const dt = Math.min(.033, (ms - last) / 1000 || 0); last = ms; if (!visible || document.hidden) { sfx.hum(0); return; } update(dt); draw(); }
refresh(); requestAnimationFrame(frame);
window.__pit = S; window.__pitStep = dt => update(dt); window.__pitInput = input; window.__pitDraw = () => draw(); window.__pitReset = reset; window.__pitPlats = () => plats;
