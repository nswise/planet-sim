// Modular World Assembly & Placement System for the full-size moon.
// Lets players and RPG designers assemble structures piece-by-piece (foundations,
// walls, walkable doorways, windows, roofs, stairs, pillars) OR drop complete
// composite prefabs (gothic cottages, ruined watchtowers, eldritch monolith rings,
// lanterns, wells, crates) anywhere on the 3,390 km sphere.
//
// Features:
// - Automatic alignment to local planet up (U) and floating-origin rendering
// - Socket-to-socket snapping (walls snap to foundations, roofs snap to walls)
// - Built-in solid & walkable hitboxes consumed directly by collision.js
// - Optional ground clearing (suppresses trees/rocks inside footprints) & terrain pad
// - Automatic IndexedDB persistence per planet seed + portable JSON export/import
// - Extensible prefab registry supporting external Blender / Poly Haven GLB models

import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/addons/loaders/GLTFLoader.js';
import { R } from './planet.js';
import { atmosphere } from './materials.js';
import basaltC from '../../assets/textures/rocks/basalt_c.jpg';
import basaltN from '../../assets/textures/rocks/basalt_n.jpg';
import medStoneC from '../../assets/textures/structures/medieval_stone_c.jpg';
import medStoneN from '../../assets/textures/structures/medieval_stone_n.jpg';
import timberC from '../../assets/textures/structures/dark_timber_c.jpg';
import timberN from '../../assets/textures/structures/dark_timber_n.jpg';
import slateC from '../../assets/textures/structures/slate_roof_c.jpg';
import slateN from '../../assets/textures/structures/slate_roof_n.jpg';
import plasterC from '../../assets/textures/structures/aged_plaster_c.jpg';
import plasterN from '../../assets/textures/structures/aged_plaster_n.jpg';
import { makeModularPrefabs } from './modularpieces.js'; // MODULAR BUILDING: snap-together pieces in five tiers (modular.js, MODULAR section of BUILDING.md)

const _Y = new THREE.Vector3(0, 1, 0);
const _N = new THREE.Vector3();
const _E = new THREE.Vector3();
const _U = new THREE.Vector3();
const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();

// Compute right-handed orthonormal local tangent frame at planet-centred position p,
// rotated by yaw (local +Y = local up U, local +X = right, local +Z = X x Y so det = +1).
export function tangentFrame(p, yaw, outU, outRight, outZ) {
  outU.copy(p).normalize();
  _N.set(0, 1, 0).addScaledVector(outU, -outU.y);
  if (_N.lengthSq() < 1e-8) _N.set(1, 0, 0).addScaledVector(outU, -outU.x);
  _N.normalize();
  _E.crossVectors(_N, outU).normalize(); // screen-right when facing N
  const c = Math.cos(yaw), s = Math.sin(yaw);
  outRight.copy(_E).multiplyScalar(c).addScaledVector(_N, -s).normalize();
  outZ.crossVectors(outRight, outU).normalize(); // right-handed +Z (points South at yaw=0)
  _m4.makeBasis(outRight, outU, outZ);
  return _q.setFromRotationMatrix(_m4).clone();
}

// ---------------------------------------------------------------- shared PBR materials
let MATS = null;
function loadTex(url, srgb, rep = 2) {
  const t = new THREE.TextureLoader().load(url);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep, rep);
  t.anisotropy = 4;
  return t;
}
function addStructureWeather(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWeather = { value: atmosphere.weather };
    sh.uniforms.uSWUp = { value: atmosphere.a };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSWNrm;')
      // MODULAR BUILDING: instanced pieces (modularbuild.js) turn their normals by the instance matrix too
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n#ifdef USE_INSTANCING\n  vSWNrm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);\n#else\n  vSWNrm = normalize(mat3(modelMatrix) * objectNormal);\n#endif');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uWeather;\nuniform vec4 uSWUp;\nvarying vec3 vSWNrm;')
      .replace('#include <map_fragment>', `#include <map_fragment>
  float swUpF = smoothstep(0.22, 0.72, dot(normalize(vSWNrm), normalize(uSWUp.xyz + vec3(0.0, 1e-5, 0.0))));
  float swSnow = clamp(uWeather.z * swUpF * 1.25, 0.0, 1.0);
  float swWet = clamp(uWeather.x * (1.0 - swSnow) * (0.35 + 0.65 * swUpF), 0.0, 1.0);
  diffuseColor.rgb *= mix(1.0, 0.58, swWet);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.89, 0.94), swSnow);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor, 0.22, swWet);
  roughnessFactor = mix(roughnessFactor, 0.88, swSnow);`);
  };
  mat.customProgramCacheKey = () => 'struct-weather-3';
  return mat;
}

function getMats() {
  if (MATS) return MATS;
  const msC = loadTex(medStoneC, true, 2), msN = loadTex(medStoneN, false, 2);
  const bC = loadTex(basaltC, true, 2), bN = loadTex(basaltN, false, 2);
  const wC = loadTex(timberC, true, 2), wN = loadTex(timberN, false, 2);
  const slC = loadTex(slateC, true, 3), slN = loadTex(slateN, false, 3);
  const plC = loadTex(plasterC, true, 2), plN = loadTex(plasterN, false, 2);
  MATS = {
    stone: addStructureWeather(new THREE.MeshStandardMaterial({ map: msC, normalMap: msN, color: 0xbcb8b0, roughness: 0.90, metalness: 0.04 })),
    darkStone: addStructureWeather(new THREE.MeshStandardMaterial({ map: msC, normalMap: msN, color: 0x74767c, roughness: 0.88, metalness: 0.08 })),
    obsidian: addStructureWeather(new THREE.MeshStandardMaterial({ map: bC, normalMap: bN, color: 0x252830, roughness: 0.42, metalness: 0.22 })),
    runeGlow: new THREE.MeshStandardMaterial({ color: 0x62d6b4, emissive: 0x2ea888, emissiveIntensity: 1.6, roughness: 0.3 }),
    timber: addStructureWeather(new THREE.MeshStandardMaterial({ map: wC, normalMap: wN, color: 0x9b8268, roughness: 0.86, metalness: 0.02 })),
    plank: addStructureWeather(new THREE.MeshStandardMaterial({ map: wC, normalMap: wN, color: 0xbfa07e, roughness: 0.82, metalness: 0.02 })),
    plaster: addStructureWeather(new THREE.MeshStandardMaterial({ map: plC, normalMap: plN, color: 0xd6cab8, roughness: 0.92, metalness: 0.0 })),
    slate: addStructureWeather(new THREE.MeshStandardMaterial({ map: slC, normalMap: slN, color: 0x8d95a0, roughness: 0.76, metalness: 0.06 })),
    iron: new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.52, metalness: 0.78 }),
    lanternGlass: new THREE.MeshStandardMaterial({ color: 0xffd28a, emissive: 0xff9b36, emissiveIntensity: 2.2, roughness: 0.25 }),
    windowGlass: new THREE.MeshStandardMaterial({ color: 0xffe0a0, emissive: 0xd98a2b, emissiveIntensity: 0.85, roughness: 0.2, metalness: 0.15 }),
    ghostOk: new THREE.MeshBasicMaterial({ color: 0x6ee7b7, transparent: true, opacity: 0.42, depthWrite: false }),
    ghostSnap: new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.52, depthWrite: false }),
  };
  return MATS;
}

// Helper to add a positioned shadow-casting box mesh to a Three.js Group
function addBox(g, mat, w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  g.add(m);
  return m;
}
function addCyl(g, mat, rt, rb, h, segs, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segs), mat);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  g.add(m);
  return m;
}

// ---------------------------------------------------------------- modular piece builders
function buildStoneFoundation() {
  const g = new THREE.Group(), M = getMats();
  addBox(g, M.stone, 4.0, 0.5, 4.0, 0, 0.25, 0);
  // Subtle stone skirt extending 1.2 m down so foundations never float on sloped hillsides!
  addBox(g, M.darkStone, 4.08, 1.4, 4.08, 0, -0.68, 0);
  addBox(g, M.darkStone, 4.14, 0.12, 4.14, 0, 0.48, 0);
  return g;
}

function buildStoneStairs() {
  const g = new THREE.Group(), M = getMats();
  // Cascading lower steps bury invisibly on flat ground and stay climbable even on steep 25% hills!
  addBox(g, M.darkStone, 2.26, 0.5, 2.55, 0, -0.82, -0.55);
  addBox(g, M.darkStone, 2.24, 0.45, 2.15, 0, -0.42, -0.35);
  addBox(g, M.stone, 2.2, 0.22, 1.75, 0, -0.09, -0.18);
  addBox(g, M.stone, 2.2, 0.18, 1.35, 0, 0.09, 0);
  addBox(g, M.stone, 2.2, 0.18, 0.90, 0, 0.27, 0.225);
  addBox(g, M.stone, 2.2, 0.16, 0.45, 0, 0.44, 0.45);
  return g;
}

