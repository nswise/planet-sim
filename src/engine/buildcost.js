// SURVIVAL: what a World Builder piece costs, and paying for it from the pack.
//
// Pure (no browser, no three.js; tests/survival.test.mjs). survival.js uses it.
//
// Where the figures come from:
//   - The built-in pieces (worldobjects.js) are measured: tools/measure-prefabs.mjs
//     builds each one and writes the solid volume of every look it uses (stone,
//     timber, slate, iron...) to buildcost.table.js. Composite buildings
//     (cottage, watchtower, ring) and saved blueprints are the sum of their parts.
//   - Each look becomes building materials by LOOKS below (the one table to tune):
//     what share of the drawn solid is really that material, and what is mortar.
//   - Props loaded from the Poly Haven registry (barrels, doors, the fire pit...)
//     have only a collider box: PROP_RULES gives the share of that box that is
//     wood, stone, iron... by what the prop is.
//   - Densities (DENSITY): air-dry building timber ~550 kg/m3 (wood handbooks:
//     oak ~700, pine ~500, spruce ~450); building stone ~2,600 (granite 2,700,
//     limestone 2,500-2,700, sandstone 2,300); slate 2,700-2,800; wrought iron
//     7,700-7,850; window glass 2,500; quartz 2,650; earth mortar and daub
//     (clay, sand, lime or volcanic ash) ~1,700 when dry.
//   - Masonry: random rubble walls are roughly a quarter mortar by volume
//     (coursed ashlar ~10%), so drawn stone costs 75% stone + 25% mortar.
//   - Slate roofs weigh ~25-50 kg/m2 (slate trade figures); our roof panels are
//     18 cm boxes, so a tenth of a panel is slate and a tenth is battens/rafters.
//   - Leaded window glass is ~3-6 mm thick; our panes are 8 cm boxes (6% glass).
// COST_SCALE multiplies every cost (1 = the real figures above).
//
// Pack items are matched to building materials by SOURCES (in order of
// preference): any broken rock or loose stone is building stone; slate roofs
// want flaggy stone (slate, schist, shale, sandstone, limestone: the stones
// historically split into roofing slates and stone tiles); dark ritual stone
// prefers obsidian or basalt; iron is smelted iron (crafting.js), glass is
// crafted glass or clear crystal; ritual crystal is gloamstone, tidal crystal
// or quartz.

import { PIECE_VOLUMES } from './buildcost.table.js';

export const COST_SCALE = 1;

// kg per m3 of each building material
export const DENSITY = { timber: 550, stone: 2600, blackstone: 2600, slate: 2750, earth: 1700, iron: 7850, glass: 2500, crystal: 2650 };
export const MATERIAL_NAMES = {
  timber: 'timber', stone: 'stone', blackstone: 'dark stone', slate: 'slate', earth: 'mortar/daub',
  iron: 'iron', glass: 'glass', crystal: 'crystal',
};
// The order a cost is paid in: the picky materials first, so a flaggy stone is
// not used up as plain wall stone before the roof asks for it.
export const PAY_ORDER = ['crystal', 'glass', 'iron', 'slate', 'blackstone', 'stone', 'earth', 'timber'];

