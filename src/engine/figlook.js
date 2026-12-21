// BODIES (slice 4): how creatures, people, bosses and the things they carry
// look. Pure tables and maths (no three.js, no browser), tested in node
// (tests/s4bodies.test.mjs); figures.js builds the materials, parts and LODs.
//
// - Shading per surface: every material of the 22 models is sorted into a class
//   by its name (skin, hair, cloth, leather, metal, fur, chitin, void flesh,
//   ooze, bone, glow), and each class has a roughness change, a "wrap" (light
//   that bleeds round the terminator, the cheap stand-in for subsurface
//   scattering in skin and flesh), a scatter colour, a rim (a fresnel edge light
//   that keeps silhouettes readable at night) and, for the horrors, an emissive
//   pulse in their Voice's colour.
// - Individuals: a hash of the creature's id gives each one its own shade
//   (skin tone, fur, cloth dye) and a little difference in size.
// - LOD: full detail near, a reduced mesh (vertex clustering, ~25 % of the
//   triangles) in the middle, a coarse one (~7 %) far off; small parts (eyes,
//   eyebrows) are dropped far off. Distances by the graphics preset.
// - Bosses and Keystone guardians: a silhouette built from parts, a Voice
//   colour, a presence (dust, light, a sound cue for SOUND).
// - Folk: the named people of the Hold, the story and the settlements get their
//   own dress (cloth dye, a mantle, a hood, a held thing).

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ---------- surface classes ----------
// wrap: 0 (Lambert) .. 1 (light all the way round); scatter: the colour of light
// bled through (linear RGB); rim: fresnel edge strength; rough: added to roughness;
// sheen: extra soft rim for cloth and fur (folded into the rim term).
export const SURFACES = {
  skin:    { wrap: 0.42, scatter: [0.62, 0.20, 0.12], rim: 0.18, rough: 0.0, sheen: 0 },
  hair:    { wrap: 0.25, scatter: [0.35, 0.22, 0.12], rim: 0.35, rough: 0.1, sheen: 0.3 },
  cloth:   { wrap: 0.30, scatter: [0.20, 0.18, 0.16], rim: 0.22, rough: 0.05, sheen: 0.45 },
  leather: { wrap: 0.15, scatter: [0.18, 0.10, 0.06], rim: 0.2, rough: -0.08, sheen: 0.1 },
  metal:   { wrap: 0.0,  scatter: [0, 0, 0],          rim: 0.12, rough: -0.12, sheen: 0 },
  fur:     { wrap: 0.38, scatter: [0.30, 0.20, 0.12], rim: 0.5, rough: 0.05, sheen: 0.6 },
  chitin:  { wrap: 0.05, scatter: [0.05, 0.12, 0.08], rim: 0.45, rough: -0.1, sheen: 0 },
  void:    { wrap: 0.55, scatter: [0.30, 0.10, 0.45], rim: 0.6, rough: -0.05, sheen: 0 },
  ooze:    { wrap: 0.6,  scatter: [0.10, 0.25, 0.18], rim: 0.5, rough: -0.05, sheen: 0 },
  bone:    { wrap: 0.2,  scatter: [0.30, 0.25, 0.18], rim: 0.2, rough: 0.0, sheen: 0 },
  glow:    { wrap: 0.0,  scatter: [0, 0, 0],          rim: 0.0, rough: 0.0, sheen: 0 },
};
const HORRORS = new Set(['choir_stalker', 'star_spawn', 'mi_go', 'shoggoth']);
// A material's class from its name and the species that wears it.
export function surfaceOf(name, species) {
  const n = String(name || '').toLowerCase();
  if (/eye|brain|core|pupil/.test(n)) return n.includes('pupil') ? 'chitin' : 'glow';
  if (/sword|hammer|dagger|helmet|casco|sceptre|blade|axe/.test(n)) return 'metal';
  if (/hair|eyebrow|eyelash|braid|ponytail|beard|short0|long0/.test(n)) return 'hair';
  if (/boots|gloves|belt/.test(n)) return 'leather';
  if (/tunic|pants|robe|sweater|hood|cloak|wool/.test(n)) return 'cloth';
  if (/tusk|bone|rib/.test(n)) return 'bone';
  if (/bow/.test(n)) return 'leather';
  if (species === 'wolf' || species === 'stag') return /nose|eyes_black|material\.010/.test(n) ? 'chitin' : 'fur';
  if (species === 'giant_spider' || species === 'raven') return 'chitin';
  if (species === 'trout') return 'chitin';
  if (species === 'shoggoth') return 'ooze';
  if (species === 'mi_go') return /sail/.test(n) ? 'void' : 'chitin';
  if (HORRORS.has(species)) return /wing/.test(n) ? 'chitin' : 'void';
  if (/body|low-poly|skin|flesh/.test(n)) return 'skin';
  return 'cloth';
}

