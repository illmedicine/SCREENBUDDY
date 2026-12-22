// RAVEN-1 Mothership lobby: a social deck where everyone fights with the Arena's moves plus the Moon Pit's flips and grapple hook.
// Signed-in players share lobbies/main in Firestore (rules: /firestore.rules). Each player's own browser decides hits on their own robot
// (the shooter only broadcasts the shot), so this is casual sparring; ranked play will need a game server. Signed-out visitors get a
// preview with sparring bots. Chat text is only ever put on the page as text.
import { poseAt, drawRobot, newHealth, sfx, clamp } from './rr-common.js';
import { SLOTS, SLOT_NAME, BUDGET, byId, inSlot, cost, stats, bars, randomBuild, loadBuild, saveBuild, valid, DEFAULT_BUILD } from './rr-parts.js';
import { cloud, onUser, askSignIn } from './cloud.js';

const cv = document.getElementById('lobby'), ctx = cv.getContext('2d'), W = 960, H = 560, SC = 1.55;
const logEl = document.getElementById('l-log'), form = document.getElementById('l-form'), input = document.getElementById('l-text'), statusEl = document.getElementById('l-status'), listEl = document.getElementById('l-who'), signBtn = document.getElementById('l-signin'), gEl = document.getElementById('garage');
const WX = 1200, WY = 300, TBL = { x: 600, y: 125, rx: 78, ry: 34 }, CHARGE_FULL = 1.3, HOOK_RANGE = 380, REEL = 470;

// ---------- state ----------
let build = loadBuild(), mode = 'preview', net = null, last = 0, T = 0, heat = 0;
const cam = { x: 600, z: 1 };
const keys = {}, ptr = { x: W / 2, y: H / 2, down: false, has: false };
const hueOf = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const mkF = (name, b, x, y, hue, bot) => { const st = stats(b); return { name, build: b, st, x, y, z: 0, vz: 0, vx: 0, vy: 0, kx: 0, ky: 0, hp: st.hp, face: 1, aim: { x: x + 100, y }, aimA: 0, roll: 0, lcd: 0, pcd: 0, punchT: 0, dashT: 0, dashCd: 0, inv: 0, hitT: 0, recoil: 0, charge: 0, health: newHealth(), flashT: 0, bot, alive: true, down: 0, kills: 0, punches: 0, hue, wave: 0, waveT: 0, bubble: null, flip: -1, jc: 0, jlast: -9, usedDbl: false, hookCd: 0, hook: null, hookMiss: null, uid: null, by: '', ai: { t: 0, strafe: 1, jump: 0, wx: x, wy: y, chat: 8 } }; };
const me = mkF('You', build, 600, 215, 0, false);
const ghosts = new Map(), bots = [], shots = [], parts = [], pops = [];

// ---------- projection (a deck seen from the front, a little from above; the camera zooms to keep everyone in view) ----------
const proj = (x, y, z = 0) => { const d = clamp(y / WY, 0, 1.1), sc = (.62 + .42 * d) * cam.z, k = (.38 + .26 * d) * cam.z; return { x: 480 + (x - cam.x) * sc, y: 312 + d * 232 - z * k, k, sc }; };
const unproj = (sx, sy) => { const d = clamp((sy - 312) / 232, 0, 1.1), sc = (.62 + .42 * d) * cam.z; return { x: cam.x + (sx - 480) / sc, y: d * WY }; };

