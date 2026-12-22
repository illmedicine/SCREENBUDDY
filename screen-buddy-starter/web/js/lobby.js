// RAVEN-1 Mothership lobby: walk around an observation deck, see other players live, and chat.
// Signed-in players share lobbies/main in Firestore (rules: /firestore.rules). Signed-out visitors get a preview with
// simulated visitors so the room is never empty. Chat text is only ever put on the page as text.
import { poseAt, drawRobot, sfx, clamp } from './rr-common.js';
import { valid, loadBuild, DEFAULT_BUILD } from './rr-parts.js';
import { cloud, onUser, askSignIn } from './cloud.js';

const cv = document.getElementById('lobby'), ctx = cv.getContext('2d'), W = 960, H = 560, SC = 1.55;
const logEl = document.getElementById('l-log'), form = document.getElementById('l-form'), input = document.getElementById('l-text'), statusEl = document.getElementById('l-status'), listEl = document.getElementById('l-who'), signBtn = document.getElementById('l-signin');
const WX = 1200, WY = 260;

// ---------- state ----------
const me = { uid: null, name: 'You', x: 600, y: 200, vx: 0, vy: 0, face: 1, tx: null, ty: null, wave: 0, waveT: 0, hue: 0, roll: 0, bubble: null, build: { ...DEFAULT_BUILD } };
const others = new Map();           // uid -> { name, x, y, tx, ty, face, vx, roll, hue, wave, waveT, seenAt, bubble, build, demo }
const keys = {}; let mode = 'preview', net = null, last = 0, T = 0;
const hueOf = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

// ---------- projection (a deck seen from the front, a little from above) ----------
const proj = (x, y) => { const d = clamp(y / WY, 0, 1.1), sc = .62 + .42 * d; return { x: 480 + (x - 600) * sc, y: 312 + d * 232, k: .38 + .26 * d }; };
const unproj = (sx, sy) => { const d = clamp((sy - 312) / 232, 0, 1.1), sc = .62 + .42 * d; return { x: 600 + (sx - 480) / sc, y: d * WY }; };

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
  const c = proj(600, 125), r = 70;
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

