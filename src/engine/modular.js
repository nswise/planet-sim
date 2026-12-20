// MODULAR BUILDING: the pure rules of snap-together pieces (no three.js, no
// browser; tests/modular.test.mjs). modularpieces.js draws the pieces,
// modularbuild.js wires them into the World Builder (B).
//
// The module: 4 m bays and 3 m storeys.
//   - 4 m: the existing foundation, walls and roof are already 4 m wide, so the
//     new pieces snap onto old ones; it is also close to the traditional
//     timber-frame "bay" of about 16 ft (4.9 m) and a comfortable joist span
//     (sawn joists span ~3.5-4.5 m).
//   - 3 m: the existing walls are 3.0 m high; a storey of 2.7-3.0 m is usual for
//     old houses. A foundation's deck is 0.5 m above the ground (FH).
// Pitches: roofs rise 3 m over a 4 m bay (36.9 deg; slate wants 25 deg or more,
// most old roofs are 30-50 deg); stairs rise 3 m over 4 m (12 steps of 25 cm by
// 33 cm, a steep but ordinary cottage stair); ramps rise 1.5 m over 4 m (20.6 deg).
//
// Sockets: every piece has sockets (points on its edges and faces) in its own
// frame (x right, y up, z forward; origin at the piece's base). Two pieces join
// where a socket of one sits on a compatible socket of the other (PAIRS). A
// socket can carry a horizontal normal n = [nx, nz] (which way it faces), a
// "both ways" flag (a wall's top faces either side), and an axis a = [ax, az]
// that must line up (which way a roof's side edge rises).
//
// Support: each placed piece gets a support value 0..1. Pieces standing on the
// ground (and every old, pre-modular piece) are 1. Support flows upward through
// carrying joins (a wall on a foundation edge, a floor on a wall top) losing the
// tier's `vert`, and sideways through side-by-side joins (floor to floor, roof
// to roof) losing the tier's `span`. A piece needs support above 0 to stand.
// These are game numbers, not measurements: SUPPORT_NOTE below.

// ---------------------------------------------------------------- the module
export const BAY = 4;        // m, horizontal module
export const STOREY = 3;     // m, wall height
export const FH = 0.5;       // m, a foundation's deck above its base point
export const SNAP_REACH = 2.6;   // m: a socket further than this from the aim is not offered
export const LINK_TOL = 0.12;    // m: two sockets this close are joined
export const MOD_VERSION = 1;    // the save sidecar's version

// ---------------------------------------------------------------- tiers
// Looks are the World Builder's own materials (worldobjects.js getMats), so
// tools/measure-prefabs.mjs measures them and buildcost.js prices them:
//   plank/timber -> timber; plaster -> earth + timber (wattle and daub);
//   stone/darkStone -> stone + mortar; obsidian -> dark stone; slate -> slate;
//   iron -> iron; runeGlow -> crystal (gloamstone).
// Wall thickness t (m): wattle-and-daub panels 100-150 mm in a ~200 mm frame;
// boarded timber walls ~150 mm over the frame; iron-bound boards a little more;
// ashlar walls of old houses 0.45-0.6 m; Founder walls 0.5 m.
// SUPPORT_NOTE (game table, not measurements): vert = support lost per piece
// stacked on another, span = support lost per bay reached sideways. Weaker
// tiers lose more, so wattle stands ~4 walls high and timber 8, stone 25; a
// timber floor reaches 2-3 bays past its last wall, stone floors further
// (the owner's rule: timber spans less than stone).
export const TIERS = [
  { id: 'wattle', name: 'Wattle-and-daub', short: 'wattle', style: 'wood', fill: 'plaster', frame: 'timber', deck: 'plank', roof: 'plank', door: 'plank', pad: 'stone', trim: null, t: 0.2, vert: 0.2, span: 0.4 },
  { id: 'timber', name: 'Timber', short: 'timber', style: 'wood', fill: 'plank', frame: 'timber', deck: 'plank', roof: 'plank', door: 'plank', pad: 'timber', trim: null, t: 0.16, vert: 0.12, span: 0.3 },
  { id: 'ironbound', name: 'Iron-bound timber', short: 'iron-bound', style: 'wood', fill: 'plank', frame: 'timber', deck: 'plank', roof: 'slate', door: 'plank', pad: 'stone', trim: 'iron', t: 0.18, vert: 0.08, span: 0.22 },
  { id: 'stone', name: 'Stone (ashlar)', short: 'stone', style: 'masonry', fill: 'stone', frame: 'darkStone', deck: 'stone', roof: 'slate', door: 'plank', pad: 'darkStone', trim: null, t: 0.45, vert: 0.04, span: 0.18 },
  { id: 'founder', name: 'Founder (rune-stone)', short: 'Founder', style: 'masonry', fill: 'obsidian', frame: 'darkStone', deck: 'obsidian', roof: 'obsidian', door: 'obsidian', pad: 'darkStone', trim: 'runeGlow', t: 0.5, vert: 0.02, span: 0.1 },
];
export const TIER = Object.fromEntries(TIERS.map((t, i) => [t.id, { ...t, rank: i }]));
export const nextTier = (id) => { const t = TIER[id]; return t && t.rank + 1 < TIERS.length ? TIERS[t.rank + 1].id : null; };