function buildTimberWall() {
  const g = new THREE.Group(), M = getMats();
  // Stone plinth base + limewash plaster + heavy dark medieval timber framing
  addBox(g, M.stone, 4.0, 0.72, 0.34, 0, 0.36, 0);
  addBox(g, M.plaster, 3.92, 2.22, 0.26, 0, 1.83, 0);
  // Posts & beams
  for (const x of [-1.88, -0.64, 0.64, 1.88]) addBox(g, M.timber, 0.2, 2.32, 0.34, x, 1.86, 0);
  addBox(g, M.timber, 4.04, 0.2, 0.36, 0, 0.78, 0);
  addBox(g, M.timber, 4.04, 0.22, 0.36, 0, 2.94, 0);
  addBox(g, M.timber, 4.0, 0.14, 0.32, 0, 1.86, 0);
  // Diagonal medieval braces
  addBox(g, M.timber, 0.13, 1.45, 0.31, -1.26, 2.38, 0, 0, 0, 0.62);
  addBox(g, M.timber, 0.13, 1.45, 0.31, 1.26, 2.38, 0, 0, 0, -0.62);
  return g;
}

function buildStoneWall() {
  const g = new THREE.Group(), M = getMats();
  addBox(g, M.stone, 4.0, 3.0, 0.38, 0, 1.5, 0);
  addBox(g, M.darkStone, 4.06, 0.55, 0.44, 0, 0.28, 0);
  addBox(g, M.darkStone, 4.08, 0.16, 0.44, 0, 2.94, 0);
  // Corner quoins
  for (let i = 0; i < 4; i++) {
    addBox(g, M.darkStone, 0.42, 0.34, 0.42, -1.82, 0.78 + i * 0.62, 0);
    addBox(g, M.darkStone, 0.42, 0.34, 0.42, 1.82, 0.78 + i * 0.62, 0);
  }
  return g;
}

function buildDoorwayWall() {
  const g = new THREE.Group(), M = getMats();
  // Left & right solid wall sections leaving a real 1.36 m wide x 2.32 m tall open passage!
  for (const sx of [-1, 1]) {
    const cx = sx * 1.34;
    addBox(g, M.stone, 1.32, 0.72, 0.34, cx, 0.36, 0);
    addBox(g, M.plaster, 1.28, 2.22, 0.26, cx, 1.83, 0);
    addBox(g, M.timber, 0.2, 2.32, 0.34, sx * 1.88, 1.86, 0);
    addBox(g, M.timber, 0.2, 2.38, 0.38, sx * 0.72, 1.19, 0); // door jamb
    addBox(g, M.timber, 1.34, 0.16, 0.34, cx, 0.78, 0);
  }
  // Lintel + top header above doorway
  addBox(g, M.timber, 1.68, 0.24, 0.4, 0, 2.42, 0);
  addBox(g, M.plaster, 1.44, 0.52, 0.26, 0, 2.74, 0);
  addBox(g, M.timber, 4.04, 0.22, 0.36, 0, 2.94, 0);
  // Hinged dark-timber gothic door leaf with iron strap hinges & ring pull (opens smoothly on E!)
  const pivot = new THREE.Group();
  pivot.position.set(-0.61, 0, 0);
  pivot.userData.isDoorPivot = true;
  addBox(pivot, M.plank, 1.22, 2.26, 0.09, 0.61, 1.13, 0);
  addBox(pivot, M.iron, 1.16, 0.08, 0.12, 0.60, 0.46, 0);
  addBox(pivot, M.iron, 1.16, 0.08, 0.12, 0.60, 1.82, 0);
  addBox(pivot, M.iron, 0.11, 0.16, 0.16, 1.06, 1.06, 0);
  g.add(pivot);
  return g;
}

function buildWindowWall() {
  const g = new THREE.Group(), M = getMats();
  addBox(g, M.stone, 4.0, 0.72, 0.34, 0, 0.36, 0);
  // Left/right/bottom/top around recessed window opening
  addBox(g, M.plaster, 1.32, 2.22, 0.26, -1.32, 1.83, 0);
  addBox(g, M.plaster, 1.32, 2.22, 0.26, 1.32, 1.83, 0);
  addBox(g, M.plaster, 1.36, 0.56, 0.26, 0, 1.0, 0);
  addBox(g, M.plaster, 1.36, 0.62, 0.26, 0, 2.66, 0);
  // Warm leaded glass + timber mullions + sill
  addBox(g, M.windowGlass, 1.24, 1.08, 0.08, 0, 1.82, 0);
  addBox(g, M.timber, 1.48, 0.14, 0.42, 0, 1.24, 0);
  addBox(g, M.timber, 1.48, 0.16, 0.38, 0, 2.38, 0);
  for (const x of [-1.88, -0.68, 0.68, 1.88]) addBox(g, M.timber, 0.2, 2.32, 0.34, x, 1.86, 0);
  addBox(g, M.timber, 0.1, 1.12, 0.2, 0, 1.82, 0);
  addBox(g, M.timber, 1.26, 0.1, 0.2, 0, 1.82, 0);
  addBox(g, M.timber, 4.04, 0.22, 0.36, 0, 2.94, 0);
  return g;
}