// ---------- robots ----------
function robotAt(o, isMe) {
  const p = proj(o.x, o.y), k = p.k, speed = Math.abs(o.vx || 0) + Math.abs(o.vy || 0);
  const pr = 60 * k * 1.9, pc = isMe ? '125,233,255' : '170,205,255';   // holo pad
  ctx.save(); ctx.translate(p.x, p.y); ctx.scale(1, .3); const pg = ctx.createRadialGradient(0, 0, pr * .2, 0, 0, pr * 1.5); pg.addColorStop(0, `rgba(${pc},.5)`); pg.addColorStop(1, `rgba(${pc},0)`); ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(0, 0, pr * 1.5, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(8,20,32,.92)'; ctx.beginPath(); ctx.arc(0, 0, pr, 0, 7); ctx.fill(); ctx.strokeStyle = `rgba(${pc},.95)`; ctx.lineWidth = 4; ctx.stroke(); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, pr * .7, 0, 7); ctx.stroke(); ctx.restore();
  const bm = ctx.createLinearGradient(0, p.y - 150 * k, 0, p.y); bm.addColorStop(0, `rgba(${pc},0)`); bm.addColorStop(1, `rgba(${pc},.16)`); ctx.fillStyle = bm; ctx.beginPath(); ctx.moveTo(p.x - pr * .8, p.y); ctx.lineTo(p.x - pr * .45, p.y - 150 * k); ctx.lineTo(p.x + pr * .45, p.y - 150 * k); ctx.lineTo(p.x + pr * .8, p.y); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 3, 30 * k * 3.4, 8 * k * 3.4, 0, 0, 7); ctx.fill();
  const pose = { ...poseAt(0) }; pose.q = clamp((o.vx || 0) * o.face / 230, -1, 1) * 6;
  if (o.waveT > 0) { pose.a1 = 150 + Math.sin(T * 14) * 22; pose.a2 = 172; }
  ctx.save(); ctx.translate(p.x, p.y); ctx.scale(k * o.face, k); ctx.filter = isMe ? 'none' : `hue-rotate(${o.hue}deg)`;
  drawRobot(ctx, { p: pose, wx: 0, wy: -8 * SC, SC, head: o.waveT > 0 ? -4 : 0, roll: o.roll || 0, health: undefined, alpha: o.demo ? .92 : 1, t: T });
  ctx.restore(); ctx.filter = 'none'; void speed;
  const top = p.y - 180 * k - 8; ctx.font = '600 11px ui-monospace,Consolas,monospace'; ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(4,8,12,.7)'; const w = ctx.measureText(o.name).width + 14; ctx.fillRect(p.x - w / 2, top - 12, w, 16); ctx.fillStyle = isMe ? '#8ff3ff' : '#eef3f7'; ctx.fillText(o.name, p.x, top);
  if (o.bubble && o.bubble.life > 0) {
    const words = o.bubble.text.split(' '), lines = []; let cur = ''; ctx.font = '12px system-ui,sans-serif';
    for (const wd of words) { const tst = cur ? cur + ' ' + wd : wd; if (ctx.measureText(tst).width > 170 && cur) { lines.push(cur); cur = wd; } else cur = tst; } lines.push(cur);
    const bw = Math.min(190, Math.max(...lines.map(l => ctx.measureText(l).width)) + 16), bh = lines.length * 15 + 10, bx = clamp(p.x - bw / 2, 6, W - bw - 6), by = top - 22 - bh;
    ctx.globalAlpha = clamp(o.bubble.life, 0, 1); ctx.fillStyle = 'rgba(238,243,247,.96)'; ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 8); ctx.fill(); ctx.beginPath(); ctx.moveTo(p.x - 5, by + bh); ctx.lineTo(p.x, by + bh + 7); ctx.lineTo(p.x + 5, by + bh); ctx.fill();
    ctx.fillStyle = '#0a0f14'; ctx.textAlign = 'left'; lines.forEach((l, i) => ctx.fillText(l, bx + 8, by + 17 + i * 15)); ctx.globalAlpha = 1;
  }
}

// ---------- chat log (text only) ----------
function addLine(name, text, mine, system) {
  const p = document.createElement('p'); if (system) p.className = 'sys'; else if (mine) p.className = 'me';
  if (!system) { const b = document.createElement('b'); b.textContent = name; p.append(b, ' '); }
  p.append(document.createTextNode(text)); logEl.append(p); while (logEl.childElementCount > 80) logEl.firstElementChild.remove(); logEl.scrollTop = logEl.scrollHeight;
}
function say(o, text) { o.bubble = { text, life: 7 }; }
function renderWho() {
  const names = [me, ...others.values()].map(o => o.name + (o === me ? ' (you)' : o.demo ? ' (preview)' : ''));
  listEl.replaceChildren(...names.map(n => { const li = document.createElement('li'); li.textContent = n; return li; }));
}