// ---------------------------------------------------------------- sockets
const S = (t, x, y, z, n = null, o = {}) => ({ t, p: [x, y, z], n, bi: !!o.bi, a: o.a || null });
const H2 = STOREY / 2;
const TRI_A = BAY / (2 * Math.sqrt(3));   // apothem of the equilateral triangle (1.1547 m)
const TRI_R = BAY / Math.sqrt(3);         // circumradius (2.3094 m)
const rot2 = (x, z, d) => { const c = Math.cos(d), s = Math.sin(d); return [x * c - z * s, x * s + z * c]; };
const triSockets = () => {
  const out = [];
  for (let k = 0; k < 3; k++) {
    const [nx, nz] = rot2(0, -1, (k * 2 * Math.PI) / 3);
    out.push(S('fe', nx * TRI_A, FH, nz * TRI_A, [nx, nz]));
    out.push(S('fv', -nx * TRI_R, FH, -nz * TRI_R));
  }
  out.push(S('fc', 0, FH, 0));
  return out;
};
const slabSockets = (y) => [
  S('fe', 2, y, 0, [1, 0]), S('fe', -2, y, 0, [-1, 0]), S('fe', 0, y, 2, [0, 1]), S('fe', 0, y, -2, [0, -1]),
  S('fv', 2, y, 2), S('fv', -2, y, 2), S('fv', 2, y, -2), S('fv', -2, y, -2), S('fc', 0, y, 0),
];
const wallSockets = (h) => [
  S('wb', 0, 0, 0, [0, 1], { bi: true }), S('wt', 0, h, 0, [0, 1], { bi: true }),
  S('ws', 2, h / 2, 0, [1, 0]), S('ws', -2, h / 2, 0, [-1, 0]),
];
const lineSockets = () => [S('ls', 2, 0, 0, [1, 0]), S('ls', -2, 0, 0, [-1, 0]), S('lb', 0, 0, 0, [0, 1], { bi: true })];