function buildPitchedRoof() {
  const g = new THREE.Group(), M = getMats();
  // Two sloped dark slate planes + gable infill triangles + heavy ridge beam
  const slopeAngle = 0.62; // ~35.5 deg medieval pitch
  const panelW = 2.85, panelL = 4.65;
  addBox(g, M.slate, panelW, 0.18, panelL, -1.12, 0.85, 0, 0, 0, slopeAngle);
  addBox(g, M.slate, panelW, 0.18, panelL, 1.12, 0.85, 0, 0, 0, -slopeAngle);
  addBox(g, M.timber, 0.24, 0.28, panelL + 0.18, 0, 1.66, 0); // ridge beam
  // Gable end triangles (custom BufferGeometry)
  const gableGeo = new THREE.BufferGeometry();
  const verts = new Float32Array([
    -2.0, 0.0, 0,  2.0, 0.0, 0,  0.0, 1.62, 0,
    2.0, 0.0, 0,  -2.0, 0.0, 0,  0.0, 1.62, 0,
  ]);
  gableGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  gableGeo.computeVertexNormals();
  for (const gz of [-1.92, 1.92]) {
    const m = new THREE.Mesh(gableGeo, M.timber);
    m.position.set(0, 0, gz);
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

function buildStonePillar() {
  const g = new THREE.Group(), M = getMats();
  addBox(g, M.darkStone, 0.72, 0.28, 0.72, 0, 0.14, 0);
  addCyl(g, M.stone, 0.24, 0.27, 2.48, 8, 0, 1.5, 0);
  addBox(g, M.darkStone, 0.76, 0.26, 0.76, 0, 2.87, 0);
  return g;
}

function buildEldritchMonolith() {
  const g = new THREE.Group(), M = getMats();
  // Tall weathered 5-sided black obsidian/basalt standing stone with faint glowing rune band
  addCyl(g, M.obsidian, 0.34, 0.56, 4.1, 5, 0, 1.85, 0, 0.04, 0.2, -0.03);
  addCyl(g, M.obsidian, 0.04, 0.34, 0.55, 5, 0.02, 4.16, 0.04, 0.04, 0.2, -0.03);
  // Glowing carved eldritch band
  addCyl(g, M.runeGlow, 0.44, 0.45, 0.12, 5, 0, 2.25, 0, 0.04, 0.2, -0.03);
  addBox(g, M.darkStone, 1.45, 0.38, 1.45, 0, 0.05, 0, 0, 0.35, 0);
  return g;
}

function buildIronLantern(withLight = true) {
  const g = new THREE.Group(), M = getMats();
  addBox(g, M.darkStone, 0.5, 0.28, 0.5, 0, 0.14, 0);
  addCyl(g, M.iron, 0.05, 0.075, 2.75, 6, 0, 1.55, 0);
  addBox(g, M.iron, 0.55, 0.07, 0.07, 0.25, 2.82, 0);
  // Hanging lantern cage + warm glowing core
  addBox(g, M.iron, 0.26, 0.05, 0.26, 0.48, 2.68, 0);
  addBox(g, M.lanternGlass, 0.18, 0.26, 0.18, 0.48, 2.52, 0);
  addBox(g, M.iron, 0.24, 0.05, 0.24, 0.48, 2.37, 0);
  if (withLight) {
    const pt = new THREE.PointLight(0xffa448, 8, 18, 1.6);
    pt.position.set(0.48, 2.48, 0);
    g.add(pt);
  }
  return g;
}

function buildStoneWell() {
  const g = new THREE.Group(), M = getMats();
  addCyl(g, M.stone, 0.92, 0.98, 0.95, 12, 0, 0.45, 0);
  addCyl(g, M.darkStone, 0.98, 0.98, 0.12, 12, 0, 0.94, 0);
  addCyl(g, M.obsidian, 0.72, 0.72, 0.08, 12, 0, 0.32, 0); // dark water inside
  // Canopy posts + little slate roof
  addBox(g, M.timber, 0.12, 1.65, 0.12, -0.78, 1.65, 0);
  addBox(g, M.timber, 0.12, 1.65, 0.12, 0.78, 1.65, 0);
  addBox(g, M.slate, 1.95, 0.1, 1.15, 0, 2.58, -0.35, 0.55, 0, 0);
  addBox(g, M.slate, 1.95, 0.1, 1.15, 0, 2.58, 0.35, -0.55, 0, 0);
  return g;
}

function buildWoodenCrate() {
  const g = new THREE.Group(), M = getMats();
  addBox(g, M.plank, 0.92, 0.92, 0.92, 0, 0.46, 0);
  for (const y of [0.1, 0.82]) {
    addBox(g, M.timber, 0.98, 0.12, 0.98, 0, y, 0);
  }
  for (const sx of [-0.42, 0.42]) for (const sz of [-0.42, 0.42]) {
    addBox(g, M.timber, 0.13, 0.96, 0.13, sx, 0.48, sz);
  }
  return g;
}

function buildStoneBridge() {
  const g = new THREE.Group(), M = getMats();
  // 10 m long x 3.2 m wide gently arched gothic stone river bridge with deep piers
  const segs = [
    { z: -4.0, y: 0.18, rx: -0.14 },
    { z: -2.0, y: 0.50, rx: -0.10 },
    { z: 0.0, y: 0.66, rx: 0.0 },
    { z: 2.0, y: 0.50, rx: 0.10 },
    { z: 4.0, y: 0.18, rx: 0.14 },
  ];
  for (const s of segs) {
    addBox(g, M.stone, 3.2, 0.42, 2.25, 0, s.y, s.z, s.rx, 0, 0);
    // Low weathered stone side parapets
    addBox(g, M.darkStone, 0.32, 0.88, 2.25, -1.48, s.y + 0.58, s.z, s.rx, 0, 0);
    addBox(g, M.darkStone, 0.32, 0.88, 2.25, 1.48, s.y + 0.58, s.z, s.rx, 0, 0);
  }
  // Deep stone abutment piers reaching down into riverbeds (-3.5 m)
  for (const pz of [-4.4, -2.2, 2.2, 4.4]) {
    addBox(g, M.darkStone, 3.3, 3.8, 0.72, 0, -1.7, pz);
  }
  // Corner stone bollards
  for (const sx of [-1.48, 1.48]) for (const sz of [-4.95, 4.95]) {
    addBox(g, M.darkStone, 0.48, 1.25, 0.48, sx, 0.62, sz);
  }
  return g;
}

function buildTimberBridge() {
  const g = new THREE.Group(), M = getMats();
  // 8 m long x 2.8 m wide timber plank footbridge with log side rails & river pilings
  for (let i = -8; i <= 8; i++) {
    const z = i * 0.46;
    const arch = 0.28 * Math.cos((i / 9) * Math.PI * 0.5);
    addBox(g, M.plank, 2.75, 0.12, 0.40, 0, 0.22 + arch, z);
  }
  // Heavy longitudinal stringer beams
  for (const sx of [-1.15, 0, 1.15]) addBox(g, M.timber, 0.22, 0.24, 8.2, sx, 0.16, 0);
  // Handrail posts & top rails + pilings into riverbed
  for (const sx of [-1.32, 1.32]) {
    addBox(g, M.timber, 0.12, 0.12, 8.2, sx, 1.15, 0);
    for (const pz of [-3.9, -1.95, 0, 1.95, 3.9]) {
      addBox(g, M.timber, 0.16, 1.15, 0.16, sx, 0.65, pz);
      addCyl(g, M.timber, 0.14, 0.16, 3.6, 7, sx * 0.92, -1.65, pz);
    }
  }
  return g;
}

function buildRuinArch() {
  const g = new THREE.Group(), M = getMats();
  // 4.2 m wide x 4.0 m tall weathered gothic pointed stone arch (walkable open center!)
  for (const sx of [-1.85, 1.85]) {
    addBox(g, M.darkStone, 0.82, 0.42, 0.82, sx, 0.21, 0);
    addBox(g, M.stone, 0.64, 2.85, 0.64, sx, 1.82, 0);
    addBox(g, M.darkStone, 0.78, 0.26, 0.78, sx, 3.28, 0);
  }
  // Pointed gothic voussoir arch ribs + keystone
  addBox(g, M.stone, 1.95, 0.55, 0.62, -0.95, 3.62, 0, 0, 0, 0.34);
  addBox(g, M.stone, 1.95, 0.55, 0.62, 0.95, 3.62, 0, 0, 0, -0.34);
  addBox(g, M.darkStone, 0.56, 0.78, 0.72, 0, 3.92, 0);
  return g;
}

function buildRitualAltar(withLight = true) {
  const g = new THREE.Group(), M = getMats();
  addBox(g, M.darkStone, 2.4, 0.28, 1.6, 0, 0.14, 0);
  addBox(g, M.obsidian, 1.7, 0.78, 0.92, 0, 0.66, 0);
  addBox(g, M.obsidian, 2.05, 0.18, 1.18, 0, 1.12, 0);
  // Glowing eldritch rune inlay strip along the altar edge
  addBox(g, M.runeGlow, 1.82, 0.06, 0.98, 0, 1.01, 0);
  if (withLight) {
    const pt = new THREE.PointLight(0x4ee6bd, 6, 14, 1.7);
    pt.position.set(0, 1.55, 0);
    pt.userData.flicker = { base: 6, amp: 0.18, speed: 2.8, phase: Math.random() * 6.28 };
    g.add(pt);
  }
  return g;
}

// ---------------------------------------------------------------- FIRST HOUR prefabs (see firsthour.js, FIRSTHOUR.md)
// The Warden waystation's own pieces, category 'Authored' (not in the build palette).
// warden_ash_ring: a cold hearth (its id must NOT match crafting.js HEAT_PREFAB, so it
// gives no heat); warden_fire_pit: the same ring relit (it matches HEAT_PREFAB: warmth,
// rest and hot crafting, like any fire pit). founder_seal: a Founders' standing slab
// with a disc of red-gold (orichalcum, LORE.md: the Founders' blood).
let FH_MATS = null;
function fhMats() {
  if (FH_MATS) return FH_MATS;
  // base colours reuse the getMats look colours (tools/measure-prefabs.mjs measures pieces by
  // base colour); the fire's glow and the red of the gold come from the emissive terms
  FH_MATS = {
    ash: new THREE.MeshStandardMaterial({ color: 0x74767c, roughness: 1.0, metalness: 0.0 }),
    char: new THREE.MeshStandardMaterial({ color: 0x252830, roughness: 0.95, metalness: 0.0 }),
    ember: new THREE.MeshStandardMaterial({ color: 0x252830, emissive: 0xff4a12, emissiveIntensity: 1.8, roughness: 0.8 }),
    flame: new THREE.MeshStandardMaterial({ color: 0xffd28a, emissive: 0xff8a2a, emissiveIntensity: 2.4, transparent: true, opacity: 0.82, depthWrite: false, roughness: 1.0 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xbfa07e, emissive: 0x5a2410, emissiveIntensity: 0.35, roughness: 0.34, metalness: 0.88 }),
  };
  return FH_MATS;
}
function buildWardenHearth(lit, withLight = true) {
  const g = new THREE.Group(), M = getMats(), F = fhMats();
  // a ring of ten fist-to-head sized stones, ~1.1 m across
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, r = 0.55 + 0.03 * Math.sin(i * 2.7);
    addBox(g, i % 3 ? M.darkStone : M.stone, 0.24 + 0.05 * Math.sin(i * 1.9), 0.15 + 0.04 * Math.cos(i * 2.3), 0.2,
      Math.cos(a) * r, 0.07, Math.sin(a) * r, 0.12 * Math.sin(i), -a, 0.1 * Math.cos(i * 1.3));
  }
  addCyl(g, F.ash, 0.46, 0.48, 0.03, 14, 0, 0.015, 0);
  // half-burnt logs lying across the ash
  for (const [a, x, z] of [[0.3, 0.05, -0.04], [1.9, -0.06, 0.08], [3.4, 0.08, 0.1]]) addCyl(g, F.char, 0.05, 0.065, 0.62, 6, x, 0.07, z, 0, a, Math.PI / 2);
  if (lit) {
    addCyl(g, F.ember, 0.28, 0.32, 0.05, 10, 0, 0.05, 0);
    addCyl(g, F.flame, 0.0, 0.17, 0.62, 7, 0, 0.36, 0);
    addCyl(g, F.flame, 0.0, 0.11, 0.44, 6, 0.12, 0.27, 0.05, 0.12, 0, -0.18);
    addCyl(g, F.flame, 0.0, 0.1, 0.38, 6, -0.1, 0.24, -0.06, -0.1, 0, 0.2);
    g.traverse((o) => { if (o.isMesh && o.material === F.flame) o.castShadow = false; });
    if (withLight) {
      const pt = new THREE.PointLight(0xff7b29, 10, 16, 1.6);
      pt.position.set(0, 0.65, 0);
      pt.userData.flicker = { base: 10, amp: 0.28, speed: 7.5, phase: Math.random() * 6.28 };
      g.add(pt);
    }
  }
  return g;
}
function buildFounderSeal() {
  const g = new THREE.Group(), M = getMats(), F = fhMats();
  addBox(g, M.darkStone, 1.5, 0.3, 0.9, 0, 0.1, 0, 0, 0.1, 0);
  // the slab, leaning a little after ages in the ground
  const slab = new THREE.Group();
  slab.rotation.set(-0.05, 0, 0.035);
  g.add(slab);
  addBox(slab, M.stone, 0.95, 2.3, 0.34, 0, 1.35, 0);
  addBox(slab, M.darkStone, 1.04, 0.16, 0.42, 0, 2.55, 0);
  addBox(slab, M.darkStone, 0.82, 0.035, 0.02, 0, 1.12, 0.175);
  // the seal: a disc of red-gold set in the face, a darker boss in its middle
  addCyl(slab, F.gold, 0.27, 0.27, 0.05, 24, 0, 1.6, 0.18, Math.PI / 2, 0, 0);
  addCyl(slab, M.iron, 0.11, 0.11, 0.06, 12, 0, 1.6, 0.19, Math.PI / 2, 0, 0);
  return g;
}

// ---------------------------------------------------------------- RPG PROGRESSION: the Smithy Forge (see progression.js, itemcraft.js)
// A blacksmith's side-blast hearth with bellows and an anvil: the forge station
// itemcraft.js looks for (id matches forge|furnace|smithy|anvil; crafting.js
// HEAT_PREFAB: it is also a fire). Figures: a smith's hearth stands at about
// working height, 0.7-0.8 m, with a firepot ~0.3 m across fed through an iron
// tuyere; double-chambered leather bellows ~1 m long on a frame; a working
// anvil of 50-150 kg (this one ~70 kg of iron) on a hardwood block. Made of the
// World Builder's own looks so tools/measure-prefabs.mjs prices it (the glowing
// coals are fuel: buildcost.js ADJUST leaves them out; the bellows' leather is
// drawn and priced as timber).
function buildSmithyForge(withLight = true) {
  const g = new THREE.Group(), M = getMats(), F = fhMats();
  // the hearth: a block of rubble masonry 1.3 x 1.0 m, 0.75 m high, with a dressed rim
  addBox(g, M.darkStone, 1.3, 0.69, 1.0, 0, 0.345, 0);
  addBox(g, M.stone, 1.36, 0.06, 0.16, 0, 0.72, 0.44);
  addBox(g, M.stone, 1.36, 0.06, 0.16, 0, 0.72, -0.44);
  addBox(g, M.stone, 0.16, 0.06, 0.72, 0.6, 0.72, 0);
  addBox(g, M.stone, 0.16, 0.06, 0.72, -0.6, 0.72, 0);
  // the back wall and a short stack to carry the smoke up
  addBox(g, M.stone, 1.3, 0.8, 0.22, 0, 1.15, -0.39);
  addBox(g, M.darkStone, 0.55, 0.9, 0.4, 0, 2.0, -0.3);
  // the firepot: coals in a shallow bowl, and the tuyere through the back wall
  addCyl(g, F.ember, 0.16, 0.12, 0.06, 10, 0, 0.72, -0.05);
  addCyl(g, M.iron, 0.025, 0.025, 0.5, 8, -0.55, 0.78, -0.2, 0, 0, Math.PI / 2);
  // the bellows on the hearth's left: two boards, leather folds between, a nozzle and the lever
  const b = new THREE.Group();
  b.position.set(-1.25, 0, -0.1);
  g.add(b);
  addBox(b, M.timber, 0.08, 0.62, 0.08, -0.35, 0.31, 0.2);
  addBox(b, M.timber, 0.08, 0.62, 0.08, 0.35, 0.31, 0.2);
  addBox(b, M.timber, 0.08, 0.62, 0.08, -0.35, 0.31, -0.2);
  addBox(b, M.timber, 0.08, 0.62, 0.08, 0.35, 0.31, -0.2);
  addBox(b, M.plank, 0.95, 0.04, 0.5, 0, 0.64, 0);
  addBox(b, M.timber, 0.85, 0.2, 0.44, -0.02, 0.76, 0);
  addBox(b, M.plank, 0.95, 0.04, 0.5, 0, 0.88, 0, 0, 0, -0.06);
  addCyl(b, M.iron, 0.03, 0.02, 0.3, 8, 0.6, 0.76, 0, 0, 0, Math.PI / 2);
  addCyl(b, M.timber, 0.025, 0.025, 1.3, 6, -0.2, 1.12, 0.1, 0, 0, -0.45);
  // the anvil on its block, in front of the hearth's right side
  const a = new THREE.Group();
  a.position.set(0.55, 0, 1.0);
  a.rotation.y = 0.35;
  g.add(a);
  addCyl(a, M.timber, 0.22, 0.24, 0.5, 10, 0, 0.25, 0);
  addBox(a, M.iron, 0.28, 0.05, 0.18, 0, 0.525, 0);
  addBox(a, M.iron, 0.15, 0.11, 0.09, 0, 0.605, 0);
  addBox(a, M.iron, 0.38, 0.1, 0.12, 0, 0.71, 0);
  addCyl(a, M.iron, 0.0, 0.05, 0.16, 8, 0.27, 0.73, 0, 0, 0, Math.PI / 2);
  if (withLight) {
    const pt = new THREE.PointLight(0xff6a1f, 9, 15, 1.6);
    pt.position.set(0, 1.05, 0);
    pt.userData.flicker = { base: 9, amp: 0.22, speed: 6.5, phase: Math.random() * 6.28 };
    g.add(pt);
  }
  return g;
}

// ---------------------------------------------------------------- composite prefab builders
// Demonstrates assembling modular pieces into complete RPG buildings!
function buildComposite(parts, isGhost) {
  const g = new THREE.Group();
  for (const pt of parts) {
    const def = PREFABS[pt.prefab];
    if (!def) continue;
    const child = def.build(isGhost);
    child.position.set(pt.pos[0], pt.pos[1], pt.pos[2]);
    if (pt.yaw) child.rotation.y = pt.yaw;
    if (pt.scale) child.scale.setScalar(pt.scale);
    g.add(child);
  }
  return g;
}

function transformColliders(parts) {
  const out = [];
  for (const pt of parts) {
    const def = PREFABS[pt.prefab];
    if (!def || !def.colliders) continue;
    const yaw = pt.yaw || 0, c = Math.cos(yaw), s = Math.sin(yaw), sc = pt.scale || 1;
    const ox = pt.pos[0], oy = pt.pos[1], oz = pt.pos[2];
    for (const col of def.colliders) {
      if (col.type === 'box') {
        // Transform the 4 XZ corners and take axis-aligned bounds for 90-deg turns (exact for orthogonal modular layouts!)
        const xs = [col.min[0] * sc, col.max[0] * sc], zs = [col.min[2] * sc, col.max[2] * sc];
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const x of xs) for (const z of zs) {
          const rx = ox + x * c + z * s;
          const rz = oz - x * s + z * c;
          if (rx < x0) x0 = rx; if (rx > x1) x1 = rx;
          if (rz < z0) z0 = rz; if (rz > z1) z1 = rz;
        }
        out.push({ type: 'box', min: [x0, oy + col.min[1] * sc, z0], max: [x1, oy + col.max[1] * sc, z1], walkable: col.walkable, isDoor: !!col.isDoor });
      } else if (col.type === 'cyl') {
        const x = col.pos[0] * sc, z = col.pos[2] * sc;
        out.push({ type: 'cyl', pos: [ox + x * c + z * s, oy + col.pos[1] * sc, oz - x * s + z * c], r: col.r * sc, h: col.h * sc, walkable: col.walkable });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- prefab catalogue
export const PREFABS = {
  // ---- Modular building pieces ----
  stone_foundation: {
    id: 'stone_foundation', name: 'Stone Foundation', category: 'Modular',
    clearRadius: 3.4,
    build: () => buildStoneFoundation(),
    colliders: [{ type: 'box', min: [-2.0, -1.2, -2.0], max: [2.0, 0.52, 2.0], walkable: true }],
    snapPoints: [
      { pos: [4, 0, 0], yaw: 0, kind: 'floor' }, { pos: [-4, 0, 0], yaw: 0, kind: 'floor' },
      { pos: [0, 0, 4], yaw: 0, kind: 'floor' }, { pos: [0, 0, -4], yaw: 0, kind: 'floor' },
      { pos: [0, 0.5, 1.85], yaw: 0, kind: 'wall' }, { pos: [0, 0.5, -1.85], yaw: Math.PI, kind: 'wall' },
      { pos: [1.85, 0.5, 0], yaw: Math.PI / 2, kind: 'wall' }, { pos: [-1.85, 0.5, 0], yaw: -Math.PI / 2, kind: 'wall' },
      { pos: [0, 0, 2.68], yaw: Math.PI, kind: 'stairs' }, { pos: [0, 0, -2.68], yaw: 0, kind: 'stairs' },
    ],
  },
  stone_stairs: {
    id: 'stone_stairs', name: 'Stone Stairs', category: 'Modular',
    clearRadius: 1.8,
    build: () => buildStoneStairs(),
    colliders: [
      { type: 'box', min: [-1.14, -1.6, -1.82], max: [1.14, -0.56, 0.68], walkable: true },
      { type: 'box', min: [-1.12, -0.60, -1.42], max: [1.12, -0.20, 0.68], walkable: true },
      { type: 'box', min: [-1.1, -0.22, -1.05], max: [1.1, 0.02, 0.68], walkable: true },
      { type: 'box', min: [-1.1, 0.0, -0.68], max: [1.1, 0.18, 0.68], walkable: true },
      { type: 'box', min: [-1.1, 0.16, -0.22], max: [1.1, 0.36, 0.68], walkable: true },
      { type: 'box', min: [-1.1, 0.34, 0.22], max: [1.1, 0.52, 0.68], walkable: true },
    ],
    snapPoints: [{ pos: [0, 0, 2.68], yaw: 0, kind: 'floor' }],
  },
  timber_wall: {
    id: 'timber_wall', name: 'Timber Wall', category: 'Modular',
    clearRadius: 2.2,
    build: () => buildTimberWall(),
    colliders: [{ type: 'box', min: [-2.0, 0, -0.2], max: [2.0, 3.05, 0.2], walkable: true }],
    snapPoints: [
      { pos: [4, 0, 0], yaw: 0, kind: 'wall' }, { pos: [-4, 0, 0], yaw: 0, kind: 'wall' },
      { pos: [0, 3.0, 0], yaw: 0, kind: 'roof' },
    ],
  },
  stone_wall: {
    id: 'stone_wall', name: 'Gothic Stone Wall', category: 'Modular',
    clearRadius: 2.2,
    build: () => buildStoneWall(),
    colliders: [{ type: 'box', min: [-2.0, 0, -0.22], max: [2.0, 3.05, 0.22], walkable: true }],
    snapPoints: [
      { pos: [4, 0, 0], yaw: 0, kind: 'wall' }, { pos: [-4, 0, 0], yaw: 0, kind: 'wall' },
      { pos: [0, 3.0, 0], yaw: 0, kind: 'wall' }, { pos: [0, 3.0, 0], yaw: 0, kind: 'roof' },
    ],
  },
  doorway_wall: {
    id: 'doorway_wall', name: 'Doorway Wall', category: 'Modular',
    clearRadius: 2.2,
    build: () => buildDoorwayWall(),
    // Open walkable middle doorway (x in [-0.66, +0.66], y in [0, 2.30])!
    colliders: [
      { type: 'box', min: [-2.0, 0, -0.2], max: [-0.66, 3.05, 0.2], walkable: false },
      { type: 'box', min: [0.66, 0, -0.2], max: [2.0, 3.05, 0.2], walkable: false },
      { type: 'box', min: [-0.7, 2.30, -0.22], max: [0.7, 3.05, 0.22], walkable: true },
      { type: 'box', min: [-0.64, 0, -0.14], max: [0.64, 2.30, 0.14], walkable: false, isDoor: true },
    ],
    snapPoints: [
      { pos: [4, 0, 0], yaw: 0, kind: 'wall' }, { pos: [-4, 0, 0], yaw: 0, kind: 'wall' },
      { pos: [0, 3.0, 0], yaw: 0, kind: 'roof' },
    ],
  },
  window_wall: {
    id: 'window_wall', name: 'Window Wall', category: 'Modular',
    clearRadius: 2.2,
    build: () => buildWindowWall(),
    colliders: [{ type: 'box', min: [-2.0, 0, -0.2], max: [2.0, 3.05, 0.2], walkable: true }],
    snapPoints: [
      { pos: [4, 0, 0], yaw: 0, kind: 'wall' }, { pos: [-4, 0, 0], yaw: 0, kind: 'wall' },
      { pos: [0, 3.0, 0], yaw: 0, kind: 'roof' },
    ],
  },
  pitched_roof: {
    id: 'pitched_roof', name: 'Slate Roof', category: 'Modular',
    clearRadius: 0,
    build: () => buildPitchedRoof(),
    colliders: [{ type: 'box', min: [-2.2, 0.0, -2.3], max: [2.2, 1.5, 2.3], walkable: true }],
    snapPoints: [{ pos: [0, 0, 4], yaw: 0, kind: 'roof' }, { pos: [0, 0, -4], yaw: 0, kind: 'roof' }],
  },
  stone_pillar: {
    id: 'stone_pillar', name: 'Gothic Pillar', category: 'Modular',
    clearRadius: 0.9,
    build: () => buildStonePillar(),
    colliders: [{ type: 'cyl', pos: [0, 0, 0], r: 0.34, h: 3.0, walkable: true }],
    snapPoints: [{ pos: [0, 3.0, 0], yaw: 0, kind: 'pillar' }],
  },

  // ---- Atmospheric Cosmic-Horror / Fantasy Props ----
  eldritch_monolith: {
    id: 'eldritch_monolith', name: 'Eldritch Monolith', category: 'Props',
    clearRadius: 2.0,
    build: () => buildEldritchMonolith(),
    colliders: [{ type: 'cyl', pos: [0, 0, 0], r: 0.62, h: 4.3, walkable: false }],
    snapPoints: [],
  },
  iron_lantern: {
    id: 'iron_lantern', name: 'Iron Lantern', category: 'Props',
    clearRadius: 0.8,
    build: (isGhost) => buildIronLantern(!isGhost),
    colliders: [{ type: 'cyl', pos: [0, 0, 0], r: 0.2, h: 2.9, walkable: false }],
    snapPoints: [],
  },
  stone_well: {
    id: 'stone_well', name: 'Village Well', category: 'Props',
    clearRadius: 2.2,
    build: () => buildStoneWell(),
    colliders: [{ type: 'cyl', pos: [0, 0, 0], r: 1.0, h: 1.0, walkable: true }],
    snapPoints: [],
  },
  wooden_crate: {
    id: 'wooden_crate', name: 'Wooden Crate', category: 'Props',
    clearRadius: 0.8,
    build: () => buildWoodenCrate(),
    colliders: [{ type: 'box', min: [-0.49, 0, -0.49], max: [0.49, 0.94, 0.49], walkable: true }],
    snapPoints: [{ pos: [0, 0.94, 0], yaw: 0, kind: 'prop' }],
  },
  stone_bridge: {
    id: 'stone_bridge', name: 'Stone River Bridge', category: 'Buildings',
    clearRadius: 4.5,
    build: () => buildStoneBridge(),
    colliders: [
      // Walkable arched deck steps across 10 m span
      { type: 'box', min: [-1.4, -0.5, -5.2], max: [1.4, 0.32, -3.0], walkable: true },
      { type: 'box', min: [-1.4, -0.2, -3.1], max: [1.4, 0.68, -1.0], walkable: true },
      { type: 'box', min: [-1.4, 0.0, -1.1], max: [1.4, 0.88, 1.1], walkable: true },
      { type: 'box', min: [-1.4, -0.2, 1.0], max: [1.4, 0.68, 3.1], walkable: true },
      { type: 'box', min: [-1.4, -0.5, 3.0], max: [1.4, 0.32, 5.2], walkable: true },
      // Side stone parapets
      { type: 'box', min: [-1.68, 0.2, -5.1], max: [-1.32, 1.5, 5.1], walkable: false },
      { type: 'box', min: [1.32, 0.2, -5.1], max: [1.68, 1.5, 5.1], walkable: false },
    ],
    snapPoints: [{ pos: [0, 0, 10], yaw: 0, kind: 'floor' }, { pos: [0, 0, -10], yaw: 0, kind: 'floor' }],
  },
  timber_bridge: {
    id: 'timber_bridge', name: 'Timber Footbridge', category: 'Buildings',
    clearRadius: 3.8,
    build: () => buildTimberBridge(),
    colliders: [
      { type: 'box', min: [-1.22, -0.4, -4.2], max: [1.22, 0.42, -1.8], walkable: true },
      { type: 'box', min: [-1.22, -0.2, -1.9], max: [1.22, 0.56, 1.9], walkable: true },
      { type: 'box', min: [-1.22, -0.4, 1.8], max: [1.22, 0.42, 4.2], walkable: true },
      { type: 'box', min: [-1.45, 0.2, -4.1], max: [-1.20, 1.25, 4.1], walkable: false },
      { type: 'box', min: [1.20, 0.2, -4.1], max: [1.45, 1.25, 4.1], walkable: false },
    ],
    snapPoints: [{ pos: [0, 0, 8], yaw: 0, kind: 'floor' }, { pos: [0, 0, -8], yaw: 0, kind: 'floor' }],
  },
  ruin_arch: {
    id: 'ruin_arch', name: 'Gothic Ruin Arch', category: 'Modular',
    clearRadius: 2.5,
    build: () => buildRuinArch(),
    colliders: [
      { type: 'box', min: [-2.26, 0, -0.42], max: [-1.44, 3.4, 0.42], walkable: false },
      { type: 'box', min: [1.44, 0, -0.42], max: [2.26, 3.4, 0.42], walkable: false },
      { type: 'box', min: [-1.6, 3.35, -0.36], max: [1.6, 4.3, 0.36], walkable: true },
    ],
    snapPoints: [{ pos: [4.2, 0, 0], yaw: 0, kind: 'wall' }, { pos: [-4.2, 0, 0], yaw: 0, kind: 'wall' }],
  },
  ritual_altar: {
    id: 'ritual_altar', name: 'Eldritch Altar', category: 'Props',
    clearRadius: 1.8,
    build: (isGhost) => buildRitualAltar(!isGhost),
    colliders: [{ type: 'box', min: [-1.2, 0, -0.8], max: [1.2, 1.22, 0.8], walkable: true }],
    snapPoints: [],
  },
  // ---- FIRST HOUR: the Warden waystation's own pieces (category 'Authored': not in the palette) ----
  warden_ash_ring: {
    id: 'warden_ash_ring', name: 'Cold Hearth', category: 'Authored',
    clearRadius: 1.4,
    build: () => buildWardenHearth(false),
    colliders: [],
    snapPoints: [],
  },
  warden_fire_pit: {
    id: 'warden_fire_pit', name: 'Warden Hearth', category: 'Authored',
    clearRadius: 1.6,
    build: (isGhost) => buildWardenHearth(true, !isGhost),
    colliders: [],
    snapPoints: [],
  },
  founder_seal: {
    id: 'founder_seal', name: 'Founder Seal', category: 'Authored',
    clearRadius: 1.6,
    build: () => buildFounderSeal(),
    colliders: [
      { type: 'box', min: [-0.75, 0, -0.45], max: [0.75, 0.25, 0.45], walkable: true },
      { type: 'box', min: [-0.5, 0.25, -0.2], max: [0.5, 2.65, 0.2], walkable: false },
    ],
    snapPoints: [],
  },
  // ---- RPG PROGRESSION: the Smithy Forge, the forge station for forge recipes (see buildSmithyForge) ----
  smithy_forge: {
    id: 'smithy_forge', name: 'Smithy Forge', category: 'Props',
    clearRadius: 2.2,
    build: (isGhost) => buildSmithyForge(!isGhost),
    colliders: [
      { type: 'box', min: [-0.68, 0, -0.5], max: [0.68, 0.75, 0.5], walkable: true },
      { type: 'box', min: [-0.65, 0.75, -0.5], max: [0.65, 2.45, -0.1], walkable: false },
      { type: 'box', min: [-1.75, 0, -0.4], max: [-0.75, 0.9, 0.2], walkable: false },
      { type: 'box', min: [0.25, 0, 0.72], max: [0.85, 0.76, 1.28], walkable: false },
    ],
    snapPoints: [],
  },
};

// ---- Assembled Composite Prefabs (built from the modular pieces above!) ----
const COTTAGE_PARTS = [
  { prefab: 'stone_foundation', pos: [0, 0, 0], yaw: 0 },
  { prefab: 'stone_stairs', pos: [0, 0, 2.66], yaw: Math.PI },
  { prefab: 'doorway_wall', pos: [0, 0.5, 1.85], yaw: 0 },
  { prefab: 'timber_wall', pos: [0, 0.5, -1.85], yaw: Math.PI },
  { prefab: 'window_wall', pos: [1.85, 0.5, 0], yaw: Math.PI / 2 },
  { prefab: 'window_wall', pos: [-1.85, 0.5, 0], yaw: -Math.PI / 2 },
  { prefab: 'pitched_roof', pos: [0, 3.5, 0], yaw: 0 },
  { prefab: 'iron_lantern', pos: [1.55, 0.5, 2.35], yaw: 0.4 },
];
PREFABS.cottage_small = {
  id: 'cottage_small', name: 'Gothic Cottage', category: 'Buildings',
  clearRadius: 5.2,
  parts: COTTAGE_PARTS,
  build: (isGhost) => buildComposite(COTTAGE_PARTS, isGhost),
  colliders: transformColliders(COTTAGE_PARTS),
  snapPoints: [
    { pos: [4, 0, 0], yaw: 0, kind: 'floor' },
    { pos: [-4, 0, 0], yaw: 0, kind: 'floor' },
    { pos: [0, 0, -4], yaw: 0, kind: 'floor' },
  ],
};

const TOWER_PARTS = [
  { prefab: 'stone_foundation', pos: [0, 0, 0], yaw: 0 },
  { prefab: 'stone_stairs', pos: [0, 0, 2.66], yaw: Math.PI },
  { prefab: 'doorway_wall', pos: [0, 0.5, 1.85], yaw: 0 },
  { prefab: 'stone_wall', pos: [0, 0.5, -1.85], yaw: Math.PI },
  { prefab: 'stone_wall', pos: [1.85, 0.5, 0], yaw: Math.PI / 2 },
  { prefab: 'stone_wall', pos: [-1.85, 0.5, 0], yaw: -Math.PI / 2 },
  { prefab: 'stone_wall', pos: [0, 3.5, 1.85], yaw: 0 },
  { prefab: 'stone_wall', pos: [0, 3.5, -1.85], yaw: Math.PI },
  { prefab: 'window_wall', pos: [1.85, 3.5, 0], yaw: Math.PI / 2 },
  { prefab: 'window_wall', pos: [-1.85, 3.5, 0], yaw: -Math.PI / 2 },
  { prefab: 'stone_foundation', pos: [0, 6.2, 0], yaw: 0 },
  { prefab: 'stone_pillar', pos: [1.6, 6.7, 1.6], yaw: 0, scale: 0.55 },
  { prefab: 'stone_pillar', pos: [-1.6, 6.7, 1.6], yaw: 0, scale: 0.55 },
  { prefab: 'stone_pillar', pos: [1.6, 6.7, -1.6], yaw: 0, scale: 0.55 },
  { prefab: 'stone_pillar', pos: [-1.6, 6.7, -1.6], yaw: 0, scale: 0.55 },
  { prefab: 'iron_lantern', pos: [0, 6.7, 0], yaw: 0 },
];
PREFABS.watchtower = {
  id: 'watchtower', name: 'Stone Watchtower', category: 'Buildings',
  clearRadius: 5.5,
  parts: TOWER_PARTS,
  build: (isGhost) => buildComposite(TOWER_PARTS, isGhost),
  colliders: transformColliders(TOWER_PARTS),
  snapPoints: [
    { pos: [4, 0, 0], yaw: 0, kind: 'floor' },
    { pos: [-4, 0, 0], yaw: 0, kind: 'floor' },
  ],
};

const MONOLITH_RING_PARTS = [
  ...Array.from({ length: 7 }, (_, i) => {
    const a = (i / 7) * Math.PI * 2;
    return { prefab: 'eldritch_monolith', pos: [Math.cos(a) * 5.2, 0, Math.sin(a) * 5.2], yaw: -a + 0.3, scale: 0.85 + (i % 3) * 0.14 };
  }),
  { prefab: 'stone_pillar', pos: [0, 0, 0], yaw: 0, scale: 0.48 },
];
PREFABS.monolith_circle = {
  id: 'monolith_circle', name: 'Monolith Ritual Ring', category: 'Buildings',
  clearRadius: 7.5,
  parts: MONOLITH_RING_PARTS,
  build: (isGhost) => buildComposite(MONOLITH_RING_PARTS, isGhost),
  colliders: transformColliders(MONOLITH_RING_PARTS),
  snapPoints: [],
};

// ---- MODULAR BUILDING: the snap-together pieces, mod_<piece>_<tier> (modularpieces.js, modular.js) ----
Object.assign(PREFABS, makeModularPrefabs({ getMats }));
// the shared looks, for modularbuild.js's instanced drawing
export const getStructureMats = () => getMats();

// ---------------------------------------------------------------- IndexedDB persistence
const DB_NAME = 'planet-sim-world-objects';
const STORE = 'scenes';
function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((ok) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
      req.onsuccess = () => ok(req.result);
      req.onerror = () => ok(null);
    } catch { ok(null); }
  });
}
async function dbLoad(key) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((ok) => {
    const tx = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
    tx.onsuccess = () => ok(tx.result || null);
    tx.onerror = () => ok(null);
  });
}
async function dbSave(key, data) {
  const db = await openDb();
  if (!db) return;
  return new Promise((ok) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(data, key);
    tx.oncomplete = () => ok();
    tx.onerror = () => ok();
  });
}

