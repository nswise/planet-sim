// ATLAS (slice 3): the landmarks of the atlas in 3D. atlasmath.js lists them as
// data (kind 'landmark', sub = monolith | spire | ringfall_crater | giant_bones |
// drowned_ruin | petrified_forest | vent); atlas.js shows one when it stands
// within its line of sight over the curve of the moon (LANDMARK_H, viewKm) and
// takes it down again when you leave. Low-poly, flat-shaded, seeded per place,
// a few hundred triangles each, shared materials, no lights (emissive glints only).
//
// buildLandmark(sub, seed) -> { group, colliders, height }:
//   group: a THREE.Group in the landmark's local frame (+Y up, metres, its foot at
//   y = 0; parts reach a few metres below to sit in sloping ground);
//   colliders: worldobjects.js collider records in the same frame (atlas.js places
//   them through an invisible prefab while you are near, so you cannot walk through);
//   height: how tall it stands (matches atlasmath.js LANDMARK_H, what the
//   discovery uses).
//
// Sizes: Founder monolith 14 m and spire 60 m (taller than the Keystone's 52 m
// spire, dungeons.js); a ringfall crater's rim of shattered blocks on a 32 m ring
// round a 16 m star-iron shard (a small impact crater; Meteor Crater in Arizona is
// 1.2 km across, this is the fresh pit of one ring fragment); giant bones 30 m
// high at the ribs (a blue whale's skeleton is ~25 m long: these are far larger);
// drowned-ruin columns 3-10 m; petrified trunks 6-18 m (the logs of Arizona's
// Petrified Forest are up to ~1 m across and tens of metres long); a vent's cone
// 22 m with a steam plume to 120 m (fumarole plumes rise tens to hundreds of metres).

import * as THREE from 'three';
import { mulberry32 } from '../noise.js';
import { LANDMARK_H } from './atlasmath.js';

export const LANDMARK_HEIGHT = LANDMARK_H;   // one table: what you see is what the discovery counts

let MATS = null;
function mats() {
  if (MATS) return MATS;
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.9, metalness: o.metal ?? 0, flatShading: true, emissive: o.em ?? 0x000000, emissiveIntensity: o.ei ?? 1 });
  MATS = {
    obsidian: std(0x15161c, { rough: 0.45, metal: 0.2 }),
    rune: std(0x1d3a36, { em: 0x3fb8a0, ei: 0.55 }),
    tip: new THREE.MeshBasicMaterial({ color: 0x7ee8c8 }),
    rock: std(0x5d5a55),
    darkRock: std(0x3a3733),
    starIron: std(0x22262e, { rough: 0.35, metal: 0.85, em: 0x6f86b8, ei: 0.22 }),
    bone: std(0xcfc4a8, { rough: 0.8 }),
    paleStone: std(0x9c9886),
    moss: std(0x5d6b4c),
    petrified: std(0x857a6c, { rough: 0.95 }),
    petrifiedDark: std(0x6a5d52, { rough: 0.95 }),
    basalt: std(0x2a2624),
    glow: new THREE.MeshBasicMaterial({ color: 0xff7a2a }),
    steam: new THREE.MeshBasicMaterial({ color: 0xd8d6d0, transparent: true, opacity: 0.11, depthWrite: false, side: THREE.DoubleSide }),
  };
  return MATS;
}

const H = Math.PI / 2;
function mesh(geo, mat, x, y, z, o = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (o.rx) m.rotation.x = o.rx;
  if (o.ry) m.rotation.y = o.ry;
  if (o.rz) m.rotation.z = o.rz;
  if (o.s) m.scale.set(o.s[0], o.s[1], o.s[2]);
  m.castShadow = o.shadow !== false; m.receiveShadow = true;
  return m;
}

