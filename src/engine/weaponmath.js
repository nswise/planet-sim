// WEAPONS: the pure maths of fighting (no browser, no three.js; tests/weapons.test.mjs).
// weapons.js (browser) drives it: the held weapon, swings, the bow and sling,
// hits on creatures, their reactions and their blows. WEAPONS.md has the design.
//
// The model, in short:
//   - A swing or thrust delivers energy J at the striking point. The arm does
//     at most W of work in one blow (two hands swinging ~250 J, one hand ~140 J,
//     a two-handed thrust ~100 J, one-handed ~60 J) and shares it between the
//     weapon and the arm's own moving mass (~1.2 kg at the hand):
//     J = W x m / (m + 1.2). A 1.2 kg sword cut gives ~70 J, a 1.6 kg axe chop
//     ~140 J, a 2 kg spear thrust ~60 J. Our model, set against published
//     ranges: sword cuts measured at roughly 60-130 J, axe blows into wood
//     100-200 J, a baseball bat (two hands, 0.9 kg) ~300 J of kinetic energy.
//   - Energy alone does not kill: an edge or a point does far more with it than
//     a blunt face. EDGE multiplies J into "blunt joules", the unit the hunting
//     loop already uses (creaturemind.js HUNT killJ: a stag dies to 1,400 J of
//     blunt impact). Basis for the point: bowhunting guidance asks ~40 ft-lb
//     (54 J) of arrow energy for deer, while US states that set rifle minimums
//     for deer ask ~1,000 ft-lb (1,356 J): a broadhead does with ~54 J what a
//     bullet does with ~25 x as much. So: arrow 25, thrust point 20, cut 6,
//     chop 5, blunt 1 (our figures between those two anchors).
//   - The edge's material scales it (QUALITY: a fire-hardened wooden point 0.6,
//     flint 0.85, iron 0.9, steel 1, star-iron 1.05, orichalcum 1.1), armour
//     and hide cut it down (ARMOUR) and better metal gets through more of it
//     (PEN). How cleanly a blow lands is 0.6-1.0 (chance; set by the caller).
//   - Horrors (choir_stalker, star_spawn, mi_go, shoggoth) are not of this
//     world: iron, steel, wood and stone only stagger them (x0.05 harm). Fire,
//     star-iron, orichalcum and drowned silver (and the Cant) hurt them fully.

import { HUNT } from './creaturemind.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ---------- the arm ----------
export const ARM_KG = 1.2;                       // effective moving mass of the arm at the hand
export const ARM_W = { swing2: 250, swing1: 140, thrust2: 100, thrust1: 60 };   // J of work in one blow
export const FIST_KG = 0.7;                      // a punch: fist and forearm
// Energy delivered by a blow with weapon spec w (J). fatigue 0..100 (above 60 it weakens).
// A swing hands the weapon the share m/(m+arm) of the work (the arm stops,
// the weapon flies on). A thrust is a push: the arm and body drive on through
// the point, so half the work arrives whatever the weapon weighs, the rest by
// that share. A one-handed knife stab then carries ~33 J: the UK Home Office
// stab-armour standard (HOSDB 2007) tests at 24, 33 and 43 J for that reason.
export function blowJ(w, fatigue = 0) {
  const thrust = w.blow === 'thrust';
  const W = ARM_W[`${thrust ? 'thrust' : 'swing'}${w.hands === 2 ? 2 : 1}`];
  const m = w.cls === 'fist' ? FIST_KG : w.kg;
  const share = m / (m + ARM_KG);
  const tired = 1 - 0.3 * clamp((fatigue - 60) / 40, 0, 1);
  return W * (thrust ? 0.5 + 0.5 * share : share) * tired;
}

// ---------- edges, materials, armour ----------
export const EDGE = { blunt: 1, chop: 5, cut: 6, pierce: 20, arrow: 25 };
export const QUALITY = { flesh: 1, wood: 0.6, stone: 0.85, iron: 0.9, steel: 1, stariron: 1.05, orichalcum: 1.1, dsilver: 0.95, fire: 1, cant: 1 };
// share of the armour's protection that a material's edge or point still gets through
export const PEN = { flesh: 0, wood: 0, stone: 0.05, iron: 0.15, steel: 0.3, stariron: 0.35, orichalcum: 0.45, dsilver: 0.25, fire: 1, cant: 1 };
// The horror rule: only these truly hurt a horror.
export const BANE = new Set(['stariron', 'orichalcum', 'dsilver', 'fire', 'cant']);
export const HORROR_ORDINARY = 0.05;             // what an ordinary weapon still does to a horror
export const HORRORS = new Set(['choir_stalker', 'star_spawn', 'mi_go', 'shoggoth']);
export const isHorror = (id) => HORRORS.has(id);