// ---------------------------------------------------------------- lazy file:// prop packs (build/props/)
const propWait = new Map();
const propBase = () => (globalThis.PROPS_BASE ?? 'build/props/');
if (typeof globalThis !== 'undefined') {
  globalThis.__propPack = (p) => {
    const w = propWait.get(p.id);
    if (w) { propWait.delete(p.id); w(p); }
  };
}
function loadPropScript(id) {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((ok) => {
    propWait.set(id, ok);
    const s = document.createElement('script');
    s.src = propBase() + id + '.js';
    s.onerror = () => { propWait.delete(id); ok(null); };
    document.head.appendChild(s);
  });
}
function parseGlbDataUrl(dataUrl) {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Promise((ok, no) => new GLTFLoader().parse(u.buffer, '', (g) => ok(g.scene), no));
}

// ---------------------------------------------------------------- WorldObjects manager
export class WorldObjects {
  constructor(scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.root = new THREE.Group();
    this.root.name = 'world-objects';
    scene.add(this.root);
    this.items = [];         // live placed instances
    this.nextId = 1;
    this.fp = null;
    this.glbCache = new Map();
    this.ghost = null;
    this.ghostPrefab = null;
    this.ghostPose = null;
    this.snapped = false;
    this.onChange = null;
    this.onRegistry = null;
    this.loadSavedBlueprints();
    this.propsReady = this.loadPropRegistry();
  }