// ---------- the view: the inside of a ring habitat (Elysium style), built once in layers for parallax ----------
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
const PW = 1120, PH = 330, U = x => (x - PW / 2) / (PW / 2);
const skyC = (() => {   // deep space, a huge Earth limb, the sun's glare and the long white ring-road overhead
  const c = mk(PW, PH), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, PH); [[0, '#02040c'], [.5, '#06173a'], [1, '#1b5aa5']].forEach(([p, col]) => g.addColorStop(p, col)); x.fillStyle = g; x.fillRect(0, 0, PW, PH);
  for (let i = 0; i < 130; i++) { x.globalAlpha = .2 + rnd() * .6; x.fillStyle = '#fff'; x.fillRect(rnd() * PW, rnd() * 190, 1 + rnd(), 1 + rnd()); } x.globalAlpha = 1;
  // Earth: a vast curved horizon with a bright atmosphere rim
  const ex = PW * .46, ey = PH + 262, er = 470;
  const halo = x.createRadialGradient(ex, ey, er * .97, ex, ey, er * 1.12); halo.addColorStop(0, 'rgba(150,215,255,.95)'); halo.addColorStop(.25, 'rgba(70,150,235,.55)'); halo.addColorStop(1, 'rgba(30,90,200,0)'); x.fillStyle = halo; x.fillRect(0, 0, PW, PH);
  x.save(); x.beginPath(); x.arc(ex, ey, er, 0, 7); x.clip();
  const eg = x.createLinearGradient(0, ey - er, 0, ey - er + 220); [[0, '#7cc6ff'], [.25, '#3d8ee0'], [1, '#0d3f94']].forEach(([p, col]) => eg.addColorStop(p, col)); x.fillStyle = eg; x.fillRect(0, 0, PW, PH);
  for (let i = 0; i < 46; i++) { const px = rnd() * PW, py = ey - er + 4 + rnd() * 120, w = 30 + rnd() * 120; x.globalAlpha = .12 + rnd() * .3; x.fillStyle = '#fff'; x.beginPath(); x.ellipse(px, py, w, 2 + rnd() * 5, -.04 + rnd() * .08, 0, 7); x.fill(); } x.globalAlpha = .22; x.fillStyle = '#3f8a6a';
  for (let i = 0; i < 6; i++) { x.beginPath(); x.ellipse(120 + rnd() * 880, ey - er + 60 + rnd() * 90, 40 + rnd() * 60, 4 + rnd() * 6, (rnd() - .5) * .2, 0, 7); x.fill(); } x.globalAlpha = 1; x.restore();
  // the sun, low in the top right corner
  const sx = PW * .93, sy = 34;
  const flare = x.createRadialGradient(sx, sy, 0, sx, sy, 330); flare.addColorStop(0, 'rgba(255,255,250,1)'); flare.addColorStop(.1, 'rgba(255,244,210,.9)'); flare.addColorStop(.3, 'rgba(255,220,160,.38)'); flare.addColorStop(1, 'rgba(255,200,120,0)'); x.fillStyle = flare; x.fillRect(sx - 340, 0, 360, 360);
  x.fillStyle = 'rgba(255,245,215,.55)'; x.fillRect(sx - 360, sy - 1, 380, 2); x.fillStyle = 'rgba(255,245,215,.18)'; x.fillRect(sx - 360, sy - 6, 380, 12);
  // a moon
  const mx = PW * .7, my = 92, mg = x.createRadialGradient(mx + 8, my - 6, 2, mx, my, 34); mg.addColorStop(0, '#f2f4f7'); mg.addColorStop(.7, '#9aa3ad'); mg.addColorStop(1, '#3b434d'); x.fillStyle = mg; x.beginPath(); x.arc(mx, my, 32, 0, 7); x.fill();
  x.fillStyle = 'rgba(70,78,90,.35)'; for (const [dx, dy, r] of [[-10, -4, 7], [8, 10, 5], [-2, 14, 4]]) { x.beginPath(); x.arc(mx + dx, my + dy, r, 0, 7); x.fill(); }
  // the long white ring-road arching across the sky
  const road = (y0, y1, w, a) => { x.save(); x.strokeStyle = `rgba(235,244,252,${a})`; x.lineWidth = w; x.shadowColor = '#bfe3ff'; x.shadowBlur = 14; x.beginPath(); x.moveTo(-10, y0); x.quadraticCurveTo(PW / 2, y1, PW + 10, y0); x.stroke(); x.restore(); };
  road(120, 40, 12, .92); road(130, 56, 4, .7);
  x.fillStyle = 'rgba(160,215,255,.9)'; for (let i = 0; i < 60; i++) { const u = i / 59, py = 120 + (40 - 120) * 2 * u * (1 - u) * 1 + 0; const yy = (1 - u) * (1 - u) * 120 + 2 * u * (1 - u) * 40 + u * u * 120; x.fillRect(u * PW, yy - 1, 2, 2); }
  return c;
})();
const landC = (() => {   // the green ring habitat in front of Earth: terraces, white towers, lakes and ring-roads
  const c = mk(PW, PH), x = c.getContext('2d');
  const layers = [{ y: 262, rise: 96, top: '#a9d6cf', bot: '#76b9ae' }, { y: 276, rise: 78, top: '#7ccb86', bot: '#47a35f' }, { y: 292, rise: 58, top: '#55b469', bot: '#2f8a4c' }, { y: 314, rise: 36, top: '#35984f', bot: '#17602f' }];
  layers.forEach((L, li) => {
    const edge = i => L.y - L.rise * Math.pow(Math.abs(U(i)), 1.9);
    x.beginPath(); x.moveTo(0, PH); for (let i = 0; i <= PW; i += 8) x.lineTo(i, edge(i)); x.lineTo(PW, PH); x.closePath();
    const g = x.createLinearGradient(0, L.y - L.rise, 0, PH); g.addColorStop(0, L.top); g.addColorStop(1, L.bot); x.fillStyle = g; x.fill();
    x.save(); x.clip();
    for (let k = 1; k <= 4; k++) { x.strokeStyle = `rgba(255,255,255,${.16 - k * .025})`; x.lineWidth = 2; x.beginPath(); for (let i = 0; i <= PW; i += 8) { const yy = edge(i) + k * (7 + li * 3); i ? x.lineTo(i, yy) : x.moveTo(i, yy); } x.stroke(); }
    x.strokeStyle = 'rgba(255,255,255,.8)'; x.lineWidth = 2.4 - li * .3; x.beginPath(); for (let i = 0; i <= PW; i += 8) { const yy = edge(i) + 22 + li * 4; i ? x.lineTo(i, yy) : x.moveTo(i, yy); } x.stroke();
    const sc = .5 + li * .35;
    for (let k = 0; k < 22 - li * 3; k++) { const px = rnd() * PW, py = edge(px) + 8 + rnd() * 36 * sc;
      if (rnd() < .3) { x.fillStyle = 'rgba(160,225,255,.8)'; x.beginPath(); x.ellipse(px, py, (14 + rnd() * 28) * sc, (3 + rnd() * 3) * sc, 0, 0, 7); x.fill(); x.fillStyle = 'rgba(255,255,255,.5)'; x.fillRect(px - 5 * sc, py - 1, 10 * sc, 1); } }
    for (let k = 0; k < 90 - li * 12; k++) { const px = rnd() * PW, py = edge(px) + 3 + rnd() * 50 * sc; x.fillStyle = li < 2 ? 'rgba(30,110,70,.55)' : 'rgba(10,70,36,.65)'; x.beginPath(); x.arc(px, py, (1.5 + rnd() * 2.8) * sc, 0, 7); x.fill(); }
    for (let k = 0; k < 40 - li * 5; k++) { const px = rnd() * PW, py = edge(px) + 6 + rnd() * 30 * sc, w = (6 + rnd() * 12) * sc, h = (4 + rnd() * 12) * sc;
      x.fillStyle = 'rgba(248,252,255,.96)'; x.fillRect(px, py - h, w, h); x.fillStyle = 'rgba(130,160,185,.6)'; x.fillRect(px + w * .62, py - h, w * .38, h); x.fillStyle = 'rgba(120,200,255,.7)'; x.fillRect(px + 1, py - h * .7, Math.max(1, w * .3), 1.4);
      if (rnd() < .35) { x.fillStyle = '#fff'; x.beginPath(); x.arc(px + w / 2, py - h, w / 2, Math.PI, 0); x.fill(); } }
    x.restore();
  });
  const haze = x.createLinearGradient(0, 150, 0, 270); haze.addColorStop(0, 'rgba(190,225,255,0)'); haze.addColorStop(.75, 'rgba(190,225,255,.2)'); haze.addColorStop(1, 'rgba(190,225,255,0)'); x.globalCompositeOperation = 'source-atop'; x.fillStyle = haze; x.fillRect(0, 0, PW, PH);
  return c;
})();
const reflC = (() => {   // the view mirrored in the glossy floor
  const c = mk(PW, 150), x = c.getContext('2d'); x.save(); x.translate(0, 150); x.scale(1, -150 / PH); x.drawImage(skyC, 0, 0); x.drawImage(landC, 0, 0); x.restore();
  x.globalCompositeOperation = 'destination-in'; const g = x.createLinearGradient(0, 0, 0, 150); g.addColorStop(0, 'rgba(0,0,0,.6)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, PW, 150); return c;
})();
const clouds = Array.from({ length: 0 }, (_, i) => ({ x: i * 130, y: 150 + (i * 37) % 70, w: 70 + (i * 29) % 60, s: 3 + (i % 4) }));
function space(t) {
  const sx = clamp((600 - me.x) * .035, -22, 22), lx = clamp((600 - me.x) * .08, -48, 48), ox = -(PW - W) / 2;
  ctx.drawImage(skyC, ox + sx, 0); ctx.drawImage(landC, ox + lx, 0);
  for (const c of clouds) { const px = ((c.x + t * c.s) % (W + 240)) - 120, g = ctx.createRadialGradient(px, c.y, 0, px, c.y, c.w); g.addColorStop(0, 'rgba(255,255,255,.34)'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.save(); ctx.translate(px, c.y); ctx.scale(1, .22); ctx.translate(-px, -c.y); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, c.y, c.w, 0, 7); ctx.fill(); ctx.restore(); }
  const cyc = (t % 26) / 26; if (cyc < .5) { const px = -40 + cyc / .5 * (W + 80), py = 120 + Math.sin(cyc * 8) * 6; ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(px, py, 3, 1.5); ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(px - 40, py + .3, 40, 1); }
  const pulse = .5 + .5 * Math.sin(t * .8), gl = ctx.createRadialGradient(880, 40, 0, 880, 40, 320); gl.addColorStop(0, `rgba(255,246,220,${.28 + .1 * pulse})`); gl.addColorStop(1, 'rgba(255,246,220,0)'); ctx.fillStyle = gl; ctx.fillRect(400, 0, 560, 312);
}
function palm(c, x, y, s, t, seed) {   // a tropical palm: arching fronds from a planter
  for (let i = 0; i < 12; i++) {
    const a = -Math.PI * .96 + (i + .5) / 12 * Math.PI * .92, len = (105 + ((i * 7 + seed) % 5) * 16) * s, sway = Math.sin(t * .7 + i * .9 + seed) * .025;
    c.save(); c.translate(x, y); c.rotate(a + sway);
    const g = c.createLinearGradient(0, 0, len, 0); g.addColorStop(0, '#0b3a1c'); g.addColorStop(.55, i % 2 ? '#2f9a52' : '#238446'); g.addColorStop(1, '#7fd08a');
    c.fillStyle = g; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(len * .5, -len * .5, len, len * .16); c.quadraticCurveTo(len * .58, -len * .2, 0, 0); c.fill();
    c.strokeStyle = 'rgba(200,255,200,.35)'; c.lineWidth = Math.max(.6, s); c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(len * .52, -len * .34, len, len * .16); c.stroke(); c.restore();
  }
}
function planter(c, x, y, w, h) {
  const g = c.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, '#9fb0bd'); g.addColorStop(.3, '#f4f8fb'); g.addColorStop(1, '#7d8e9b'); c.fillStyle = g; c.beginPath(); c.roundRect(x, y, w, h, 7); c.fill();
  c.strokeStyle = 'rgba(120,200,255,.6)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x + 6, y + h * .55); c.lineTo(x + w - 6, y + h * .55); c.stroke();
}
const frameLayer = (() => {   // white ceiling, slim pillars, glass and the ledge with planters, drawn once
  const c = mk(W, 330), x = c.getContext('2d');
  const gl = x.createLinearGradient(0, 0, W, 300); gl.addColorStop(0, 'rgba(255,255,255,.12)'); gl.addColorStop(.3, 'rgba(255,255,255,0)'); gl.addColorStop(.58, 'rgba(255,255,255,.06)'); gl.addColorStop(.72, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(255,240,210,.1)'); x.fillStyle = gl; x.fillRect(0, 0, W, 310);
  const ceil = x.createLinearGradient(0, 0, 0, 70); ceil.addColorStop(0, '#f6f9fb'); ceil.addColorStop(.55, '#cdd8e1'); ceil.addColorStop(1, '#8fa0af'); x.fillStyle = ceil; x.beginPath(); x.moveTo(0, 0); x.lineTo(W, 0); x.lineTo(W, 34); x.quadraticCurveTo(W / 2, 64, 0, 34); x.closePath(); x.fill();
  for (let i = 1; i < 10; i++) { const px = i / 10 * W; x.strokeStyle = 'rgba(110,130,148,.45)'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(px, 0); x.lineTo(px, 38 + 24 * (1 - Math.pow((px - W / 2) / (W / 2), 2)) * .6); x.stroke(); }
  for (const yy of [14, 24]) { x.fillStyle = 'rgba(255,255,255,.95)'; x.shadowColor = '#bfe8ff'; x.shadowBlur = 14; x.fillRect(90, yy, W - 180, 2.5); } x.shadowBlur = 0;
  x.strokeStyle = 'rgba(120,205,255,.95)'; x.lineWidth = 2; x.shadowColor = '#6fd0ff'; x.shadowBlur = 12; x.beginPath(); x.moveTo(0, 34); x.quadraticCurveTo(W / 2, 64, W, 34); x.stroke(); x.shadowBlur = 0;
  for (const tx of [4, 192, 392, 588, 784, 938]) {
    const bx = tx + (tx - 480) * .06, w0 = 11, w1 = 19, g = x.createLinearGradient(Math.min(tx, bx), 0, Math.max(tx, bx) + w1, 0); g.addColorStop(0, '#a9b8c5'); g.addColorStop(.3, '#fbfdff'); g.addColorStop(.7, '#c3d0db'); g.addColorStop(1, '#6e7f8d');
    x.fillStyle = g; x.beginPath(); x.moveTo(tx, 46); x.lineTo(tx + w0, 46); x.lineTo(bx + w1, 312); x.lineTo(bx, 312); x.closePath(); x.fill();
    x.strokeStyle = 'rgba(100,190,255,.7)'; x.lineWidth = 1.2; x.beginPath(); x.moveTo(tx + w0 * .5, 56); x.lineTo(bx + w1 * .5, 304); x.stroke();
  }
  for (const wy of [110, 205]) { x.strokeStyle = 'rgba(230,240,250,.28)'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, wy); x.lineTo(W, wy); x.stroke(); }
  const sill = x.createLinearGradient(0, 300, 0, 330); sill.addColorStop(0, '#f7fafc'); sill.addColorStop(.25, '#b9c6d1'); sill.addColorStop(1, '#4a5967'); x.fillStyle = sill; x.fillRect(0, 306, W, 24);
  x.fillStyle = 'rgba(130,215,255,.9)'; x.fillRect(0, 318, W, 2);
  for (const bx of [250, 330, 450, 640, 720, 815]) { for (let i = 0; i < 5; i++) { x.fillStyle = i % 2 ? '#2f9a52' : '#1f7a40'; x.beginPath(); x.arc(bx + (i - 2) * 9, 304 - (i % 3) * 3, 9 + (i % 2) * 3, 0, 7); x.fill(); } planter(x, bx - 26, 304, 52, 11); }
  palm(x, 78, 306, .36, 0, 1); planter(x, 54, 304, 48, 12); palm(x, 888, 306, .36, 0, 3); planter(x, 864, 304, 48, 12);
  return c;
})();

