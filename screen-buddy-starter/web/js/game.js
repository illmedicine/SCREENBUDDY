// RAVEN-1 Run. One-player runner. He always faces right; the world scrolls left.
// Click = jump, double click = double jump, triple click = backflip. Pointer height = stand, squat, sit, lay.
import { R, rad, clamp, poseAt, skeleton, partPoints, drawRobot, newHealth, hurt, legsFactor, isDown, hudSchematic, renderTable, PARTS, sfx } from './rr-common.js';

const cv = document.getElementById('game'), ctx = cv.getContext('2d');
const W = 960, H = 420, SC = 1.55, FLOOR = 362;
const tableEl = document.getElementById('repair');

const S = { mode: 'ready', t: 0, speed: 250, dist: 0, score: 0, hi: +(localStorage.getItem('rr_hi') || 0), inv: 0, shake: 0,
  bx: 190, bxGoal: 190, lift: 0, vy: 0, u: 0, roll: 0, head: 0, headGoal: 0, headHold: 0, cool: 0, beam: null,
  flip: -1, flipDone: false, usedDouble: false, clicks: 0, lastClick: 0, alarmT: 0,
  obs: [], parts: [], pops: [], nextSpawn: 520, floorX: 0, kills: 0, flips: 0, health: newHealth(), flash: null, flashT: 0 };
const input = { sq: false, lay: false, left: false, right: false, ptrU: 0 };
const X_MIN = 90, X_MAX = 520;
const refreshTable = () => renderTable(tableEl, S.health);

// ---------- geometry ----------
const poseNow = () => poseAt(S.u);
const wheelY = () => FLOOR - R * SC - S.lift * SC;
function pivot(k) { return { x: (k.hip.x + k.sh.x) / 2, y: (k.hip.y + k.sh.y) / 2 }; }
const rot = (p, c, a) => ({ x: c.x + (p.x - c.x) * Math.cos(a) - (p.y - c.y) * Math.sin(a), y: c.y + (p.x - c.x) * Math.sin(a) + (p.y - c.y) * Math.cos(a) });
function bodyPoints() {
  const p = S.lift > .5 ? poseAt(.5) : poseNow(), k = skeleton(p, S.bx, wheelY(), SC, S.head), pts = partPoints(k, SC);
  if (S.flip >= 0) { const c = pivot(k), a = -rad(S.flip); for (const n in pts) pts[n] = pts[n].map(q => rot(q, c, a)); }
  return pts;
}

// ---------- obstacles ----------
const TYPES = {
  crate:   { w: 26, yb: 0,   h: 34, shoot: true,  dmg: 20 },
  barrier: { w: 18, yb: 0,   h: 44, shoot: false, dmg: 24 },
  drone:   { w: 28, yb: 114, h: 24, shoot: true,  dmg: 26 },
  beam:    { w: 74, yb: 108, h: 12, shoot: false, dmg: 30 },
  lowbar:  { w: 64, yb: 36,  h: 12, shoot: false, dmg: 24 },
};
const spawn = (kind, x) => S.obs.push({ kind, ...TYPES[kind], x, ph: Math.random() * 6 });
function obsRect(o) { const yb = o.yb + (o.kind === 'drone' ? Math.sin(S.t * 3 + o.ph) * 5 : 0); return { l: o.x, r: o.x + o.w * SC, t: FLOOR - (yb + o.h) * SC, b: FLOOR - yb * SC }; }
function pickKind() {
  const r = Math.random(), late = S.dist > 150;
  if (r < .26) return 'crate'; if (r < .46) return 'barrier'; if (r < .68) return 'drone'; if (r < (late ? .84 : 1)) return 'beam'; return 'lowbar';
}
function maybeSpawn(dt) {
  S.nextSpawn -= S.speed * dt * SC;
  if (S.nextSpawn <= 0) {
    const k = pickKind(), x = W + 40; spawn(k, x);
    if (S.dist > 500 && Math.random() < .2) spawn(k === 'crate' ? 'drone' : 'crate', x + (80 + Math.random() * 50) * SC);
    S.nextSpawn = (S.speed * (.95 + Math.random() * .7) + 90) * SC * (S.dist < 150 ? 1.25 : 1);
  }
}