// ---------- the seven kinds ----------
function monolith(g, C, r, M) {
  const lean = (r() - 0.5) * 0.12;
  const slab = mesh(new THREE.CylinderGeometry(0.75, 1.15, 16, 4, 1), M.obsidian, 0, 6, 0, { ry: Math.PI / 4, rz: lean, s: [1.6, 1, 0.7] });
  g.add(slab);
  for (const y of [3.5, 7.2, 10.6]) g.add(mesh(new THREE.CylinderGeometry(0.98 - y * 0.02, 1.0 - y * 0.02, 0.28, 4, 1), M.rune, Math.sin(lean) * -(y - 6), y, 0, { ry: Math.PI / 4, rz: lean, s: [1.62, 1, 0.72], shadow: false }));
  for (let k = 0; k < 3; k++) { const a = r() * Math.PI * 2; g.add(mesh(new THREE.DodecahedronGeometry(1.1 + r() * 0.8, 0), M.rock, Math.cos(a) * 2.6, 0.2, Math.sin(a) * 2.6, { ry: r() * 3, s: [1, 0.6, 1.2] })); }
  C.push({ type: 'box', min: [-1.3, -2, -0.7], max: [1.3, 14, 0.7], walkable: false });
}
function spire(g, C, r, M) {
  const segs = [[4.2, 3.4, 18], [3.4, 2.5, 18], [2.5, 1.5, 15], [1.5, 0.6, 9], [0.6, 0.15, 4]];
  let y = -3;
  for (const [rb, rt, h] of segs) { g.add(mesh(new THREE.CylinderGeometry(rt, rb, h, 6), M.obsidian, 0, y + h / 2, 0, { ry: r() * 0.2 })); y += h; }
  for (const [yy, rr] of [[13, 3.62], [31, 2.72], [47, 1.7]]) g.add(mesh(new THREE.CylinderGeometry(rr, rr, 0.5, 6), M.rune, 0, yy, 0, { shadow: false }));
  g.add(mesh(new THREE.OctahedronGeometry(1.1, 0), M.tip, 0, 61.2, 0, { shadow: false }));
  for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2 + r(); g.add(mesh(new THREE.DodecahedronGeometry(1.4 + r(), 0), M.darkRock, Math.cos(a) * 6.5, 0.1, Math.sin(a) * 6.5, { ry: r() * 3, s: [1.2, 0.55, 1] })); }
  C.push({ type: 'cyl', pos: [0, -2, 0], r: 4.0, h: 62, walkable: false });
}
function ringfallCrater(g, C, r, M) {
  const n = 22, R0 = 32;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + (r() - 0.5) * 0.2, rr = R0 + (r() - 0.5) * 6, h = 3 + r() * 5, w = 2.5 + r() * 2.5;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    g.add(mesh(new THREE.DodecahedronGeometry(1, 0), k % 3 ? M.darkRock : M.rock, x, h * 0.35, z, { ry: r() * 3, rz: (r() - 0.5) * 0.5, s: [w, h, w * 0.8] }));
    if (k % 2 === 0) C.push({ type: 'cyl', pos: [x, -1, z], r: w * 0.75, h: h * 1.2, walkable: true });
  }
  // the scorched floor and the fragment of the ring, standing on end
  g.add(mesh(new THREE.CylinderGeometry(R0 - 4, R0 - 2, 0.6, 18), M.basalt, 0, -0.15, 0, { shadow: false }));
  g.add(mesh(new THREE.OctahedronGeometry(1, 0), M.starIron, 0, 7, 0, { ry: r() * 3, rz: 0.25 + r() * 0.2, s: [2.6, 9.5, 1.8] }));
  for (let k = 0; k < 4; k++) { const a = r() * Math.PI * 2; g.add(mesh(new THREE.OctahedronGeometry(1, 0), M.starIron, Math.cos(a) * 4, 1, Math.sin(a) * 4, { ry: r() * 3, rz: r(), s: [0.8, 1.8 + r() * 1.5, 0.7] })); }
  C.push({ type: 'cyl', pos: [0, -1, 0], r: 2.4, h: 17, walkable: false });
}
function giantBones(g, C, r, M) {
  const L = 52, curve = (r() - 0.5) * 0.3;
  // the spine along x, a little bent, half sunk
  for (let k = 0; k < 11; k++) {
    const x = -L / 2 + (k / 10) * L, z = Math.sin((k / 10) * Math.PI) * curve * 20;
    g.add(mesh(new THREE.BoxGeometry(3.2, 2.6, 3.0), M.bone, x, 0.4, z, { ry: r() * 0.3, rz: (r() - 0.5) * 0.2 }));
    if (k % 3 === 1) C.push({ type: 'box', min: [x - 1.6, -1, z - 1.5], max: [x + 1.6, 1.7, z + 1.5], walkable: true });
    // ribs: half rings arching up from both sides of the middle vertebrae
    if (k >= 2 && k <= 8) {
      const span = 14 * Math.sin(((k - 1) / 8) * Math.PI) + 4, rise = 24 * Math.sin(((k - 1) / 8) * Math.PI) + 6;   // the middle ribs arch to 30 m
      for (const side of [-1, 1]) {
        if (r() < 0.18) continue;   // broken off
        const rib = mesh(new THREE.TorusGeometry(1, 0.06, 4, 10, Math.PI * (0.5 + r() * 0.2)), M.bone, x, 0, z + side * 1.4, { ry: side > 0 ? -H : H, s: [span, rise, span] });
        rib.rotation.order = 'YXZ';
        g.add(rib);
      }
    }
  }
  // the skull at one end, the jaw beside it
  g.add(mesh(new THREE.DodecahedronGeometry(1, 0), M.bone, L / 2 + 6, 3.5, 0, { ry: r(), s: [7, 5.5, 6] }));
  g.add(mesh(new THREE.BoxGeometry(9, 1.4, 1.6), M.bone, L / 2 + 8, 0.3, 5.5, { ry: 0.5 + r() * 0.4 }));
  for (const s of [-1, 1]) g.add(mesh(new THREE.ConeGeometry(0.9, 6, 5), M.bone, L / 2 + 5, 8.5, s * 3, { rz: -0.6, rx: s * 0.4 }));
  C.push({ type: 'cyl', pos: [L / 2 + 6, -1, 0], r: 5.5, h: 9, walkable: true });
}
function drownedRuin(g, C, r, M) {
  const n = 5 + Math.floor(r() * 3);
  for (let k = 0; k < n; k++) {
    const x = (k % 3) * 6 - 6 + (r() - 0.5), z = Math.floor(k / 3) * 9 - 4 + (r() - 0.5), h = 3 + r() * 7;
    g.add(mesh(new THREE.CylinderGeometry(0.75, 0.85, h, 8), k % 2 ? M.paleStone : M.moss, x, h / 2 - 0.6, z, { rz: (r() - 0.5) * 0.12 }));
    g.add(mesh(new THREE.BoxGeometry(2.0, 0.5, 2.0), M.paleStone, x, h - 0.4, z, { ry: r(), shadow: false }));
    C.push({ type: 'cyl', pos: [x, -1, z], r: 0.85, h: h + 1, walkable: false });
  }
  g.add(mesh(new THREE.BoxGeometry(9, 1.2, 1.5), M.paleStone, 2, 0.5, 9, { ry: 0.3 + r() * 0.3, rz: 0.08 }));   // a fallen lintel
  g.add(mesh(new THREE.BoxGeometry(7, 3.5, 1.2), M.moss, -9, 1.2, 2, { ry: H + (r() - 0.5) * 0.3 }));        // a stub of wall
  C.push({ type: 'box', min: [-9.8, -1, -1.5], max: [-8.2, 3, 5.5], walkable: true });
}
function petrifiedForest(g, C, r, M) {
  const n = 12 + Math.floor(r() * 6);
  for (let k = 0; k < n; k++) {
    const a = r() * Math.PI * 2, d = 4 + r() * 26, x = Math.cos(a) * d, z = Math.sin(a) * d;
    const rad = 0.45 + r() * 0.75, mat = k % 3 ? M.petrified : M.petrifiedDark;
    if (r() < 0.35) {   // fallen, broken into lengths
      const len = 8 + r() * 12, yaw = r() * Math.PI;
      for (let s = 0; s < 3; s++) g.add(mesh(new THREE.CylinderGeometry(rad, rad * 1.05, len / 3 - 0.3, 7), mat, x + Math.cos(yaw) * (s - 1) * len / 3, rad * 0.8, z + Math.sin(yaw) * (s - 1) * len / 3, { rz: H, ry: yaw + (r() - 0.5) * 0.15 }));
      continue;
    }
    const h = 6 + r() * 12 * (k === 0 ? 1 : r() < 0.3 ? 1 : 0.6);
    g.add(mesh(new THREE.CylinderGeometry(rad * 0.75, rad * 1.15, h, 7), mat, x, h / 2 - 0.8, z, { rz: (r() - 0.5) * 0.18, rx: (r() - 0.5) * 0.18 }));
    if (r() < 0.5) g.add(mesh(new THREE.CylinderGeometry(rad * 0.3, rad * 0.5, h * 0.3, 5), mat, x, h * 0.75, z + rad, { rx: 0.7 }));   // a broken limb
    C.push({ type: 'cyl', pos: [x, -1, z], r: rad * 1.1, h: h + 1, walkable: false });
  }
  // the tallest one at the heart
  g.add(mesh(new THREE.CylinderGeometry(1.0, 1.5, 18.8, 7), M.petrifiedDark, 0, 8.6, 0));
  C.push({ type: 'cyl', pos: [0, -1, 0], r: 1.5, h: 19, walkable: false });
}
function vent(g, C, r, M) {
  const cone = mesh(new THREE.CylinderGeometry(6, 30, 26, 12, 2, true), M.basalt, 0, 9, 0);
  g.add(cone);
  g.add(mesh(new THREE.CylinderGeometry(5.6, 5.6, 0.4, 12), M.glow, 0, 21.6, 0, { shadow: false }));
  for (let k = 0; k < 7; k++) { const a = r() * Math.PI * 2, d = 26 + r() * 10; g.add(mesh(new THREE.DodecahedronGeometry(1.5 + r() * 2, 0), M.basalt, Math.cos(a) * d, 0.4, Math.sin(a) * d, { ry: r() * 3, s: [1, 0.6, 1.1] })); }
  // the plume: stacked faint cones, wider as they rise, drifting a little downwind
  const drift = r() * Math.PI * 2;
  let y = 22, rad = 4.5;
  for (let k = 0; k < 6; k++) {
    const h = 18, off = k * 1.8;
    g.add(mesh(new THREE.CylinderGeometry(rad * 1.3, rad, h, 9, 1, true), M.steam, Math.cos(drift) * off, y + h / 2, Math.sin(drift) * off, { shadow: false }));
    y += h - 1; rad *= 1.3;
  }
  C.push({ type: 'cyl', pos: [0, -1, 0], r: 16, h: 14, walkable: true });
  C.push({ type: 'cyl', pos: [0, 12, 0], r: 9, h: 10, walkable: true });
}

const KIND = { monolith, spire, ringfall_crater: ringfallCrater, giant_bones: giantBones, drowned_ruin: drownedRuin, petrified_forest: petrifiedForest, vent };

export function buildLandmark(sub, seed = 0) {
  const fn = KIND[sub] || monolith;
  const g = new THREE.Group();
  g.name = `landmark-${sub}`;
  const C = [];
  fn(g, C, mulberry32((seed >>> 0) || 1), mats());
  // steam must never hide the solid parts behind it: draw it last
  g.traverse((o) => { if (o.isMesh && o.material === mats().steam) o.renderOrder = 2; });
  return { group: g, colliders: C, height: LANDMARK_HEIGHT[sub] || 10 };
}
// the footprint radius (m) for the ground samples under it
export const LANDMARK_RADIUS = { monolith: 3, spire: 6, ringfall_crater: 34, giant_bones: 30, drowned_ruin: 11, petrified_forest: 28, vent: 30 };
// dispose the geometry of one landmark (materials are shared and kept)
export function disposeLandmark(group) {
  group.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
}