// Armour and hide: multipliers on cut (and chop), pierce (and arrows), blunt.
// Wardens wear mail over padding; dwarves plate and mail; scouts boiled leather;
// orcs hide and scraps of iron; trolls a hide like bark; wights are dry bone
// (points pass between ribs; blunt blows break them); spiders hard chitin.
export const ARMOUR = {
  warden: { cut: 0.5, pierce: 0.7, blunt: 0.9 },
  dwarf: { cut: 0.45, pierce: 0.65, blunt: 0.85 },
  scout: { cut: 0.8, pierce: 0.9, blunt: 1 },
  orc: { cut: 0.7, pierce: 0.8, blunt: 1 },
  troll: { cut: 0.5, pierce: 0.6, blunt: 0.8 },
  wight: { cut: 0.8, pierce: 0.6, blunt: 1.1 },
  giant_spider: { cut: 0.6, pierce: 0.8, blunt: 1.2 },
};
const armourKey = (edge) => (edge === 'cut' || edge === 'chop' ? 'cut' : edge === 'pierce' || edge === 'arrow' ? 'pierce' : 'blunt');

// ---------- health ----------
// killJ: blunt joules that kill outright. The animals keep the hunting loop's
// figures (creaturemind.js HUNT: raven 25, trout 15, wolf 700, stag 1,400).
// People ~800 (a 75 kg person; tougher than a wolf, softer than a stag: our
// game figure), heavier races and monsters by bulk, horrors far more.
export const HEALTH = {
  raven: HUNT.raven.killJ, trout: HUNT.trout.killJ, wolf: HUNT.wolf.killJ, stag: HUNT.stag.killJ,
  pilgrim: 800, warden: 900, traveller: 800, villager: 800, scribe: 750, scout: 850, elf: 800, dwarf: 1100, heard_cantor: 750,
  orc: 1800, goblin: 450, troll: 5000, wight: 1400, giant_spider: 1600,
  choir_stalker: 2500, star_spawn: 9000, mi_go: 2600, shoggoth: 12000,
};
export const killJOf = (id, scale = 1) => (HEALTH[id] || 800) * Math.pow(scale || 1, 3);

// The share of a creature's life one hit takes. s: { J, edge, mat, land (0..1, default 0.8) }
// Returns { harm (0..1), ordinary (a horror struck with mundane stuff) }.
export function woundHarm(id, s, scale = 1) {
  const edge = s.edge || 'blunt', mat = s.mat || 'flesh';
  let f = EDGE[edge] || 1;
  if (edge !== 'blunt') f *= QUALITY[mat] ?? 1;
  const ar = ARMOUR[id];
  if (ar) { const a = ar[armourKey(edge)]; f *= a < 1 ? a + (1 - a) * (PEN[mat] || 0) : a; }
  let ordinary = false;
  if (HORRORS.has(id) && !BANE.has(mat)) { f *= HORROR_ORDINARY; ordinary = true; }
  const land = s.land === undefined ? 0.8 : clamp(s.land, 0, 1);
  return { harm: clamp((Math.max(0, s.J || 0) * f * land) / killJOf(id, scale), 0, 1), ordinary };
}