// Each look (worldobjects.js getMats) as shares of building materials, per m3 drawn.
export const LOOKS = {
  stone:        { stone: 0.75, earth: 0.25 },
  darkStone:    { stone: 0.75, earth: 0.25 },
  obsidian:     { blackstone: 1 },          // dressed blocks: the monolith, the altar
  runeGlow:     { crystal: 1 },             // the glowing rune inlay
  timber:       { timber: 1 },
  plank:        { timber: 1 },
  plaster:      { earth: 0.9, timber: 0.1 }, // wattle (woven rods) and daub
  slate:        { slate: 0.1, timber: 0.1 },
  iron:         { iron: 1 },
  windowGlass:  { glass: 0.06 },
  lanternGlass: { glass: 0.15 },
};
// Corrections for pieces whose drawn solid is not what a builder would lay.
export const ADJUST = {
  // the 1.4 m skirt under the slab hides it on slopes: lay a strip footing
  // 0.6 m wide round the edge instead ((4.08^2 - 2.88^2) / 4.08^2 = 0.5)
  stone_foundation: { darkStone: 0.5 },
  // the buried lower steps: rubble fill, half solid
  stone_stairs: { darkStone: 0.5 },
  // a well ring is a wall ~25 cm thick, not a solid drum (pi(0.95^2-0.7^2)/pi 0.95^2 = 0.46);
  // its "obsidian" disc is the water inside
  stone_well: { stone: 0.46, obsidian: 0 },
  // a crate is 2 cm boards on six 0.85 m2 faces, not a solid block (0.13)
  wooden_crate: { plank: 0.13 },
  // strap hinges are ~6 mm iron, drawn as 8 x 12 cm bars (a tenth)
  doorway_wall: { iron: 0.1 },
  // a lamp post is a tube with ~1 cm walls, drawn solid (about 0.3 of the solid)
  iron_lantern: { iron: 0.3 },
  // RPG PROGRESSION: the Smithy Forge's glowing coals are fuel, not building stone
  smithy_forge: { obsidian: 0 },
};
// Registry props (only a collider box): the share of that box that is each material.
export const PROP_RULES = [
  [/fire_?pit|hearth|forge|furnace/i, { stone: 0.35 }],
  [/statue/i, { stone: 0.45 }],
  [/castle_door/i, { timber: 0.3, iron: 0.004 }],
  [/gate/i, { iron: 0.05 }],
  [/pier/i, { timber: 0.05 }],
  [/street_lamp/i, { iron: 0.01, glass: 0.002 }],
  [/lantern|sconce|chandelier|candle|lamp|light/i, { iron: 0.06, glass: 0.01 }],
  [/chest/i, { timber: 0.15, iron: 0.005 }],
  [/barrel|bucket/i, { timber: 0.12, iron: 0.003 }],
  [/crate|basket/i, { timber: 0.1 }],
  [/table|chair|stool|bench/i, { timber: 0.12 }],
  [/cabinet|bookshelf|clock/i, { timber: 0.18 }],
  [/ladder/i, { timber: 0.06 }],
  [/trunk|stump|log/i, { timber: 0.6 }],
  [/axe/i, { timber: 0.1, iron: 0.02 }],
  [/shield/i, { timber: 0.4, iron: 0.01 }],
  [/tome|book/i, { timber: 0.5 }],
  [/vase|amphora|pot/i, { earth: 0.2 }],
];
const PROP_DEFAULT = { timber: 0.15 };

// ---------- pack items that pay for each material ----------
const rubble = (re) => (id, it) => it.kind === 'rubble' && (!re || re.test(id));
const ids = (...want) => want.map((w) => (id) => id === w);
export const SOURCES = {
  timber: [(id, it) => it.kind === 'timber'],
  stone: [rubble(/stones$/), rubble()],                       // loose stones first, then broken rock
  blackstone: [rubble(/obsidian/), rubble(/basalt/), rubble()],
  slate: [rubble(/slate/), rubble(/schist|shale/), rubble(/sandstone|limestone/)],
  earth: ids('clay', 'sand', 'ash', 'soil', 'gravel'),
  iron: ids('iron', 'steel'),
  glass: ids('glass', 'tidal crystal', 'gold-bearing quartz'),
  crystal: ids('gloamstone', 'tidal crystal', 'gold-bearing quartz', 'glass'),
};

// ---------- what a piece costs ----------
const addInto = (out, mats, m3, k = 1) => {
  for (const [mat, share] of Object.entries(mats)) {
    const kg = m3 * share * DENSITY[mat] * k;
    if (kg > 0) out[mat] = (out[mat] || 0) + kg;
  }
  return out;
};
// kg of each material for a measured piece's volumes ({ look: m3 }).
export function costFromVolumes(vol, adjust = {}) {
  const out = {};
  for (const [look, m3] of Object.entries(vol || {})) {
    const mats = LOOKS[look];
    if (!mats) continue;
    addInto(out, mats, m3 * (adjust[look] ?? 1));
  }
  return out;
}
const boxVolume = (c) => (c.type === 'box'
  ? Math.abs((c.max[0] - c.min[0]) * (c.max[1] - c.min[1]) * (c.max[2] - c.min[2]))
  : c.type === 'cyl' ? Math.PI * c.r * c.r * c.h : 0);
// A registry prop: its colliders' volume, by what the prop is.
export function propCost(def) {
  const key = `${def.id || ''} ${def.name || ''}`;
  const rule = PROP_RULES.find(([re]) => re.test(key));
  let m3 = 0;
  for (const c of def.colliders || []) m3 += boxVolume(c);
  if (!(m3 > 0)) m3 = 0.05;
  return addInto({}, rule ? rule[1] : PROP_DEFAULT, m3);
}
const scaleCost = (c, k) => { const o = {}; for (const [m, kg] of Object.entries(c)) o[m] = kg * k; return o; };
export function sumCosts(list) {
  const o = {};
  for (const c of list) for (const [m, kg] of Object.entries(c)) o[m] = (o[m] || 0) + kg;
  return o;
}
// kg of each material for a prefab (a def or an id looked up in `prefabs`).
// Composite prefabs and blueprints: the sum of their parts (each x scale^3).
export function prefabCost(defOrId, prefabs = {}, depth = 0) {
  const def = typeof defOrId === 'string' ? prefabs[defOrId] : defOrId;
  if (!def || depth > 6) return {};
  let c;
  if (Array.isArray(def.parts) && def.parts.length) {
    c = sumCosts(def.parts.map((p) => scaleCost(prefabCost(p.prefab, prefabs, depth + 1), (p.scale || 1) ** 3)));
  } else if (PIECE_VOLUMES[def.id]) {
    c = costFromVolumes(PIECE_VOLUMES[def.id], ADJUST[def.id]);
  } else {
    c = propCost(def);
  }
  return depth === 0 ? scaleCost(c, COST_SCALE) : c;
}

