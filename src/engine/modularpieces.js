// MODULAR BUILDING: how each snap-together piece looks, in each of the five
// tiers (modular.js TIERS), built from the World Builder's own materials
// (worldobjects.js getMats: plank, timber, plaster, stone, dark stone, slate,
// obsidian, iron, rune glow). worldobjects.js adds these to PREFABS as
// mod_<piece>_<tier>; tools/measure-prefabs.mjs measures every box, cylinder
// and solid prism here, so buildcost.js prices each piece from its real volume.
//
// Pieces are made of plain boxes, cylinders and closed prisms (each prism's
// geometry carries userData.solid, so the measurer takes its enclosed volume).
// Placed static pieces are drawn instanced by modularbuild.js (one draw call per
// piece kind and material, however many are placed): build(false) then returns
// only an invisible stand-in that the aim ray and the Cant's rays can still hit.
// Doors, shutters and gates have a hinged leaf (userData.isDoorPivot, opened with
// E by worldobjects.js) and are drawn as their own meshes.
//
// Figures: wattle-and-daub panels 100-150 mm; boarded timber walls: ~50 mm boards on a
// ~160 mm frame;
// ashlar walls 0.45-0.6 m; floor boards 25-50 mm on joists ~150 x 200 mm;
// slate roofs 25-50 kg/m2 (drawn as 18 cm slate-and-batten panels, buildcost.js
// counts a tenth of that as slate), timber shingle roofs ~15-25 kg/m2 (drawn
// as 4 cm boards), stone-slab roofs ~100 kg/m2 (4 cm of dark stone); palisade
// logs 25-30 cm across, 3-4 m tall, sunk ~0.6-1 m; post-and-rail fences ~1.1 m;
// strap hinges and iron bands ~6-7 mm thick.

import * as THREE from 'three';
import { mergeGeometries } from '../../vendor/addons/utils/BufferGeometryUtils.js';
import { TIERS, TIER, PIECES, PIECE_ORDER, BAY, STOREY, FH, prefabId } from './modular.js';

// Set true by modularbuild.js once its instanced drawer runs (else build(false) draws every box, as before).
export const MOD_RENDER = { instanced: false };

const HALF = BAY / 2;
const ROOF_PITCH = Math.atan2(STOREY, BAY);         // 36.87 deg
const RIDGE_PITCH = Math.atan2(STOREY / 2, HALF);   // the same pitch over half a bay
const ROOF_TH = { slate: 0.18, plank: 0.04, obsidian: 0.04 };

// ---------------------------------------------------------------- helpers
// a box by its extents
function box(g, mat, x0, y0, z0, x1, y1, z1) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  m.castShadow = true; m.receiveShadow = true;
  g.add(m);
  return m;
}
// a box of size w, h, d centred at x, y, z turned by Euler angles
function boxR(g, mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  m.castShadow = true; m.receiveShadow = true;
  g.add(m);
  return m;
}
// a box of cross-section w x h running from a to b (3D points)
const _Z = new THREE.Vector3(0, 0, 1);
function beamAB(g, mat, w, h, a, b) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const d = B.clone().sub(A), L = d.length();
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, L), mat);
  m.position.copy(A).add(B).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(_Z, d.normalize());
  m.castShadow = true; m.receiveShadow = true;
  g.add(m);
  return m;
}
function cyl(g, mat, rt, rb, h, segs, x, y, z) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segs), mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  g.add(m);
  return m;
}
// A closed prism: the convex polygon `verts` (3D points) swept by `off` (a 3D vector).
// Indexed, with normals and uvs like BoxGeometry, so it merges with boxes;
// userData.solid tells tools/measure-prefabs.mjs to take its enclosed volume.
export function prismGeometry(verts, off) {
  const n = verts.length;
  const P = verts.map((v) => new THREE.Vector3(...v));
  const O = new THREE.Vector3(...off);
  const Q = P.map((p) => p.clone().add(O));
  const ctr = new THREE.Vector3();
  for (const p of P) ctr.add(p);
  ctr.multiplyScalar(1 / n).addScaledVector(O, 0.5);
  const pos = [], nrm = [], uv = [], idx = [];
  const face = (pts) => {
    // outward winding: the face normal must point away from the centre
    const a = pts[0], nv = new THREE.Vector3().subVectors(pts[1], a).cross(new THREE.Vector3().subVectors(pts[2], a)).normalize();
    if (nv.dot(new THREE.Vector3().subVectors(a, ctr)) < 0) { pts = pts.slice().reverse(); nv.negate(); }
    const base = pos.length / 3;
    for (const p of pts) { pos.push(p.x, p.y, p.z); nrm.push(nv.x, nv.y, nv.z); uv.push((p.x + p.z) * 0.5, p.y * 0.5); }
    for (let i = 1; i < pts.length - 1; i++) idx.push(base, base + i, base + i + 1);
  };
  face(P); face(Q);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; face([P[i], P[j], Q[j], Q[i]]); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.userData.solid = true;
  return geo;
}
function prism(g, mat, verts, off) {
  const m = new THREE.Mesh(prismGeometry(verts, off), mat);
  m.castShadow = true; m.receiveShadow = true;
  g.add(m);
  return m;
}
// thin iron bands or rune strips on both faces of a wall-like piece (z = +-zf)
function bands(g, mat, x0, x1, ys, zf, h = 0.05) {
  for (const y of ys) for (const s of [-1, 1]) box(g, mat, x0, y - h / 2, s * zf - 0.003, x1, y + h / 2, s * zf + 0.004);
}