// ---------- the deck ----------
const motes = Array.from({ length: 30 }, (_, i) => ({ x: (i * 97) % W, y: 120 + (i * 53) % 400, s: .2 + (i % 5) * .15, p: i }));
function sofa(x0, y0, dir) {   // a low curved white lounge sofa against the windows
  const w = 190 * dir; ctx.save(); ctx.translate(x0, y0);
  const g = ctx.createLinearGradient(0, -24, 0, 12); g.addColorStop(0, '#f3f7fa'); g.addColorStop(1, '#8e9eac'); ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(w * .5, -34, w, 0); ctx.lineTo(w * .96, 12); ctx.quadraticCurveTo(w * .5, -14, w * .04, 12); ctx.closePath(); ctx.fill();
  const sx0 = Math.min(0, w), sw = Math.abs(w), sg2 = ctx.createLinearGradient(0, 4, 0, 24); sg2.addColorStop(0, '#eef3f7'); sg2.addColorStop(1, '#8696a4'); ctx.fillStyle = sg2; ctx.beginPath(); ctx.roundRect(sx0 + 4, 4, sw - 8, 20, 8); ctx.fill(); ctx.strokeStyle = 'rgba(110,200,255,.7)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(sx0 + 12, 22); ctx.lineTo(sx0 + sw - 12, 22); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.92)'; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.roundRect(sx0 + sw * (.1 + i * .3), 0, sw * .24, 12, 5); ctx.fill(); } ctx.restore();
}
function deck(t) {
  const f = ctx.createLinearGradient(0, 322, 0, H); f.addColorStop(0, '#3a4754'); f.addColorStop(.4, '#1d2832'); f.addColorStop(1, '#0d141b'); ctx.fillStyle = f; ctx.fillRect(0, 322, W, H - 322);
  const rx = clamp((600 - me.x) * .05, -30, 30); ctx.drawImage(reflC, -(PW - W) / 2 + rx, 326);
  ctx.strokeStyle = 'rgba(210,235,255,.12)'; ctx.lineWidth = 1;
  for (let i = -9; i <= 9; i++) { ctx.beginPath(); ctx.moveTo(480 + i * 56, 322); ctx.lineTo(480 + i * 150, H); ctx.stroke(); }
  for (let i = 0; i < 8; i++) { const yy = 322 + Math.pow(i / 7, 1.8) * 238; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W, yy); ctx.stroke(); }
  for (const [rx2, ry2, a, lw] of [[330, 70, .85, 2.4], [440, 105, .5, 1.6], [520, 128, .3, 1.2]]) { const c = proj(600, 125); ctx.strokeStyle = `rgba(235,246,255,${a})`; ctx.lineWidth = lw; ctx.beginPath(); ctx.ellipse(c.x, c.y, rx2, ry2, 0, 0, 7); ctx.stroke(); }
  sofa(70, 352, 1); sofa(890, 352, -1);
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const gx of [100, 294, 490, 686, 860]) { const g = ctx.createLinearGradient(0, 312, 0, 530); g.addColorStop(0, 'rgba(210,235,255,.2)'); g.addColorStop(1, 'rgba(210,235,255,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(gx - 36, 312); ctx.lineTo(gx + 36, 312); ctx.lineTo(gx + (gx - 480) * .9 + 100, 545); ctx.lineTo(gx + (gx - 480) * .9 - 100, 545); ctx.fill(); }
  const sg = ctx.createRadialGradient(840, 330, 0, 840, 330, 380); sg.addColorStop(0, 'rgba(255,240,205,.3)'); sg.addColorStop(1, 'transparent'); ctx.fillStyle = sg; ctx.fillRect(300, 322, 660, 240);
  for (const m of motes) { const a = .25 + .35 * Math.sin(t * m.s * 2 + m.p); ctx.fillStyle = `rgba(255,250,230,${a})`; ctx.fillRect((m.x + Math.sin(t * m.s + m.p) * 14 + t * m.s * 3) % W, m.y + Math.cos(t * m.s + m.p) * 8, 1.5, 1.5); }
  ctx.restore();
  for (let i = 0; i < 12; i++) { const p = proj(100 + i * 90, 252); ctx.fillStyle = (Math.floor(t * 2) + i) % 4 === 0 ? '#c9f1ff' : 'rgba(150,215,255,.3)'; ctx.fillRect(p.x - 6, p.y + 3, 12, 2); }
}
function foreground(t) {   // big palms in the near corners, drawn over everything for depth
  for (const [bx, dir] of [[52, 1], [W - 52, -1]]) { palm(ctx, bx, H - 22, 1.12, t, dir > 0 ? 2 : 5); planter(ctx, bx - 40, H - 32, 80, 32); }
}
function table(t) {   // holo table with a turning wireframe Raven-1
  const c = proj(600, 125), r = 88 * c.sc;
  ctx.fillStyle = '#0c141c'; ctx.beginPath(); ctx.ellipse(c.x, c.y + 6, r, r * .3, 0, 0, 7); ctx.fill(); ctx.strokeStyle = 'rgba(143,243,255,.7)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#121d28'; ctx.beginPath(); ctx.ellipse(c.x, c.y - 8, r * .82, r * .24, 0, 0, 7); ctx.fill(); ctx.stroke();
  const g = ctx.createLinearGradient(0, c.y - 130, 0, c.y - 10); g.addColorStop(0, 'rgba(143,243,255,0)'); g.addColorStop(1, 'rgba(143,243,255,.28)'); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(c.x - r * .7, c.y - 8); ctx.lineTo(c.x - 20, c.y - 130); ctx.lineTo(c.x + 20, c.y - 130); ctx.lineTo(c.x + r * .7, c.y - 8); ctx.fill();
  ctx.save(); ctx.translate(c.x, c.y - 70); ctx.strokeStyle = 'rgba(143,243,255,.85)'; ctx.lineWidth = 1;
  const a = t * .8, pts = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(([x, y, z]) => { const X = x * 18 * Math.cos(a) - z * 18 * Math.sin(a), Z = x * 18 * Math.sin(a) + z * 18 * Math.cos(a); return [X, y * 28, Z]; });
  for (const [i, j] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) { ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1] + pts[i][2] * .15); ctx.lineTo(pts[j][0], pts[j][1] + pts[j][2] * .15); ctx.stroke(); }
  ctx.restore();
  ctx.font = '9px ui-monospace,Consolas,monospace'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(143,243,255,.8)'; ctx.fillText('RAVEN-1 / CONCEPT', c.x, c.y + 28);
}
function consoles(t) {
  for (const x0 of [60, 1060]) { const p = proj(x0, 24), q = proj(x0 + 70, 24); ctx.fillStyle = '#0b131b'; ctx.fillRect(p.x, p.y - 46, q.x - p.x, 46); ctx.strokeStyle = 'rgba(143,243,255,.5)'; ctx.strokeRect(p.x, p.y - 46, q.x - p.x, 46);
    for (let i = 0; i < 5; i++) { ctx.fillStyle = Math.sin(t * 2 + i * 1.7 + x0) > 0 ? 'rgba(143,243,255,.85)' : 'rgba(255,180,84,.7)'; ctx.fillRect(p.x + 6 + i * ((q.x - p.x - 12) / 5), p.y - 38, 6, 3 + (i % 3) * 3); } }
}

// ---------- helpers ----------
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const burst = (x, y, z, n, col, v = 180) => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, s = 30 + Math.random() * v; parts.push({ x, y, z, vx: Math.cos(a) * s, vy: Math.sin(a) * s * .6, vz: 60 + Math.random() * 160, life: .35 + Math.random() * .5, col }); } };
const pop = (x, y, z, text, col = '#ffb454') => pops.push({ x, y, z, text, life: 1.1, col });
const foesOf = r => r === me ? [...bots, ...ghosts.values()] : [me, ...bots.filter(b => b !== r)];

// ---------- chat log (text only) ----------
function addLine(name, text, mine, system) {
  const p = document.createElement('p'); if (system) p.className = 'sys'; else if (mine) p.className = 'me';
  if (!system) { const b = document.createElement('b'); b.textContent = name; p.append(b, ' '); }
  p.append(document.createTextNode(text)); logEl.append(p); while (logEl.childElementCount > 80) logEl.firstElementChild.remove(); logEl.scrollTop = logEl.scrollHeight;
}
const say = (o, text) => { o.bubble = { text, life: 7 }; };
function renderWho() {
  const rows = [[me, '(you)'], ...bots.map(b => [b, '(bot)']), ...[...ghosts.values()].map(g => [g, ''])];
  listEl.replaceChildren(...rows.map(([o, tag]) => { const li = document.createElement('li'); li.textContent = `${o.name} ${tag}`.trim() + (o.kills ? `  ·  ${o.kills} KO` : ''); return li; }));
}