// ---------- movement ----------
addEventListener('keydown', e => {
  if (document.activeElement === input) { if (e.key === 'Escape') input.blur(); return; }
  const k = e.key.toLowerCase(); keys[k] = true;
  if (k === 'enter') { e.preventDefault(); input.focus(); }
  if (k === 'g' && !e.repeat) wave();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k) && document.activeElement === cv) e.preventDefault();
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
cv.addEventListener('pointerdown', e => { sfx.unlock(); cv.focus({ preventScroll: true }); const r = cv.getBoundingClientRect(), p = unproj((e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H); if (p.y < -10) return; me.tx = clamp(p.x, 50, WX - 50); me.ty = clamp(p.y, 8, WY - 10); });
document.getElementById('l-wave').addEventListener('click', wave);
function wave() { me.wave++; me.waveT = 1.6; sfx.grab(); net?.touch(true); }
function pad() { const g = (navigator.getGamepads?.() || []).find(x => x && x.connected); if (!g) return [0, 0]; const dz = v => Math.abs(v) < .2 ? 0 : v; return [dz(g.axes[0] || 0), dz(g.axes[1] || 0)]; }

function step(dt) {
  T += dt;
  const [gx, gy] = pad(); let ix = (keys['d'] || keys['arrowright'] ? 1 : 0) - (keys['a'] || keys['arrowleft'] ? 1 : 0) + gx, iy = (keys['s'] || keys['arrowdown'] ? 1 : 0) - (keys['w'] || keys['arrowup'] ? 1 : 0) + gy;
  if (ix || iy) { me.tx = null; const m = Math.hypot(ix, iy); if (m > 1) { ix /= m; iy /= m; } }
  else if (me.tx != null) { const dx = me.tx - me.x, dy = (me.ty - me.y) / .6, d = Math.hypot(dx, dy); if (d < 8) me.tx = null; else { ix = dx / d; iy = dy / d; } }
  const sp = 230; me.vx += (ix * sp - me.vx) * Math.min(1, dt * 9); me.vy += (iy * sp * .6 - me.vy) * Math.min(1, dt * 9);
  me.x = clamp(me.x + me.vx * dt, 50, WX - 50); me.y = clamp(me.y + me.vy * dt, 8, WY - 10);
  const tx = (me.x - 600) / 78, ty = (me.y - 125) / 34, q = tx * tx + ty * ty; if (q < 1) { const s = 1 / Math.sqrt(q || 1e-6); me.x = 600 + tx * s * 78; me.y = 125 + ty * s * 34; }
  if (Math.abs(me.vx) > 12) me.face = me.vx > 0 ? 1 : -1; me.roll += me.vx * dt / 8 * 57.3 * me.face; me.waveT = Math.max(0, me.waveT - dt);
  if (me.bubble) me.bubble.life -= dt;
  for (const o of others.values()) {
    if (o.demo) demoThink(o, dt);
    const px = o.x; o.x += (o.tx - o.x) * Math.min(1, dt * 7); o.y += (o.ty - o.y) * Math.min(1, dt * 7); o.vx = (o.x - px) / dt; o.vy = 0; if (Math.abs(o.vx) > 12) o.face = o.vx > 0 ? 1 : -1;
    o.roll += o.vx * dt / 8 * 57.3 * o.face; o.waveT = Math.max(0, o.waveT - dt); if (o.bubble) o.bubble.life -= dt;
    if (!o.demo && Date.now() - o.seenAt > 40000) others.delete(o.uid), renderWho();
  }
  net?.tick(dt);
}

// ---------- preview visitors (signed out) ----------
const DEMO = [['Nova-7', 'Looking for a sparring partner in the arena.'], ['Kestrel', 'Anyone tried the Springs legs yet? So bouncy.'], ['Orbit', 'That giant planet never gets old.'], ['Nova-7', 'My Rail Cannon build is slow but it hurts.'], ['Kestrel', 'Meet at the holo table in five?'], ['Orbit', 'Sign in and say hi!']];
function startPreview() {
  for (const o of [...others.values()]) if (!o.demo) others.delete(o.uid);
  if ([...others.values()].some(o => o.demo)) return;
  ['Nova-7', 'Kestrel', 'Orbit'].forEach((n, i) => others.set('demo' + i, { uid: 'demo' + i, name: n, x: 250 + i * 330, y: 60 + i * 60, tx: 250 + i * 330, ty: 60 + i * 60, face: 1, vx: 0, roll: 0, hue: hueOf(n), wave: 0, waveT: 0, seenAt: Date.now(), bubble: null, demo: true, think: 1 + i * 2, chat: 6 + i * 4 }));
  renderWho();
}
function demoThink(o, dt) {
  o.think -= dt; o.chat -= dt;
  if (o.think <= 0) { o.think = 3 + Math.random() * 4; o.tx = 80 + Math.random() * 1040; o.ty = 20 + Math.random() * 220; const ex = (o.tx - 600) / 90, ey = (o.ty - 125) / 40; if (ex * ex + ey * ey < 1) o.tx = o.tx < 600 ? 480 : 720; if (Math.random() < .2) { o.waveT = 1.6; } }
  if (o.chat <= 0) { o.chat = 14 + Math.random() * 14; const l = DEMO.filter(d => d[0] === o.name); const [n, t] = l[(Math.random() * l.length) | 0]; say(o, t); addLine(n, t, false, false); }
}
function stopPreview() { for (const [k, o] of others) if (o.demo) others.delete(k); }

// ---------- live lobby (Firestore) ----------
async function goOnline(user) {
  const c = await cloud(); if (!c) { statusEl.textContent = 'Could not reach the server. Showing the preview.'; startPreview(); return null; }
  const { F, db } = c, base = ['lobbies', 'main'];
  let name = user.displayName || 'Player', build = loadBuild();
  try { const s = await F.getDoc(F.doc(db, 'users', user.uid)); if (s.exists() && s.data().displayName) name = s.data().displayName; } catch (e) { console.warn('Lobby: profile read failed', e); }
  try { const s = await F.getDoc(F.doc(db, 'users', user.uid, 'robot', 'main')); if (s.exists()) { const d = s.data(), b = { head: d.head, torso: d.torso, arms: d.arms, legs: d.legs }; if (valid(b)) build = b; } } catch (e) { /* use the local build */ }
  Object.assign(me, { uid: user.uid, name: name.slice(0, 40), hue: hueOf(user.uid), build });
  const meRef = F.doc(db, ...base, 'players', user.uid); let lastSent = { x: -1, y: -1, face: 0, wave: -1 }, sentAt = 0, dead = false, unsubs = [];
  const payload = () => ({ name: me.name, x: Math.round(me.x), y: Math.round(me.y), face: me.face, hue: me.hue, wave: me.wave, head: build.head, torso: build.torso, arms: build.arms, legs: build.legs, t: F.serverTimestamp() });
  try { await F.setDoc(meRef, payload()); } catch (e) { console.warn('Lobby: could not join', e); statusEl.textContent = 'Could not join the lobby just now. Showing the preview.'; startPreview(); return null; }
  stopPreview(); lastSent = { x: me.x, y: me.y, face: me.face, wave: me.wave }; sentAt = performance.now();
  statusEl.textContent = 'You are in the lobby.';
  const cutoff = F.Timestamp.fromMillis(Date.now() - 60000);
  unsubs.push(F.onSnapshot(F.query(F.collection(db, ...base, 'players'), F.where('t', '>', cutoff)), snap => {
    for (const ch of snap.docChanges()) {
      const id = ch.doc.id; if (id === user.uid) continue;
      if (ch.type === 'removed') { others.delete(id); continue; }
      const d = ch.doc.data({ serverTimestamps: 'estimate' }), o = others.get(id);
      if (!o) { others.set(id, { uid: id, name: String(d.name).slice(0, 40), x: d.x, y: d.y, tx: d.x, ty: d.y, face: d.face, vx: 0, roll: 0, hue: d.hue, wave: d.wave, waveT: 0, seenAt: Date.now(), bubble: null, build: d }); addLine('', `${String(d.name).slice(0, 40)} arrived`, false, true); sfx.blip(); }
      else { if (d.wave !== o.wave) { o.waveT = 1.6; o.wave = d.wave; } o.tx = d.x; o.ty = d.y; o.face = d.face; o.seenAt = Date.now(); }
    }
    statusEl.textContent = others.size ? `${others.size + 1} players in the lobby.` : 'You are the only one here right now.'; renderWho();
  }, e => { console.warn('Lobby: player feed stopped', e); statusEl.textContent = 'Lost the connection to the lobby.'; }));
  let firstChat = true;
  unsubs.push(F.onSnapshot(F.query(F.collection(db, ...base, 'chat'), F.orderBy('createdAt', 'desc'), F.limit(40)), snap => {
    const added = snap.docChanges().filter(c => c.type === 'added').map(c => c.doc.data({ serverTimestamps: 'estimate' })).sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
    for (const m of added) {
      const text = String(m.text).slice(0, 200), nm = String(m.name).slice(0, 40), mine = m.uid === user.uid; addLine(nm, text, mine, false);
      const fresh = Date.now() - (m.createdAt?.toMillis?.() ?? Date.now()) < 12000;
      if (fresh || !firstChat) { const who = mine ? me : others.get(m.uid); if (who) say(who, text); if (!mine) sfx.blip(); }
    }
    firstChat = false;
  }, e => console.warn('Lobby: chat feed stopped', e)));
  const hb = setInterval(() => net.touch(true), 12000);
  const leave = () => { if (dead) return; dead = true; clearInterval(hb); unsubs.forEach(u => u()); F.deleteDoc(meRef).catch(() => {}); };
  addEventListener('pagehide', leave);
  return {
    leave,
    touch(force) {
      if (dead) return; const now = performance.now(), moved = Math.abs(me.x - lastSent.x) > 3 || Math.abs(me.y - lastSent.y) > 3 || me.face !== lastSent.face || me.wave !== lastSent.wave;
      if (!force && (!moved || now - sentAt < 400)) return; if (force && now - sentAt < 120 && !moved) return;
      sentAt = now; lastSent = { x: me.x, y: me.y, face: me.face, wave: me.wave };
      F.updateDoc(meRef, { x: Math.round(me.x), y: Math.round(me.y), face: me.face, wave: me.wave, t: F.serverTimestamp() }).catch(e => console.warn('Lobby: position not sent', e));
    },
    tick() { this.touch(false); },
    async send(text) { await F.addDoc(F.collection(db, ...base, 'chat'), { uid: user.uid, name: me.name, text, createdAt: F.serverTimestamp() }); },
  };
}

form.addEventListener('submit', async e => {
  e.preventDefault(); const text = input.value.replace(/\s+/g, ' ').trim().slice(0, 200); if (!text) return;
  if (!net) { addLine('', 'Sign in with Google to chat with other players.', false, true); return; }
  input.value = ''; try { await net.send(text); } catch (err) { console.warn('Lobby: message not sent', err); addLine('', 'That message could not be sent.', false, true); }
});
signBtn.addEventListener('click', () => askSignIn());
let session = 0;
onUser(async u => {
  const mine = ++session; net?.leave(); net = null; me.uid = null;
  if (!u) { mode = 'preview'; me.name = 'You'; statusEl.textContent = 'Preview. Sign in with Google to meet real players and chat.'; signBtn.hidden = false; input.placeholder = 'Sign in to chat'; startPreview(); renderWho(); return; }
  mode = 'online'; signBtn.hidden = true; input.placeholder = 'Say something (Enter to chat, Esc to leave the box)'; statusEl.textContent = 'Joining the lobby...';
  const n = await goOnline(u); if (mine !== session) { n?.leave(); return; } net = n; if (!n) { mode = 'preview'; } renderWho();
});

// ---------- loop ----------
function draw() {
  deck(T); space(T); ctx.drawImage(frameLayer, 0, 0); consoles(T);
  const list = [{ y: 125, f: () => table(T) }, { y: me.y, f: () => robotAt(me, true) }, ...[...others.values()].map(o => ({ y: o.y, f: () => robotAt(o, false) }))].sort((a, b) => a.y - b.y); for (const d of list) d.f();
  foreground(T);
  const v = ctx.createRadialGradient(480, 280, 260, 480, 280, 620); v.addColorStop(0, 'transparent'); v.addColorStop(1, 'rgba(0,0,0,.55)'); ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'left'; ctx.font = '11px ui-monospace,Consolas,monospace'; ctx.fillStyle = '#16384f'; ctx.fillText(mode === 'online' ? 'MOTHERSHIP  /  DECK 04  /  LIVE' : 'MOTHERSHIP  /  DECK 04  /  PREVIEW', 54, 24);
}
let visible = true; new IntersectionObserver(e => { visible = e[0].isIntersecting; }, { threshold: .05 }).observe(cv);
function frame(ms) { requestAnimationFrame(frame); const dt = Math.min(.05, (ms - last) / 1000 || 0); last = ms; if (!visible || document.hidden) return; step(dt); draw(); }
startPreview(); renderWho(); addLine('', 'Welcome aboard. Move with WASD or click the deck. G waves. Enter opens chat.', false, true); requestAnimationFrame(frame);
window.__lobby = { me, others, get mode() { return mode; } };