// ---------------------------------------------------------------- the pieces
// Each builder: (g, T, M) with T the tier (modular.js TIERS) and M the materials.
const L = (M, T, key) => M[T[key]] || M.timber;
const wood = (T) => T.style === 'wood';
// infill thickness of a framed wall: boards ~50 mm (two inches), wattle-and-daub ~140 mm
const fillT = (T) => (T.fill === 'plank' ? 0.05 : T.t * 0.7);

function foundation(g, T, M) {
  if (wood(T)) {
    for (const x of [-1.8, 1.8]) for (const z of [-1.8, 1.8]) box(g, L(M, T, 'pad'), x - 0.16, -1.2, z - 0.16, x + 0.16, 0.18, z + 0.16);
    box(g, M.timber, -2, 0.18, -2, 2, 0.425, -1.75); box(g, M.timber, -2, 0.18, 1.75, 2, 0.425, 2);
    box(g, M.timber, -2, 0.18, -1.75, -1.75, 0.425, 1.75); box(g, M.timber, 1.75, 0.18, -1.75, 2, 0.425, 1.75);
    for (const x of [-0.9, 0, 0.9]) box(g, M.timber, x - 0.075, 0.225, -1.75, x + 0.075, 0.425, 1.75);
    box(g, L(M, T, 'deck'), -2, 0.425, -2, 2, FH, 2);
    if (T.trim === 'iron') for (const s of [-1, 1]) { box(g, M.iron, -2, 0.27, s * 2 - 0.003, 2, 0.33, s * 2 + 0.004); box(g, M.iron, s * 2 - 0.003, 0.27, -2, s * 2 + 0.004, 0.33, 2); }
  } else {
    box(g, L(M, T, 'frame'), -2, -1.2, -2, 2, 0.3, -1.6); box(g, L(M, T, 'frame'), -2, -1.2, 1.6, 2, 0.3, 2);
    box(g, L(M, T, 'frame'), -2, -1.2, -1.6, -1.6, 0.3, 1.6); box(g, L(M, T, 'frame'), 1.6, -1.2, -1.6, 2, 0.3, 1.6);
    box(g, L(M, T, 'deck'), -2, 0.3, -2, 2, FH, 2);
    if (T.trim === 'runeGlow') for (const s of [-1, 1]) { box(g, M.runeGlow, -1.8, 0.4, s * 2 - 0.005, 1.8, 0.44, s * 2 + 0.005); box(g, M.runeGlow, s * 2 - 0.005, 0.4, -1.8, s * 2 + 0.005, 0.44, 1.8); }
  }
}
const TRI_A = BAY / (2 * Math.sqrt(3)), TRI_R = BAY / Math.sqrt(3);
const TRI_V = [[0, TRI_R], [-HALF, -TRI_A], [HALF, -TRI_A]];
function foundationTri(g, T, M) {
  const top = (y) => TRI_V.map(([x, z]) => [x, y, z]);
  const edges = [[TRI_V[1], TRI_V[2]], [TRI_V[2], TRI_V[0]], [TRI_V[0], TRI_V[1]]];
  const inward = (a, b, k) => { const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, l = Math.hypot(mx, mz); return [mx - (mx / l) * k, mz - (mz / l) * k]; };
  if (wood(T)) {
    for (const [x, z] of TRI_V) { const l = Math.hypot(x, z), k = (l - 0.45) / l; box(g, L(M, T, 'pad'), x * k - 0.16, -1.2, z * k - 0.16, x * k + 0.16, 0.18, z * k + 0.16); }
    for (const [a, b] of edges) { const [mx, mz] = inward(a, b, 0.13); boxR(g, M.timber, 3.6, 0.245, 0.25, mx, 0.3025, mz, 0, Math.atan2(-(b[1] - a[1]), b[0] - a[0]), 0); }
    prism(g, L(M, T, 'deck'), top(0.425), [0, FH - 0.425, 0]);
    if (T.trim === 'iron') for (const [a, b] of edges) { const [mx, mz] = inward(a, b, -0.006); boxR(g, M.iron, 3.6, 0.08, 0.012, mx, 0.3, mz, 0, Math.atan2(-(b[1] - a[1]), b[0] - a[0]), 0); }
  } else {
    for (const [a, b] of edges) { const [mx, mz] = inward(a, b, 0.2); boxR(g, L(M, T, 'frame'), 3.3, 1.5, 0.4, mx, -0.45, mz, 0, Math.atan2(-(b[1] - a[1]), b[0] - a[0]), 0); }
    prism(g, L(M, T, 'deck'), top(0.3), [0, FH - 0.3, 0]);
    if (T.trim === 'runeGlow') for (const [a, b] of edges) { const [mx, mz] = inward(a, b, -0.005); boxR(g, M.runeGlow, 3.2, 0.04, 0.01, mx, 0.42, mz, 0, Math.atan2(-(b[1] - a[1]), b[0] - a[0]), 0); }
  }
}
function floor(g, T, M) {
  if (wood(T)) {
    box(g, L(M, T, 'deck'), -2, -0.04, -2, 2, 0.02, 2);
    for (const x of [-1.33, 0, 1.33]) box(g, M.timber, x - 0.075, -0.24, -2, x + 0.075, -0.04, 2);
    if (T.trim === 'iron') for (const z of [-1, 1]) box(g, M.iron, -2, 0.02, z - 0.03, 2, 0.026, z + 0.03);
  } else {
    box(g, L(M, T, 'deck'), -2, -0.14, -2, 2, 0.02, 2);
    for (const x of [-1, 1]) box(g, L(M, T, 'frame'), x - 0.125, -0.24, -2, x + 0.125, -0.14, 2);
    if (T.trim === 'runeGlow') { box(g, M.runeGlow, -1.8, 0.02, -0.02, 1.8, 0.03, 0.02); box(g, M.runeGlow, -0.02, 0.02, -1.8, 0.02, 0.03, 1.8); }
  }
}
// a plain wall of height h
function wallPlain(g, T, M, h) {
  const t = T.t;
  if (wood(T)) {
    const posts = h > 2 ? [-1.9, 0, 1.9] : [-1.9, 1.9];
    for (const x of posts) box(g, M.timber, x - 0.1, 0, -t / 2, x + 0.1, h, t / 2);
    box(g, M.timber, -2, 0, -t / 2, 2, 0.2, t / 2);
    box(g, M.timber, -2, h - 0.2, -t / 2, 2, h, t / 2);
    const ft = fillT(T);
    if (posts.length === 3) { box(g, L(M, T, 'fill'), -1.8, 0.2, -ft / 2, -0.1, h - 0.2, ft / 2); box(g, L(M, T, 'fill'), 0.1, 0.2, -ft / 2, 1.8, h - 0.2, ft / 2); }
    else box(g, L(M, T, 'fill'), -1.8, 0.2, -ft / 2, 1.8, h - 0.2, ft / 2);
    if (T.id === 'timber' && h > 2) beamAB(g, M.timber, 0.12, ft + 0.02, [-1.7, 0.3, 0], [-0.25, h - 0.3, 0]);
    if (T.trim === 'iron') bands(g, M.iron, -2, 2, [h > 2 ? 1.5 : 0.75], t / 2);
  } else {
    box(g, L(M, T, 'frame'), -2, 0, -t / 2 - 0.03, 2, 0.3, t / 2 + 0.03);
    box(g, L(M, T, 'fill'), -2 - t / 2 + 0.002, 0.3, -t / 2, 2 + t / 2 - 0.002, h, t / 2);
    if (T.trim === 'runeGlow') bands(g, M.runeGlow, -1.7, 1.7, [h > 2 ? 2.2 : 1.1], t / 2, 0.04);
  }
}
// a wall with an opening x in [-0.65, 0.65], y in [y0, y1]
function wallOpening(g, T, M, y0, y1, glass) {
  const t = T.t, h = STOREY, ox = 0.65;
  if (wood(T)) {
    const ft = fillT(T);
    for (const x of [-1.9, 1.9]) box(g, M.timber, x - 0.1, 0, -t / 2, x + 0.1, h, t / 2);
    for (const x of [-0.75, 0.75]) box(g, M.timber, x - 0.1, y0 > 0 ? 0.2 : 0, -t / 2, x + 0.1, h - 0.2, t / 2);
    if (y0 > 0) box(g, M.timber, -2, 0, -t / 2, 2, 0.2, t / 2);
    else { box(g, M.timber, -2, 0, -t / 2, -0.85, 0.2, t / 2); box(g, M.timber, 0.85, 0, -t / 2, 2, 0.2, t / 2); }
    box(g, M.timber, -2, h - 0.2, -t / 2, 2, h, t / 2);
    box(g, M.timber, -0.85, y1, -t / 2, 0.85, y1 + 0.18, t / 2);                       // lintel
    if (y0 > 0) box(g, M.timber, -0.85, y0 - 0.14, -t / 2 - 0.03, 0.85, y0, t / 2 + 0.03); // sill
    box(g, L(M, T, 'fill'), -1.8, 0.2, -ft / 2, -0.85, h - 0.2, ft / 2);
    box(g, L(M, T, 'fill'), 0.85, 0.2, -ft / 2, 1.8, h - 0.2, ft / 2);
    if (y1 + 0.18 < h - 0.2) box(g, L(M, T, 'fill'), -ox, y1 + 0.18, -ft / 2, ox, h - 0.2, ft / 2);
    if (y0 > 0.34) box(g, L(M, T, 'fill'), -ox, 0.2, -ft / 2, ox, y0 - 0.14, ft / 2);
    if (T.trim === 'iron') { bands(g, M.iron, -2, -0.85, [1.5], t / 2); bands(g, M.iron, 0.85, 2, [1.5], t / 2); }
  } else {
    const fx = 2 + t / 2 - 0.002;
    box(g, L(M, T, 'frame'), -2, 0, -t / 2 - 0.03, y0 > 0 ? 2 : -ox, 0.3, t / 2 + 0.03);
    if (y0 <= 0) box(g, L(M, T, 'frame'), ox, 0, -t / 2 - 0.03, 2, 0.3, t / 2 + 0.03);
    box(g, L(M, T, 'fill'), -fx, 0.3, -t / 2, -ox, h, t / 2);
    box(g, L(M, T, 'fill'), ox, 0.3, -t / 2, fx, h, t / 2);
    box(g, L(M, T, 'frame'), -0.85, y1, -t / 2 - 0.02, 0.85, y1 + 0.3, t / 2 + 0.02);  // lintel
    if (y1 + 0.3 < h) box(g, L(M, T, 'fill'), -ox, y1 + 0.3, -t / 2, ox, h, t / 2);
    if (y0 > 0) {
      box(g, L(M, T, 'fill'), -ox, 0.3, -t / 2, ox, y0 - 0.12, t / 2);
      box(g, L(M, T, 'frame'), -0.8, y0 - 0.12, -t / 2 - 0.05, 0.8, y0, t / 2 + 0.05);  // sill stone
    }
    if (T.trim === 'runeGlow') bands(g, M.runeGlow, -0.8, 0.8, [y1 + 0.15], t / 2 + 0.02, 0.04);
  }
  if (glass) {
    box(g, M.windowGlass, -ox, y0, -0.02, ox, y1, 0.02);
    box(g, M.timber, -0.04, y0, -0.04, 0.04, y1, 0.04);
    box(g, M.timber, -ox, (y0 + y1) / 2 - 0.04, -0.04, ox, (y0 + y1) / 2 + 0.04, 0.04);
  }
}
function door(g, T, M) {
  const pivot = new THREE.Group();
  pivot.position.set(-0.62, 0, 0);
  pivot.userData.isDoorPivot = true;
  g.add(pivot);
  box(pivot, L(M, T, 'door'), 0, 0.02, -0.035, 1.24, 2.28, 0.035);
  if (T.trim === 'iron' || T.id === 'stone') for (const y of [0.45, 1.85]) box(pivot, M.iron, 0.02, y - 0.04, 0.035, 1.1, y + 0.04, 0.047);
  else if (T.trim === 'runeGlow') box(pivot, M.runeGlow, 0.6, 0.4, 0.035, 0.64, 2.0, 0.045);
  else box(pivot, M.timber, 0.05, 1.1, 0.035, 1.19, 1.25, 0.065);                     // ledge
  box(pivot, M.iron, 1.04, 1.02, 0.035, 1.12, 1.12, 0.09);                              // ring pull boss
}
function shutters(g, T, M) {
  for (const side of [-1, 1]) {
    const holder = new THREE.Group();
    if (side > 0) holder.scale.set(-1, 1, 1);   // the right leaf mirrors the left, so both swing outward
    g.add(holder);
    const pivot = new THREE.Group();
    pivot.position.set(-0.65, 0, 0.06);
    pivot.userData.isDoorPivot = true;
    holder.add(pivot);
    box(pivot, L(M, T, 'door'), 0, 1.22, -0.02, 0.64, 2.38, 0.02);
    box(pivot, T.trim === 'runeGlow' ? M.runeGlow : M.timber, 0.05, 1.75, 0.02, 0.59, 1.81, 0.035);
  }
}
function pillar(g, T, M) {
  if (wood(T)) {
    box(g, L(M, T, 'pad'), -0.25, 0, -0.25, 0.25, 0.2, 0.25);
    box(g, M.timber, -0.16, 0.2, -0.16, 0.16, STOREY, 0.16);
    if (T.trim === 'iron') for (const y of [0.6, 2.6]) for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) box(g, M.iron, a ? a * 0.166 - 0.006 : -0.17, y - 0.03, b ? b * 0.166 - 0.006 : -0.17, a ? a * 0.166 + 0.006 : 0.17, y + 0.03, b ? b * 0.166 + 0.006 : 0.17);
  } else {
    box(g, L(M, T, 'frame'), -0.35, 0, -0.35, 0.35, 0.28, 0.35);
    cyl(g, L(M, T, 'fill'), 0.25, 0.28, STOREY - 0.54, 8, 0, 0.28 + (STOREY - 0.54) / 2, 0);
    box(g, L(M, T, 'frame'), -0.37, STOREY - 0.26, -0.37, 0.37, STOREY, 0.37);
    if (T.trim === 'runeGlow') for (let k = 0; k < 4; k++) boxR(g, M.runeGlow, 0.18, 0.05, 0.012, Math.sin(k * Math.PI / 2) * 0.27, 1.6, Math.cos(k * Math.PI / 2) * 0.27, 0, k * Math.PI / 2, 0);
  }
}
function beam(g, T, M) {
  box(g, wood(T) ? M.timber : L(M, T, 'frame'), -2, -0.3, -0.125, 2, 0, 0.125);
  if (T.trim === 'iron') for (const x of [-1.2, 1.2]) for (const s of [-1, 1]) box(g, M.iron, x - 0.03, -0.3, s * 0.125 - 0.003, x + 0.03, 0, s * 0.125 + 0.004);
  if (T.trim === 'runeGlow') bands(g, M.runeGlow, -1.6, 1.6, [-0.15], 0.125, 0.03);
}
function stairs(g, T, M) {
  const n = 12, rise = STOREY / n, run = BAY / n;
  for (let i = 0; i < n; i++) {
    const z0 = -2 + i * run, y1 = (i + 1) * rise;
    if (wood(T)) box(g, L(M, T, 'deck'), -0.8, y1 - 0.05, z0, 0.8, y1, z0 + run + 0.03);
    else box(g, L(M, T, 'deck'), -0.8, y1 - rise, z0, 0.8, y1, z0 + run);
  }
  const st = wood(T) ? M.timber : L(M, T, 'frame');
  for (const x of [-0.84, 0.84]) beamAB(g, st, 0.08, 0.3, [x, -0.05, -2.05], [x, STOREY - 0.15, 2]);
  if (T.trim === 'iron') for (const x of [-0.886, 0.886]) beamAB(g, M.iron, 0.012, 0.05, [x, 0.1, -1.9], [x, STOREY - 0.2, 1.9]);
  if (T.trim === 'runeGlow') for (const x of [-0.886, 0.886]) beamAB(g, M.runeGlow, 0.01, 0.03, [x, 0.12, -1.8], [x, STOREY - 0.22, 1.8]);
}
function ramp(g, T, M) {
  const a = Math.atan2(STOREY / 2, BAY), len = Math.hypot(STOREY / 2, BAY), th = wood(T) ? 0.08 : 0.14;
  const ny = Math.cos(a), nz = -Math.sin(a);
  boxR(g, L(M, T, 'deck'), 2.0, th, len, 0, STOREY / 4 + ny * th / 2, nz * th / 2, -a, 0, 0);
  const st = wood(T) ? M.timber : L(M, T, 'frame');
  for (const x of [-0.85, 0.85]) beamAB(g, st, 0.15, 0.25, [x, -0.14, -1.95], [x, STOREY / 2 - 0.14, 2]);
  if (T.trim === 'iron') for (const z of [-1, 0, 1]) boxR(g, M.iron, 2.0, 0.012, 0.06, 0, STOREY / 4 + (z * 1.0) * Math.tan(a) + ny * th + 0.006, z * 1.0, -a, 0, 0);
  if (T.trim === 'runeGlow') boxR(g, M.runeGlow, 0.04, 0.01, len * 0.9, 0, STOREY / 4 + ny * th + 0.005, nz * th, -a, 0, 0);
}
// one roof plane: a panel from (z0, y0) up to (z1, y1) across x in [-2, 2], with
// rafters under it; `over` extends the low edge out as eaves
function roofPlane(g, T, M, z0, y0, z1, y1, over) {
  const look = T.roof, th = ROOF_TH[look] || 0.06;
  const dz = z1 - z0, dy = y1 - y0, len = Math.hypot(dz, dy), dirz = dz / len, diry = dy / len;
  // normal (upward, away from the room): perpendicular to the slope
  const nzv = -diry * Math.sign(dz), nyv = Math.abs(dirz);
  const cz = (z0 + z1) / 2 - dirz * over / 2, cy = (y0 + y1) / 2 - diry * over / 2;
  const ang = Math.atan2(dy, dz);
  boxR(g, M[look] || M.plank, BAY + 0.1, th, len + over, 0, cy + nyv * (th / 2 + 0.16), cz + nzv * (th / 2 + 0.16), -ang, 0, 0);
  for (const x of [-1.6, 0, 1.6]) boxR(g, M.timber, 0.1, 0.16, len + over, x, cy + nyv * 0.08, cz + nzv * 0.08, -ang, 0, 0);
}
function roofSlope(g, T, M) {
  roofPlane(g, T, M, -2, 0, 2, STOREY, 0.35);
  if (T.trim === 'runeGlow') box(g, M.runeGlow, -1.9, STOREY + 0.2, 1.95, 1.9, STOREY + 0.23, 1.98);
  if (T.trim === 'iron') box(g, M.iron, -2, STOREY + 0.18, 1.92, 2, STOREY + 0.2, 2);
}
function roofCorner(g, T, M) {
  const look = T.roof, th = ROOF_TH[look] || 0.06, lift = 0.16;
  const nA = [0, 0.8, -0.6], nB = [0.6, 0.8, 0];
  const up = (v, n, k) => [v[0] + n[0] * k, v[1] + n[1] * k, v[2] + n[2] * k];
  const A = [[-2, 0, -2], [2, 0, -2], [-2, STOREY, 2]].map((v) => up(v, nA, lift));
  const B = [[2, 0, -2], [2, 0, 2], [-2, STOREY, 2]].map((v) => up(v, nB, lift));
  prism(g, M[look] || M.plank, A, nA.map((x) => x * th));
  prism(g, M[look] || M.plank, B, nB.map((x) => x * th));
  beamAB(g, M.timber, 0.14, 0.2, [2, 0.06, -2], [-2, STOREY + 0.06, 2]);   // hip rafter
  for (const x of [-1.2, 0.4]) beamAB(g, M.timber, 0.1, 0.16, [x, 0.08, -2], [x, 0.08 + 0.75 * Math.min(4, 2 - x), -2 + Math.min(4, 2 - x)]);
  if (T.trim === 'runeGlow') beamAB(g, M.runeGlow, 0.03, 0.03, [1.9, 0.38, -1.9], [-1.9, STOREY + 0.3, 1.9]);
}
function roofRidge(g, T, M) {
  roofPlane(g, T, M, -2, 0, 0, STOREY / 2, 0.35);
  roofPlane(g, T, M, 2, 0, 0, STOREY / 2, 0.35);
  box(g, M.timber, -2, STOREY / 2 - 0.08, -0.08, 2, STOREY / 2 + 0.12, 0.08);   // ridge beam
  if (T.trim === 'runeGlow') box(g, M.runeGlow, -1.9, STOREY / 2 + 0.36, -0.015, 1.9, STOREY / 2 + 0.39, 0.015);
  if (T.trim === 'iron') box(g, M.iron, -2, STOREY / 2 + 0.33, -0.05, 2, STOREY / 2 + 0.35, 0.05);
}
function gable(g, T, M, peak) {
  const t = wood(T) ? fillT(T) : T.t;
  const verts = peak ? [[-2, 0, -t / 2], [2, 0, -t / 2], [0, STOREY / 2, -t / 2]] : [[-2, 0, -t / 2], [2, 0, -t / 2], [2, STOREY, -t / 2]];
  prism(g, wood(T) ? L(M, T, 'fill') : L(M, T, 'fill'), verts, [0, 0, t]);
  if (wood(T)) {
    box(g, M.timber, -2, 0, -T.t / 2, 2, 0.15, T.t / 2);
    if (peak) { beamAB(g, M.timber, 0.15, T.t, [-2, 0.08, 0], [0, STOREY / 2, 0]); beamAB(g, M.timber, 0.15, T.t, [2, 0.08, 0], [0, STOREY / 2, 0]); }
    else { box(g, M.timber, 1.85, 0, -T.t / 2, 2, STOREY, T.t / 2); beamAB(g, M.timber, 0.15, T.t, [-2, 0.08, 0], [1.92, STOREY, 0]); }
  }
  if (T.trim === 'runeGlow') bands(g, M.runeGlow, -1.0, peak ? 1.0 : 1.6, [0.5], t / 2, 0.04);
  if (T.trim === 'iron') bands(g, M.iron, -1.8, peak ? 1.8 : 1.9, [0.4], T.t / 2);
}
function fence(g, T, M) {
  if (wood(T)) {
    for (const x of [-1.9, 0, 1.9]) box(g, M.timber, x - 0.06, -0.5, -0.06, x + 0.06, 1.1, 0.06);
    if (T.id === 'wattle') box(g, M.timber, -1.84, 0.1, -0.025, 1.84, 1.0, 0.025);   // a woven hurdle
    else for (const y of [0.45, 0.95]) box(g, M.timber, -2, y - 0.05, 0.06, 2, y + 0.05, 0.12);
    if (T.trim === 'iron') for (const x of [-1.9, 0, 1.9]) box(g, M.iron, x - 0.065, 1.08, -0.065, x + 0.065, 1.1, 0.065);
  } else {
    box(g, L(M, T, 'fill'), -2, -0.3, -0.25, 2, 0.98, 0.25);
    box(g, L(M, T, 'frame'), -2, 0.98, -0.28, 2, 1.1, 0.28);
    if (T.trim === 'runeGlow') bands(g, M.runeGlow, -1.7, 1.7, [0.6], 0.25, 0.04);
  }
}
function palisade(g, T, M) {
  if (wood(T)) {
    for (let i = 0; i < 14; i++) {
      const x = -1.86 + i * (3.72 / 13);
      cyl(g, M.timber, 0.14, 0.14, 3.6, 7, x, 1.2, 0);
      cyl(g, M.timber, 0.0, 0.14, 0.35, 7, x, 3.175, 0);
    }
    box(g, M.timber, -2, 2.2, 0.14, 2, 2.36, 0.26);                               // the walk-rail binding the logs
    if (T.trim === 'iron') bands(g, M.iron, -2, 2, [0.8, 2.5], 0.143);
  } else {
    box(g, L(M, T, 'fill'), -2 - T.t / 2 + 0.002, -0.3, -T.t / 2, 2 + T.t / 2 - 0.002, 2.7, T.t / 2);
    for (const x of [-1.4, 0, 1.4]) box(g, L(M, T, 'fill'), x - 0.4, 2.7, -T.t / 2, x + 0.4, 3.3, T.t / 2);
    box(g, L(M, T, 'frame'), -2, 2.6, -T.t / 2 - 0.04, 2, 2.72, T.t / 2 + 0.04);
    if (T.trim === 'runeGlow') bands(g, M.runeGlow, -1.7, 1.7, [1.8], T.t / 2, 0.04);
  }
}
function gate(g, T, M) {
  if (wood(T)) for (const x of [-1.88, 1.88]) box(g, M.timber, x - 0.12, -0.6, -0.12, x + 0.12, 2.2, 0.12);
  else for (const x of [-1.85, 1.85]) box(g, L(M, T, 'fill'), x - 0.25, -0.3, -0.25, x + 0.25, 2.4, 0.25);
  const pivot = new THREE.Group();
  pivot.position.set(-1.74, 0, 0);
  pivot.userData.isDoorPivot = true;
  g.add(pivot);
  const lf = L(M, T, 'door');
  box(pivot, lf, 0.02, 0.15, -0.03, 3.46, 1.95, 0.03);
  for (const y of [0.35, 1.75]) box(pivot, M.timber, 0.02, y - 0.06, 0.03, 3.46, y + 0.06, 0.09);
  beamAB(pivot, M.timber, 0.1, 0.06, [0.15, 0.3, 0.06], [3.3, 1.8, 0.06]);
  if (T.trim === 'iron' || T.id === 'stone') for (const y of [0.35, 1.75]) box(pivot, M.iron, 0.02, y - 0.03, 0.09, 1.2, y + 0.03, 0.102);
  if (T.trim === 'runeGlow') box(pivot, M.runeGlow, 1.6, 0.4, 0.09, 1.64, 1.7, 0.1);
}

