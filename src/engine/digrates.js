// DIG: how fast a person really digs, packs earth and fells trees, in real time
// (the world clock runs at 1 game second per real second by default).
//
// Pure: no browser, no three.js (tests/dig.test.mjs). digging2.js drives it.
//
// Digging rates, m3 of ground moved per hour by one average adult at a steady
// all-day pace, digging and throwing the earth aside. Ported from the old
// engine (src/digging.js), which took them from:
// - ILO labour-based works productivity norms: soft soil about 5-6 m3 per
//   worker-day, firm soil 3.5-4.5, very hard or stony soil 2-3, rock about 0.8
//   (the ILO itself flags 0.8 as probably too high for hard rock).
// - Construction manpower handbooks: about 0.76 m3/h for loam or sand,
//   0.61 m3/h for clay or heavy soil (pick and shovel).
// - Bare hands: no study; our own estimate (old engine): loose sand can be
//   scooped (0.25 m3/h), soil only scraped (0.06), gravel barely (0.03), rock
//   not at all.
// - Coal: a 19th-century hewer cut roughly 1-2 t of coal a shift with a pick,
//   about 0.1-0.2 m3/h; rock with hand tools a small fraction of soil rates.
// Rock is dug with a pick at 0.2 x (1 - hardness) m3/h (minerals.js hardness):
// shale and coal ~0.14, limestone 0.10, granite 0.03, tidal crystal 0.01.
//
// Felling: an experienced axeman fells a 30 cm trunk in roughly 5-15 minutes;
// we take 10 minutes and scale with the area of the cut (diameter squared).
// Bare hands, a shovel or a pickaxe cannot fell a tree.
//
// Magic: tool 5, "Earth Rite", is a placeholder for future spells: the best
// mundane rate for the ground x 40 (digging and felling); with Gloam wired in
// (gloamfx.js) it follows the local Gloam instead, x10 to x60 (setRiteMultiplier). setDigSpeedMultiplier()
// and addDigBuff() let later spells, potions or better tools change every rate.

import { MINERALS, MineralId } from './minerals.js';

const M = MineralId;

// ---------- tools (keys 1-5) ----------
export const TOOLS = [
  { id: 'hands',   key: '1', name: 'Bare Hands' },
  { id: 'shovel',  key: '2', name: 'Iron Shovel' },
  { id: 'pickaxe', key: '3', name: 'Stone Pickaxe' },
  { id: 'axe',     key: '4', name: 'Woodcutter Axe', fells: true },
  // PLACEHOLDER for the magic system: a rite that makes the earth give way.
  { id: 'rite',    key: '5', name: 'Earth Rite', magic: true, fells: true },
];
export const RITE_MUL = 40;
// GLOAM hook (gloam.js, gloamfx.js): the rite's strength follows the local Gloam
// (x10 in thin Far Side Gloam up to x60 in a Wink surge); RITE_MUL until set.
let riteMul = RITE_MUL;
export function setRiteMultiplier(x) { riteMul = Number.isFinite(x) && x > 0 ? x : RITE_MUL; return riteMul; }
export function getRiteMultiplier() { return riteMul; }
export const toolById = (id) => TOOLS.find((t) => t.id === id) || null;

// ---------- ground classes ----------
// loose: sand, ash; peat; soil; clay; gravel; ice; rock (by hardness)
export const CLASS = { LOOSE: 'loose', PEAT: 'peat', SOIL: 'soil', CLAY: 'clay', GRAVEL: 'gravel', ICE: 'ice', ROCK: 'rock' };
const CLASS_OF = {
  [M.SOIL]: CLASS.SOIL, [M.SAND]: CLASS.LOOSE, [M.GRAVEL]: CLASS.GRAVEL, [M.CLAY]: CLASS.CLAY,
  [M.PEAT]: CLASS.PEAT, [M.ASH]: CLASS.LOOSE, [M.ICE]: CLASS.ICE, [M.PLACER_GOLD]: CLASS.GRAVEL,
};
export const classOf = (mn) => CLASS_OF[mn] || CLASS.ROCK;