// ---------- effects ----------
const burst = (x, y, n, col, v = 240) => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, s = 60 + Math.random() * v; S.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, life: .4 + Math.random() * .6, col }); } };
const pop = (text, x, y, col = '#ff9b9b') => S.pops.push({ text, x, y, life: 1.6, col });

// ---------- actions ----------
function start() {
  Object.assign(S, { mode: 'play', t: 0, speed: 250, dist: 0, score: 0, inv: 0, shake: 0, lift: 0, vy: 0, u: 0, cool: 0, beam: null, flip: -1, usedDouble: false,
    obs: [], parts: [], pops: [], nextSpawn: 520, kills: 0, flips: 0, health: newHealth(), flash: null }); refreshTable(); sfx.blip();
}
function jumpPress() {
  sfx.unlock();
  if (S.mode !== 'play') { if (S.mode !== 'ready' || true) start(); return; }
  const now = performance.now() / 1000; S.clicks = now - S.lastClick < .38 ? S.clicks + 1 : 1; S.lastClick = now;
  const power = legsFactor(S.health);
  if (S.clicks === 1) { if (S.lift <= .5) { S.vy = 440 * power; S.usedDouble = false; sfx.jump(); } }
  else if (S.clicks === 2) { if (!S.usedDouble && (S.lift > .5 || S.vy > 0)) { S.vy = 400 * power; S.usedDouble = true; sfx.doubleJump(); burst(S.bx, FLOOR - S.lift * SC, 10, '#8ff3ff', 120); } }
  else if (S.clicks === 3) { if (S.lift > .5 && S.flip < 0) { S.flip = 0; S.flipDone = false; S.vy = Math.max(S.vy, 430 * power); sfx.flip(); } }
}
function fire() {
  sfx.unlock();
  if (S.mode !== 'play' || S.cool > 0) return;
  if (S.health.head <= 0) { pop('HEAD OFFLINE', S.bx, FLOOR - 160 * SC, '#ffb454'); sfx.blip(); S.cool = .4; return; }
  S.cool = .5; sfx.laser();
  const k = skeleton(S.lift > .5 ? poseAt(.5) : poseNow(), S.bx, wheelY(), SC, 0), c = k.cam;
  let tgt = null;
  for (const o of S.obs) { if (!o.shoot) continue; const r = obsRect(o); if (r.l > c.x + 20 && r.l < W - 10 && (!tgt || r.l < tgt.l)) tgt = r; }
  let dx = 1, dy = 0; if (tgt) { dx = (tgt.l + tgt.r) / 2 - c.x; dy = (tgt.t + tgt.b) / 2 - c.y; }
  const ang = clamp(Math.atan2(dy, dx) * 180 / Math.PI, -40, 38); S.headGoal = ang; S.headHold = .35;
  const k2 = skeleton(S.lift > .5 ? poseAt(.5) : poseNow(), S.bx, wheelY(), SC, ang), c2 = k2.cam, a = rad(ang), ux = Math.cos(a), uy = Math.sin(a);
  let hit = null, len = W - c2.x + 40;
  for (let d = 0; d < W; d += 3) {
    const px = c2.x + ux * d, py = c2.y + uy * d; if (py > FLOOR) { len = d; break; }
    const o = S.obs.find(o => { const r = obsRect(o); return px > r.l && px < r.r && py > r.t && py < r.b; }); if (o) { hit = o; len = d; break; }
  }
  S.beam = { x: c2.x, y: c2.y, ex: c2.x + ux * len, ey: c2.y + uy * len, life: .14 };
  if (hit) {
    if (hit.shoot) { S.obs.splice(S.obs.indexOf(hit), 1); S.score += 25; S.kills++; burst(S.beam.ex, S.beam.ey, 26, '#ffb454'); S.shake = .12; sfx.boom(); pop('+25', S.beam.ex, S.beam.ey - 14, '#ffb454'); }
    else { burst(S.beam.ex, S.beam.ey, 8, '#8ff3ff'); sfx.clang(); }
  }
}
function damageAt(partName, o) {
  const side = Math.random() < .5 ? 'R' : 'L';
  const key = partName === 'head' || partName === 'torso' ? partName : (partName.startsWith('arm') ? 'arm' : 'leg') + side;
  const r = hurt(S.health, key, o.dmg + Math.random() * 8);
  S.flash = key; S.flashT = 1.2;
  pop(`${PARTS[key].name.toUpperCase()}  -${r.lost.toFixed(0)}%  -$${r.cost.toFixed(0)}  (new: $${r.replace})`, clamp(S.bx, 150, W - 190), FLOOR - 190 * SC * .62, r.broken ? '#ff6b6b' : '#ffb454');
  if (r.broken) { sfx.partBreak(); pop(`${PARTS[key].name.toUpperCase()} DESTROYED`, clamp(S.bx, 150, W - 190), FLOOR - 190 * SC * .62 - 18, '#ff6b6b'); } else { sfx.clang(); sfx.spark(); }
  refreshTable();
}