// ---------------------------------------------------------------- piece types
// slot: [class, x, y, z]: two pieces of the same class whose slot points meet hold the same place.
// grab: the point that follows the aim when snapping. ground: base heights over the
// terrain (m) at which the piece stands on the ground itself. block: how much of the
// wind a piece stops for the shelter test (0..1), over its box. cover: a roof or floor.
// dynamic: drawn as its own meshes (it has a hinged leaf), not instanced.
export const PIECES = {
  foundation:     { name: 'Foundation', slot: ['deck', 0, FH, 0], grab: [0, 0, 0], ground: [-3, 1.25], sockets: slabSockets(FH), box: [-2, -1.2, -2, 2, FH, 2] },
  foundation_tri: { name: 'Triangle foundation', slot: ['deck', 0, FH, 0], grab: [0, 0, 0], ground: [-3, 1.25], sockets: triSockets(), box: [-2, -1.2, -TRI_A, 2, FH, TRI_R] },
  floor:          { name: 'Floor', slot: ['deck', 0, 0, 0], grab: [0, 0, 0], sockets: slabSockets(0), box: [-2, -0.24, -2, 2, 0.02, 2], cover: true },
  wall:           { name: 'Wall', slot: ['edge', 0, 0.6, 0], grab: [0, 0, 0], sockets: wallSockets(STOREY), box: [-2, 0, -0.5, 2, STOREY, 0.5], block: 1 },
  half_wall:      { name: 'Half wall', slot: ['edge', 0, 0.6, 0], grab: [0, 0, 0], sockets: wallSockets(H2), box: [-2, 0, -0.5, 2, H2, 0.5], block: 0.5 },
  doorway:        { name: 'Doorway', slot: ['edge', 0, 0.6, 0], grab: [0, 0, 0], sockets: [...wallSockets(STOREY), S('do', 0, 0, 0, [0, 1], { bi: true })], box: [-2, 0, -0.5, 2, STOREY, 0.5], block: 0.75 },
  window:         { name: 'Window wall', slot: ['edge', 0, 0.6, 0], grab: [0, 0, 0], sockets: [...wallSockets(STOREY), S('wo', 0, 0, 0, [0, 1], { bi: true })], box: [-2, 0, -0.5, 2, STOREY, 0.5], block: 0.9 },
  door:           { name: 'Door', slot: ['fit', 0, 1, 0], grab: [0, 1, 0], sockets: [S('dd', 0, 0, 0, [0, 1], { bi: true })], box: [-0.66, 0, -0.1, 0.66, 2.3, 0.1], block: 1, dynamic: true },
  shutters:       { name: 'Shutters', slot: ['fit', 0, 1.9, 0], grab: [0, 1.8, 0], sockets: [S('sh', 0, 0, 0, [0, 1], { bi: true })], box: [-0.7, 1.25, -0.3, 0.7, 2.4, 0.3], dynamic: true },
  pillar:         { name: 'Pillar', slot: ['vert', 0, H2, 0], grab: [0, 0, 0], ground: [-1.5, 0.35], sockets: [S('pb', 0, 0, 0), S('pt', 0, STOREY, 0)], box: [-0.3, 0, -0.3, 0.3, STOREY, 0.3], block: 0.1 },
  beam:           { name: 'Beam', slot: ['beam', 0, -0.15, 0], grab: [0, 0, 0], sockets: [S('be', 2, 0, 0, [1, 0]), S('be', -2, 0, 0, [-1, 0]), S('wt', 0, 0, 0, [0, 1], { bi: true })], box: [-2, -0.3, -0.15, 2, 0, 0.15] },
  stairs:         { name: 'Stairs', slot: ['vol', 0, 0.5, 0], grab: [0, 0, -2], ground: [-1.5, 0.35], sockets: [S('cb', 0, 0, 0), S('slo', 0, 0, -2, [0, -1]), S('shi', 0, STOREY, 2, [0, 1])], box: [-0.85, 0, -2, 0.85, STOREY, 2] },
  ramp:           { name: 'Ramp', slot: ['vol', 0, 0.5, 0], grab: [0, 0, -2], ground: [-1.5, 0.35], sockets: [S('cb', 0, 0, 0), S('rlo', 0, 0, -2, [0, -1]), S('rhi', 0, H2, 2, [0, 1])], box: [-1, 0, -2, 1, H2, 2] },
  roof_slope:     { name: 'Roof slope', slot: ['roof', 0, H2, 0], grab: [0, 0, -2], sockets: [S('re', 0, 0, -2, [0, -1]), S('rr', 0, STOREY, 2, [0, 1]), S('rs', 2, H2, 0, [1, 0], { a: [0, 1] }), S('rs', -2, H2, 0, [-1, 0], { a: [0, 1] })], box: [-2, 0, -2, 2, STOREY, 2], cover: true },
  roof_corner:    { name: 'Roof corner', slot: ['roof', 0, H2, 0], grab: [1, 0, -1], sockets: [S('re', 0, 0, -2, [0, -1]), S('re', 2, 0, 0, [1, 0]), S('rs', -2, H2, 0, [-1, 0], { a: [0, 1] }), S('rs', 0, H2, 2, [0, 1], { a: [-1, 0] })], box: [-2, 0, -2, 2, STOREY, 2], cover: true },
  roof_ridge:     { name: 'Roof ridge', slot: ['roof', 0, H2, 0], grab: [0, 0, -2], sockets: [S('re', 0, 0, -2, [0, -1]), S('re', 0, 0, 2, [0, 1]), S('pk', 2, 0.75, 0, [1, 0]), S('pk', -2, 0.75, 0, [-1, 0])], box: [-2, 0, -2, 2, H2, 2], cover: true },
  gable:          { name: 'Half gable', slot: ['gable', 0, 0.6, 0], grab: [0, 0, 0], sockets: [S('gb', 0, 0, 0, [0, 1], { bi: true })], box: [-2, 0, -0.5, 2, STOREY, 0.5], block: 1 },
  gable_peak:     { name: 'Gable end', slot: ['gable', 0, 0.6, 0], grab: [0, 0, 0], sockets: [S('gb', 0, 0, 0, [0, 1], { bi: true })], box: [-2, 0, -0.5, 2, H2, 0.5], block: 1 },
  fence:          { name: 'Fence', slot: ['edge', 0, 0.6, 0], grab: [0, 0, 0], ground: [-0.8, 0.35], follow: true, sockets: lineSockets(), box: [-2, 0, -0.3, 2, 1.1, 0.3], block: 0.2 },
  palisade:       { name: 'Palisade', slot: ['edge', 0, 0.6, 0], grab: [0, 0, 0], ground: [-0.8, 0.35], follow: true, sockets: lineSockets(), box: [-2, 0, -0.5, 2, 3.2, 0.5], block: 0.85 },
  gate:           { name: 'Gate', slot: ['edge', 0, 0.6, 0], grab: [0, 0, 0], ground: [-0.8, 0.35], follow: true, sockets: lineSockets(), box: [-2, 0, -0.3, 2, 2.2, 0.3], block: 0.6, dynamic: true },
};
export const PIECE_ORDER = Object.keys(PIECES);
// Roofs turn in 45 deg steps when placed free; snapped pieces turn in 90 deg steps.
export const isRoof = (type) => type === 'roof_slope' || type === 'roof_corner' || type === 'roof_ridge';

// Joins: [carrier socket, rester socket, rule, how support passes].
//   oppose: the normals face each other; align: the normals agree (either way
//   if one is "both ways"); free90/free45: any turn in those steps.
//   up: support passes from the first to the second (losing the rester's vert);
//   span: both ways (losing the rester's span); fit: from the first, no loss.
export const PAIRS = [
  ['fe', 'fe', 'oppose', 'span'],
  ['fe', 'wb', 'align', 'up'],
  ['wt', 'wb', 'align', 'up'],
  ['wt', 'fe', 'align', 'up'],
  ['wt', 're', 'align', 'up'],
  ['wt', 'gb', 'align', 'up'],
  ['fe', 'lb', 'align', 'up'],
  ['ws', 'ws', 'free90', 'span'],
  ['fv', 'pb', 'free90', 'up'],
  ['pt', 'pb', 'free90', 'up'],
  ['pt', 'fv', 'free90', 'up'],
  ['pt', 'be', 'free90', 'up'],
  ['fc', 'cb', 'free90', 'up'],
  ['fe', 'shi', 'oppose', 'up'],
  ['fe', 'slo', 'oppose', 'up'],
  ['fe', 'rhi', 'oppose', 'up'],
  ['fe', 'rlo', 'oppose', 'up'],
  ['rhi', 'rlo', 'oppose', 'span'],
  ['rs', 'rs', 'oppose', 'span'],
  ['rr', 'rr', 'oppose', 'span'],
  ['pk', 'pk', 'oppose', 'span'],
  ['ls', 'ls', 'free45', 'span'],
  ['do', 'dd', 'align', 'fit'],
  ['wo', 'sh', 'align', 'fit'],
];
// pairsFor[socketType] = [{ other, rule, flow: 'carry' | 'rest' | 'span' | 'fitCarry' | 'fitRest' }]
const pairsFor = {};
for (const [a, b, rule, how] of PAIRS) {
  (pairsFor[a] = pairsFor[a] || []).push({ other: b, rule, flow: how === 'span' ? 'span' : how === 'fit' ? 'fitCarry' : 'carry' });
  if (a !== b) (pairsFor[b] = pairsFor[b] || []).push({ other: a, rule, flow: how === 'span' ? 'span' : how === 'fit' ? 'fitRest' : 'rest' });
}
export const pairsOf = (t) => pairsFor[t] || [];