const BUILDERS = {
  foundation, foundation_tri: foundationTri, floor,
  wall: (g, T, M) => wallPlain(g, T, M, STOREY),
  half_wall: (g, T, M) => wallPlain(g, T, M, STOREY / 2),
  doorway: (g, T, M) => wallOpening(g, T, M, 0, 2.3, false),
  window: (g, T, M) => wallOpening(g, T, M, 1.2, 2.4, true),
  door, shutters, pillar, beam, stairs, ramp,
  roof_slope: roofSlope, roof_corner: roofCorner, roof_ridge: roofRidge,
  gable: (g, T, M) => gable(g, T, M, false), gable_peak: (g, T, M) => gable(g, T, M, true),
  fence, palisade, gate,
};

// ---------------------------------------------------------------- colliders (collision.js boxes and cylinders, local frame)
const B = (x0, y0, z0, x1, y1, z1, walkable = true, isDoor = false) => ({ type: 'box', min: [x0, y0, z0], max: [x1, y1, z1], walkable, isDoor });
export function collidersFor(type, tier) {
  const T = TIER[tier], t = T.t;
  switch (type) {
    case 'foundation': return [B(-2, -1.2, -2, 2, FH, 2)];
    case 'foundation_tri': {
      const out = [], z0 = -TRI_A, depth = (TRI_R + TRI_A) / 4;
      for (let i = 0; i < 4; i++) { const zc = z0 + (i + 0.5) * depth, hw = HALF * (TRI_R - zc) / (TRI_R + TRI_A); out.push(B(-hw, -1.2, z0 + i * depth, hw, FH, z0 + (i + 1) * depth)); }
      return out;
    }
    case 'floor': return [B(-2, -0.24, -2, 2, 0.02, 2)];
    case 'wall': return [B(-2, 0, -t / 2, 2, STOREY, t / 2)];
    case 'half_wall': return [B(-2, 0, -t / 2, 2, STOREY / 2, t / 2)];
    case 'window': return [B(-2, 0, -t / 2, 2, STOREY, t / 2)];
    case 'doorway': return [B(-2, 0, -t / 2, -0.65, STOREY, t / 2, false), B(0.65, 0, -t / 2, 2, STOREY, t / 2, false), B(-0.7, 2.3, -t / 2, 0.7, STOREY, t / 2)];
    case 'door': return [B(-0.64, 0, -0.07, 0.64, 2.28, 0.07, false, true)];
    case 'shutters': return [];
    case 'pillar': return wood(T) ? [B(-0.18, 0, -0.18, 0.18, STOREY, 0.18)] : [{ type: 'cyl', pos: [0, 0, 0], r: 0.32, h: STOREY, walkable: true }];
    case 'beam': return [B(-2, -0.3, -0.13, 2, 0, 0.13)];
    case 'stairs': { const out = []; for (let i = 0; i < 12; i++) out.push(B(-0.8, 0, -2 + i / 3, 0.8, (i + 1) * 0.25, -2 + (i + 1) / 3)); return out; }
    case 'ramp': { const out = []; for (let i = 0; i < 8; i++) out.push(B(-1, 0, -2 + i * 0.5, 1, (i + 1) * (STOREY / 2) / 8, -2 + (i + 1) * 0.5)); return out; }
    case 'roof_slope': { const out = []; for (let i = 0; i < 6; i++) { const y1 = (i + 1) * 0.5 + 0.2; out.push(B(-2, y1 - 0.5, -2 + i * (4 / 6), 2, y1, -2 + (i + 1) * (4 / 6))); } return out; }
    case 'roof_corner': {
      const out = [];
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const xc = -1.5 + i, zc = -1.5 + j, y1 = Math.min(0.75 * (zc + 2), 0.75 * (2 - xc)) + 0.2; out.push(B(xc - 0.5, y1 - 0.5, zc - 0.5, xc + 0.5, y1, zc + 0.5)); }
      return out;
    }
    case 'roof_ridge': { const out = []; for (let i = 0; i < 3; i++) { const y1 = (i + 1) * 0.5 + 0.2, d = 2 / 3; out.push(B(-2, y1 - 0.5, -2 + i * d, 2, y1, -2 + (i + 1) * d)); out.push(B(-2, y1 - 0.5, 2 - (i + 1) * d, 2, y1, 2 - i * d)); } return out; }
    case 'gable': { const out = []; for (let i = 0; i < 4; i++) out.push(B(-2 + i, 0, -t / 2, -1 + i, 0.75 * (i + 1), t / 2)); return out; }
    case 'gable_peak': { const out = []; for (let i = 0; i < 4; i++) { const xc = -1.5 + i; out.push(B(xc - 0.5, 0, -t / 2, xc + 0.5, 1.5 * (1 - Math.abs(xc) / 2), t / 2)); } return out; }
    case 'fence': return wood(T) ? [B(-2, 0, -0.08, 2, 1.1, 0.12, false)] : [B(-2, 0, -0.27, 2, 1.1, 0.27, false)];
    case 'palisade': return wood(T) ? [B(-2, 0, -0.15, 2, 3.3, 0.15, false)] : [B(-2, 0, -t / 2, 2, 3.3, t / 2, false)];
    case 'gate': return [B(-2, 0, -0.2, -1.74, 2.2, 0.2, false), B(1.74, 0, -0.2, 2, 2.2, 0.2, false), B(-1.72, 0, -0.08, 1.72, 1.95, 0.08, false, true)];
    default: return [];
  }
}