// ---------- the weapons ----------
// blow: 'swing' | 'thrust' | 'shoot' (bow) | 'sling'; edge: EDGE key; reach: m from
// the eye along the view (the creature's own radius is added); windS: the
// draw-back before the blow lands; recoverS: after it; block: share of a blow
// stopped by blocking with it (a spear braces: a charging creature runs onto it).
// kg: carried mass (counts in the pack's load, pack.js).
// Figures: a hafted stone axe ~1 kg head + 0.6 kg haft; Schöningen spears
// (Lower Saxony, ~300,000 years old) 1.8-2.5 m of spruce and pine; early
// medieval spears 2-2.5 m with 0.2-0.5 kg heads; seaxes 0.3-0.75 m single-edged
// knives of 0.4-0.8 kg; swords of the period ~1.0-1.4 kg; self bows of 40-60 lbf
// (180-270 N) draw; slings a cord and pouch of ~0.1 kg.
export const WEAPONS = [
  // early (stone and wood)
  { id: 'stone_knife', name: 'Stone Knife', cls: 'knife', kg: 0.15, hands: 1, blow: 'thrust', edge: 'pierce', mat: 'stone', reach: 1.2, windS: 0.18, recoverS: 0.32, block: 0.25 },
  { id: 'stone_axe', name: 'Stone Axe', cls: 'axe', kg: 1.6, hands: 2, blow: 'swing', edge: 'chop', mat: 'stone', reach: 1.6, windS: 0.45, recoverS: 0.55, block: 0.4 },
  { id: 'fire_spear', name: 'Fire-hardened Spear', cls: 'spear', kg: 1.6, hands: 2, blow: 'thrust', edge: 'pierce', mat: 'wood', reach: 2.6, windS: 0.3, recoverS: 0.5, block: 0.45, brace: true, len: 2.1 },
  { id: 'club', name: 'Wooden Club', cls: 'club', kg: 1.5, hands: 2, blow: 'swing', edge: 'blunt', mat: 'wood', reach: 1.5, windS: 0.4, recoverS: 0.5, block: 0.45 },
  { id: 'sling', name: 'Sling', cls: 'sling', kg: 0.1, hands: 2, blow: 'sling', edge: 'blunt', mat: 'stone', reach: 0, windS: 0, recoverS: 0.6, block: 0 },
  // mid (a bow; iron at a forge)
  { id: 'self_bow', name: 'Self Bow', cls: 'bow', kg: 0.7, hands: 2, blow: 'shoot', edge: 'arrow', mat: 'stone', reach: 0, windS: 0, recoverS: 0.5, block: 0 },
  { id: 'iron_spear', name: 'Iron Spear', cls: 'spear', kg: 2.0, hands: 2, blow: 'thrust', edge: 'pierce', mat: 'iron', reach: 2.7, windS: 0.3, recoverS: 0.5, block: 0.5, brace: true, len: 2.3 },
  { id: 'seax', name: 'Iron Seax', cls: 'seax', kg: 0.6, hands: 1, blow: 'swing', edge: 'cut', mat: 'iron', reach: 1.4, windS: 0.25, recoverS: 0.35, block: 0.45 },
  // late (steel and the lore metals)
  { id: 'steel_sword', name: 'Steel Sword', cls: 'sword', kg: 1.2, hands: 1, blow: 'swing', edge: 'cut', mat: 'steel', reach: 1.8, windS: 0.3, recoverS: 0.4, block: 0.6 },
  { id: 'stariron_sword', name: 'Star-iron Sword', cls: 'sword', kg: 1.3, hands: 1, blow: 'swing', edge: 'cut', mat: 'stariron', reach: 1.8, windS: 0.3, recoverS: 0.4, block: 0.6 },
  { id: 'orichalcum_axe', name: 'Orichalcum-edged Axe', cls: 'axe', kg: 1.9, hands: 2, blow: 'swing', edge: 'chop', mat: 'orichalcum', reach: 1.7, windS: 0.45, recoverS: 0.55, block: 0.45 },
  { id: 'dsilver_spear', name: 'Drowned-silver Spear', cls: 'spear', kg: 2.1, hands: 2, blow: 'thrust', edge: 'pierce', mat: 'dsilver', reach: 2.7, windS: 0.3, recoverS: 0.5, block: 0.5, brace: true, len: 2.3 },
];
// Tools that serve as weapons when held (no recipe here: digrates.js has them).
export const IMPROVISED = [
  { id: 'hands', name: 'Fists', cls: 'fist', kg: 0, hands: 1, blow: 'swing', edge: 'blunt', mat: 'flesh', reach: 0.9, windS: 0.15, recoverS: 0.3, block: 0.15 },
  { id: 'axe', name: 'Woodcutter Axe', cls: 'axe', kg: 2.3, hands: 2, blow: 'swing', edge: 'chop', mat: 'iron', reach: 1.7, windS: 0.55, recoverS: 0.6, block: 0.35 },
  { id: 'pickaxe', name: 'Stone Pickaxe', cls: 'pick', kg: 3, hands: 2, blow: 'swing', edge: 'pierce', mat: 'stone', reach: 1.6, windS: 0.7, recoverS: 0.7, block: 0.25 },
  { id: 'iron_pick', name: 'Iron Pickaxe', cls: 'pick', kg: 3.2, hands: 2, blow: 'swing', edge: 'pierce', mat: 'iron', reach: 1.6, windS: 0.7, recoverS: 0.7, block: 0.25 },
  { id: 'steel_pick', name: 'Steel Pick', cls: 'pick', kg: 3.2, hands: 2, blow: 'swing', edge: 'pierce', mat: 'steel', reach: 1.6, windS: 0.7, recoverS: 0.7, block: 0.25 },
  { id: 'stariron_pick', name: 'Star-iron Pick', cls: 'pick', kg: 3.5, hands: 2, blow: 'swing', edge: 'pierce', mat: 'stariron', reach: 1.6, windS: 0.7, recoverS: 0.7, block: 0.25 },
  { id: 'orichalcum_pick', name: 'Orichalcum-edged Pick', cls: 'pick', kg: 3.4, hands: 2, blow: 'swing', edge: 'pierce', mat: 'orichalcum', reach: 1.6, windS: 0.7, recoverS: 0.7, block: 0.25 },
  { id: 'shovel', name: 'Iron Shovel', cls: 'shovel', kg: 2.6, hands: 2, blow: 'swing', edge: 'blunt', mat: 'iron', reach: 1.6, windS: 0.5, recoverS: 0.6, block: 0.4 },
  { id: 'wood_spade', name: 'Wooden Spade', cls: 'shovel', kg: 2, hands: 2, blow: 'swing', edge: 'blunt', mat: 'wood', reach: 1.6, windS: 0.5, recoverS: 0.6, block: 0.35 },
];
export const weaponSpec = (id) => WEAPONS.find((w) => w.id === id) || IMPROVISED.find((w) => w.id === id) || null;
export const isWeapon = (id) => WEAPONS.some((w) => w.id === id);
// The new weapons as pack equipment (digrates.js EQUIPMENT; the knife and the
// stone axe are already there). kg counts in the load (pack.js gearKg).
export const WEAPON_GEAR = WEAPONS.filter((w) => w.id !== 'stone_knife' && w.id !== 'stone_axe')
  .map((w) => ({ id: w.id, name: w.name, gear: true, weapon: true, kg: w.kg, info: weaponInfo(w) }));