// ---------- input ----------
const toGame = e => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H }; };
function aimPointer(e) {
  const p = toGame(e); S.bxGoal = clamp(p.x, X_MIN, X_MAX);
  input.ptrU = e.pointerType === 'touch' ? 0 : clamp((p.y / H - .56) / .4, 0, 1) * 3;      // pointer height: stand -> squat -> sit -> lay
}
cv.addEventListener('pointermove', aimPointer);
cv.addEventListener('pointerdown', e => { aimPointer(e); if (e.button === 2) { fire(); return; } cv.focus({ preventScroll: true }); jumpPress(); });
cv.addEventListener('pointerleave', () => { input.ptrU = 0; });
cv.addEventListener('contextmenu', e => { e.preventDefault(); fire(); });
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(k) && document.activeElement === cv) e.preventDefault();
  if (k === 'a' || k === 'arrowleft') input.left = true; if (k === 'd' || k === 'arrowright') input.right = true;
  if (k === 's' || k === 'arrowdown') input.sq = true; if (k === 'l' || k === 'shift') input.lay = true;
  if ((k === 'w' || k === 'arrowup') && !e.repeat) jumpPress();
  if ((k === ' ' || k === 'f') && !e.repeat && (document.activeElement === cv || k === 'f')) { if (S.mode !== 'play') start(); else fire(); }
});
addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  if (k === 'a' || k === 'arrowleft') input.left = false; if (k === 'd' || k === 'arrowright') input.right = false;
  if (k === 's' || k === 'arrowdown') input.sq = false; if (k === 'l' || k === 'shift') input.lay = false;
});
const hold = (id, down, up) => { const b = document.getElementById(id); b.addEventListener('pointerdown', e => { e.preventDefault(); down(); }); for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, up); };
hold('b-jump', jumpPress, () => {}); hold('b-laser', () => { if (S.mode !== 'play') start(); else fire(); }, () => {});
hold('b-squat', () => { input.sq = true; }, () => { input.sq = false; }); hold('b-lay', () => { input.lay = true; }, () => { input.lay = false; });
const sb = document.getElementById('b-sound'); sb.addEventListener('click', () => { const v = sb.getAttribute('aria-pressed') !== 'true'; sfx.setOn(v); sfx.unlock(); sb.setAttribute('aria-pressed', String(v)); sb.textContent = v ? 'Sound on' : 'Sound off'; });

