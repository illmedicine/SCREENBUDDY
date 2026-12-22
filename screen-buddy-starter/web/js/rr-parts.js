// RAVEN-1 parts catalog. Shared by the garage, the arena, and later the online lobby.
// Every chassis has the same power budget, so no build can run top-tier parts in every slot.
export const BUDGET = 100;
export const SLOTS = ['head', 'torso', 'arms', 'legs'];
export const SLOT_NAME = { head: 'Head unit', torso: 'Torso core', arms: 'Arms', legs: 'Legs' };
export const BASE = { hp: 50, armor: 0, spd: 1, jump: 1, laser: 3, lcd: .7, range: 260, punch: 4, pcd: .7, mass: 0, dash: 1 };

// add: values added to the base. mul: multipliers on spd, jump and dash. Costs are power points.
export const PARTS = [
  // heads: laser damage, rate and range
  { id: 'h-cam',   slot: 'head', name: 'Cam-Lite',      cost: 6,  desc: 'Cheap and quick-firing. Weak bolts.',          add: { laser: 4, lcd: -.18, range: 40 } },
  { id: 'h-pulse', slot: 'head', name: 'Pulse Laser',   cost: 14, desc: 'Balanced all-round laser.',                      add: { laser: 8, lcd: -.1, range: 120 } },
  { id: 'h-burst', slot: 'head', name: 'Burst Array',   cost: 20, desc: 'Rapid fire, short range, lighter on the neck.',  add: { laser: 7, lcd: -.3, range: 20 }, mul: { spd: 1.03 } },
  { id: 'h-lance', slot: 'head', name: 'Lance',         cost: 26, desc: 'Heavy bolts with long reach.',                   add: { laser: 15, lcd: .05, range: 240, mass: 1 } },
  { id: 'h-rail',  slot: 'head', name: 'Rail Cannon',   cost: 36, desc: 'Huge damage, slow cycle, heavy on the chassis.', add: { laser: 28, lcd: .55, range: 340, mass: 2 } },
  // torsos: health and armour
  { id: 't-frame', slot: 'torso', name: 'Skeleton Frame', cost: 6,  desc: 'Barely any protection, no weight.',        add: { hp: 20 }, mul: { spd: 1.06, jump: 1.06 } },
  { id: 't-core',  slot: 'torso', name: 'Standard Core',  cost: 14, desc: 'A sensible middle.',                       add: { hp: 50, armor: .04 } },
  { id: 't-cell',  slot: 'torso', name: 'Dual Cell',      cost: 20, desc: 'Extra battery. A faster dash.',            add: { hp: 55, armor: .05 }, mul: { dash: 1.35 } },
  { id: 't-plate', slot: 'torso', name: 'Plated Torso',   cost: 26, desc: 'Tough and heavy.',                         add: { hp: 90, armor: .12, mass: 1 } },
  { id: 't-fort',  slot: 'torso', name: 'Fortress Core',  cost: 36, desc: 'The biggest armour. Slow and heavy.',      add: { hp: 140, armor: .22, mass: 2 } },
  // arms: punch
  { id: 'a-light', slot: 'arms', name: 'Light Arms',   cost: 6,  desc: 'Quick jabs.',                               add: { punch: 5, pcd: -.25 } },
  { id: 'a-servo', slot: 'arms', name: 'Servo Arms',   cost: 14, desc: 'Even punch.',                               add: { punch: 10, pcd: -.1 } },
  { id: 'a-grip',  slot: 'arms', name: 'Grappler',     cost: 20, desc: 'Moderate hits that knock foes back hard.',  add: { punch: 12, pcd: 0, knock: 1 } },
  { id: 'a-hyd',   slot: 'arms', name: 'Hydraulic',    cost: 26, desc: 'Strong and slower.',                        add: { punch: 22, pcd: .15, mass: 1 } },
  { id: 'a-piston',slot: 'arms', name: 'Piston Fists', cost: 34, desc: 'Crushing hits, slow to recover.',           add: { punch: 36, pcd: .4, mass: 2 } },
  // legs: speed, jump and dash
  { id: 'l-haul',  slot: 'legs', name: 'Haulers',    cost: 6,  desc: 'Slow and steady, with extra frame strength.',   add: { hp: 25 }, mul: { spd: .8, jump: .8 } },
  { id: 'l-spr',   slot: 'legs', name: 'Sprinters',  cost: 14, desc: 'Fast on the ground, low jumps.',                add: {}, mul: { spd: 1.28, jump: .85 } },
  { id: 'l-spg',   slot: 'legs', name: 'Springs',    cost: 14, desc: 'Big jumps, a little slower.',                   add: {}, mul: { spd: .9, jump: 1.55 } },
  { id: 'l-tread', slot: 'legs', name: 'Mecanum Pro',cost: 22, desc: 'Steady on all counts.',                         add: { hp: 10 }, mul: { spd: 1.12, jump: 1.1, dash: 1.15 } },
  { id: 'l-strid', slot: 'legs', name: 'Striders',   cost: 32, desc: 'Fast and high. Costs most of the budget.',      add: {}, mul: { spd: 1.38, jump: 1.5, dash: 1.2 } },
];
export const byId = Object.fromEntries(PARTS.map(p => [p.id, p]));
export const inSlot = s => PARTS.filter(p => p.slot === s);
export const DEFAULT_BUILD = { head: 'h-pulse', torso: 't-core', arms: 'a-servo', legs: 'l-tread' };   // 14 + 14 + 14 + 22 = 64

export const cost = b => SLOTS.reduce((s, k) => s + (byId[b[k]]?.cost || 0), 0);
export const valid = b => SLOTS.every(k => byId[b[k]] && byId[b[k]].slot === k) && cost(b) <= BUDGET;

/** Turns a build into combat stats. Heavy parts cost speed. */
export function stats(b) {
  const s = { ...BASE, knock: 0 }, m = { spd: 1, jump: 1, dash: 1 };
  for (const k of SLOTS) {
    const p = byId[b[k]]; if (!p) continue;
    for (const a in p.add) s[a] = (s[a] || 0) + p.add[a];
    for (const a in (p.mul || {})) m[a] *= p.mul[a];
  }
  s.spd = BASE.spd * m.spd * (1 - .055 * s.mass); s.jump = m.jump * (1 - .03 * s.mass); s.dash = m.dash;
  s.lcd = Math.max(.18, s.lcd); s.pcd = Math.max(.2, s.pcd);
  return s;
}
/** Normalised 0..1 bars for the garage. */
export function bars(st) {
  const n = (v, lo, hi) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  return [
    ['Speed', n(st.spd, .6, 1.4)], ['Jump', n(st.jump, .6, 1.5)], ['Health', n(st.hp, 40, 220)], ['Armour', n(st.armor, 0, .3)],
    ['Laser', n(st.laser / st.lcd, 5, 60)], ['Punch', n(st.punch / st.pcd, 5, 70)],
  ];
}
/** A random legal build for bots. */
export function randomBuild(rnd = Math.random) {
  for (let t = 0; t < 200; t++) {
    const b = {}; for (const s of SLOTS) { const l = inSlot(s); b[s] = l[(rnd() * l.length) | 0].id; }
    const c = cost(b); if (c <= BUDGET && c >= BUDGET - 14) return b;
  }
  return { ...DEFAULT_BUILD };
}
export const loadBuild = () => { try { const b = JSON.parse(localStorage.getItem('rr_build')); if (b && valid(b)) return b; } catch (e) {} return { ...DEFAULT_BUILD }; };
export const saveBuild = b => localStorage.setItem('rr_build', JSON.stringify(b));