  // Load any user-created custom modular blueprints saved in localStorage
  loadSavedBlueprints() {
    if (typeof localStorage === 'undefined') return;
    try {
      const list = JSON.parse(localStorage.getItem('planet-sim-blueprints') || '[]');
      for (const bp of list) this.registerBlueprint(bp, false);
    } catch {}
  }

  registerBlueprint(bp, persist = true) {
    if (!bp || !bp.id || !Array.isArray(bp.parts) || !bp.parts.length) return null;
    const def = {
      id: bp.id,
      name: bp.name || bp.id,
      category: 'Buildings',
      clearRadius: bp.clearRadius || 5.0,
      parts: bp.parts,
      build: (isGhost) => buildComposite(bp.parts, isGhost),
      colliders: transformColliders(bp.parts),
      snapPoints: [],
      custom: true,
    };
    PREFABS[bp.id] = def;
    if (persist && typeof localStorage !== 'undefined') {
      try {
        const list = JSON.parse(localStorage.getItem('planet-sim-blueprints') || '[]').filter((x) => x.id !== bp.id);
        list.push(bp);
        localStorage.setItem('planet-sim-blueprints', JSON.stringify(list));
      } catch {}
    }
    if (this.onRegistry) this.onRegistry();
    return def;
  }

  // Group all placed pieces within `radius` m of `center` into a reusable blueprint!
  saveGroupAsBlueprint(name, center, baseYaw = 0, radius = 26) {
    const near = this.near(center, radius);
    if (!near.length) return null;
    const up = new THREE.Vector3(), right = new THREE.Vector3(), fwd = new THREE.Vector3();
    tangentFrame(center, baseYaw, up, right, fwd);
    const parts = [];
    let maxR = 2.0;
    for (const it of near) {
      const d = it.pos.clone().sub(center);
      const lx = d.dot(right), ly = d.dot(up), lz = d.dot(fwd);
      parts.push({ prefab: it.prefab, pos: [+lx.toFixed(3), +ly.toFixed(3), +lz.toFixed(3)], yaw: +(it.yaw - baseYaw).toFixed(4), scale: it.scale || 1 });
      maxR = Math.max(maxR, Math.hypot(lx, lz) + (it.def.clearRadius || 1.5));
    }
    const slug = 'bp_' + Date.now().toString(36);
    return this.registerBlueprint({ id: slug, name: name || `Blueprint #${Object.values(PREFABS).filter((p) => p.custom).length + 1}`, clearRadius: Math.min(18, +maxR.toFixed(1)), parts }, true);
  }