// ---------- update ----------
function update(dt) {
  S.floorX = (S.floorX + S.speed * SC * dt) % 80;
  S.cool = Math.max(0, S.cool - dt); S.inv = Math.max(0, S.inv - dt); S.shake = Math.max(0, S.shake - dt); S.flashT = Math.max(0, S.flashT - dt); if (S.flashT <= 0) S.flash = null;
  if (input.left) S.bxGoal -= 520 * dt; if (input.right) S.bxGoal += 520 * dt;
  const uWant = S.lift > .5 ? .5 : Math.max(input.lay ? 3 : 0, input.sq ? 1 : 0, input.ptrU);
  S.u += (uWant - S.u) * Math.min(1, dt * (uWant > S.u ? 15 : 11));
  S.bxGoal = clamp(S.bxGoal, X_MIN + 95 * clamp((S.u - 1.5) / 1.5, 0, 1), X_MAX);
  const d = S.bxGoal - S.bx, st = d * Math.min(1, dt * 16); S.bx += st; S.roll += st / (R * SC) * 57.3;
  if (S.lift > 0 || S.vy > 0) {
    const was = S.lift; S.vy -= 1350 * dt; S.lift += S.vy * dt;
    if (S.flip >= 0) {
      S.flip += 360 / .62 * dt;
      if (S.flip >= 360 && !S.flipDone) { S.flipDone = true; S.flip = -1; S.flips++; S.score += 50; sfx.flipOk(); pop('BACKFLIP +50', S.bx, FLOOR - 170 * SC * .8, '#8ff3ff'); }
    }
    if (S.lift <= 0) {
      S.lift = 0; const v = -S.vy; S.vy = 0; sfx.land(clamp(v / 500, .3, 1)); burst(S.bx, FLOOR, 6, '#8a97a6', 70);
      if (S.flip >= 0 && S.flip < 330) {       // landed mid-flip
        S.flip = -1; pop('BAD LANDING', S.bx, FLOOR - 190 * SC * .62, '#ff9b9b'); damageAt('head', { dmg: 8 }); damageAt('torso', { dmg: 6 }); S.shake = .25;
      } else S.flip = -1;
      void was;
    }
  }
  S.headHold -= dt; if (S.headHold <= 0) S.headGoal = 0; S.head += (S.headGoal - S.head) * Math.min(1, dt * 22);
  if (S.beam) { S.beam.life -= dt; if (S.beam.life <= 0) S.beam = null; }
  for (const p of S.parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 500 * dt; } S.parts = S.parts.filter(p => p.life > 0);
  for (const p of S.pops) { p.life -= dt; p.y -= 18 * dt; } S.pops = S.pops.filter(p => p.life > 0);
  sfx.hum(S.mode === 'play' ? S.speed / 560 : 0);
  if (S.mode !== 'play') return;
  S.t += dt; S.speed = Math.min(560, 250 + S.dist * .045); S.dist += S.speed * dt / 100; S.score += S.speed * dt / 100;
  maybeSpawn(dt);
  for (const o of S.obs) o.x -= S.speed * SC * dt; S.obs = S.obs.filter(o => o.x + o.w * SC > -40);
  // sparks and alarm from damaged parts
  const worst = Math.min(...Object.values(S.health)); S.alarmT -= dt;
  if (worst <= 30 && worst > 0 && S.alarmT <= 0) { sfx.alarm(); S.alarmT = 1.6; }
  if (worst < 35 && Math.random() < dt * 5) { const pts = bodyPoints(), names = Object.keys(pts).filter(n => S.health[n] < 35), n = names[(Math.random() * names.length) | 0]; if (n) { const q = pts[n][(Math.random() * pts[n].length) | 0]; burst(q.x, q.y, 3, '#ffd9b8', 90); if (Math.random() < .35) sfx.spark(); } }
  // collisions: any sample point of any part touching an obstacle
  if (S.inv <= 0) {
    const pts = bodyPoints();
    outer: for (const o of S.obs) {
      const r = obsRect(o);
      for (const n in pts) for (const q of pts[n]) if (q.x > r.l - 4 && q.x < r.r + 4 && q.y > r.t - 4 && q.y < r.b + 4) {
        S.inv = 1.2; S.shake = .3; burst(q.x, q.y, 22, '#ff6b6b'); damageAt(n, o); S.obs.splice(S.obs.indexOf(o), 1);
        if (isDown(S.health)) { S.mode = 'over'; sfx.over(); const sc = Math.floor(S.score); if (sc > S.hi) { S.hi = sc; localStorage.setItem('rr_hi', String(sc)); } }
        break outer;
      }
    }
  }
}