// m3 per hour, average adult (old engine: shovel = pick & shovel, hands)
const RATE = {
  //          loose  peat  soil  clay  gravel ice
  hands:   { loose: 0.25, peat: 0.15, soil: 0.06, clay: 0.03, gravel: 0.03, ice: 0 },
  shovel:  { loose: 0.85, peat: 0.7,  soil: 0.6,  clay: 0.45, gravel: 0.35, ice: 0.04 },
  // a pick loosens hard ground, but moves loose ground slower than a shovel
  pickaxe: { loose: 0.4,  peat: 0.3,  soil: 0.35, clay: 0.4,  gravel: 0.3,  ice: 0.15 },
  // an axe chops roots and turf, no better than hands at moving earth
  axe:     { loose: 0.25, peat: 0.15, soil: 0.06, clay: 0.03, gravel: 0.03, ice: 0.02 },
};
// rock: m3/h by hardness 0..1
export const pickRockRate = (h) => Math.max(0, 0.2 * (1 - h));
const rockRate = (tool, h) => {
  if (tool === 'pickaxe') return pickRockRate(h);
  if (tool === 'shovel') return h < 0.35 ? 0.2 * pickRockRate(h) : 0; // only crumbly rock (coal, sulphur, salt)
  return 0;                                                             // hands, axe: not at all
};

// ---------- multipliers (the buffs hook) ----------
let globalMul = 1;
const buffs = new Map(); // id -> { dig, fell, until (ms, Infinity) }
// One multiplier for every digging and felling rate (1 = real).
export function setDigSpeedMultiplier(x) { globalMul = Number.isFinite(x) && x > 0 ? x : 1; return globalMul; }
export function getDigSpeedMultiplier() { return globalMul; }
// A named buff: { dig, fell } multipliers for `seconds` (Infinity = until removed).
export function addDigBuff(id, { dig = 1, fell = 1, seconds = Infinity } = {}, now = Date.now()) {
  buffs.set(id, { dig, fell, until: now + seconds * 1000 });
}
export function removeDigBuff(id) { buffs.delete(id); }
export function clearDigBuffs() { buffs.clear(); globalMul = 1; }
export function buffMul(kind = 'dig', now = Date.now()) {
  let m = globalMul;
  for (const [id, b] of buffs) {
    if (b.until <= now) { buffs.delete(id); continue; }
    m *= kind === 'fell' ? b.fell : b.dig;
  }
  return m;
}

// ---------- digging ----------
// m3 per hour that `toolId` digs out of mineral `mn` (0 = impossible).
export function baseDigRate(toolId, mn) {
  if (toolId === 'rite') {
    let best = 0;
    for (const t of ['shovel', 'pickaxe']) best = Math.max(best, baseDigRate(t, mn));
    return best * riteMul;
  }
  const info = MINERALS[mn];
  if (!info || mn === M.AIR) return 0;
  const cls = classOf(mn), row = RATE[toolId] || RATE.hands;
  return cls === CLASS.ROCK ? rockRate(toolId, info.hardness) : row[cls];
}
export function digRateM3h(toolId, mn, now) { return baseDigRate(toolId, mn) * buffMul('dig', now); }
export const digRateM3s = (toolId, mn, now) => digRateM3h(toolId, mn, now) / 3600;
// litres per minute, for the HUD
export const litresPerMin = (m3h) => (m3h * 1000) / 60;

// Heaping and tamping loose earth goes at the pace of shovelling loose sand (old engine).
export function packRateM3h(toolId, now) { return baseDigRate(toolId, M.SAND) * buffMul('dig', now); }

// Why a tool cannot dig here (for the HUD), or '' when it can.
export function cannotDigReason(toolId, mn) {
  if (baseDigRate(toolId, mn) > 0) return '';
  const name = (MINERALS[mn] || MINERALS[1]).name;
  if (classOf(mn) === CLASS.ROCK) return `${toolById(toolId)?.name || 'This'} cannot break ${name}: take the Stone Pickaxe (3)`;
  if (classOf(mn) === CLASS.ICE) return `Bare hands cannot dig ice: take the Stone Pickaxe (3)`;
  return `cannot dig ${name}`;
}