function weaponInfo(w) {
  if (w.blow === 'shoot') return 'a bow: hold left mouse to draw, release to loose an arrow';
  if (w.blow === 'sling') return 'a sling: hold left mouse to whirl, release to loose a stone';
  return `${w.edge === 'pierce' ? 'thrusts' : w.edge === 'blunt' ? 'strikes' : w.edge === 'chop' ? 'chops' : 'cuts'}, ${w.reach} m reach, ${w.kg} kg`;
}
export const WEAPON_NAMES = Object.fromEntries([...WEAPONS, ...IMPROVISED].map((w) => [w.id, w.name]));
// Carried mass of weapon gear (the knife and the stone axe included; the tools are not counted).
export const WEAPON_KG = Object.fromEntries(WEAPONS.map((w) => [w.id, w.kg]));

// ---------- recipes (crafting.js style; crafting.js appends them) ----------
// Hot work only where it is real (forging iron and steel, setting the lore
// metals; fire-hardening a point is done in embers). Compressed time, as all
// crafting is: a bow stave is seasoned for months and tillered over hours in reality.
export const WEAPON_RECIPES = [
  { id: 'fire_spear', name: 'Fire-hardened Spear', out: { gear: 'fire_spear' }, in: [['timber', 2.5]], fuel: 0.3, heat: true, needs: ['stone_knife'], min: 25 },
  { id: 'club', name: 'Wooden Club', out: { gear: 'club' }, in: [['timber', 2.5]], needs: ['stone_knife'], min: 15 },
  { id: 'sling', name: 'Sling', out: { gear: 'sling' }, in: [['hide', 0.2]], needs: ['stone_knife'], min: 20 },
  { id: 'self_bow', name: 'Self Bow', out: { gear: 'self_bow' }, in: [['timber', 2], ['hide', 0.1]], needs: ['stone_knife'], min: 90 },
  { id: 'arrows', name: 'Arrows x6 (flint)', out: { item: { id: 'arrows', name: 'Arrows (flint)', kind: 'ammo', kg: 0.18 } }, in: [['timber', 0.4], ['stone', 0.1]], needs: ['stone_knife'], min: 30 },
  { id: 'iron_arrows', name: 'Arrows x6 (iron)', out: { item: { id: 'iron arrows', name: 'Arrows (iron)', kind: 'ammo', kg: 0.2 } }, in: [['timber', 0.4], ['iron', 0.08]], fuel: 0.3, heat: true, min: 25 },
  { id: 'iron_spear', name: 'Iron Spear', out: { gear: 'iron_spear' }, in: [['iron', 0.6], ['timber', 2]], fuel: 1, heat: true, min: 40 },
  { id: 'seax', name: 'Iron Seax', out: { gear: 'seax' }, in: [['iron', 0.8], ['timber', 0.1]], fuel: 1, heat: true, min: 45 },
  { id: 'steel_sword', name: 'Steel Sword', out: { gear: 'steel_sword' }, in: [['steel', 1.6], ['timber', 0.2]], fuel: 3, heat: true, min: 120 },
  { id: 'stariron_sword', name: 'Star-iron Sword', out: { gear: 'stariron_sword' }, in: [['stariron', 2], ['timber', 0.2]], fuel: 3, heat: true, min: 150 },
  { id: 'orichalcum_axe', name: 'Orichalcum-edged Axe', out: { gear: 'orichalcum_axe' }, in: [['steel', 1.4], ['orichalcum', 0.3], ['timber', 1]], fuel: 3, heat: true, min: 150 },
  { id: 'dsilver_spear', name: 'Drowned-silver Spear', out: { gear: 'dsilver_spear' }, in: [['steel', 0.4], ['dsilver', 0.3], ['timber', 2]], fuel: 1.5, heat: true, min: 90 },
];