// ---------- the Voices' colours (cant.js VOICES, as numbers) and the horrors' glow ----------
export const VOICE_HEX = { ITHRAX: 0xb48cff, OUMBRA: 0xf59e0b, SAAL: 0xd6b272, UNNAMED: 0xe879f9, FOUNDER: 0xfbbf24, CHOIR: 0x8a5cff };
// species glow: colour, strength (emissive at the pulse's top), pulse rate (Hz), and
// whether the glow is a rim (an aura) or in the flesh (veins)
export const GLOW = {
  choir_stalker: { hex: 0x8a5cff, k: 0.55, hz: 0.35, rim: 1.2 },
  star_spawn: { hex: 0xffa630, k: 0.45, hz: 0.22, rim: 0.8 },
  mi_go: { hex: 0xff6ab0, k: 0.5, hz: 0.6, rim: 0.7 },
  shoggoth: { hex: 0x6dffc0, k: 0.3, hz: 0.18, rim: 0.9 },
  wight: { hex: 0x7fc8ff, k: 0.25, hz: 0.12, rim: 0.6 },
  heard_cantor: { hex: 0xb02a6a, k: 0.0, hz: 0.3, rim: 0.35 },
};
export const glowOf = (id) => GLOW[id] || null;

// ---------- individuals ----------
export function hash32(x) {
  let h = (x | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
const u01 = (h, k) => (hash32(h + k * 7919) % 10000) / 10000;
// Multipliers for one individual's surface (hue shift in turns, saturation and value
// factors): skin varies in value (tone), cloth in hue (dye), fur in value and warmth.
export function individualShade(seed, surface) {
  const a = u01(seed, 1) * 2 - 1, b = u01(seed, 2) * 2 - 1, c = u01(seed, 3) * 2 - 1;
  switch (surface) {
    case 'skin': return { h: 0.012 * a, s: 1 + 0.12 * b, v: 1 + 0.16 * c };
    case 'cloth': return { h: 0.06 * a, s: 1 + 0.25 * b, v: 1 + 0.18 * c };
    case 'leather': return { h: 0.02 * a, s: 1 + 0.15 * b, v: 1 + 0.2 * c };
    case 'hair': return { h: 0.02 * a, s: 1 + 0.2 * b, v: 1 + 0.35 * c };
    case 'fur': return { h: 0.015 * a, s: 1 + 0.2 * b, v: 1 + 0.22 * c };
    case 'chitin': case 'void': case 'ooze': return { h: 0.01 * a, s: 1, v: 1 + 0.12 * c };
    default: return { h: 0, s: 1, v: 1 + 0.06 * c };
  }
}
// RGB (0..1) -> HSV shifted -> RGB. Pure, for the tests and figures.js.
export function shadeRgb(rgb, m, out = [0, 0, 0]) {
  const r = rgb[0], g = rgb[1], b = rgb[2];
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 1e-6) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h / 6 + 1 + m.h) % 1;
  const s = clamp((mx > 0 ? d / mx : 0) * m.s, 0, 1), v = clamp(mx * m.v, 0, 1);
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  const k = i % 6;
  out[0] = [v, q, p, p, t, v][k]; out[1] = [t, v, v, q, p, p][k]; out[2] = [p, p, t, v, v, q][k];
  return out;
}

// ---------- LOD ----------
// Distances (m) at which a body goes to the middle and the far mesh, by preset.
export const LOD_M = { high: [24, 58], medium: [18, 44], low: [12, 32] };
export const SHADOW_M = { high: 46, medium: 34, low: 22 };
export const LAYERS_M = 45;          // procedural layers only nearer than this (beyond, the clips alone)
export const LOD_RATIO = [1, 0.25, 0.07];
// The level for distance d, with 8 % hysteresis around the last level so a body on
// the line does not flicker between meshes.
export function lodLevel(d, prev, preset = 'high') {
  const T = LOD_M[preset] || LOD_M.high;
  const lv = d < T[0] ? 0 : d < T[1] ? 1 : 2;
  if (prev === undefined || prev === lv) return lv;
  const edge = lv > prev ? T[lv - 1] : T[prev - 1];
  return Math.abs(d - edge) < edge * 0.08 ? prev : lv;
}