// ---------------------------------------------------------------- merged geometry (instancing, the aim stand-in, falling debris)
const MERGED = new Map();
let INVISIBLE = null;
// { geo (one geometry, a group per material), mats [material per group], center [x,y,z], size [x,y,z] }
export function mergedPiece(def) {
  let m = MERGED.get(def.id);
  if (m) return m;
  const g = def.buildFull();
  g.updateMatrixWorld(true);
  const byMat = new Map();
  g.traverse((o) => {
    if (!o.isMesh) return;
    let geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
    if (!geo.index) geo = geo.toNonIndexed();
    for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') geo.deleteAttribute(k);
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(geo);
  });
  const mats = [], parts = [];
  for (const [mat, list] of byMat) { mats.push(mat); parts.push(list.length === 1 ? list[0] : mergeGeometries(list, false)); }
  const geo = mergeGeometries(parts, true);
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  const bb = geo.boundingBox;
  m = { geo, mats, center: [(bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, (bb.min.z + bb.max.z) / 2], size: [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z] };
  MERGED.set(def.id, m);
  return m;
}
// The invisible stand-in a placed instanced piece keeps in the scene: rays hit it, nothing draws it.
function standIn(def) {
  if (!INVISIBLE) INVISIBLE = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  const g = new THREE.Group();
  const mesh = new THREE.Mesh(mergedPiece(def).geo, INVISIBLE);
  mesh.userData.modStandIn = true;
  g.add(mesh);
  return g;
}

// ---------------------------------------------------------------- the prefab entries
// deps: { getMats }. Returns { id: def } for every piece in every tier.
export function makeModularPrefabs(deps, shownTier = 'timber') {
  const out = {};
  for (const type of PIECE_ORDER) {
    const P = PIECES[type];
    for (const T of TIERS) {
      const id = prefabId(type, T.id);
      const def = {
        id, name: `${P.name} · ${T.short}`, category: T.id === shownTier ? 'Modular' : 'Modular-other',
        clearRadius: type.startsWith('foundation') ? 2.4 : 0,
        mod: { type, tier: T.id },
        colliders: collidersFor(type, T.id),
        snapPoints: [],
        buildFull: () => { const g = new THREE.Group(); BUILDERS[type](g, TIER[T.id], deps.getMats()); return g; },
      };
      def.build = (isGhost) => (isGhost || P.dynamic || !MOD_RENDER.instanced ? def.buildFull() : standIn(def));
      out[id] = def;
    }
  }
  return out;
}