// ---------- the bow and the sling ----------
// A 45 lbf (200 N) self bow drawn 28 in (0.71 m) stores ~50 J; with a 30 g arrow
// such bows are ~75 % efficient: ~37 J, ~50 m/s (self bows shoot 45-55 m/s).
// The draw force grows about linearly, so the energy grows as the square of
// the draw: the speed in proportion to it.
export const BOW = { STORED_J: 50, EFF: 0.75, FULL_S: 0.9, MIN_DRAW: 0.2 };
export const ARROW_KG = { arrows: 0.03, 'iron arrows': 0.0333 };
export const ARROW_MAT = { arrows: 'stone', 'iron arrows': 'iron' };
export function arrowSpeed(draw, m = 0.03) {
  const d = clamp(draw, BOW.MIN_DRAW, 1);
  return Math.sqrt((2 * BOW.EFF * BOW.STORED_J) / m) * d;
}
export const drawOf = (heldS) => clamp(heldS / BOW.FULL_S, 0, 1);
// A sling lengthens the arm's lever: published sling trials give ~30-45 m/s
// for 50-250 g stones (experienced slingers up to ~50). A 0.25 kg sling stone
// leaves at up to ~42 m/s (~220 J), against ~31 m/s (~120 J) for the same
// stone thrown by hand (bodies.js throwSpeed). Two or three turns (~1.2 s) of
// whirling reach full speed.
export const SLING = { V_REF: 42, M_REF: 0.25, FULL_S: 1.2, V_MIN: 12, STONE_R: 0.028 };
export function slingSpeed(m, charge = 1) {
  const vMax = clamp(SLING.V_REF * Math.pow(SLING.M_REF / Math.max(0.01, m), 0.25), 20, 50);
  const c = clamp(charge, 0, 1);
  return SLING.V_MIN + (vMax - SLING.V_MIN) * Math.sqrt(c);
}