// ---------- combat (the Arena's rules) ----------
function damage(r, dmg, from, kind, kb = 1) {
  if (!r.alive || r.inv > 0 || r.dashT > 0 || r.flip >= 0) return false;
  const real = dmg * (1 - r.st.armor); r.hp -= real; r.hitT = .25; r.inv = .12;
  const part = ['head', 'torso', 'armR', 'armL', 'legR', 'legL'][(Math.random() * 6) | 0]; r.health[part] = Math.max(0, r.health[part] - real / r.st.hp * 55); r.flash = part; r.flashT = .5;
  const dx = r.x - (from?.x ?? r.x - 1), dy = r.y - (from?.y ?? r.y), d = Math.hypot(dx, dy) || 1, k = 160 * kb * (kind === 'punch' ? 1.7 : 1) / (1 + r.st.mass * .25);
  r.kx += dx / d * k; r.ky += dy / d * k * .6; if (r.hook) releaseHook(r, false);
  burst(r.x, r.y, 80, 8, '#ff9b9b', 140); pop(r.x, r.y, 190, '-' + Math.round(real), '#ffb454'); kind === 'punch' ? sfx.clang() : sfx.spark();
  if (r.hp <= 0) ko(r, from); return true;
}
function ko(r, from) {
  r.alive = false; r.hp = 0; r.down = r === me ? 4 : 5; r.by = from?.uid || ''; r.charge = 0; r.hook = null; r.flip = -1;
  burst(r.x, r.y, 90, 40, '#ffb454', 300); burst(r.x, r.y, 90, 16, '#8ff3ff', 220); sfx.boom(); sfx.partBreak(); pop(r.x, r.y, 220, r.name + ' down', '#ff6b6b');
  if (from && from.kills !== undefined && from !== r) { from.kills++; renderWho(); }
  if (r === me) addLine('', from?.name ? `${from.name} knocked you out. Back in a few seconds.` : 'You were knocked out. Back in a few seconds.', false, true);
}
function respawn(r) {
  r.alive = true; r.hp = r.st.hp; r.health = newHealth(); r.inv = 2; r.by = ''; r.vx = r.vy = r.kx = r.ky = 0; r.z = 0; r.vz = 0;
  r.x = r === me ? 380 + Math.random() * 440 : 150 + Math.random() * 900; r.y = 60 + Math.random() * 200; if (r === me) { sfx.blip(); pop(r.x, r.y, 220, 'BACK IN', '#8ff3ff'); }
}
function shoot(r, tx, ty) {
  if (r.lcd > 0 || !r.alive) return; r.lcd = r.st.lcd; if (r === me) heat = 25;
  const hx = r.x + r.face * 10, dx = tx - hx, dy = ty - r.y, d = Math.hypot(dx, dy) || 1, sp = 760;
  shots.push({ x: hx, y: r.y, z: 120, vx: dx / d * sp, vy: dy / d * sp, dmg: r.st.laser, o: r, src: r, life: r.st.range / sp, big: r.st.laser > 14 });
  r.face = dx >= 0 ? 1 : -1; r.recoil = .12; sfx.laser(); burst(hx, r.y, 130, 3, '#ff9b9b', 60);
  if (r === me) net?.fx('s', hx, r.y, dx / d, dy / d, 0);
}
function superBlast(r, c) {
  if (!r.alive || r.lcd > 0) return; const f = clamp(c / CHARGE_FULL, .25, 1); r.lcd = r.st.lcd * 1.8; if (r === me) heat = 25;
  const hx = r.x + r.face * 10, dx = r.aim.x - hx, dy = r.aim.y - r.y, d = Math.hypot(dx, dy) || 1, sp = 980;
  shots.push({ x: hx, y: r.y, z: 120, vx: dx / d * sp, vy: dy / d * sp, dmg: r.st.laser * (1.2 + 4.4 * f), o: r, src: r, life: r.st.range * (1.2 + .5 * f) / sp, big: true, w: 10 + 16 * f, pierce: true, hit: new Set(), kb: 1.5 + 2 * f });
  r.face = dx >= 0 ? 1 : -1; r.recoil = .3; sfx.superBlast(f); burst(hx, r.y, 130, 12 + (f * 22) | 0, '#ffb454', 200);
  r.kx -= dx / d * 120 * f; r.ky -= dy / d * 120 * f * .6; if (f > .9) pop(r.x, r.y, 230, 'SUPER BLAST', '#ffb454');
  if (r === me) net?.fx('b', hx, r.y, dx / d, dy / d, f);
}
function punch(r, free) {
  if (!r.alive || (!free && r.pcd > 0)) return; r.pcd = r.st.pcd; r.punchT = .22; r.punches++; sfx.jump(); if (r === me) heat = 25;
  for (const o of foesOf(r)) if (o.alive) { const dx = o.x - r.x, dy = o.y - r.y, d = Math.hypot(dx, dy); if (d < 74 && dx * r.face > -10 && Math.abs(o.z - r.z) < 60 && !o.uid) damage(o, r.st.punch, r, 'punch', 1 + (r.st.knock || 0) * .8); }
  if (r === me) net?.fx('p', r.x, r.y, r.face, 0, 0);
}
function dash(r, dx, dy) {
  if (r.dashCd > 0 || !r.alive || r.hook) return; const d = Math.hypot(dx, dy); if (d < .1) { dx = r.face; dy = 0; } else { dx /= d; dy /= d; }
  r.dashT = .17; r.dashCd = 1.4 / r.st.dash; r.dvx = dx * 780 * r.st.dash; r.dvy = dy * 780 * r.st.dash; sfx.flip(); burst(r.x, r.y, 20, 8, '#8ff3ff', 90);
}
// Moon Pit moves: Space once = jump, again in the air = double jump, a third quick tap = backflip (you cannot be hit while flipping).
function jumpPress(r) {
  if (!r.alive) return; if (r.hook) { releaseHook(r, true); return; }
  r.jc = T - r.jlast < .38 ? r.jc + 1 : 1; r.jlast = T; const J = 340 * r.st.jump, air = r.z > .5 || r.vz > 0;
  if (!air) { r.vz = J; r.usedDbl = false; r.jc = 1; sfx.jump(); }
  else if (r.jc >= 3 && r.flip < 0) { r.flip = 0; r.vz = Math.max(r.vz, J * 1.05); r.kx -= r.face * 170; sfx.flip(); pop(r.x, r.y, 230, 'BACKFLIP', '#8ff3ff'); }
  else if (!r.usedDbl) { r.vz = J * .95; r.usedDbl = true; sfx.doubleJump(); burst(r.x, r.y, r.z, 10, '#8ff3ff', 120); }
}
// Moon Pit grapple: it latches onto the nearest enemy (aim assist) or the holo table, then the pulley reels you in. Arriving on an enemy lands a free punch.
function fireHook(r, tx, ty) {
  if (!r.alive || r.hookCd > 0 || r.hook || r.flip >= 0) return;
  let dx = tx - r.x, dy = ty - r.y; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d; r.face = dx >= 0 ? 1 : -1;
  let best = null, bs = 1e9;
  for (const o of foesOf(r)) if (o.alive) { const ox = o.x - r.x, oy = o.y - r.y, along = ox * dx + oy * dy; if (along < 20 || along > HOOK_RANGE) continue; const off = Math.abs(ox * dy - oy * dx); if (off < 46 + along * .1 && off < bs) { bs = off; best = { kind: 'foe', o, len: along }; } }
  if (!best) { const ox = TBL.x - r.x, oy = TBL.y - r.y, along = ox * dx + oy * dy; if (along > 20 && along < HOOK_RANGE + TBL.rx && Math.abs(ox * dy - oy * dx) < TBL.rx * .9) best = { kind: 'table', len: Math.max(30, along - TBL.rx * .6) }; }
  if (r === me) { heat = 25; net?.fx('h', r.x, r.y, dx, dy, clamp((best ? best.len : HOOK_RANGE * .8) / HOOK_RANGE, 0, 1)); }
  if (!best) { r.hookMiss = { dx, dy, len: HOOK_RANGE * .8, t: .3 }; r.hookCd = .45; sfx.blip(); return; }
  r.hook = { ...best, t: 0 }; r.hookCd = .7; sfx.pull();
}
function releaseHook(r, boost) { r.hook = null; r.hookCd = .7; if (boost) { r.vz = Math.max(r.vz, 300 * r.st.jump); r.usedDbl = false; sfx.jump(); } }
const hookTarget = h => h.kind === 'foe' ? h.o : TBL;

// ---------- AI (preview bots, ported from the Arena) ----------
function think(r, dt) {
  const foes = [me, ...bots].filter(o => o !== r && o.alive), ai = r.ai; ai.t -= dt;
  if (!foes.length || heat <= 0) { if (ai.t <= 0) { ai.t = 2 + Math.random() * 3; ai.wx = 90 + Math.random() * 1020; ai.wy = 30 + Math.random() * 230; if (Math.random() < .2) r.waveT = 1.6; } const ex = (ai.wx - TBL.x) / (TBL.rx + 20), ey = (ai.wy - TBL.y) / (TBL.ry + 20); if (ex * ex + ey * ey < 1) ai.wx = ai.wx < 600 ? 450 : 750; const dx = ai.wx - r.x, dy = ai.wy - r.y, d = Math.hypot(dx, dy); return d < 14 ? { mx: 0, my: 0 } : { mx: dx / d * .55, my: dy / d * .55 }; }
  const Tg = foes.reduce((a, b) => dist(r, a) < dist(r, b) ? a : b), d = dist(r, Tg);
  r.aim = { x: Tg.x + Tg.vx * .15, y: Tg.y + Tg.vy * .15 }; r.face = Tg.x >= r.x ? 1 : -1;
  const want = r.st.punch / r.st.pcd > r.st.laser / r.st.lcd * 1.1 ? 60 : Math.min(r.st.range * .7, 240);
  let mx = 0, my = 0; if (ai.t <= 0) { ai.t = .6 + Math.random() * .9; ai.strafe = Math.random() < .5 ? -1 : 1; ai.jump = Math.random() < .18; }
  const nx = (Tg.x - r.x) / (d || 1), ny = (Tg.y - r.y) / (d || 1);
  if (d > want + 25) { mx = nx; my = ny; } else if (d < want - 40) { mx = -nx; my = -ny; }
  mx += -ny * ai.strafe * .7; my += nx * ai.strafe * .7;
  if (ai.jump && r.z <= 0) { jumpPress(r); ai.jump = false; }
  if (r.botCharge > 0) { r.botCharge -= dt; r.charge += dt; if (r.botCharge <= 0) { superBlast(r, r.charge); r.charge = 0; } }
  else if (d > 140 && d < r.st.range * 1.1 && r.lcd <= 0 && Math.random() < dt * .35) r.botCharge = .7 + Math.random() * .6;
  else if (d < r.st.range * .9 && Math.random() < dt * 2.6) shoot(r, r.aim.x, r.aim.y);
  if (d < 64 && Math.random() < dt * 3) punch(r);
  if (r.hp < r.st.hp * .4 && Math.random() < dt * .8) dash(r, -nx, -ny);
  return { mx, my };
}
const DEMO = [['Nova-7', 'Looking for a sparring partner. Try shooting me.'], ['Kestrel', 'Anyone tried the Springs legs yet? So bouncy.'], ['Orbit', 'Hold fire to charge a super blast.'], ['Nova-7', 'Triple tap space for a backflip.'], ['Kestrel', 'Right-click punches. R fires the grapple.'], ['Orbit', 'Sign in and say hi to real players.']];
function startPreview() {
  for (const g of [...ghosts.keys()]) ghosts.delete(g); if (bots.length) return;
  ['Nova-7', 'Kestrel', 'Orbit'].forEach((n, i) => { const b = mkF(n, randomBuild(), 250 + i * 330, 70 + i * 70, hueOf(n), true); b.ai.chat = 6 + i * 5; b.face = i % 2 ? -1 : 1; bots.push(b); });
  renderWho();
}
function stopPreview() { bots.length = 0; renderWho(); }