// ---------- drawing ----------
const ICE = '#8ff3ff';
function drawObstacle(o) {
  const r = obsRect(o), w = r.r - r.l, h = r.b - r.t; ctx.save();
  const stripes = (dir) => { ctx.save(); ctx.beginPath(); ctx.rect(r.l, r.t, w, h); ctx.clip(); ctx.strokeStyle = 'rgba(255,107,107,.85)'; ctx.lineWidth = 5;
    for (let i = -Math.max(w, h); i < Math.max(w, h) + w; i += 16) { ctx.beginPath(); if (dir) { ctx.moveTo(r.l + i, r.b); ctx.lineTo(r.l + i + h, r.t); } else { ctx.moveTo(r.l, r.t + i + w); ctx.lineTo(r.r, r.t + i); } ctx.stroke(); } ctx.restore(); };
  if (o.kind === 'crate') {
    ctx.fillStyle = 'rgba(255,180,84,.12)'; ctx.fillRect(r.l, r.t, w, h); ctx.strokeStyle = '#ffb454'; ctx.lineWidth = 1.5; ctx.strokeRect(r.l, r.t, w, h);
    ctx.beginPath(); ctx.moveTo(r.l, r.t); ctx.lineTo(r.r, r.b); ctx.moveTo(r.r, r.t); ctx.lineTo(r.l, r.b); ctx.stroke();
  } else if (o.kind === 'barrier') {
    ctx.fillStyle = '#121a22'; ctx.fillRect(r.l, r.t, w, h); stripes(false); ctx.strokeStyle = 'rgba(190,215,235,.6)'; ctx.lineWidth = 1.5; ctx.strokeRect(r.l, r.t, w, h);
  } else if (o.kind === 'drone') {
    const cx = (r.l + r.r) / 2, cy = (r.t + r.b) / 2; ctx.strokeStyle = '#ffb454'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(cx, cy, w / 2, h / 2.4, 0, 0, 7); ctx.fillStyle = 'rgba(255,180,84,.12)'; ctx.fill(); ctx.stroke();
    const sp = Math.sin(S.t * 40 + o.ph) * 8; ctx.beginPath(); ctx.moveTo(cx - w * .5 - sp, r.t - 3); ctx.lineTo(cx + w * .5 + sp, r.t - 3); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx - 3, cy, 3.5, 0, 7); ctx.fillStyle = '#ff6b6b'; ctx.fill();
  } else {
    ctx.fillStyle = '#121a22'; ctx.fillRect(r.l, r.t, w, h); stripes(true); ctx.strokeStyle = 'rgba(190,215,235,.7)'; ctx.lineWidth = 1.5; ctx.strokeRect(r.l, r.t, w, h);
    ctx.strokeStyle = 'rgba(190,215,235,.35)'; ctx.beginPath();
    if (o.kind === 'beam') { ctx.moveTo(r.l + 6, r.t); ctx.lineTo(r.l + 6, 0); ctx.moveTo(r.r - 6, r.t); ctx.lineTo(r.r - 6, 0); }
    else { ctx.moveTo(r.l + 5, r.b); ctx.lineTo(r.l + 5, FLOOR); ctx.moveTo(r.r - 5, r.b); ctx.lineTo(r.r - 5, FLOOR); }
    ctx.stroke();
  }
  ctx.restore();
}
function drawWorld() {
  const sky = ctx.createLinearGradient(0, 0, 0, FLOOR); sky.addColorStop(0, '#04060a'); sky.addColorStop(1, '#0a131b'); ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(190,215,235,.07)'; ctx.lineWidth = 1;
  const far = (S.t * S.speed * SC * .12 + (S.mode === 'ready' ? performance.now() * .02 : 0)) % 160;
  for (let x = -far; x < W; x += 160) { ctx.strokeRect(x + 20, 120, 110, 190); for (let y = 160; y < 310; y += 50) { ctx.beginPath(); ctx.moveTo(x + 20, y); ctx.lineTo(x + 130, y); ctx.stroke(); } }
  ctx.fillStyle = '#080d13'; ctx.fillRect(0, FLOOR, W, H - FLOOR); ctx.strokeStyle = 'rgba(143,243,255,.5)'; ctx.beginPath(); ctx.moveTo(0, FLOOR); ctx.lineTo(W, FLOOR); ctx.stroke();
  ctx.strokeStyle = 'rgba(190,215,235,.12)'; for (let x = -S.floorX; x < W; x += 80) { ctx.beginPath(); ctx.moveTo(x, FLOOR); ctx.lineTo(x - 30, H); ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(0, FLOOR + 26); ctx.lineTo(W, FLOOR + 26); ctx.stroke();
}
function hud() {
  ctx.fillStyle = '#eef3f7'; ctx.font = '600 15px ui-monospace,Consolas,monospace'; ctx.textAlign = 'left'; ctx.fillText(String(Math.floor(S.score)).padStart(5, '0'), 24, 34);
  ctx.fillStyle = '#8a97a6'; ctx.font = '11px ui-monospace,Consolas,monospace'; ctx.fillText(`SCORE   BEST ${String(S.hi).padStart(5, '0')}   BLASTED ${S.kills}   FLIPS ${S.flips}`, 24, 52);
  ctx.fillStyle = 'rgba(190,215,235,.15)'; ctx.fillRect(24, 64, 80, 5); ctx.fillStyle = S.cool > 0 ? '#ff6b6b' : ICE; ctx.fillRect(24, 64, 80 * (1 - S.cool / .5), 5);
  ctx.fillStyle = '#8a97a6'; ctx.fillText(S.health.head <= 0 ? 'LASER OFFLINE' : 'LASER', 112, 70);
  hudSchematic(ctx, W - 96, 12, S.health, performance.now() / 1000, S.flash);
}
function banner(a, b) {
  ctx.fillStyle = 'rgba(4,6,10,.62)'; ctx.fillRect(0, 0, W, H); ctx.textAlign = 'center';
  ctx.fillStyle = '#eef3f7'; ctx.font = '400 56px "Bodoni 72",Didot,Georgia,serif'; ctx.fillText(a, W / 2, H / 2 - 10);
  ctx.fillStyle = ICE; ctx.font = '12px ui-monospace,Consolas,monospace'; ctx.fillText(b, W / 2, H / 2 + 28);
}
function draw() {
  ctx.save(); if (S.shake > 0) ctx.translate((Math.random() - .5) * 42 * S.shake, (Math.random() - .5) * 42 * S.shake);
  drawWorld(); for (const o of S.obs) drawObstacle(o);
  const p = S.lift > .5 ? poseAt(.5) : poseNow(), k = skeleton(p, S.bx, wheelY(), SC, S.head);
  ctx.save(); if (S.flip >= 0) { const c = pivot(k); ctx.translate(c.x, c.y); ctx.rotate(-rad(S.flip)); ctx.translate(-c.x, -c.y); }
  drawRobot(ctx, { p, wx: S.bx, wy: wheelY(), SC, head: S.head, roll: S.roll, health: S.health, alpha: S.inv > 0 && Math.floor(S.inv * 14) % 2 ? .35 : 1, t: performance.now() / 1000, glow: S.cool > .35 });
  ctx.restore();
  if (S.beam) { const b = S.beam; ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(255,107,107,.35)'; ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.ex, b.ey); ctx.stroke(); ctx.strokeStyle = '#ff9b9b'; ctx.lineWidth = 3; ctx.stroke(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke(); }
  for (const q of S.parts) { ctx.globalAlpha = Math.max(0, q.life); ctx.fillStyle = q.col; ctx.fillRect(q.x, q.y, 3, 3); } ctx.globalAlpha = 1;
  ctx.restore(); hud();
  ctx.textAlign = 'center'; ctx.font = '600 12px ui-monospace,Consolas,monospace';
  for (const q of S.pops) { ctx.globalAlpha = clamp(q.life, 0, 1); ctx.fillStyle = q.col; ctx.fillText(q.text, q.x, q.y); } ctx.globalAlpha = 1;
  if (S.mode === 'ready') banner('RAVEN-1 Run', 'CLICK TO START  ·  JUMP  ·  DOUBLE JUMP  ·  BACKFLIP  ·  BLAST');
  if (S.mode === 'over') banner('Systems down', `SCORE ${Math.floor(S.score)}  ·  REPAIR BILL $${Object.keys(PARTS).reduce((s, n) => s + (100 - S.health[n]) / 100 * PARTS[n].cost, 0).toFixed(0)}  ·  CLICK TO RETRY`);
}

// ---------- loop ----------
let last = 0, visible = true;
new IntersectionObserver(e => { visible = e[0].isIntersecting; }, { threshold: .1 }).observe(cv);
function frame(ms) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (ms - last) / 1000 || 0); last = ms;
  if (!visible || document.hidden) { sfx.hum(0); return; }
  update(dt); draw();
}
refreshTable(); requestAnimationFrame(frame);
window.__game = S;