// ---------- effort ----------
// Fighting is hard work: martial arts and combat drills run ~10 met (Compendium
// of Physical Activities, Ainsworth et al. 2011), so a blow costs what 10 met
// above the sustainable 150 W costs over its swing time, in the body's
// Fatigue points (bodymath.js: 1 pt = 20 W for an hour). Heavier weapons take
// longer to swing and cost more; blocking a blow costs a quarter of a swing.
export const COMBAT_MET = 10;
export function blowFatigue(w, metW = 110.6, sustainW = 150, wPerPt = 20) {
  const s = (w.windS || 0.3) + (w.recoverS || 0.4) + (w.blow === 'shoot' || w.blow === 'sling' ? 0.8 : 0);
  const load = 1 + 0.15 * Math.max(0, (w.kg || 0) - 1);
  return ((COMBAT_MET * metW - sustainW) * s * load) / (wPerPt * 3600);
}

// ---------- geometry: what a blow or an arrow meets ----------
// The body a creature presents: a column of height h from its feet (land), or
// centred on it (birds, fish), radius r. m at scale 1.
export const HEIGHT = {
  stag: 1.5, wolf: 0.85, raven: 0.35, trout: 0.3, dwarf: 1.36, goblin: 1.16, orc: 2.1, troll: 2.68, elf: 1.9,
  giant_spider: 1.0, star_spawn: 3.4, shoggoth: 1.9, mi_go: 2.2, choir_stalker: 2.2, npc: 1.8, monster: 1.9, horror: 2.2,
};
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
// Closest distance between segments p0-p1 and q0-q1: { d, s, t } (s along p, t along q, 0..1).
export function segSeg(p0, p1, q0, q1) {
  const ux = p1.x - p0.x, uy = p1.y - p0.y, uz = p1.z - p0.z;
  const vx = q1.x - q0.x, vy = q1.y - q0.y, vz = q1.z - q0.z;
  const wx = p0.x - q0.x, wy = p0.y - q0.y, wz = p0.z - q0.z;
  const a = ux * ux + uy * uy + uz * uz, b = ux * vx + uy * vy + uz * vz, c = vx * vx + vy * vy + vz * vz;
  const d = ux * wx + uy * wy + uz * wz, e = vx * wx + vy * wy + vz * wz;
  const D = a * c - b * b;
  let s, t;
  if (a < 1e-12 && c < 1e-12) { s = 0; t = 0; }
  else if (a < 1e-12) { s = 0; t = clamp(e / c, 0, 1); }
  else if (c < 1e-12) { t = 0; s = clamp(-d / a, 0, 1); }
  else {
    s = D > 1e-12 ? clamp((b * e - c * d) / D, 0, 1) : 0;
    t = (b * s + e) / c;
    if (t < 0) { t = 0; s = clamp(-d / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - d) / a, 0, 1); }
  }
  const dx = wx + s * ux - t * vx, dy = wy + s * uy - t * vy, dz = wz + s * uz - t * vz;
  return { d: Math.sqrt(dx * dx + dy * dy + dz * dz), s, t };
}
// A creature's column as two points (q0 foot or bottom, q1 top) and radius.
// a: { id, pos {x,y,z}, scale, spec { kind, radius } }
export function bodyColumn(a, out = { q0: { x: 0, y: 0, z: 0 }, q1: { x: 0, y: 0, z: 0 }, r: 0 }) {
  const spec = a.spec || {}, sc = a.scale || 1;
  const L = Math.hypot(a.pos.x, a.pos.y, a.pos.z) || 1;
  const ux = a.pos.x / L, uy = a.pos.y / L, uz = a.pos.z / L;
  const h = (HEIGHT[a.id] || HEIGHT[spec.kind] || 1.2) * sc;
  const centred = spec.kind === 'air' || spec.kind === 'water';
  const lo = centred ? -h : 0, hi = h;          // as creaturehunt.js tests stones: birds and fish +-h about their centre
  out.q0.x = a.pos.x + ux * lo; out.q0.y = a.pos.y + uy * lo; out.q0.z = a.pos.z + uz * lo;
  out.q1.x = a.pos.x + ux * hi; out.q1.y = a.pos.y + uy * hi; out.q1.z = a.pos.z + uz * hi;
  out.r = (spec.radius || 0.4) * sc;
  return out;
}
// The creature a blow along the view reaches: eye {x,y,z}, F unit view, reach m.
// Forgiving by `pad` m (a swing sweeps an arc). Returns { agent, dist } or null.
export function meleeTarget(agents, eye, F, reach, pad = 0.35) {
  let best = null;
  const col = { q0: { x: 0, y: 0, z: 0 }, q1: { x: 0, y: 0, z: 0 }, r: 0 };
  const far = { x: 0, y: 0, z: 0 };
  for (const a of agents) {
    if (!a || a.dead) continue;
    const dx = a.pos.x - eye.x, dy = a.pos.y - eye.y, dz = a.pos.z - eye.z;
    const lim = reach + 4;
    if (dx > lim || dx < -lim || dy > lim || dy < -lim || dz > lim || dz < -lim) continue;
    bodyColumn(a, col);
    const L = reach + col.r;
    far.x = eye.x + F.x * L; far.y = eye.y + F.y * L; far.z = eye.z + F.z * L;
    const r = segSeg(eye, far, col.q0, col.q1);
    if (r.d > col.r + pad) continue;
    const dist = r.s * L;
    if (!best || dist < best.dist) best = { agent: a, dist };
  }
  return best;
}
// The first creature an arrow's path p0 -> p1 this frame meets: { agent, s } or null.
export function sweepHit(agents, p0, p1, pad = 0.05, skipUid = -1) {
  let best = null;
  const col = { q0: { x: 0, y: 0, z: 0 }, q1: { x: 0, y: 0, z: 0 }, r: 0 };
  const mx = Math.min(p0.x, p1.x) - 4, Mx = Math.max(p0.x, p1.x) + 4;
  const my = Math.min(p0.y, p1.y) - 4, My = Math.max(p0.y, p1.y) + 4;
  const mz = Math.min(p0.z, p1.z) - 4, Mz = Math.max(p0.z, p1.z) + 4;
  for (const a of agents) {
    if (!a || a.dead || a.uid === skipUid) continue;
    const p = a.pos;
    if (p.x < mx || p.x > Mx || p.y < my || p.y > My || p.z < mz || p.z > Mz) continue;
    bodyColumn(a, col);
    const r = segSeg(p0, p1, col.q0, col.q1);
    if (r.d > col.r + pad) continue;
    if (!best || r.s < best.s) best = { agent: a, s: r.s };
  }
  return best;
}