// The pre-modular pieces (worldobjects.js) that the new ones can snap onto: they use
// the same 4 m / 3 m module. They always count as fully supported (old saves never fall).
export const LEGACY = {
  stone_foundation: 'foundation', timber_wall: 'wall', stone_wall: 'wall', window_wall: 'window',
  doorway_wall: 'wall', stone_pillar: 'pillar',
};
// shelter boxes for old pieces that have no sockets. The old roof is left out on
// purpose: under it the old rule (any roof = full shelter) stays as it was.
export const LEGACY_SHELTER = {};

// prefab id of a piece in a tier, and back
export const prefabId = (type, tier) => `mod_${type}_${tier}`;
export function parsePrefab(id) {
  if (typeof id !== 'string' || !id.startsWith('mod_')) return null;
  const k = id.lastIndexOf('_');
  const type = id.slice(4, k), tier = id.slice(k + 1);
  return PIECES[type] && TIER[tier] ? { type, tier } : null;
}
// What a placed prefab is in the modular rules: { type, tier, legacy } or null.
export function specOfPrefab(id) {
  const m = parsePrefab(id);
  if (m) return { ...m, legacy: false };
  if (LEGACY[id]) return { type: LEGACY[id], tier: 'stone', legacy: true };
  return null;
}

// ---------------------------------------------------------------- frames (same maths as worldobjects.js tangentFrame)
// { r, u, f }: right, up, forward (+Z) unit vectors of a piece at p turned by yaw.
export function tangentFrame(p, yaw, out = { r: [0, 0, 0], u: [0, 0, 0], f: [0, 0, 0] }) {
  const l = Math.hypot(p.x, p.y, p.z) || 1;
  const ux = p.x / l, uy = p.y / l, uz = p.z / l;
  let nx = -ux * uy, ny = 1 - uy * uy, nz = -uz * uy;
  if (nx * nx + ny * ny + nz * nz < 1e-8) { nx = 1 - ux * ux; ny = -uy * ux; nz = -uz * ux; }
  let nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
  // E = N x U
  let ex = ny * uz - nz * uy, ey = nz * ux - nx * uz, ez = nx * uy - ny * ux;
  nl = Math.hypot(ex, ey, ez); ex /= nl; ey /= nl; ez /= nl;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  let rx = ex * c - nx * s, ry = ey * c - ny * s, rz = ez * c - nz * s;
  nl = Math.hypot(rx, ry, rz); rx /= nl; ry /= nl; rz /= nl;
  // Z = R x U
  const fx = ry * uz - rz * uy, fy = rz * ux - rx * uz, fz = rx * uy - ry * ux;
  out.r[0] = rx; out.r[1] = ry; out.r[2] = rz;
  out.u[0] = ux; out.u[1] = uy; out.u[2] = uz;
  out.f[0] = fx; out.f[1] = fy; out.f[2] = fz;
  return out;
}
// A frame from an instance's Vector3s (worldobjects.js keeps right/up/fwd on each).
export const frameOf = (it) => (it.frame ? it.frame : {
  r: [it.right.x, it.right.y, it.right.z], u: [it.up.x, it.up.y, it.up.z], f: [it.fwd.x, it.fwd.y, it.fwd.z],
});
export function toWorld(pos, F, lx, ly, lz, out = [0, 0, 0]) {
  out[0] = pos.x + F.r[0] * lx + F.u[0] * ly + F.f[0] * lz;
  out[1] = pos.y + F.r[1] * lx + F.u[1] * ly + F.f[1] * lz;
  out[2] = pos.z + F.r[2] * lx + F.u[2] * ly + F.f[2] * lz;
  return out;
}
export function toLocal(pos, F, wx, wy, wz, out = [0, 0, 0]) {
  const dx = wx - pos.x, dy = wy - pos.y, dz = wz - pos.z;
  out[0] = dx * F.r[0] + dy * F.r[1] + dz * F.r[2];
  out[1] = dx * F.u[0] + dy * F.u[1] + dz * F.u[2];
  out[2] = dx * F.f[0] + dy * F.f[1] + dz * F.f[2];
  return out;
}
// a frame turned by d about its up (yaw + d), the same rule tangentFrame follows
export function turnFrame(F, d) {
  const c = Math.cos(d), s = Math.sin(d);
  return {
    r: [F.r[0] * c + F.f[0] * s, F.r[1] * c + F.f[1] * s, F.r[2] * c + F.f[2] * s],
    u: [F.u[0], F.u[1], F.u[2]],
    f: [F.f[0] * c - F.r[0] * s, F.f[1] * c - F.r[1] * s, F.f[2] * c - F.r[2] * s],
  };
}
const wrapPi = (a) => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; };