  async loadPropRegistry() {
    const pack = await loadPropScript('registry');
    const list = pack && pack.registry && pack.registry.props;
    if (!Array.isArray(list)) return 0;
    for (const rec of list) {
      this.registerPrefab({
        id: rec.id,
        name: rec.name,
        category: rec.category || 'Props',
        clearRadius: rec.clearRadius || 1.0,
        colliders: rec.colliders || [],
        snapPoints: rec.snapPoints || [],
        light: rec.light || null,
        packId: rec.id,
      });
    }
    if (this.onRegistry) this.onRegistry();
    return list.length;
  }

  // Register a custom modular prefab or external Blender / Poly Haven GLB asset at runtime.
  registerPrefab(def) {
    if (!def || !def.id) throw new Error('WorldObjects.registerPrefab: id required');
    if ((def.glbUrl || def.packId) && !def.build) {
      def.build = (isGhost) => {
        const holder = new THREE.Group();
        const prom = def.packId ? this.loadPropGlb(def.packId) : this.loadGlb(def.glbUrl);
        prom.then((src) => {
          if (!src) return;
          const cl = src.clone(true);
          cl.traverse((o) => {
            if (!o.isMesh) return;
            if (isGhost) {
              o.castShadow = false; o.receiveShadow = false;
              o.material = this.snapped ? getMats().ghostSnap : getMats().ghostOk;
            } else {
              o.castShadow = true; o.receiveShadow = true;
            }
          });
          holder.add(cl);
          if (!isGhost && def.light) {
            const L = def.light;
            const pt = new THREE.PointLight(L.color || 0xffa448, L.intensity || 8, L.dist || 16, 1.6);
            pt.position.set(0, L.y || 1.0, 0);
            pt.userData.flicker = { base: L.intensity || 8, amp: def.id.includes('fire') ? 0.28 : 0.14, speed: def.id.includes('fire') ? 7.5 : 4.2, phase: Math.random() * 6.28 };
            holder.add(pt);
          }
        });
        return holder;
      };
    }
    PREFABS[def.id] = def;
    return def;
  }