// ---------- how creatures take being hurt ----------
// People who carry arms fight back when struck (in Survival); the others run
// and call for help. Monsters fight, but goblins and spiders run when badly
// hurt; wolves fight only when bold (a pack, the night: creaturemind.js
// wolfBoldness) and run when hurt; deer, ravens and fish run. Horrors struck
// by mundane stuff stagger, then come on; a bane metal drives them back when
// they are badly hurt. Creative: no creature attacks you.
export const ARMED = new Set(['warden', 'scout', 'dwarf', 'elf']);
export const CALL_M = 60;          // m: people within this hear a cry for help
export const STAGGER_S = 1.2;
export const HOSTILE_S = { npc: 90, monster: 60, horror: 45, land: 30 };
// ctx: { kind, hpLeft, survival, bold (wolves), ordinary (horror, mundane weapon) }
// Returns { mode: 'flee' | 'attack' | 'threaten' | 'drawn', stagger (s), call (bool) }.
export function hurtReaction(id, ctx = {}) {
  const k = ctx.kind, hp = ctx.hpLeft ?? 1, surv = !!ctx.survival;
  if (k === 'npc') {
    if (ARMED.has(id) && hp >= 0.35 && surv) return { mode: 'attack', stagger: 0, call: true };
    return { mode: 'flee', stagger: 0, call: true };
  }
  if (k === 'monster') {
    const shy = id === 'goblin' || id === 'giant_spider';
    if (shy && hp < 0.5) return { mode: 'flee', stagger: 0, call: false };
    return { mode: surv ? 'attack' : shy ? 'flee' : 'threaten', stagger: 0, call: false };
  }
  if (k === 'horror') {
    if (!ctx.ordinary && hp < 0.3) return { mode: 'flee', stagger: 0.6, call: false };
    return { mode: surv ? 'attack' : 'drawn', stagger: ctx.ordinary ? STAGGER_S : 0.6, call: false };
  }
  if (id === 'wolf') {
    if (hp >= 0.4 && surv && (ctx.bold || 0) >= 0.55) return { mode: 'attack', stagger: 0, call: false };
    return { mode: 'flee', stagger: 0, call: false };
  }
  return { mode: 'flee', stagger: 0, call: false };
}