// World sockets of a placed piece: [{ t, x, y, z, nx, ny, nz (or null), bi, ax.. (or null) }]
export function worldSockets(type, pos, F) {
  const P = PIECES[type];
  if (!P) return [];
  const out = [];
  const w = [0, 0, 0];
  for (const s of P.sockets) {
    toWorld(pos, F, s.p[0], s.p[1], s.p[2], w);
    const o = { t: s.t, x: w[0], y: w[1], z: w[2], n: null, bi: s.bi, a: null };
    if (s.n) o.n = [F.r[0] * s.n[0] + F.f[0] * s.n[1], F.r[1] * s.n[0] + F.f[1] * s.n[1], F.r[2] * s.n[0] + F.f[2] * s.n[1]];
    if (s.a) o.a = [F.r[0] * s.a[0] + F.f[0] * s.a[1], F.r[1] * s.a[0] + F.f[1] * s.a[1], F.r[2] * s.a[0] + F.f[2] * s.a[1]];
    out.push(o);
  }
  return out;
}
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// Do two world sockets join (types compatible, in the same place, facing right)? Returns the pair entry or null.
export function joins(sa, sb, tol = LINK_TOL) {
  const dx = sa.x - sb.x, dy = sa.y - sb.y, dz = sa.z - sb.z;
  if (dx * dx + dy * dy + dz * dz > tol * tol) return null;
  for (const pr of pairsOf(sa.t)) {
    if (pr.other !== sb.t) continue;
    if (pr.rule === 'oppose' && sa.n && sb.n && dot3(sa.n, sb.n) > -0.9) continue;
    if (pr.rule === 'align' && sa.n && sb.n) { const d = dot3(sa.n, sb.n); if ((sa.bi || sb.bi) ? Math.abs(d) < 0.9 : d < 0.9) continue; }
    if (sa.a && sb.a && dot3(sa.a, sb.a) < 0.9) continue;
    return pr;
  }
  return null;
}