// ---------- input ----------
const mvx = () => (keys['d'] || keys['arrowright'] ? 1 : 0) - (keys['a'] || keys['arrowleft'] ? 1 : 0), mvy = () => (keys['s'] || keys['arrowdown'] ? 1 : 0) - (keys['w'] || keys['arrowup'] ? 1 : 0);
const toScreen = e => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H }; };
const aimNow = () => ptr.has ? (() => { const mk = proj(me.x, me.y).k; return unproj(ptr.x, ptr.y + 85 * mk); })() : { x: me.x + me.face * 200, y: me.y };
cv.addEventListener('pointermove', e => { const p = toScreen(e); ptr.x = p.x; ptr.y = p.y; ptr.has = true; });
cv.addEventListener('pointerdown', e => { sfx.unlock(); cv.focus({ preventScroll: true }); if (e.button === 2) punch(me); else if (e.button === 1) { e.preventDefault(); fireHook(me, me.aim.x, me.aim.y); } else ptr.down = true; });
addEventListener('pointerup', e => { if (e.button !== 2 && e.button !== 1) ptr.down = false; });
cv.addEventListener('contextmenu', e => e.preventDefault());
input.addEventListener('focus', () => { for (const k in keys) keys[k] = false; ptr.down = false; });
addEventListener('keydown', e => {
  if (document.activeElement === input) { if (e.key === 'Escape') input.blur(); return; }
  const k = e.key.toLowerCase(); keys[k] = true;
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k) && document.activeElement === cv) e.preventDefault();
  if (k === 'enter') { e.preventDefault(); input.focus(); return; }
  if (e.repeat) return;
  if (k === ' ') jumpPress(me); if (k === 'e' || k === 'q') punch(me); if (k === 'shift') dash(me, mvx(), mvy()); if (k === 'r' || k === 'h') fireHook(me, me.aim.x, me.aim.y); if (k === 'g') wave();
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
const pad = { prev: [], on: false };
function readPad() {
  const g = (navigator.getGamepads?.() || []).find(x => x && x.connected); pad.on = !!g; const o = { mx: 0, my: 0, ax: 0, ay: 0, fire: false };
  if (!g) { pad.prev = []; return o; }
  const dz = v => Math.abs(v) < .2 ? 0 : v; o.mx = dz(g.axes[0] || 0); o.my = dz(g.axes[1] || 0); o.ax = dz(g.axes[2] || 0); o.ay = dz(g.axes[3] || 0);
  const b = i => g.buttons[i] && g.buttons[i].pressed, was = i => pad.prev[i]; o.fire = b(7) || b(5);
  if (b(0) && !was(0)) jumpPress(me); if ((b(2) || b(3)) && !was(2)) punch(me); if ((b(1) || b(4)) && !was(1)) dash(me, o.mx, o.my); if (b(6) && !was(6)) fireHook(me, me.aim.x, me.aim.y);
  pad.prev = g.buttons.map(x => x.pressed); return o;
}
const bind = (id, down) => { const b = document.getElementById(id); if (b) b.addEventListener('pointerdown', e => { e.preventDefault(); sfx.unlock(); down(); }); };
bind('b-jump', () => jumpPress(me)); bind('b-punch', () => punch(me)); bind('b-dash', () => dash(me, mvx(), mvy())); bind('b-hook', () => fireHook(me, me.aim.x, me.aim.y));
let btnFire = false; { const b = document.getElementById('b-fire'); b.addEventListener('pointerdown', e => { e.preventDefault(); sfx.unlock(); btnFire = true; }); for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => { btnFire = false; }); }
const sb = document.getElementById('b-sound'); sb.addEventListener('click', () => { const v = sb.getAttribute('aria-pressed') !== 'true'; sfx.setOn(v); sfx.unlock(); sb.setAttribute('aria-pressed', String(v)); sb.textContent = v ? 'Sound on' : 'Sound off'; });
document.getElementById('l-wave').addEventListener('click', wave);
function wave() { me.wave++; me.waveT = 1.6; sfx.grab(); net?.publish(true); }

// ---------- simulation ----------
function stepF(r, dt, mx, my) {
  for (const k of ['lcd', 'pcd', 'punchT', 'inv', 'hitT', 'flashT', 'dashCd', 'recoil', 'hookCd', 'waveT']) r[k] = Math.max(0, r[k] - dt);
  if (r.bubble) r.bubble.life -= dt; if (r.hookMiss) { r.hookMiss.t -= dt; if (r.hookMiss.t <= 0) r.hookMiss = null; }
  if (!r.alive) { r.down -= dt; if (r.down <= 0) respawn(r); return; }
  const sp = 235 * r.st.spd;
  if (r.hook) {
    const h = r.hook, tg = hookTarget(h); h.t += dt;
    if (h.kind === 'foe' && !tg.alive) releaseHook(r, false);
    else { const dx = tg.x - r.x, dy = tg.y - r.y, d = Math.hypot(dx, dy) || 1, stop = h.kind === 'foe' ? 56 : TBL.rx + 26;
      r.vx = dx / d * REEL; r.vy = dy / d * REEL; r.kx = r.ky = 0; r.vz = 0; r.z += (62 - r.z) * Math.min(1, dt * 8); r.face = dx >= 0 ? 1 : -1;
      if (d < stop || h.t > 1.5) { const foe = h.kind === 'foe' ? tg : null; releaseHook(r, false); r.z = Math.max(r.z, 20); if (foe) punch(r, true); } }
  } else if (r.dashT > 0) { r.dashT -= dt; r.vx = r.dvx; r.vy = r.dvy; }
  else { r.vx += (mx * sp - r.vx) * Math.min(1, dt * 9); r.vy += (my * sp - r.vy) * Math.min(1, dt * 9); }
  r.kx *= Math.pow(.02, dt); r.ky *= Math.pow(.02, dt);
  r.x += (r.vx + r.kx) * dt; r.y += (r.vy + r.ky) * dt;
  if (!r.hook && (r.z > 0 || r.vz > 0)) { r.vz -= 1000 * dt; r.z += r.vz * dt; if (r.z <= 0) { r.z = 0; r.vz = 0; r.usedDbl = false; r.flip = -1; r.jc = 0; sfx.land(.4); burst(r.x, r.y, 0, 5, '#8a97a6', 60); } }
  if (r.flip >= 0) { r.flip += dt / .62 * 6.2832; if (r.flip >= 6.2832) r.flip = -1; }
  r.x = clamp(r.x, 40, WX - 40); r.y = clamp(r.y, 8, WY - 10);
  if (r.z < 55) { const ex = (r.x - TBL.x) / (TBL.rx + 18), ey = (r.y - TBL.y) / (TBL.ry + 14), q = ex * ex + ey * ey; if (q < 1) { const s = 1 / Math.sqrt(q || 1e-6); r.x = TBL.x + ex * s * (TBL.rx + 18); r.y = TBL.y + ey * s * (TBL.ry + 14); } }
  r.roll += (r.vx + r.kx) * dt / 8 * 57.3 * r.face;
  const adx = Math.abs(r.aim.x - r.x) + 40, ady = (r.aim.y - r.y) * .9, want = clamp(Math.atan2(ady, adx) * 180 / Math.PI, -50, 50); r.aimA += (want - r.aimA) * .35;
}
function step(dt) {
  T += dt; const pdt = Math.min(dt, .05); heat = Math.max(0, heat - pdt);
  const gp = readPad();
  if (me.alive) {
    let mx = mvx() + gp.mx, my = mvy() + gp.my; const m = Math.hypot(mx, my); if (m > 1) { mx /= m; my /= m; } me.in = { mx, my };
    if (gp.ax || gp.ay) { me.aim = { x: me.x + gp.ax * 400, y: me.y + gp.ay * 400 }; me.face = gp.ax >= 0 ? 1 : -1; }
    else if (ptr.has) {
      let best = null, bd = 1e9; const half = 85;
      for (const o of foesOf(me)) if (o.alive) { const sp = proj(o.x, o.y, o.z), d = Math.hypot(ptr.x - sp.x, ptr.y - (sp.y - half * sp.k)); if (d < 70 * sp.k + 20 && d < bd) { bd = d; best = o; } }
      const w = aimNow(); me.aim = best ? { x: best.x, y: best.y } : { x: clamp(w.x, 0, WX), y: clamp(w.y, 0, WY) }; me.face = me.aim.x >= me.x ? 1 : -1;
    }
    if (document.activeElement !== input) {
      const fireDown = ptr.down || gp.fire || keys['f'] || btnFire;
      if (fireDown && !me.hook) { me.charge += pdt; if (me.charge > .3 && me.charge - pdt <= .3) sfx.pull(); if (me.charge > .3 && Math.floor(me.charge * 9) !== Math.floor((me.charge - pdt) * 9)) sfx.charge(Math.min(1, me.charge / CHARGE_FULL)); }
      else if (me.charge) { if (me.charge < .3) shoot(me, me.aim.x, me.aim.y); else superBlast(me, me.charge); me.charge = 0; }
    }
  } else me.charge = 0;
  stepF(me, pdt, me.in?.mx || 0, me.in?.my || 0);
  for (const b of bots) {
    const mv = b.alive ? think(b, pdt) : { mx: 0, my: 0 }; stepF(b, pdt, mv.mx, mv.my);
    b.ai.chat -= pdt; if (b.ai.chat <= 0 && b.alive) { b.ai.chat = 16 + Math.random() * 14; const l = DEMO.filter(d => d[0] === b.name), [n, t] = l[(Math.random() * l.length) | 0]; say(b, t); addLine(n, t, false, false); }
  }
  for (const g of ghosts.values()) {
    const px = g.x; g.x += (g.tx - g.x) * Math.min(1, dt * 9); g.y += (g.ty - g.y) * Math.min(1, dt * 9); g.z += (g.tz - g.z) * Math.min(1, dt * 12); g.vx = (g.x - px) / Math.max(dt, .001); g.aimA += (g.taim - g.aimA) * .35;
    if (Math.abs(g.vx) > 12 && !g.punchT) g.face = g.vx > 0 ? 1 : -1; g.roll += g.vx * dt / 8 * 57.3 * g.face;
    for (const k of ['punchT', 'hitT', 'waveT', 'recoil']) g[k] = Math.max(0, g[k] - dt); if (g.bubble) g.bubble.life -= dt; if (g.rope) { g.rope.t -= dt; if (g.rope.t <= 0) g.rope = null; }
    g.flip = g.fl > 0 ? g.fl / 57.2958 : -1;
    if (Date.now() - g.seenAt > 40000) { ghosts.delete(g.uid); renderWho(); }
  }
  for (const s of shots) {
    s.life -= pdt; s.x += s.vx * pdt; s.y += s.vy * pdt;
    const targets = s.remote ? [me] : s.o === me ? bots : [me, ...bots.filter(b => b !== s.o)];
    for (const r of targets) if (r !== s.o && r.alive && Math.hypot(s.x - r.x, s.y - r.y) < 26 && r.z < 90) { if (s.hit && s.hit.has(r)) continue; if (damage(r, s.dmg, s.src, 'laser', s.kb || 1)) { if (s.pierce) s.hit.add(r); else s.life = 0; } }
    if (s.x < 0 || s.x > WX || s.y < -10 || s.y > WY + 10) s.life = 0;
  } for (let i = shots.length - 1; i >= 0; i--) if (shots[i].life <= 0) shots.splice(i, 1);
  for (const f of parts) { f.life -= dt; f.x += f.vx * dt; f.y += f.vy * dt; f.z = Math.max(0, f.z + f.vz * dt); f.vz -= 500 * dt; } for (let i = parts.length - 1; i >= 0; i--) if (parts[i].life <= 0) parts.splice(i, 1);
  for (const p of pops) { p.life -= dt; p.z += 40 * dt; } for (let i = pops.length - 1; i >= 0; i--) if (pops[i].life <= 0) pops.splice(i, 1);
  // camera: frame everyone alive, zoom out as they spread, zoom in as they close
  const list = [me, ...bots, ...ghosts.values()].filter(o => o.alive); if (!list.length) list.push(me);
  let x0 = 1e9, x1 = -1e9; for (const o of list) { x0 = Math.min(x0, o.x); x1 = Math.max(x1, o.x); }
  const z = list.length > 1 ? clamp(740 / Math.max(x1 - x0, 1), .9, 1.4) : 1, half = 480 / (.83 * z), cx = clamp((x0 + x1) / 2, Math.min(half, 600), Math.max(WX - half, 600)), kk = Math.min(1, dt * 3.4);
  cam.x += (cx - cam.x) * kk; cam.z += (z - cam.z) * kk;
  net?.tick();
}