// ---------- felling ----------
export const AXE_30CM_S = 600;        // 10 min for a 30 cm trunk
// Seconds for `toolId` to fell a trunk of diameter `d` m (Infinity if it cannot).
export function fellSeconds(toolId, d, now) {
  const t = toolById(toolId);
  if (!t || !t.fells) return Infinity;
  const base = Math.max(20, AXE_30CM_S * (Math.max(0.05, d) / 0.3) ** 2);
  return base / ((toolId === 'rite' ? riteMul : 1) * buffMul('fell', now));
}
// Trunk diameter (m) at the cut from a tree's height (m) and its instance scale:
// the same rule fallingtrees.js uses for its stump (radius = s x (0.014 H + 0.045)).
// About 0.37 m for a 10 m tree, 0.65 m for 20 m: close to forest allometry.
export function trunkDiameter(H, scale = 1) {
  return Math.max(0.08, Math.min(1.6, 2 * scale * (0.014 * H + 0.045)));
}
// Air-dry wood density, kg/m3 (wood handbooks: pine ~500, spruce/fir ~450,
// birch ~640, oak/beech ~700); 600 for anything else.
const WOOD = [['oak', 700], ['beech', 700], ['maple', 650], ['birch', 640], ['ash', 680], ['pine', 500],
  ['spruce', 450], ['fir', 450], ['redwood', 420], ['cedar', 380], ['palm', 550], ['willow', 420], ['poplar', 450]];
export function woodDensity(species = '') {
  const s = String(species).toLowerCase();
  for (const [k, d] of WOOD) if (s.includes(k)) return d;
  return 600;
}
// Logs from a felled tree: stem volume = form factor 0.45 x basal area x height
// (stem form factors are typically 0.4-0.5), cut into 3 m logs from the lower
// 60 % of the stem (the merchantable bole).
export function timberFromTree(H, d, species) {
  const m3 = 0.45 * (Math.PI / 4) * d * d * H;
  const kg = m3 * woodDensity(species);
  return { m3, kg, logs: Math.max(1, Math.round((0.6 * H) / 3)) };
}

// ---------- the hole and the mound, grown in steps ----------
// A hole is a chain of nested spheres under an anchor point S on the ground: at
// depth d the sphere has radius r(d) = 0.3 + 0.5 d (up to 0.75 m) and its
// bottom at d, so the hole widens as it deepens and each sphere holds the last
// (nested while dr >= dd / 2). Past the widest it goes straight down as a shaft.
export const HOLE = { R0: 0.3, R_MAX: 0.75, STEP_MIN: 0.04, STEP_MAX: 0.25, D_MAX: 6 };
export const MOUND = { R0: 0.3, R_MAX: 0.7, STEP_MIN: 0.04, STEP_MAX: 0.25, D_MAX: 1.2 };
export const stepRadius = (d, P = HOLE) => Math.min(P.R_MAX, P.R0 + 0.5 * d);
const dCap = (P) => (P.R_MAX - P.R0) / 0.5;
// m3 of ground the hole holds at depth d, on flat ground (the cap of the sphere
// below the surface, then a cylinder for the shaft): the estimate that paces the
// steps; the real removed volume (measured by the worker) is what is paid for.
export function stepVolume(d, P = HOLE) {
  if (d <= 0) return 0;
  const dc = dCap(P);
  const capV = (h, r) => (Math.PI * h * h * (3 * r - h)) / 3;
  if (d <= dc) return capV(d, stepRadius(d, P));
  return capV(dc, P.R_MAX) + Math.PI * P.R_MAX * P.R_MAX * (d - dc);
}
// The sphere for depth d: its centre is d - r below the anchor along up.
export function stepSphere(S, U, d, P = HOLE, sign = -1) {
  const r = stepRadius(d, P), k = sign * (d - r);
  return { x: S.x + U.x * k, y: S.y + U.y * k, z: S.z + U.z * k, r };
}
// The next depth to cut to, given the work done so far (credit, m3): at least
// one STEP_MIN, more while the credit covers it, at most STEP_MAX at once.
// Returns { d, dV } (dV the estimated m3 of that step).
export function nextStep(d, credit, P = HOLE) {
  const v0 = stepVolume(d, P);
  let n = Math.min(P.D_MAX, d + P.STEP_MIN);
  while (n + P.STEP_MIN <= Math.min(P.D_MAX, d + P.STEP_MAX) && stepVolume(n + P.STEP_MIN, P) - v0 <= credit) n += P.STEP_MIN;
  return { d: n, dV: stepVolume(n, P) - v0 };
}

// ---------- formatting ----------
export function fmtDuration(s) {
  if (!Number.isFinite(s)) return '—';
  s = Math.max(0, Math.round(s));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60), r = s % 60;
  if (m < 60) return `${m}:${String(r).padStart(2, '0')} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}