// ---------- paying ----------
// What the pack would give for `cost`: { ok, take: [{ id, kg, mat }], short: { mat: kg } }.
// Nothing is taken. Items shared by two materials are not counted twice.
export function planPayment(items, cost) {
  const left = {};
  for (const [id, it] of Object.entries(items || {})) left[id] = it.kg;
  const take = [], short = {};
  for (const mat of PAY_ORDER) {
    let need = cost[mat] || 0;
    if (!(need > 1e-9)) continue;
    for (const test of SOURCES[mat] || []) {
      for (const [id, it] of Object.entries(items || {})) {
        if (need <= 1e-9) break;
        if (!(left[id] > 1e-9) || !test(id, it)) continue;
        const t = Math.min(left[id], need);
        left[id] -= t; need -= t;
        take.push({ id, kg: t, mat });
      }
      if (need <= 1e-9) break;
    }
    if (need > 1e-6) short[mat] = need;
  }
  return { ok: !Object.keys(short).length, take, short };
}
export const canAfford = (pack, cost) => planPayment(pack.items, cost).ok;

// Take `cost` out of the pack. Returns the receipt ([{ id, kg, name, kind, mineral }],
// what refund() gives back) or null (and takes nothing) when the pack falls short.
export function pay(pack, cost) {
  const plan = planPayment(pack.items, cost);
  if (!plan.ok) return null;
  const receipt = [];
  for (const t of plan.take) {
    const it = pack.items[t.id];
    if (!it) continue;
    const kg = Math.min(it.kg, t.kg);
    it.kg -= kg;
    const r = { id: t.id, kg, name: it.name, kind: it.kind };
    if (it.mineral !== undefined) r.mineral = it.mineral;
    receipt.push(r);
    if (it.kg <= 1e-6) delete pack.items[t.id];
  }
  pack.dirty = true;
  return receipt;
}
// Give back `frac` of a receipt (1 = all of it). Returns kg given back.
export function refund(pack, receipt, frac = 1) {
  let total = 0;
  for (const r of receipt || []) {
    const kg = r.kg * frac;
    if (!(kg > 0)) continue;
    const it = pack.items[r.id] || (pack.items[r.id] = { name: r.name || r.id, kind: r.kind || 'rubble', kg: 0 });
    it.kg += kg;
    if (r.mineral !== undefined && it.mineral === undefined) it.mineral = r.mineral;
    total += kg;
  }
  if (total > 0) pack.dirty = true;
  return total;
}

// ---------- display ----------
const fmtKg = (kg) => (kg >= 1000 ? `${(kg / 1000).toFixed(kg >= 10000 ? 0 : 1)} t` : kg >= 10 ? `${Math.round(kg)} kg` : kg >= 1 ? `${kg.toFixed(1)} kg` : `${Math.round(kg * 1000)} g`);
export { fmtKg };
// "4.3 t stone · 715 kg timber" (largest first, at most `n`)
export function costLine(cost, n = 3) {
  const parts = Object.entries(cost).filter(([, kg]) => kg >= 0.01).sort((a, b) => b[1] - a[1]);
  const s = parts.slice(0, n).map(([m, kg]) => `${fmtKg(kg)} ${MATERIAL_NAMES[m] || m}`).join(' · ');
  return parts.length > n ? `${s} · +${parts.length - n}` : s || 'free';
}
// A tooltip: every material, what the pack has of it, what is missing.
export function costTooltip(cost, items) {
  const plan = planPayment(items || {}, cost);
  const have = (mat) => { let s = 0; for (const [id, it] of Object.entries(items || {})) if ((SOURCES[mat] || []).some((t) => t(id, it))) s += it.kg; return s; };
  const lines = Object.entries(cost).filter(([, kg]) => kg >= 0.01).sort((a, b) => b[1] - a[1])
    .map(([m, kg]) => `${MATERIAL_NAMES[m] || m}: ${fmtKg(kg)} (you have ${fmtKg(have(m))})${plan.short[m] ? ` — short ${fmtKg(plan.short[m])}` : ''}`);
  return lines.join('\n');
}
