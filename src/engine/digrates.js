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
//
// ORES equipment tiers (RESOURCES.md "Mining equipment"): picks go
//   hands (0) < stone pickaxe (1) < iron pickaxe (2) < steel pick (3)
//   < star-iron pick (4) < orichalcum-edged pick (5),
// and every mineral has a lowest tier that can break it (MIN_TIER): ordinary
// rock 1, tidal crystal and gloamstone 2, star-iron 3 (steel), orichalcum 4
// (star-iron). A better pick also cuts a little faster (PICKS mul: our own
// estimate, not a measured figure: a harder edge that keeps its point loses
// less time to blunting and re-dressing; the stone pickaxe keeps the old rate).
// Special kit: Warded Gauntlets (raw gloamstone cannot be handled without
// them) and the Gloam Lens (shows veins and outcrops nearby). Key 3 takes the
// pick you chose in the pack drawer (or the best you own).

import { MINERALS, MineralId } from './minerals.js';
import { WEAPON_GEAR } from './weaponmath.js';   // WEAPONS: craftable weapons are equipment too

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

// ORES: the picks (key 3 takes the one chosen), by tier; 'pickaxe' is the stone one
export const PICKS = [
  { id: 'pickaxe',         key: '3', name: 'Stone Pickaxe',         tier: 1, mul: 1, pick: true },
  { id: 'iron_pick',       key: '3', name: 'Iron Pickaxe',          tier: 2, mul: 1.25, pick: true },
  { id: 'steel_pick',      key: '3', name: 'Steel Pick',            tier: 3, mul: 1.5, pick: true },
  { id: 'stariron_pick',   key: '3', name: 'Star-iron Pick',        tier: 4, mul: 1.75, pick: true },
  { id: 'orichalcum_pick', key: '3', name: 'Orichalcum-edged Pick', tier: 5, mul: 2.2, pick: true },
];
// ORES: special kit, worn or carried (chosen in the pack drawer, no keys)
export const GEAR = [
  { id: 'gauntlets', name: 'Warded Gauntlets', gear: true, info: 'lets you handle raw gloamstone' },
  { id: 'lens',      name: 'Gloam Lens',       gear: true, info: 'shows ore veins and outcrops nearby' },
];
// BODY (body.js, crafting.js): the first tools a Survival start can make from
// stones and dead wood. Keys 2 and 4 take them when the iron ones are not owned.
//   - Stone Axe: flaked stone head lashed to a haft. Felling experiments with
//     replica stone axes (e.g. Saraydar & Shimada 1971; Townsend's New Guinea
//     observations, 1969) found them some 2-4 times slower than a steel axe:
//     we take x0.35 for felling and bucking.
//   - Wooden Spade: a fire-hardened wooden blade with no iron shoe. Our own
//     estimate: x0.55 of the iron shovel in loose ground and soil, useless in rock.
export const BASIC_TOOLS = [
  { id: 'stone_axe',  key: '4', name: 'Stone Axe', fells: true, rate: 0.35, base: 'axe' },
  { id: 'wood_spade', key: '2', name: 'Wooden Spade', digAs: 'shovel', rate: 0.55, base: 'shovel' },
];
// CREATURES (creaturehunt.js, CREATURES.md): kit for the hunting loop, made by
// crafting and worn or carried (no keys; shown under the pack list):
//   - Stone Knife: a knapped flake with a sharp edge, for butchering and skinning;
//   - Hide Cloak: a rawhide cloak over the usual clothes, +0.8 clo (bodymath.js).
export const HUNT_GEAR = [
  { id: 'stone_knife', name: 'Stone Knife', gear: true, info: 'a sharp flake: butcher a carcass quickly, take its hide' },
  { id: 'hide_cloak', name: 'Hide Cloak', gear: true, info: 'worn over your clothes: warmer (+0.8 clo)' },
];
// everything the pack can hold, and the starter set (crafting is not built yet)
export const EQUIPMENT = [...TOOLS.filter((t) => t.id !== 'pickaxe'), ...PICKS, ...GEAR, ...BASIC_TOOLS, ...HUNT_GEAR, ...WEAPON_GEAR];   // WEAPONS: weaponmath.js
export const STARTER_KIT = ['hands', 'shovel', 'pickaxe', 'iron_pick', 'axe', 'rite'];
export const toolById = (id) => EQUIPMENT.find((t) => t.id === id) || TOOLS.find((t) => t.id === id) || null;
export const pickById = (id) => PICKS.find((t) => t.id === id) || null;
// The pick tier a tool counts as (hands 0; the shovel 1 for crumbly rock only; the rite any).
export function toolTier(toolId) {
  if (toolId === 'rite') return 99;
  const p = pickById(toolId);
  if (p) return p.tier;
  return toolId === 'shovel' ? 1 : 0;
}