// Vertex clustering: snap every vertex to a grid of cell size `cell`, keep one vertex
// per occupied cell (the first met: it keeps all its attributes, UV and skin weights),
// and rebuild the triangle list on the kept vertices, dropping collapsed and repeated
// triangles. pos: Float32Array (x, y, z per vertex); index: indices or null.
// Returns a Uint32Array index on the ORIGINAL vertices (shares the vertex buffers).
export function clusterIndex(pos, index, cell) {
  const nv = pos.length / 3;
  const inv = 1 / Math.max(cell, 1e-6);
  const rep = new Int32Array(nv);
  const map = new Map();
  for (let i = 0; i < nv; i++) {
    const kx = Math.floor(pos[i * 3] * inv), ky = Math.floor(pos[i * 3 + 1] * inv), kz = Math.floor(pos[i * 3 + 2] * inv);
    const key = ((kx * 73856093) ^ (ky * 19349663) ^ (kz * 83492791)) + ',' + kx + ',' + ky + ',' + kz;
    const r = map.get(key);
    if (r === undefined) { map.set(key, i); rep[i] = i; } else rep[i] = r;
  }
  const nt = index ? index.length / 3 : nv / 3;
  const out = new Uint32Array(nt * 3);
  const seen = new Set();
  let n = 0;
  for (let t = 0; t < nt; t++) {
    const a = rep[index ? index[t * 3] : t * 3], b = rep[index ? index[t * 3 + 1] : t * 3 + 1], c = rep[index ? index[t * 3 + 2] : t * 3 + 2];
    if (a === b || b === c || a === c) continue;
    // one triangle per set of corners, either winding kept as met first
    const lo = Math.min(a, b, c), hi = Math.max(a, b, c), mid = a + b + c - lo - hi;
    const k = lo + ',' + mid + ',' + hi;
    if (seen.has(k)) continue;
    seen.add(k);
    out[n++] = a; out[n++] = b; out[n++] = c;
  }
  return out.slice(0, n);
}
// The cell size that keeps about `ratio` of the triangles (bisection on the cell,
// 7 steps), and the index for it. size: the model's largest extent (m).
export function decimateTo(pos, index, ratio, size) {
  const nt = (index ? index.length : pos.length / 3) / 3;
  if (ratio >= 0.999 || nt < 40) return { index: index ? Uint32Array.from(index) : null, tris: nt, cell: 0 };
  let lo = size / 2000, hi = size / 6, best = null;
  for (let k = 0; k < 7; k++) {
    const mid = Math.sqrt(lo * hi);
    const ix = clusterIndex(pos, index, mid);
    const r = ix.length / 3 / nt;
    if (!best || Math.abs(r - ratio) < Math.abs(best.tris / nt - ratio)) best = { index: ix, tris: ix.length / 3, cell: mid };
    if (r > ratio) lo = mid; else hi = mid;
  }
  return best;
}

// ---------- bosses and Keystone guardians (dungeonmath.js / keystonemath.js BOSSES names) ----------
// parts: what is built onto the body (figures.js): crown (a ring of spikes about the
// head), horns, mantle (a stiff high collar), spines (along the back), halo (a ring
// behind the head), eyes (a cluster of glowing eyes), bell (a bronze bell hung at the
// chest), antlers, shards (crystals on the back), veil (a hanging shroud).
// voice: the glow's colour; glow: emissive strength; light: a point light's candela-ish
// intensity (lightpool.js); dust: motes a second about it; cue: the sound cue's name
// for SOUND (figures.js calls bodies.onPresence(cue, agent, k)).
export const BOSS_LOOKS = {
  turnedWarden:   { voice: 'FOUNDER', parts: ['mantle', 'crown', 'blade'], glow: 0.6, light: 6, dust: 6, cue: 'boss_turned', tint: 0x2a1a14 },
  vaultWarden:    { voice: 'FOUNDER', parts: ['mantle', 'halo', 'blade'], glow: 0.6, light: 6, dust: 6, cue: 'boss_vault', tint: 0x241c12 },
  catacombCantor: { voice: 'UNNAMED', parts: ['veil', 'crown', 'staff'], glow: 0.7, light: 5, dust: 8, cue: 'boss_cantor', tint: 0x30101c },
  barrowLord:     { voice: 'ITHRAX', parts: ['crown', 'mantle'], glow: 0.5, light: 4, dust: 10, cue: 'boss_barrow', tint: 0x1c2026 },
  pitBrood:       { voice: 'ITHRAX', parts: ['spines', 'eyes'], glow: 0.8, light: 5, dust: 12, cue: 'boss_brood', tint: 0x1a1024 },
  tubeTroll:      { voice: 'OUMBRA', parts: ['horns', 'shards'], glow: 0.5, light: 4, dust: 14, cue: 'boss_troll', tint: 0x3a2418 },
  riftTroll:      { voice: 'SAAL', parts: ['horns', 'shards'], glow: 0.5, light: 4, dust: 14, cue: 'boss_troll', tint: 0x1e2a30 },
  tollmass:       { voice: 'SAAL', parts: ['bell', 'eyes'], glow: 0.7, light: 7, dust: 10, cue: 'boss_toll', tint: 0x14201c },
  broodMother:    { voice: 'OUMBRA', parts: ['shards', 'eyes'], glow: 0.7, light: 6, dust: 12, cue: 'boss_brood', tint: 0x20120a },
  unblinking:     { voice: 'ITHRAX', parts: ['halo', 'eyes', 'crown'], glow: 1.0, light: 8, dust: 6, cue: 'boss_eye', tint: 0x1a1830 },
  unnamed:        { voice: 'UNNAMED', parts: ['veil', 'halo'], glow: 0.8, light: 5, dust: 8, cue: 'boss_unnamed', tint: 0x0e0c12 },
  hostLeader:     { voice: 'UNNAMED', parts: ['mantle', 'staff'], glow: 0.4, light: 3, dust: 0, cue: 'boss_cantor', tint: 0x30101c },
};
export const bossLookOf = (name) => BOSS_LOOKS[name] || null;
// A slow breathing of the boss's glow and how strong its presence is (0..1) with
// distance d (m): felt from 40 m, full inside 12 m.
export function presenceAt(d, t, look) {
  const near = 1 - clamp((d - 12) / 28, 0, 1);
  const pulse = 0.75 + 0.25 * Math.sin(t * 1.3) * Math.sin(t * 0.37 + 1);
  return { near, glow: (look ? look.glow : 0.5) * pulse };
}