// ---------- drawing the fighters ----------
function drawRope(ox, oy, oz, tx, ty, tz, t, reel) {
  const a = proj(ox, oy, oz), b = proj(tx, ty, tz); ctx.save(); ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(143,243,255,.35)'; ctx.lineWidth = 6 * a.k; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  ctx.strokeStyle = '#eaffff'; ctx.lineWidth = 2; ctx.setLineDash([7, 6]); ctx.lineDashOffset = reel ? t * 90 : 0; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = '#8ff3ff'; ctx.beginPath(); ctx.arc(b.x, b.y, 4 + 2 * a.k, 0, 7); ctx.fill(); ctx.strokeStyle = '#04060a'; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
}
function drawF(o, isMe) {
  const p = proj(o.x, o.y, 0), k = p.k, lift = o.z * k, bodyY = p.y - lift;
  const pr = 60 * k * 1.9, pc = isMe ? '125,233,255' : '170,205,255', sh = clamp(1 - o.z / 420, .4, 1);   // holo pad
  ctx.save(); ctx.translate(p.x, p.y); ctx.scale(1, .3); const pg = ctx.createRadialGradient(0, 0, pr * .2, 0, 0, pr * 1.5); pg.addColorStop(0, `rgba(${pc},.5)`); pg.addColorStop(1, `rgba(${pc},0)`); ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(0, 0, pr * 1.5, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(8,20,32,.92)'; ctx.beginPath(); ctx.arc(0, 0, pr, 0, 7); ctx.fill(); ctx.strokeStyle = `rgba(${pc},.95)`; ctx.lineWidth = 4; ctx.stroke(); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, pr * .7, 0, 7); ctx.stroke(); ctx.restore();
  if (o.alive) { const bm = ctx.createLinearGradient(0, p.y - 150 * k, 0, p.y); bm.addColorStop(0, `rgba(${pc},0)`); bm.addColorStop(1, `rgba(${pc},.16)`); ctx.fillStyle = bm; ctx.beginPath(); ctx.moveTo(p.x - pr * .8, p.y); ctx.lineTo(p.x - pr * .45, p.y - 150 * k); ctx.lineTo(p.x + pr * .45, p.y - 150 * k); ctx.lineTo(p.x + pr * .8, p.y); ctx.fill(); }
  ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 3, 30 * k * 3.4 * sh, 8 * k * 3.4 * sh, 0, 0, 7); ctx.fill();
  const pose = { ...poseAt(!o.alive ? 3 : o.z > 4 ? .5 : 0) };
  if (o.alive) { pose.q = clamp((o.vx || 0) * o.face / 240, -1, 1) * 8; if (o.punchT > 0 || o.hook || o.hookMiss || o.rope) { pose.a1 = 100; pose.a2 = 100; } else if (o.waveT > 0) { pose.a1 = 150 + Math.sin(T * 14) * 22; pose.a2 = 172; } }
  ctx.save(); ctx.translate(p.x, bodyY); if (o.flip >= 0) { ctx.translate(0, -85 * k); ctx.rotate(-o.flip * o.face); ctx.translate(0, 85 * k); }
  ctx.scale(k * o.face, k); ctx.filter = o.hitT > 0 ? 'brightness(2.2)' : isMe ? 'none' : `hue-rotate(${o.hue}deg)`; if (o.dashT > 0) ctx.globalAlpha = .6;
  drawRobot(ctx, { p: pose, wx: 0, wy: -8 * SC, SC, head: o.alive ? o.aimA - (o.recoil ? 5 : 0) : 0, roll: o.roll || 0, health: o.health, alpha: !o.alive ? .5 : o.inv > 0 && !isMe ? .75 : 1, t: T, glow: o.lcd > o.st.lcd * .6 });
  ctx.restore(); ctx.filter = 'none';
  if (o.charge > .3) { const f = clamp(o.charge / CHARGE_FULL, 0, 1), hx = p.x + o.face * 8 * k * 3, hy = bodyY - 165 * k; ctx.save(); ctx.globalCompositeOperation = 'lighter'; const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, (14 + 34 * f) * cam.z); g.addColorStop(0, f >= 1 ? 'rgba(255,245,220,.95)' : 'rgba(255,200,120,.85)'); g.addColorStop(1, 'rgba(255,120,60,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(hx, hy, (14 + 34 * f) * cam.z, 0, 7); ctx.fill(); ctx.restore(); ctx.strokeStyle = f >= 1 ? '#fff3d6' : '#ffb454'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, bodyY - 90 * k, (40 + 8 * Math.sin(T * 30)) * cam.z * f + 8, 0, 7); ctx.stroke(); }
  const top = bodyY - 180 * k - 8, bw = 54 * cam.z, bx = p.x - bw / 2;
  if (o.alive) { ctx.fillStyle = 'rgba(190,215,235,.18)'; ctx.fillRect(bx, top - 16, bw, 4); ctx.fillStyle = isMe ? '#8ff3ff' : '#ff9b9b'; ctx.fillRect(bx, top - 16, bw * clamp(o.hp / o.st.hp, 0, 1), 4); }
  ctx.font = '600 11px ui-monospace,Consolas,monospace'; ctx.textAlign = 'center'; const label = o.name + (o.kills ? '  ·  ' + o.kills + ' KO' : '') + (o.alive ? '' : '  (down)');
  ctx.fillStyle = 'rgba(4,8,12,.7)'; const w = ctx.measureText(label).width + 14; ctx.fillRect(p.x - w / 2, top - 12, w, 16); ctx.fillStyle = isMe ? '#8ff3ff' : '#eef3f7'; ctx.fillText(label, p.x, top);
  if (o.bubble && o.bubble.life > 0) {
    const words = o.bubble.text.split(' '), lines = []; let cur = ''; ctx.font = '12px system-ui,sans-serif';
    for (const wd of words) { const tst = cur ? cur + ' ' + wd : wd; if (ctx.measureText(tst).width > 170 && cur) { lines.push(cur); cur = wd; } else cur = tst; } lines.push(cur);
    const bw2 = Math.min(190, Math.max(...lines.map(l => ctx.measureText(l).width)) + 16), bh = lines.length * 15 + 10, bx2 = clamp(p.x - bw2 / 2, 6, W - bw2 - 6), by = top - 30 - bh;
    ctx.globalAlpha = clamp(o.bubble.life, 0, 1); ctx.fillStyle = 'rgba(238,243,247,.96)'; ctx.beginPath(); ctx.roundRect(bx2, by, bw2, bh, 8); ctx.fill(); ctx.beginPath(); ctx.moveTo(p.x - 5, by + bh); ctx.lineTo(p.x, by + bh + 7); ctx.lineTo(p.x + 5, by + bh); ctx.fill();
    ctx.fillStyle = '#0a0f14'; ctx.textAlign = 'left'; lines.forEach((l, i) => ctx.fillText(l, bx2 + 8, by + 17 + i * 15)); ctx.globalAlpha = 1;
  }
}
function drawFx() {
  for (const r of [me, ...bots, ...ghosts.values()]) {
    if (r.hook) { const tg = hookTarget(r.hook), f = Math.min(1, r.hook.t / .08), tx = r.x + (tg.x - r.x) * f, ty = r.y + (tg.y - r.y) * f; drawRope(r.x, r.y, r.z + 100, tx, ty, 62, T, true); }
    else if (r.hookMiss) { const m = r.hookMiss, f = Math.sin(clamp(m.t / .3, 0, 1) * Math.PI); drawRope(r.x, r.y, r.z + 100, r.x + m.dx * m.len * f, r.y + m.dy * m.len * f, 100, T, false); }
    else if (r.rope) { const m = r.rope, f = Math.min(1, (.45 - m.t) / .12); drawRope(r.x, r.y, r.z + 100, r.x + m.dx * m.len * f, r.y + m.dy * m.len * f, 80, T, true); }
  }
  for (const s of shots) { const p = proj(s.x, s.y, s.z), q = proj(s.x - s.vx * (s.pierce ? .09 : .035), s.y - s.vy * (s.pierce ? .09 : .035), s.z); ctx.lineCap = 'round'; ctx.strokeStyle = s.pierce ? 'rgba(255,180,84,.55)' : 'rgba(255,107,107,.45)'; ctx.lineWidth = (s.w || (s.big ? 10 : 6)) * cam.z * .8; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(p.x, p.y); ctx.stroke(); ctx.strokeStyle = s.pierce ? '#fff3d6' : '#fff'; ctx.lineWidth = (s.pierce ? s.w * .35 : s.big ? 3 : 2) * cam.z; ctx.stroke(); }
  for (const f of parts) { const p = proj(f.x, f.y, f.z); ctx.globalAlpha = clamp(f.life * 1.6, 0, 1); ctx.fillStyle = f.col; ctx.fillRect(p.x, p.y, 3, 3); } ctx.globalAlpha = 1;
  ctx.textAlign = 'center'; ctx.font = '600 12px ui-monospace,Consolas,monospace'; for (const q of pops) { const p = proj(q.x, q.y, q.z); ctx.globalAlpha = clamp(q.life * 1.5, 0, 1); ctx.fillStyle = q.col; ctx.fillText(q.text, p.x, p.y); } ctx.globalAlpha = 1;
}
function hud() {
  ctx.textAlign = 'left'; ctx.font = '11px ui-monospace,Consolas,monospace'; ctx.fillStyle = '#16384f'; ctx.fillText(mode === 'online' ? 'MOTHERSHIP  /  DECK 04  /  LIVE SPARRING' : 'MOTHERSHIP  /  DECK 04  /  PREVIEW  /  SPARRING BOTS', 54, 24);
  const bx = 20, by = H - 54, bw = 220, f = 'rgba(190,215,235,.2)'; ctx.font = '600 11px ui-monospace,Consolas,monospace';
  ctx.fillStyle = 'rgba(4,8,12,.55)'; ctx.fillRect(bx - 8, by - 22, bw + 150, 66);
  ctx.fillStyle = f; ctx.fillRect(bx, by, bw, 8); ctx.fillStyle = me.hp / me.st.hp > .3 ? '#8ff3ff' : '#ff6b6b'; ctx.fillRect(bx, by, bw * clamp(me.hp / me.st.hp, 0, 1), 8); ctx.fillStyle = '#c9d6e0'; ctx.fillText(`HULL ${Math.max(0, Math.round(me.hp))}/${Math.round(me.st.hp)}   KO ${me.kills}`, bx, by - 6);
  ctx.fillStyle = f; ctx.fillRect(bx, by + 14, bw, 4); ctx.fillStyle = me.dashCd > 0 ? '#ffb454' : '#8ff3ff'; ctx.fillRect(bx, by + 14, bw * (1 - me.dashCd / (1.4 / me.st.dash)), 4); ctx.fillStyle = '#c9d6e0'; ctx.fillText('DASH', bx + bw + 8, by + 19);
  ctx.fillStyle = f; ctx.fillRect(bx, by + 22, bw, 4); ctx.fillStyle = me.hookCd > 0 ? '#ffb454' : '#8ff3ff'; ctx.fillRect(bx, by + 22, bw * (1 - me.hookCd / .7), 4); ctx.fillStyle = '#c9d6e0'; ctx.fillText('HOOK', bx + bw + 8, by + 27);
  const cf = clamp(me.charge / CHARGE_FULL, 0, 1); ctx.fillStyle = f; ctx.fillRect(bx, by + 30, bw, 6); ctx.fillStyle = cf >= 1 ? '#fff3d6' : me.charge > .3 ? '#ffb454' : '#6b7a8a'; ctx.fillRect(bx, by + 30, bw * cf, 6); ctx.fillStyle = cf >= 1 ? '#ffb454' : '#c9d6e0'; ctx.fillText(cf >= 1 ? 'RELEASE: SUPER BLAST' : 'HOLD FIRE TO CHARGE', bx + bw + 8, by + 36);
  if (!me.alive) { ctx.fillStyle = 'rgba(4,6,10,.5)'; ctx.fillRect(0, H / 2 - 44, W, 78); ctx.textAlign = 'center'; ctx.fillStyle = '#eef3f7'; ctx.font = '400 34px "Bodoni 72",Didot,Georgia,serif'; ctx.fillText('Knocked out', W / 2, H / 2 - 4); ctx.fillStyle = '#8ff3ff'; ctx.font = '12px ui-monospace,Consolas,monospace'; ctx.fillText(`BACK IN ${Math.ceil(me.down)}`, W / 2, H / 2 + 20); }
  if (ptr.has && !pad.on && me.alive && document.activeElement === cv) { ctx.strokeStyle = 'rgba(255,155,155,.9)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(ptr.x, ptr.y, 9, 0, 7); ctx.moveTo(ptr.x - 15, ptr.y); ctx.lineTo(ptr.x - 5, ptr.y); ctx.moveTo(ptr.x + 5, ptr.y); ctx.lineTo(ptr.x + 15, ptr.y); ctx.moveTo(ptr.x, ptr.y - 15); ctx.lineTo(ptr.x, ptr.y - 5); ctx.moveTo(ptr.x, ptr.y + 5); ctx.lineTo(ptr.x, ptr.y + 15); ctx.stroke(); }
}

// ---------- the garage (the same parts and power budget as the Arena) ----------
let acct = { user: null, note: 'Sign in with Google to keep your robot on every device.', ok: false }, saveTimer = 0;
async function saveCloud() {
  if (!acct.user) return;
  try { const c = await cloud(); await c.F.setDoc(c.F.doc(c.db, 'users', acct.user.uid, 'robot', 'main'), { head: build.head, torso: build.torso, arms: build.arms, legs: build.legs, updatedAt: c.F.serverTimestamp() }); acct.note = 'Robot saved to your profile.'; acct.ok = true; }
  catch (e) { console.warn('Lobby: could not save the robot', e); acct.note = 'Could not save to your profile just now. Your build is kept on this device.'; acct.ok = false; }
  renderGarage();
}
const queueSave = () => { if (!acct.user) return; clearTimeout(saveTimer); saveTimer = setTimeout(saveCloud, 700); };
function applyBuild() { const old = me.st.hp; me.build = build; me.st = stats(build); me.hp = me.alive ? clamp(me.hp / old * me.st.hp, 1, me.st.hp) : 0; }
function renderGarage() {
  const c = cost(build), st = stats(build), left = BUDGET - c;
  gEl.innerHTML = `<p class="gar-note${acct.ok ? ' ok' : ''}"><span>${acct.user ? (acct.user.displayName || 'Signed in') + ': ' : ''}${acct.note}</span>${acct.user ? '' : '<button type="button" class="btn small" data-signin="1">Sign in with Google</button>'}</p>`;
  gEl.innerHTML += `<div class="gar-head"><div><span class="mono">Chassis power</span><b>${c} / ${BUDGET}</b></div><div class="pw"><i style="width:${Math.min(100, c / BUDGET * 100)}%"></i></div><span class="mono">${left} left</span></div>
  <div class="gar-body"><div class="gar-slots">${SLOTS.map(s => `<fieldset><legend class="mono">${SLOT_NAME[s]}</legend>${inSlot(s).map(p => {
    const cur = build[s] === p.id, can = cur || c - byId[build[s]].cost + p.cost <= BUDGET;
    return `<button type="button" class="part${cur ? ' on' : ''}${can ? '' : ' no'}" data-s="${s}" data-p="${p.id}" ${can ? '' : 'aria-disabled="true"'}><b>${p.name}</b><em>${p.cost}</em><small>${p.desc}</small></button>`;
  }).join('')}</fieldset>`).join('')}</div>
  <div class="gar-stats"><span class="mono">Your robot</span>${bars(st).map(([n, v]) => `<div class="bar"><span>${n}</span><i><u style="width:${Math.round(v * 100)}%"></u></i></div>`).join('')}
  <p class="note">Every chassis has the same ${BUDGET} points. A strong part costs more and heavy parts slow you down. Changes apply to your robot on the deck straight away, and other players see them.</p></div></div>`;
}
gEl.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.signin) { askSignIn(); return; }
  if (b.dataset.p) { if (b.getAttribute('aria-disabled')) { sfx.alarm(); return; } build = { ...build, [b.dataset.s]: b.dataset.p }; saveBuild(build); applyBuild(); queueSave(); net?.publish(true); sfx.blip(); renderGarage(); }
});