  loadPropGlb(id) {
    const key = 'pack:' + id;
    if (this.glbCache.has(key)) return this.glbCache.get(key);
    const p = loadPropScript(id).then((pack) => (pack && pack.glb ? parseGlbDataUrl(pack.glb) : null)).catch(() => null);
    this.glbCache.set(key, p);
    return p;
  }

  loadGlb(url) {
    if (this.glbCache.has(url)) return this.glbCache.get(url);
    const p = new Promise((ok) => {
      new GLTFLoader().load(url, (gltf) => ok(gltf.scene), undefined, () => ok(null));
    });
    this.glbCache.set(url, p);
    return p;
  }

  async loadForPlanet(fp) {
    this.fp = fp;
    this.clearAll(false);
    const saved = await dbLoad(fp);
    if (saved && Array.isArray(saved.objects)) {
      for (const rec of saved.objects) this.place(rec.prefab, new THREE.Vector3(...rec.pos), rec.yaw || 0, { scale: rec.scale || 1, save: false, id: rec.id });
    }
    this.syncClearZones();
    if (this.onChange) this.onChange();
  }

  save() {
    if (!this.fp) return;
    dbSave(this.fp, this.exportScene());
  }

  // Sync footprint clear zones to plants & rocks so trees don't poke through buildings
  syncClearZones() {
    const zones = [];
    for (const it of this.items) {
      const r = (it.def.clearRadius || 0) * (it.scale || 1);
      if (r > 0) zones.push({ x: it.pos.x, y: it.pos.y, z: it.pos.z, r2: r * r });
    }
    if (this.terrain.plants) { this.terrain.plants.clearZones = zones; this.terrain.plants.sig = -1; }
    if (this.terrain.rocks) { this.terrain.rocks.clearZones = zones; this.terrain.rocks.sig = -1; }
  }