// ---------- their blows ----------
// Health points a blow takes from you ([low, high]) and how it reads; fatigue
// added (a wight's cold). Wolves keep creaturemind.js WOLF.BITE_HP (9-15).
export const ATTACKS = {
  wolf: { hp: [9, 15], text: 'A wolf bites you' },
  orc: { hp: [12, 20], text: "The orc's blade cuts you" },
  goblin: { hp: [5, 9], text: "The goblin's knife finds you" },
  troll: { hp: [22, 32], text: "The troll's hammer knocks you down" },
  wight: { hp: [10, 16], text: "The wight's cold blade bites", fatigue: 8 },
  giant_spider: { hp: [8, 13], text: 'Fangs sink into you', fatigue: 6 },
  warden: { hp: [10, 16], text: "The warden's sword cuts you" },
  scout: { hp: [8, 13], text: "The scout's knife cuts you" },
  dwarf: { hp: [12, 18], text: "The dwarf's hammer strikes you" },
  elf: { hp: [8, 14], text: "The elf's blade cuts you" },
  pilgrim: { hp: [3, 7], text: 'The wayfarer strikes at you' },
  traveller: { hp: [5, 9], text: "The pathfinder's staff strikes you" },
  villager: { hp: [4, 8], text: 'The homesteader lashes out at you' },
  scribe: { hp: [3, 6], text: 'The scribe claws at you' },
  heard_cantor: { hp: [4, 8], text: "The Cantor's staff strikes you" },   // FACTIONS: mostly they cast (factions.js)
  choir_stalker: { hp: [14, 22], text: 'The Stalker tears at you', fatigue: 6 },
  star_spawn: { hp: [25, 35], text: 'The Star-Spawn strikes you', fatigue: 10 },
  mi_go: { hp: [12, 18], text: 'The Mi-Go slashes you', fatigue: 6 },
  shoggoth: { hp: [30, 40], text: 'The Shoggoth engulfs and crushes you', fatigue: 12 },
};
export const attackOf = (id) => ATTACKS[id] || { hp: [6, 10], text: 'Something strikes you' };
// What gets through when you block: the blow x (1 - block share) if the
// attacker is in front of you (cos > BLOCK_COS of the angle to it).
export const BLOCK_COS = 0.3;
export function blockedHp(hp, w, blocking, facingCos) {
  if (!blocking || !w || !(w.block > 0) || facingCos < BLOCK_COS) return { hp, blocked: 0 };
  const b = hp * w.block;
  return { hp: hp - b, blocked: b };
}

// ---------- what the dead carry ----------
// Modest: food for the road, a little worked iron from a blade or tools, a
// hide. No fantasy gear. Animals leave carcasses instead (creaturehunt.js);
// horrors leave nothing.
export const LOOT = {
  pilgrim: [['trail ration', 'Trail ration', 'food', 0.5]],
  warden: [['iron', 'Wrought iron', 'metal', 0.6], ['trail ration', 'Trail ration', 'food', 0.5]],
  traveller: [['trail ration', 'Trail ration', 'food', 0.5], ['hide', 'Hide', 'hide', 0.4]],
  villager: [['mushrooms', 'Mushrooms', 'food', 0.3]],
  scribe: [['trail ration', 'Trail ration', 'food', 0.25]],
  heard_cantor: [['trail ration', 'Trail ration', 'food', 0.25]],   // FACTIONS: and a written scrap (factions.js)
  scout: [['iron', 'Wrought iron', 'metal', 0.3], ['trail ration', 'Trail ration', 'food', 0.5]],
  elf: [['trail ration', 'Trail ration', 'food', 0.25]],
  dwarf: [['iron', 'Wrought iron', 'metal', 0.8]],
  orc: [['iron', 'Wrought iron', 'metal', 0.7]],
  goblin: [],
  troll: [],
  wight: [['iron', 'Wrought iron', 'metal', 0.4]],
  giant_spider: [],
};
export const lootOf = (id) => (LOOT[id] || []).map(([iid, name, kind, kg]) => ({ id: iid, name, kind, kg }));