// ---------------------------------------------------------------- the placed set: links and support
// items: [{ id, prefab, pos {x,y,z}, frame {r,u,f} or right/up/fwd Vector3s, yaw }]
// grounded(id) -> bool: does this ground-capable piece stand on the ground (default true)
const CELL = 1.0;
const key3 = (x, y, z) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`;
const SLOT_Q = 0.35;
const slotKey = (cls, x, y, z) => `${cls}:${Math.round(x / SLOT_Q)},${Math.round(y / SLOT_Q)},${Math.round(z / SLOT_Q)}`;

export class ModGraph {
  constructor() { this.nodes = new Map(); this.hash = new Map(); this.slots = new Map(); this.version = 0; }
  // Rebuild from the placed items. Returns this.
  rebuild(items, grounded = () => true) {
    this.nodes.clear(); this.hash.clear(); this.slots.clear();
    for (const it of items) {
      const spec = specOfPrefab(it.prefab);
      if (!spec) continue;
      const F = frameOf(it);
      const P = PIECES[spec.type];
      const node = {
        id: it.id, prefab: it.prefab, type: spec.type, tier: spec.tier, legacy: spec.legacy,
        pos: { x: it.pos.x, y: it.pos.y, z: it.pos.z }, F, yaw: it.yaw || 0,
        sockets: worldSockets(spec.type, it.pos, F), links: [], s: 0,
        ground: !!P.ground && grounded(it.id) !== false,
      };
      this.nodes.set(it.id, node);
      for (const s of node.sockets) {
        s.node = node;
        const k = key3(s.x, s.y, s.z);
        let b = this.hash.get(k); if (!b) this.hash.set(k, b = []); b.push(s);
      }
      if (!spec.legacy) {
        const w = toWorld(it.pos, F, P.slot[1], P.slot[2], P.slot[3]);
        this.slots.set(slotKey(P.slot[0], w[0], w[1], w[2]), node);
      }
    }
    // links: socket pairs that join
    for (const node of this.nodes.values()) {
      for (const sa of node.sockets) {
        this._near(sa.x, sa.y, sa.z, (sb) => {
          if (sb.node === node) return;
          const pr = joins(sa, sb);
          if (pr) node.links.push({ other: sb.node, flow: pr.flow });
        });
      }
    }
    this.solve();
    this.version++;
    return this;
  }
  _near(x, y, z, fn) {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const b = this.hash.get(`${cx + i},${cy + j},${cz + k}`);
      if (b) for (let n = 0; n < b.length; n++) fn(b[n]);
    }
  }
  // Support values: best-first from the grounded and old pieces (a max-heap on s).
  solve(skip = null) {
    const heap = [];
    const push = (n, s) => { heap.push([s, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] >= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] > heap[m][0]) m = l; if (r < heap.length && heap[r][0] > heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    for (const n of this.nodes.values()) {
      n.s = 0; n.done = false;
      if (n === skip || (skip && skip.has && skip.has(n.id))) { n.done = true; continue; }
      if (n.legacy || n.ground) { n.s = 1; push(n, 1); }
    }
    while (heap.length) {
      const [s, n] = pop();
      if (n.done || s < n.s) continue;
      n.done = true;
      for (const L of n.links) {
        const o = L.other;
        if (o.done) continue;
        const v = transfer(s, L.flow, o.tier);
        if (v > o.s) { o.s = v; push(o, v); }
      }
    }
    return this;
  }
  // Which pieces would lose all support if `ids` were taken away (old and grounded pieces never do).
  wouldFall(ids) {
    const skip = new Set(ids);
    this.solve(skip);
    const out = [];
    for (const n of this.nodes.values()) if (!skip.has(n.id) && !n.legacy && !n.ground && !(n.s > 1e-9)) out.push(n.id);
    this.solve();
    return out;
  }
  // The piece occupying a slot: { node } or null.
  occupant(type, pos, F) {
    const P = PIECES[type];
    const w = toWorld(pos, F, P.slot[1], P.slot[2], P.slot[3]);
    const cls = P.slot[0];
    const hit = this.slots.get(slotKey(cls, w[0], w[1], w[2]));
    if (hit) return hit;
    // near a rounding boundary: look at the neighbours
    for (const n of this.nodes.values()) {
      if (n.legacy || PIECES[n.type].slot[0] !== cls) continue;
      const q = PIECES[n.type].slot;
      const v = toWorld(n.pos, n.F, q[1], q[2], q[3]);
      if ((v[0] - w[0]) ** 2 + (v[1] - w[1]) ** 2 + (v[2] - w[2]) ** 2 < 0.3 * 0.3) return n;
    }
    return null;
  }
  // Support a new piece would have here: { s, links: [{ other, flow }] }. groundOk: does it stand on the ground.
  supportOf(type, tier, pos, F, groundOk = false) {
    const socks = worldSockets(type, pos, F);
    const links = [];
    let best = groundOk ? 1 : 0;
    for (const sa of socks) {
      this._near(sa.x, sa.y, sa.z, (sb) => {
        const pr = joins(sa, sb);
        if (!pr) return;
        links.push({ other: sb.node, flow: pr.flow });
        // the new piece receives: it rests on a carrier, spans from a neighbour, or fits in an opening
        const inFlow = pr.flow === 'rest' ? 'carry' : pr.flow === 'fitRest' ? 'fitCarry' : pr.flow === 'span' ? 'span' : null;
        if (inFlow) best = Math.max(best, transfer(sb.node.s, inFlow, tier));
      });
    }
    return { s: best, links };
  }
}
// support passed along one join to a piece of tier `tier`
export function transfer(s, flow, tier) {
  const T = TIER[tier] || TIER.timber;
  if (flow === 'carry') return s - T.vert;
  if (flow === 'span') return s - T.span;
  if (flow === 'fitCarry') return s;
  return -1;   // a carrier does not take support from what rests on it
}

// ---------------------------------------------------------------- snapping
// Find where piece `type` (tier) snaps near the aim. items: placed instances (with
// pos, yaw, prefab and a frame); graph: a ModGraph of them (for occupancy).
// userYaw: the yaw the player asks for. Returns null (nothing to snap to) or
// { pos {x,y,z}, yaw, F, target (node id), occupied (node or null) }.
// o.eye: the player's eye; a floor or roof laid on a wall top (which faces both ways)
// goes to the side the player stands on unless the asked yaw clearly says otherwise.
export function findSnap(type, tier, aim, userYaw, graph, o = {}) {
  const P = PIECES[type];
  if (!P || !graph) return null;
  const reach = o.reach || SNAP_REACH;
  const cands = [];
  const myS = P.sockets;
  const wa = [0, 0, 0], loc = [0, 0, 0];
  for (const node of graph.nodes.values()) {
    const dx = node.pos.x - aim.x, dy = node.pos.y - aim.y, dz = node.pos.z - aim.z;
    if (dx * dx + dy * dy + dz * dz > 14 * 14) continue;
    const Q = PIECES[node.type];
    // the aim in the target's frame, and the asked yaw relative to it
    toLocal(node.pos, node.F, aim.x, aim.y, aim.z, loc);
    const eyeL = o.eye ? toLocal(node.pos, node.F, o.eye.x, o.eye.y, o.eye.z) : null;
    const dUser = wrapPi(userYaw - node.yaw);
    for (const ts of Q.sockets) {
      const tl = ts.p;
      if ((tl[0] - loc[0]) ** 2 + (tl[1] - loc[1]) ** 2 + (tl[2] - loc[2]) ** 2 > (reach + 4.5) ** 2) continue;
      for (const pr of pairsOf(ts.t)) {
        for (const cs of myS) {
          if (cs.t !== pr.other) continue;
          for (const d of yawOptions(pr.rule, ts, cs, dUser)) {
            // the new piece's socket lands on the target's: its origin in the target's frame
            const [cx, cz] = rot2(cs.p[0], cs.p[2], d);
            const ox = tl[0] - cx, oy = tl[1] - cs.p[1], oz = tl[2] - cz;
            const [gx, gz] = rot2(P.grab[0], P.grab[2], d);
            const dist = Math.hypot(ox + gx - loc[0], oy + P.grab[1] - loc[1], oz + gz - loc[2]);
            if (dist > reach) continue;
            let pen = Math.abs(wrapPi(d - dUser)) / (Math.PI / 2) * 0.6;
            if (eyeL && pr.rule === 'align' && (ts.bi || cs.bi) && ts.n) {
              // which side of the socket's plane the piece's middle and the eye are on
              const [sx, sz] = rot2(P.slot[1], P.slot[3], d);
              const side = (ox + sx - tl[0]) * ts.n[0] + (oz + sz - tl[2]) * ts.n[1];
              const eyeSide = (eyeL[0] - tl[0]) * ts.n[0] + (eyeL[2] - tl[2]) * ts.n[1];
              if (Math.abs(side) > 0.5 && Math.abs(eyeSide) > 0.3 && side * eyeSide < 0) pen += 1.3;
            }
            cands.push({ score: dist + pen, node, ox, oy, oz, d });
          }
        }
      }
    }
  }
  if (!cands.length) return null;
  cands.sort((a, b) => a.score - b.score);
  // prefer a free slot; a slot holding the same piece in another tier is an upgrade
  let best = null;
  for (let i = 0; i < cands.length && i < 12; i++) {
    const c = cands[i];
    const F = turnFrame(c.node.F, c.d);
    toWorld(c.node.pos, c.node.F, c.ox, c.oy, c.oz, wa);
    const pos = { x: wa[0], y: wa[1], z: wa[2] };
    const occ = graph.occupant(type, pos, F);
    const pen = occ ? (occ.type === type && occ.tier !== tier ? 0.4 : 3) : 0;
    const r = { pos, yaw: wrapPi(c.node.yaw + c.d), F, target: c.node.id, occupied: occ || null, score: c.score + pen };
    if (!best || r.score < best.score) best = r;
    if (!occ) break;
  }
  return best;
}
// the turns (relative to the target piece) that make socket cs meet socket ts
function yawOptions(rule, ts, cs, dUser) {
  if (rule === 'free90' || rule === 'free45') {
    const step = rule === 'free45' ? Math.PI / 4 : Math.PI / 2;
    const k = Math.round(dUser / step);
    return [k * step, (k - 1) * step, (k + 1) * step, (k + 2) * step];
  }
  if (!ts.n || !cs.n) return [Math.round(dUser / (Math.PI / 2)) * (Math.PI / 2)];
  const at = Math.atan2(ts.n[1], ts.n[0]), ac = Math.atan2(cs.n[1], cs.n[0]);
  // rot2 turns +x toward +z by d, so a normal's angle grows by d
  const base = rule === 'oppose' ? at + Math.PI - ac : at - ac;
  const out = [wrapPi(base)];
  if (rule === 'align' && (ts.bi || cs.bi)) out.push(wrapPi(base + Math.PI));
  // a roof side's axis must match: drop turns that flip it
  if (ts.a && cs.a) return out.filter((d) => { const [x, z] = rot2(cs.a[0], cs.a[1], d); return x * ts.a[0] + z * ts.a[1] > 0.9; });
  return out;
}

// ---------------------------------------------------------------- checking a placement
// { ok, why, s, upgrade (node or null), ground } for a piece at pos/yaw.
// groundGap(lx, ly, lz) -> height (m) of that local point of the piece over the ground,
// or null when unknown. survival: support is required.
export function checkPlacement(type, tier, pos, yaw, graph, o = {}) {
  const P = PIECES[type];
  if (!P) return { ok: false, why: 'unknown piece', s: 0 };
  const F = o.F || tangentFrame(pos, yaw);
  const occ = graph.occupant(type, pos, F);
  if (occ) {
    if (occ.type === type && occ.tier !== tier && !occ.legacy) {
      if (TIER[tier].rank <= TIER[occ.tier].rank) return { ok: false, why: `already ${TIER[occ.tier].short}`, s: occ.s, upgrade: null };
      return { ok: true, why: 'upgrade', s: occ.s, upgrade: occ };
    }
    return { ok: false, why: 'taken', s: 0 };
  }
  let ground = false;
  if (P.ground && o.groundGap) {
    const g = o.groundGap(0, 0, 0);
    ground = g !== null && g >= P.ground[0] && g <= P.ground[1];
  }
  const sup = graph.supportOf(type, tier, pos, F, ground);
  const ok = !o.survival || sup.s > 1e-9;
  return { ok, why: ok ? (sup.s > 1e-9 ? '' : 'unsupported') : 'unsupported', s: Math.max(0, sup.s), upgrade: null, ground, links: sup.links.length };
}

// ---------------------------------------------------------------- shelter
// How sheltered a point is by modular rooms (and the old walls and roof): 0..1,
// and whether a roof or floor is overhead. eye: the player's eye (m from the
// moon's centre). Eight level rays at chest height look for walls within 16 m
// (each ray takes the strongest blocker it crosses); one ray up looks for cover
// within 20 m. Roof only: 0.5 (rain is kept off, bodymath treats shelter >= 0.5
// as dry; half the wind). Enclosed room: up to 1. Walls only: up to 0.35 (wind).
// pieces: [{ prefab, pos, frame | right/up/fwd }].
export function roomShelter(pieces, eye) {
  const l = Math.hypot(eye.x, eye.y, eye.z) || 1;
  const U = [eye.x / l, eye.y / l, eye.z / l];
  const o = { x: eye.x - U[0] * 0.5, y: eye.y - U[1] * 0.5, z: eye.z - U[2] * 0.5 };
  const F0 = tangentFrame(o, 0);
  let cover = false;
  const block = [0, 0, 0, 0, 0, 0, 0, 0];
  const lo = [0, 0, 0], ld = [0, 0, 0];
  for (const it of pieces) {
    const spec = specOfPrefab(it.prefab);
    const P = spec ? PIECES[spec.type] : LEGACY_SHELTER[it.prefab];
    if (!P || (!P.block && !P.cover)) continue;
    const F = frameOf(it);
    if ((it.pos.x - o.x) ** 2 + (it.pos.y - o.y) ** 2 + (it.pos.z - o.z) ** 2 > 24 * 24) continue;
    toLocal(it.pos, F, o.x, o.y, o.z, lo);
    const b = P.box;
    if (P.cover && !cover) {
      // straight up
      ld[0] = dot3(U, F.r); ld[1] = dot3(U, F.u); ld[2] = dot3(U, F.f);
      const t = slab(lo, ld, b);
      if (t >= 0 && t < 20) cover = true;
    }
    if (P.block) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const dx = F0.r[0] * c + F0.f[0] * s, dy = F0.r[1] * c + F0.f[1] * s, dz = F0.r[2] * c + F0.f[2] * s;
        ld[0] = dx * F.r[0] + dy * F.r[1] + dz * F.r[2];
        ld[1] = dx * F.u[0] + dy * F.u[1] + dz * F.u[2];
        ld[2] = dx * F.f[0] + dy * F.f[1] + dz * F.f[2];
        // walls are thin: test their true thickness (the box's z is a generous outline)
        const t = slab(lo, ld, b, P.block ? 0.35 : 0);
        if (t >= 0 && t < 16 && P.block > block[k]) block[k] = P.block;
      }
    }
  }
  let W = 0;
  for (let k = 0; k < 8; k++) W += block[k];
  W /= 8;
  const value = cover ? Math.min(1, 0.5 + 0.5 * W) : 0.35 * W;
  return { value, cover, walls: W };
}
// distance along a ray (origin lo, unit dir ld, local frame) to box b = [x0,y0,z0,x1,y1,z1]; -1 if missed.
// zHalf > 0: use a slab that thin in z instead of the box's own z extent (walls).
function slab(lo, ld, b, zHalf = 0) {
  let t0 = 0, t1 = Infinity;
  const lim = [[b[0], b[3]], [b[1], b[4]], zHalf > 0 ? [-zHalf, zHalf] : [b[2], b[5]]];
  for (let i = 0; i < 3; i++) {
    const [a, c] = lim[i];
    if (Math.abs(ld[i]) < 1e-9) { if (lo[i] < a || lo[i] > c) return -1; continue; }
    let ta = (a - lo[i]) / ld[i], tc = (c - lo[i]) / ld[i];
    if (ta > tc) { const x = ta; ta = tc; tc = x; }
    if (ta > t0) t0 = ta;
    if (tc < t1) t1 = tc;
    if (t0 > t1) return -1;
  }
  return t0;
}

// ---------------------------------------------------------------- upgrading: pay the difference
// pack: { items }, oldReceipt: what the piece paid ([{ id, kg, name, kind, mineral }]),
// newCost: kg by material. refund(pack, receipt, 1) and pay(pack, cost) are buildcost.js's.
// The old piece's materials come back in full, then the new cost is paid: what the
// tiers share is reused, so only the difference is taken. If the pack falls short,
// the refund is taken back again and nothing changes. Returns the new receipt or null.
export function upgradePay(pack, oldReceipt, newCost, fns) {
  const back = oldReceipt || [];
  fns.refund(pack, back, 1);
  const rc = fns.pay(pack, newCost);
  if (rc) return rc;
  // undo the refund exactly
  for (const r of back) {
    const it = pack.items[r.id];
    if (!it) continue;
    it.kg -= r.kg;
    if (it.kg <= 1e-6) delete pack.items[r.id];
  }
  return null;
}
// What an upgrade asks for beyond what the old piece gives back (kg by material, >0 only).
export function upgradeDelta(oldCost, newCost) {
  const out = {};
  for (const [m, kg] of Object.entries(newCost)) { const d = kg - (oldCost[m] || 0); if (d > 1e-6) out[m] = d; }
  return out;
}

// ---------------------------------------------------------------- the save sidecar
// Per planet: which ground-capable pieces do NOT stand on the ground (held up by a
// neighbour instead). Everything else is read as grounded, so an old or lost
// sidecar never brings a building down.
export const sidecarKey = (fp) => `planet-sim-modular-v${MOD_VERSION}-${fp}`;
export function encodeSidecar(hangingIds) {
  return JSON.stringify({ v: MOD_VERSION, hang: [...hangingIds].filter((x) => Number.isFinite(x)).sort((a, b) => a - b) });
}
export function decodeSidecar(text) {
  try {
    const o = JSON.parse(text);
    if (!o || o.v !== MOD_VERSION || !Array.isArray(o.hang)) return new Set();
    return new Set(o.hang.filter((x) => Number.isFinite(x)));
  } catch { return new Set(); }
}