// ---------- live lobby (Firestore) ----------
async function goOnline(user) {
  const c = await cloud(); if (!c) { statusEl.textContent = 'Could not reach the server. Showing the preview.'; startPreview(); return null; }
  const { F, db } = c, base = ['lobbies', 'main']; let name = user.displayName || 'Player', needSave = true;
  try { const s = await F.getDoc(F.doc(db, 'users', user.uid)); if (s.exists() && s.data().displayName) name = s.data().displayName; } catch (e) { console.warn('Lobby: profile read failed', e); }
  try { const s = await F.getDoc(F.doc(db, 'users', user.uid, 'robot', 'main')); if (s.exists()) { const d = s.data(), b = { head: d.head, torso: d.torso, arms: d.arms, legs: d.legs }; if (valid(b)) { build = b; saveBuild(build); needSave = false; acct.note = 'Your saved robot is loaded.'; acct.ok = true; } } } catch (e) { /* use the local build */ }
  Object.assign(me, { uid: user.uid, name: name.slice(0, 40), hue: hueOf(user.uid), x: 380 + Math.random() * 440, y: 150 + Math.random() * 100, kills: 0 }); me.alive = true; applyBuild(); me.hp = me.st.hp; renderGarage(); if (needSave) saveCloud();
  const meRef = F.doc(db, ...base, 'players', user.uid); let lastSig = '', sentAt = 0, dead = false; const unsubs = [];
  const fields = () => ({ x: Math.round(me.x), y: Math.round(me.y), z: Math.round(clamp(me.z, 0, 400)), face: me.face, aim: Math.round(clamp(me.aimA, -50, 50)), fl: me.flip >= 0 ? Math.min(360, Math.round(me.flip * 57.2958)) : 0, hue: me.hue, wave: me.wave, punch: me.punches, hp: me.alive ? Math.max(1, Math.round(clamp(me.hp, 0, 1000))) : 0, kills: me.kills, by: me.alive ? '' : String(me.by || '').slice(0, 128), head: build.head, torso: build.torso, arms: build.arms, legs: build.legs });
  try { await F.setDoc(meRef, { name: me.name, ...fields(), t: F.serverTimestamp() }); } catch (e) { console.warn('Lobby: could not join', e); statusEl.textContent = 'Could not join the lobby just now. Showing the preview.'; startPreview(); return null; }
  stopPreview(); lastSig = JSON.stringify(fields()); sentAt = performance.now(); statusEl.textContent = 'You are in the lobby. Players can hit each other: this is casual sparring.';
  const cutoff = F.Timestamp.fromMillis(Date.now() - 60000);
  const mkGhost = (id, d) => { const b = { head: d.head, torso: d.torso, arms: d.arms, legs: d.legs }, bb = valid(b) ? b : { ...DEFAULT_BUILD }, g = mkF(String(d.name).slice(0, 40), bb, d.x, d.y, d.hue, false); Object.assign(g, { uid: id, tx: d.x, ty: d.y, tz: d.z || 0, taim: d.aim || 0, face: d.face, hp: d.hp, kills: d.kills || 0, punches: d.punch || 0, wave: d.wave, fl: d.fl || 0, seenAt: Date.now(), alive: d.hp > 0, rope: null }); return g; };
  unsubs.push(F.onSnapshot(F.query(F.collection(db, ...base, 'players'), F.where('t', '>', cutoff)), snap => {
    for (const ch of snap.docChanges()) {
      const id = ch.doc.id; if (id === user.uid) continue;
      if (ch.type === 'removed') { ghosts.delete(id); continue; }
      const d = ch.doc.data({ serverTimestamps: 'estimate' }); let g = ghosts.get(id);
      if (!g) { g = mkGhost(id, d); ghosts.set(id, g); addLine('', `${g.name} arrived`, false, true); sfx.blip(); continue; }
      const b = { head: d.head, torso: d.torso, arms: d.arms, legs: d.legs }; if (valid(b) && (b.head !== g.build.head || b.torso !== g.build.torso || b.arms !== g.build.arms || b.legs !== g.build.legs)) { g.build = b; const old = g.st.hp; g.st = stats(b); void old; }
      if (d.wave !== g.wave) { g.waveT = 1.6; g.wave = d.wave; }
      if (d.punch !== g.punches) { g.punchT = .22; g.punches = d.punch; }
      if (d.hp < g.hp) { g.hitT = .25; pop(g.x, g.y, 190, '-' + Math.round(g.hp - d.hp), '#ffb454'); burst(g.x, g.y, 80, 6, '#ff9b9b', 120); sfx.spark(); }
      if (g.hp > 0 && d.hp <= 0) { g.alive = false; burst(g.x, g.y, 90, 30, '#ffb454', 260); sfx.boom(); if (d.by === user.uid) { me.kills++; pop(g.x, g.y, 230, 'KO!', '#8ff3ff'); addLine('', `You knocked out ${g.name}.`, false, true); } renderWho(); }
      if (g.hp <= 0 && d.hp > 0) g.alive = true;
      g.hp = d.hp; g.kills = d.kills || 0; g.tx = d.x; g.ty = d.y; g.tz = d.z || 0; g.taim = d.aim || 0; g.fl = d.fl || 0; g.face = d.face; g.seenAt = Date.now();
    }
    statusEl.textContent = ghosts.size ? `${ghosts.size + 1} players in the lobby. Hits are judged on each player's own screen: casual sparring.` : 'You are the only one here right now.'; renderWho();
  }, e => { console.warn('Lobby: player feed stopped', e); statusEl.textContent = 'Lost the connection to the lobby.'; }));
  unsubs.push(F.onSnapshot(F.query(F.collection(db, ...base, 'fx'), F.where('createdAt', '>', cutoff)), snap => {
    for (const ch of snap.docChanges()) {
      if (ch.type !== 'added') continue; const ev = ch.doc.data({ serverTimestamps: 'estimate' }); if (ev.uid === user.uid) continue;
      const age = Date.now() - (ev.createdAt?.toMillis?.() ?? Date.now()); if (age > 2500) continue; const g = ghosts.get(ev.uid); if (!g) continue;
      if (ev.k === 's') shots.push({ x: ev.x, y: ev.y, z: 120, vx: ev.dx * 760, vy: ev.dy * 760, dmg: g.st.laser, o: g, src: { x: ev.x, y: ev.y, uid: ev.uid, name: g.name }, remote: true, life: g.st.range / 760, big: g.st.laser > 14 });
      else if (ev.k === 'b') { const f = clamp(ev.f, .25, 1); shots.push({ x: ev.x, y: ev.y, z: 120, vx: ev.dx * 980, vy: ev.dy * 980, dmg: g.st.laser * (1.2 + 4.4 * f), o: g, src: { x: ev.x, y: ev.y, uid: ev.uid, name: g.name }, remote: true, life: g.st.range * (1.2 + .5 * f) / 980, big: true, w: 10 + 16 * f, pierce: true, hit: new Set(), kb: 1.5 + 2 * f }); sfx.superBlast(f); }
      else if (ev.k === 'p') { g.punchT = .22; if (me.alive && Math.hypot(me.x - ev.x, me.y - ev.y) < 74 && (me.x - ev.x) * ev.dx > -10 && Math.abs(me.z - g.z) < 60) damage(me, g.st.punch, { x: ev.x, y: ev.y, uid: ev.uid, name: g.name }, 'punch', 1 + (g.st.knock || 0) * .8); }
      else if (ev.k === 'h') { g.rope = { dx: ev.dx, dy: ev.dy, len: ev.f * HOOK_RANGE, t: .45 }; sfx.pull(); }
      if (ev.k === 's') sfx.laser();
    }
  }, e => console.warn('Lobby: fight feed stopped', e)));
  let firstChat = true;
  unsubs.push(F.onSnapshot(F.query(F.collection(db, ...base, 'chat'), F.orderBy('createdAt', 'desc'), F.limit(40)), snap => {
    const added = snap.docChanges().filter(c2 => c2.type === 'added').map(c2 => c2.doc.data({ serverTimestamps: 'estimate' })).sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
    for (const m of added) {
      const text = String(m.text).slice(0, 200), nm = String(m.name).slice(0, 40), mine = m.uid === user.uid; addLine(nm, text, mine, false);
      const fresh = Date.now() - (m.createdAt?.toMillis?.() ?? Date.now()) < 12000;
      if (fresh || !firstChat) { const who = mine ? me : ghosts.get(m.uid); if (who) say(who, text); if (!mine) sfx.blip(); }
    }
    firstChat = false;
  }, e => console.warn('Lobby: chat feed stopped', e)));
  const hb = setInterval(() => n.publish(true), 12000);
  const leave = () => { if (dead) return; dead = true; clearInterval(hb); unsubs.forEach(u => u()); ghosts.clear(); F.deleteDoc(meRef).catch(() => {}); };
  addEventListener('pagehide', leave);
  const n = {
    leave,
    publish(force) {
      if (dead) return; const f = fields(), sig = JSON.stringify(f), now = performance.now();
      if (!force && (sig === lastSig || now - sentAt < 200)) return; if (force && sig === lastSig && now - sentAt < 1000) return; if (now - sentAt < 60) return;
      sentAt = now; lastSig = sig; F.updateDoc(meRef, { name: me.name, ...f, t: F.serverTimestamp() }).catch(e => console.warn('Lobby: position not sent', e));
    },
    tick() { this.publish(false); },
    async fx(k, x, y, dx, dy, f2) {
      if (dead) return; try { const ref = await F.addDoc(F.collection(db, ...base, 'fx'), { uid: user.uid, k, x: Math.round(x), y: Math.round(y), dx: +dx.toFixed(3), dy: +dy.toFixed(3), f: +clamp(f2, 0, 1).toFixed(3), createdAt: F.serverTimestamp() }); setTimeout(() => F.deleteDoc(ref).catch(() => {}), 4000); } catch (e) { console.warn('Lobby: action not sent', e); }
    },
    async send(text) { await F.addDoc(F.collection(db, ...base, 'chat'), { uid: user.uid, name: me.name, text, createdAt: F.serverTimestamp() }); },
  };
  return n;
}