// ---------- folk: named people and settlement roles ----------
// dye: a cloth colour mixed into the clothes (share mix), mantle / hood: parts, held:
// what is in the right hand (figures.js: 'sword', 'spear', 'staff', 'book', 'lamp',
// 'hammer', 'knife', 'sickle', 'bow'), scale: height factor.
export const FOLK_DRESS = {
  // Stillwater Hold (quests.data.js NPCS)
  captain: { dye: 0x7a1e16, mix: 0.45, mantle: 0x8b2a1a, held: 'sword', scale: 1.03 },
  quartermaster: { dye: 0x5a4630, mix: 0.4, held: 'hammer' },
  scribe: { dye: 0x2a3a5a, mix: 0.4, held: 'book' },
  wenna: { dye: 0x4a6a3a, mix: 0.35, held: 'lamp', scale: 0.97 },
  aldo: { dye: 0x6a5a40, mix: 0.3, held: 'staff' },
  merrow: { dye: 0x4a1830, mix: 0.2, held: 'sickle' },
  guard1: { dye: 0x3a3a40, mix: 0.25, held: 'spear' },
  guard2: { dye: 0x3a3a40, mix: 0.25, held: 'spear' },
  // acts 2-3 (acts.data.js STORY people)
  ottilie: { dye: 0x6a4a5a, mix: 0.35, held: 'lamp' },
  haskel: { dye: 0x5a3a20, mix: 0.3, held: 'hammer' },
  ilse: { dye: 0x2a3a4a, mix: 0.35, mantle: 0x3a4a6a, held: 'sword' },
  rook: { dye: 0x1a1a22, mix: 0.45, held: 'book' },
  ide: { dye: 0x4a1830, mix: 0.2, held: 'staff' },
  dole: { dye: 0x3a2a4a, mix: 0.4, held: 'book' },
  corwen: { dye: 0x4a3a28, mix: 0.3, held: 'staff' },
  vael: { dye: 0x5a1020, mix: 0.3, mantle: 0x3a0818, held: 'staff' },
  penn: { dye: 0x3a3a3a, mix: 0.3, held: 'spear' },
};
// settlement roles (settlemath.js folkOf): trader, elder, folk
export const ROLE_DRESS = {
  trader: { mix: 0.3, held: 'lamp' },
  elder: { mix: 0.3, held: 'staff', scale: 0.98 },
  folk: { mix: 0.25, held: null },
};
const DYES = [0x6a2a1e, 0x2a4a6a, 0x4a5a2a, 0x5a4a2a, 0x3a2a4a, 0x6a5a3a, 0x2a2a2a, 0x7a6a50];
// The dress of one person: by quest NPC id, else by settlement role (dyed by hash).
export function folkDress(questId, role, seed) {
  if (questId && FOLK_DRESS[questId]) return FOLK_DRESS[questId];
  const r = role && ROLE_DRESS[role];
  if (!r) return null;
  return { ...r, dye: DYES[hash32(seed) % DYES.length] };
}
// What an ordinary person of a species carries (third person), when the model has
// nothing in its hands already (the warden, orc and wight hold a sword, the dwarf
// and troll a hammer, the scout and elf a bow, the goblin and traveller a dagger,
// the scribe a sceptre: those are in their GLBs).
export const SPECIES_HELD = { heard_cantor: 'sickle', pilgrim: 'staff', villager: null };