// GLOAM hook (gloam.js, gloamfx.js): the rite's strength follows the local Gloam
// (x10 in thin Far Side Gloam up to x60 in a Wink surge); RITE_MUL until set.
let riteMul = RITE_MUL;
export function setRiteMultiplier(x) { riteMul = Number.isFinite(x) && x > 0 ? x : RITE_MUL; return riteMul; }
export function getRiteMultiplier() { return riteMul; }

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
// ORES: the lowest pick tier that breaks each mineral (1 for any other rock)
export const MIN_TIER = { [M.TIDAL_CRYSTAL]: 2, [M.GLOAMSTONE]: 2, [M.STAR_IRON]: 3, [M.ORICHALCUM]: 4 };
export const minTier = (mn) => (classOf(mn) === CLASS.ROCK ? MIN_TIER[mn] || 1 : 0);
// Who breaks a tier, for the HUD ("Needs a star-iron pick")
const TIER_NEED = ['bare hands', 'a stone pickaxe', 'an iron pickaxe', 'a steel pick', 'a star-iron pick', 'an orichalcum-edged pick'];
export const tierNeed = (t) => TIER_NEED[Math.max(0, Math.min(TIER_NEED.length - 1, t))];
// ORES: raw gloamstone cannot be handled without Warded Gauntlets
export const needsGauntlets = (mn) => mn === M.GLOAMSTONE;
const rockRate = (tool, h, mn) => {
  const p = pickById(tool);
  if (p) return p.tier >= minTier(mn) ? pickRockRate(h) * p.mul : 0;
  if (tool === 'shovel') return h < 0.35 && minTier(mn) <= 1 ? 0.2 * pickRockRate(h) : 0; // only crumbly rock (coal, sulphur, salt)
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
    // the rite breaks any tier: the best of the shovel and the stone pick's own rate
    const info = MINERALS[mn];
    if (!info || mn === M.AIR) return 0;
    const pick = classOf(mn) === CLASS.ROCK ? pickRockRate(info.hardness) : RATE.pickaxe[classOf(mn)];
    return Math.max(baseDigRate('shovel', mn), pick) * riteMul;
  }
  const info = MINERALS[mn];
  if (!info || mn === M.AIR) return 0;
  const tl = toolById(toolId), like = tl && tl.digAs;   // BODY: the wooden spade digs as a weaker shovel
  const cls = classOf(mn), row = RATE[pickById(toolId) ? 'pickaxe' : like || toolId] || RATE.hands;
  return cls === CLASS.ROCK ? rockRate(toolId, info.hardness, mn) : row[cls] * (like ? tl.rate : 1);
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
  // ORES: too weak a pick for this ore
  const need = minTier(mn);
  if (classOf(mn) === CLASS.ROCK && need > 1 && (pickById(toolId) || toolTier(toolId) >= 1)) return `Needs ${tierNeed(need)} or better to break ${name}`;
  if (classOf(mn) === CLASS.ROCK && need > 1) return `${toolById(toolId)?.name || 'This'} cannot break ${name}: needs ${tierNeed(need)} or better (3)`;
  if (classOf(mn) === CLASS.ROCK) return `${toolById(toolId)?.name || 'This'} cannot break ${name}: take the Stone Pickaxe (3)`;
  if (classOf(mn) === CLASS.ICE) return `Bare hands cannot dig ice: take the Stone Pickaxe (3)`;
  return `cannot dig ${name}`;
}

// ---------- ORES: outcrops ----------
// A loose outcrop (a veined boulder, a crystal cluster, a lump of star-iron) has
// free faces on every side, so it is broken up faster than the same rock dug
// out in place: hand-cobbing (breaking ore with hammer and pick to sort it) ran
// about 1-2 t per worker a shift in old mining handbooks, roughly 3 x the
// in-place rate of a pick in the same rock. Same tiers as digging.
export const FREE_FACE_MUL = 3;
export function chipRateM3h(toolId, mn, now) {
  const r = baseDigRate(toolId, mn);
  // the shovel and the axe do not break outcrops (no edge to split them)
  if (!(r > 0) || (toolId !== 'rite' && !pickById(toolId))) return 0;
  return r * FREE_FACE_MUL * buffMul('dig', now);
}

// ---------- felling ----------
export const AXE_30CM_S = 600;        // 10 min for a 30 cm trunk
// Seconds for `toolId` to fell a trunk of diameter `d` m (Infinity if it cannot).
export function fellSeconds(toolId, d, now) {
  const t = toolById(toolId);
  if (!t || !t.fells) return Infinity;
  const base = Math.max(20, AXE_30CM_S * (Math.max(0.05, d) / 0.3) ** 2);
  return base / ((toolId === 'rite' ? riteMul : 1) * (t.rate || 1) * buffMul('fell', now));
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