form.addEventListener('submit', async e => {
  e.preventDefault(); const text = input.value.replace(/\s+/g, ' ').trim().slice(0, 200); if (!text) return;
  if (!net) { addLine('', 'Sign in with Google to chat with other players.', false, true); return; }
  input.value = ''; try { await net.send(text); } catch (err) { console.warn('Lobby: message not sent', err); addLine('', 'That message could not be sent.', false, true); }
});
signBtn.addEventListener('click', () => askSignIn());
let session = 0;
onUser(async u => {
  const mine = ++session; net?.leave(); net = null; me.uid = null; acct.user = u;
  if (!u) { mode = 'preview'; me.name = 'You'; me.kills = 0; statusEl.textContent = 'Preview with sparring bots. Sign in with Google to meet real players and chat.'; signBtn.hidden = false; input.placeholder = 'Sign in to chat'; acct.note = 'Sign in with Google to keep your robot on every device.'; acct.ok = false; renderGarage(); startPreview(); renderWho(); return; }
  mode = 'online'; signBtn.hidden = true; input.placeholder = 'Say something (Enter to chat, Esc to leave the box)'; statusEl.textContent = 'Joining the lobby...'; acct.note = 'Loading your robot...'; acct.ok = false; renderGarage();
  const n = await goOnline(u); if (mine !== session) { n?.leave(); return; } net = n; if (!n) mode = 'preview'; renderGarage(); renderWho();
});

// ---------- loop ----------
function draw() {
  deck(T); space(T); ctx.drawImage(frameLayer, 0, 0); consoles(T);
  const list = [{ y: TBL.y, f: () => table(T) }, { y: me.y, f: () => drawF(me, true) }, ...bots.map(b => ({ y: b.y, f: () => drawF(b, false) })), ...[...ghosts.values()].map(g => ({ y: g.y, f: () => drawF(g, false) }))].sort((a, b) => a.y - b.y); for (const d of list) d.f();
  drawFx(); foreground(T);
  const v = ctx.createRadialGradient(480, 280, 260, 480, 280, 620); v.addColorStop(0, 'transparent'); v.addColorStop(1, 'rgba(0,0,0,.5)'); ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  hud();
}
let visible = true; new IntersectionObserver(e => { visible = e[0].isIntersecting; }, { threshold: .05 }).observe(cv);
function frame(ms) { requestAnimationFrame(frame); const dt = Math.min(.05, (ms - last) / 1000 || 0); last = ms; if (!visible || document.hidden) return; step(dt); draw(); }
renderGarage(); startPreview(); renderWho(); addLine('', 'Welcome aboard. WASD moves, the mouse aims, click fires (hold to charge), right-click punches, Space jumps (tap twice for a double jump, three times for a backflip), Shift dashes, R fires the grapple. Enter opens chat.', false, true); requestAnimationFrame(frame);
window.__lobby = { me, bots, ghosts, shots, cam, jumpPress, fireHook, punch, shoot, superBlast, dash, damage, get mode() { return mode; }, get net() { return net; } };