  // Place a modular piece or composite building at planet-centred Vector3 `pos`
  place(prefabId, pos, yaw = 0, opts = {}) {
    const def = PREFABS[prefabId];
    if (!def) return null;
    const scale = opts.scale || 1;
    const id = opts.id || this.nextId++;
    if (id >= this.nextId) this.nextId = id + 1;
    const p = pos.clone ? pos.clone() : new THREE.Vector3(pos.x, pos.y, pos.z);
    const up = new THREE.Vector3(), right = new THREE.Vector3(), fwd = new THREE.Vector3();
    const quat = tangentFrame(p, yaw, up, right, fwd);
    const mesh = def.build(false);
    mesh.quaternion.copy(quat);
    mesh.scale.setScalar(scale);
    mesh.userData.worldObjectId = id;
    mesh.traverse((o) => { o.userData.worldObjectId = id; });
    // Tag async-loaded GLB children with worldObjectId too (for right-click/X deletion!)
    const origAdd = mesh.add.bind(mesh);
    mesh.add = (...objs) => {
      for (const o of objs) { o.userData.worldObjectId = id; o.traverse((c) => { c.userData.worldObjectId = id; }); }
      return origAdd(...objs);
    };
    this.root.add(mesh);
    const doorPivots = [];
    mesh.traverse((o) => { if (o.userData && o.userData.isDoorPivot) doorPivots.push(o); });
    const isGate = prefabId === 'large_castle_door' || prefabId === 'large_iron_gate';
    const inst = {
      id, prefab: prefabId, def, pos: p, baseR: p.length(), yaw, scale,
      up, right, fwd, quat, mesh, colliders: def.colliders || [],
      doorPivots, isGate, hasDoor: doorPivots.length > 0 || isGate,
      doorOpen: false, doorAngle: 0,
    };
    this.items.push(inst);
    if (opts.save !== false) {
      this.syncClearZones();
      this.save();
      if (this.onChange) this.onChange();
    }
    return inst;
  }

  remove(id) {
    const idx = this.items.findIndex((x) => x.id === id);
    if (idx < 0) return false;
    const [it] = this.items.splice(idx, 1);
    this.root.remove(it.mesh);
    this.syncClearZones();
    this.save();
    if (this.onChange) this.onChange();
    return true;
  }

  undo() {
    if (!this.items.length) return false;
    return this.remove(this.items[this.items.length - 1].id);
  }

  clearAll(persist = true) {
    for (const it of this.items) this.root.remove(it.mesh);
    this.items.length = 0;
    this.nextId = 1;
    this.syncClearZones();
    if (persist) this.save();
    if (this.onChange) this.onChange();
  }

  // Return all placed instances within `radius` m of planet-centred point `p`
  near(p, radius) {
    const r2 = radius * radius, out = [];
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const dx = it.pos.x - p.x, dy = it.pos.y - p.y, dz = it.pos.z - p.z;
      if (dx * dx + dy * dy + dz * dz <= r2) out.push(it);
    }
    return out;
  }

  // Socket-to-socket snapping: find nearest compatible socket within 2.1 m
  findSnap(prefabId, aimPos, userYaw, snapEnabled = true) {
    if (!snapEnabled || !this.items.length) return { pos: aimPos, yaw: userYaw, snapped: false };
    const wantKind = prefabId.includes('roof') ? 'roof' : prefabId.includes('wall') ? 'wall' : prefabId.includes('stairs') ? 'stairs' : prefabId.includes('foundation') ? 'floor' : null;
    let bestD = 2.1, bestPos = null, bestYaw = userYaw;
    for (const it of this.items) {
      const sps = it.def.snapPoints;
      if (!sps || !sps.length) continue;
      if (it.pos.distanceTo(aimPos) > 16) continue;
      for (const sp of sps) {
        if (wantKind && sp.kind && sp.kind !== wantKind) continue;
        const sc = it.scale || 1;
        const wx = it.pos.x + (it.right.x * sp.pos[0] + it.up.x * sp.pos[1] + it.fwd.x * sp.pos[2]) * sc;
        const wy = it.pos.y + (it.right.y * sp.pos[0] + it.up.y * sp.pos[1] + it.fwd.y * sp.pos[2]) * sc;
        const wz = it.pos.z + (it.right.z * sp.pos[0] + it.up.z * sp.pos[1] + it.fwd.z * sp.pos[2]) * sc;
        const d = Math.hypot(wx - aimPos.x, wy - aimPos.y, wz - aimPos.z);
        if (d < bestD) {
          bestD = d;
          bestPos = new THREE.Vector3(wx, wy, wz);
          bestYaw = it.yaw + (sp.yaw || 0);
        }
      }
    }
    if (bestPos) return { pos: bestPos, yaw: bestYaw, snapped: true };
    return { pos: aimPos, yaw: userYaw, snapped: false };
  }

  // Update ghost preview mesh for Build mode
  setGhost(prefabId, pos, yaw, snapped = false) {
    if (!prefabId || !pos) {
      if (this.ghost) this.ghost.visible = false;
      this.ghostPose = null;
      return;
    }
    if (this.ghostPrefab !== prefabId) {
      if (this.ghost) this.root.remove(this.ghost);
      const def = PREFABS[prefabId];
      if (!def) return;
      this.ghost = def.build(true);
      this.ghost.traverse((o) => {
        if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.material = getMats().ghostOk; }
      });
      this.ghostPrefab = prefabId;
      this.root.add(this.ghost);
    }
    const mat = snapped ? getMats().ghostSnap : getMats().ghostOk;
    if (this.snapped !== snapped) {
      this.snapped = snapped;
      this.ghost.traverse((o) => { if (o.isMesh) o.material = mat; });
    }
    const up = new THREE.Vector3(), right = new THREE.Vector3(), fwd = new THREE.Vector3();
    const quat = tangentFrame(pos, yaw, up, right, fwd);
    this.ghost.quaternion.copy(quat);
    this.ghost.visible = true;
    this.ghostPose = { prefab: prefabId, pos: pos.clone(), yaw, snapped };
  }

  // Find closest placed structure with an interactive hinged door/gate within `maxDist` m
  findNearestDoor(camPos, maxDist = 4.2) {
    let best = null, bestD = maxDist;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      if (!it.hasDoor) continue;
      if (it.doorPivots.length) {
        for (const pv of it.doorPivots) {
          const lp = new THREE.Vector3();
          pv.getWorldPosition(lp);
          const d = lp.length();
          if (d < bestD) { bestD = d; best = it; }
        }
      } else {
        const d = it.pos.distanceTo(camPos);
        if (d < bestD) { bestD = d; best = it; }
      }
    }
    return best;
  }

  toggleDoor(inst) {
    if (!inst || !inst.hasDoor) return false;
    inst.doorOpen = !inst.doorOpen;
    return inst.doorOpen;
  }

  // Floating-origin update every frame: position every object relative to `cam`,
  // animate flickering fire/lantern/altar lights, and swing hinged doors smoothly.
  update(cam, dt = 0.016) {
    const t = performance.now() / 1000;
    const doorStep = Math.min(1, (dt || 0.016) * 7.0);
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const dx = it.pos.x - cam.x, dy = it.pos.y - cam.y, dz = it.pos.z - cam.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      const far = d2 > 12000 * 12000;
      it.mesh.visible = !far;
      if (!far) {
        it.mesh.position.set(dx, dy, dz);
        if (it.hasDoor) {
          const tgt = it.doorOpen ? -1.68 : 0;
          if (Math.abs(it.doorAngle - tgt) > 0.002) {
            it.doorAngle += (tgt - it.doorAngle) * doorStep;
            for (const pv of it.doorPivots) pv.rotation.y = it.doorAngle;
            if (it.isGate && it.mesh.children[0]) it.mesh.children[0].rotation.y = it.doorAngle;
          }
        }
        if (d2 < 80 * 80) {
          it.mesh.traverse((o) => {
            const fl = o.isPointLight && o.userData.flicker;
            if (fl) o.intensity = fl.base * (1 + fl.amp * (0.65 * Math.sin(t * fl.speed + fl.phase) + 0.35 * Math.sin(t * fl.speed * 2.3 + fl.phase * 1.7)));
          });
        }
      }
    }
    if (this.ghost && this.ghost.visible && this.ghostPose) {
      this.ghost.position.set(this.ghostPose.pos.x - cam.x, this.ghostPose.pos.y - cam.y, this.ghostPose.pos.z - cam.z);
    }
  }

  // Export/import clean JSON blueprints so authored towns, ruins & dungeons load in the RPG
  exportScene() {
    return {
      version: 1,
      seed: this.terrain.seed,
      objects: this.items.map((it) => ({
        id: it.id,
        prefab: it.prefab,
        pos: [it.pos.x, it.pos.y, it.pos.z],
        yaw: +it.yaw.toFixed(4),
        scale: it.scale,
      })),
    };
  }

  importScene(data, append = false) {
    const obj = typeof data === 'string' ? JSON.parse(data) : data;
    if (!obj || !Array.isArray(obj.objects)) return 0;
    if (!append) this.clearAll(false);
    let count = 0;
    for (const rec of obj.objects) {
      if (this.place(rec.prefab, new THREE.Vector3(...rec.pos), rec.yaw || 0, { scale: rec.scale || 1, save: false })) count++;
    }
    this.syncClearZones();
    this.save();
    if (this.onChange) this.onChange();
    return count;
  }

  list() { return this.items.map((it) => ({ id: it.id, prefab: it.prefab, pos: it.pos.clone(), yaw: it.yaw, scale: it.scale })); }
}

export { PREFABS as WORLD_PREFABS };
