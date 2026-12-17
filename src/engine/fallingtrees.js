// Dynamic physics-animated falling/tumbling trees when felled or dug under.
// Detaches the exact instanced tree from plants.js, clones its real 3D species
// bark + leaf meshes, and tips/bounces it smoothly onto the local terrain slope
// under planet gravity (7.8 m/s^2).

import * as THREE from 'three';
import { TYPES } from './placement.js';
import { R } from './planet.js';
import { NEAR_LEVEL } from './lod.js';
import { stepTreeFall } from './realismmath.js';
export { stepTreeFall };

const _m4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scl = new THREE.Vector3();
const _u = new THREE.Vector3();
const _f = new THREE.Vector3();
const _hinge = new THREE.Vector3();
const _qTilt = new THREE.Quaternion();

export class FallingTrees {
  constructor(scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.active = [];        // live falling + settled fallen trees
    this.felledKeys = new Set();
    this.felledZones = [];   // synced to terrain.plants.felledZones & collision.js
    this.stumpGeo = new THREE.CylinderGeometry(0.92, 1.08, 0.45, 9);
    this.stumpGeo.translate(0, 0.22, 0);
    this.stumpMat = new THREE.MeshLambertMaterial({ color: 0x6b533b });
    this.impactShake = 0;
    this.fp = null;
  }

  treeKey(x, y, z) {
    return `${Math.round(x * 2)},${Math.round(y * 2)},${Math.round(z * 2)}`;
  }

  syncFelled() {
    if (this.terrain.plants) {
      this.terrain.plants.felledZones = this.felledZones;
      this.terrain.plants.sig = -1;
    }
  }

  loadForPlanet(fp) {
    this.fp = fp;
    this.clear(false);
    if (typeof localStorage === 'undefined' || !fp) return;
    try {
      const saved = JSON.parse(localStorage.getItem('planet-sim-felled-' + fp) || '[]');
      for (const z of saved) {
        if (!z || !Number.isFinite(z.x)) continue;
        this.felledKeys.add(this.treeKey(z.x, z.y, z.z));
        this.felledZones.push({ x: z.x, y: z.y, z: z.z, r2: 0.9 * 0.9 });
      }
      this.syncFelled();
    } catch {}
  }

  save() {
    if (typeof localStorage === 'undefined' || !this.fp) return;
    try {
      const data = this.felledZones.slice(-400).map((z) => ({ x: +z.x.toFixed(2), y: +z.y.toFixed(2), z: +z.z.toFixed(2) }));
      localStorage.setItem('planet-sim-felled-' + this.fp, JSON.stringify(data));
    } catch {}
  }

  clear(persist = true) {
    for (const item of this.active) {
      this.root.remove(item.pivot);
      if (item.stump) this.root.remove(item.stump);
    }
    this.active.length = 0;
    this.felledKeys.clear();
    this.felledZones.length = 0;
    this.syncFelled();
    if (persist && this.fp && typeof localStorage !== 'undefined') {
      try { localStorage.removeItem('planet-sim-felled-' + this.fp); } catch {}
    }
  }

  // Find the closest standing tree trunk intersected by ray (origin `camPos`, unit dir `rayDir`) within `maxDist`.
  findAimedTree(camPos, rayDir, maxDist = 4.8) {
    const shown = this.terrain.shown;
    if (!shown) return null;
    let best = null, bestD = maxDist;
    for (let ni = 0; ni < shown.length; ni++) {
      const node = shown[ni];
      if (!node.plants || !node.plants.n) continue;
      const s = node.size;
      if (camPos.x < node.ox - maxDist - 6 || camPos.x > node.ox + s + maxDist + 6 ||
          camPos.y < node.oy - maxDist - 6 || camPos.y > node.oy + s + maxDist + 6 ||
          camPos.z < node.oz - maxDist - 6 || camPos.z > node.oz + s + maxDist + 6) continue;
      const pl = node.plants, M = pl.mat, ty = pl.type, fm = pl.form, C = pl.col;
      for (let i = 0; i < pl.n; i++) {
        const T = TYPES[ty[i]];
        if (!T || !T.tree || T.H <= 2.2) continue;
        const o = i * 16;
        const bx = node.ox + M[o + 12], by = node.oy + M[o + 13], bz = node.oz + M[o + 14];
        const dx = bx - camPos.x, dy = by - camPos.y, dz = bz - camPos.z;
        if (dx * dx + dy * dy + dz * dz > (maxDist + 6) * (maxDist + 6)) continue;
        if (this.felledKeys.has(this.treeKey(bx, by, bz))) continue;
        // Local up & trunk segment from base to 4.5 m up trunk
        const br = Math.hypot(bx, by, bz) || 1;
        const ux = bx / br, uy = by / br, uz = bz / br;
        // Project ray against vertical trunk cylinder
        const along = dx * rayDir.x + dy * rayDir.y + dz * rayDir.z;
        if (along < 0.4 || along > bestD) continue;
        const px = camPos.x + rayDir.x * along - bx;
        const py = camPos.y + rayDir.y * along - by;
        const pz = camPos.z + rayDir.z * along - bz;
        const hOnTrunk = px * ux + py * uy + pz * uz;
        if (hOnTrunk < -0.5 || hOnTrunk > Math.min(T.H * 0.65, 5.0)) continue;
        const tx = px - ux * hOnTrunk, ty2 = py - uy * hOnTrunk, tz = pz - uz * hOnTrunk;
        const sw = Math.hypot(M[o], M[o + 1], M[o + 2]);
        const trunkR = Math.max(0.32, Math.min(1.4, sw * (0.045 * T.H + 0.14)));
        if (tx * tx + ty2 * ty2 + tz * tz <= trunkR * trunkR) {
          bestD = along;
          best = {
            node, idx: i, typeId: ty[i], form: fm[i], T,
            mat: M.subarray(o, o + 16),
            col: [C[i * 3], C[i * 3 + 1], C[i * 3 + 2]],
            basePos: new THREE.Vector3(bx, by, bz),
            dist: along,
            trunkR,
          };
        }
      }
    }
    return best;
  }

  // Check if a terrain dig (`center`, `radius`) undermined any standing trees and make them tumble!
  checkUndermined(center, radius) {
    const shown = this.terrain.shown;
    if (!shown) return 0;
    const rad = typeof radius === 'object' ? Math.max(radius.x, radius.y, radius.z) : radius;
    const reach = rad + 1.35;
    const r2 = reach * reach;
    let count = 0;

    for (let ni = 0; ni < shown.length; ni++) {
      const node = shown[ni];
      if (!node.plants || !node.plants.n) continue;
      const s = node.size;
      if (center.x < node.ox - reach - 4 || center.x > node.ox + s + reach + 4 ||
          center.y < node.oy - reach - 4 || center.y > node.oy + s + reach + 4 ||
          center.z < node.oz - reach - 4 || center.z > node.oz + s + reach + 4) continue;
      const pl = node.plants, M = pl.mat, ty = pl.type, fm = pl.form, C = pl.col;
      for (let i = 0; i < pl.n; i++) {
        const T = TYPES[ty[i]];
        if (!T || !T.tree || T.H <= 1.8) continue;
        const o = i * 16;
        const bx = node.ox + M[o + 12], by = node.oy + M[o + 13], bz = node.oz + M[o + 14];
        const dx = bx - center.x, dy = by - center.y, dz = bz - center.z;
        if (dx * dx + dy * dy + dz * dz > r2) continue;
        if (this.felledKeys.has(this.treeKey(bx, by, bz))) continue;

        const basePos = new THREE.Vector3(bx, by, bz);
        const u = basePos.clone().normalize();
        const curH = this.terrain.groundHeight(u.x, u.y, u.z);
        const origR = basePos.length();
        const drop = origR - (R + curH);
        // Trigger if roots were directly carved or ground dropped > 0.30 m beneath the trunk
        if (drop > 0.25 || dx * dx + dy * dy + dz * dz < (rad + 0.55) ** 2) {
          // Tip toward the dug pit!
          const fallDir = new THREE.Vector3(center.x - bx, center.y - by, center.z - bz);
          fallDir.addScaledVector(u, -fallDir.dot(u));
          if (fallDir.lengthSq() < 1e-4) fallDir.set(1, 0, 0).addScaledVector(u, -u.x);
          fallDir.normalize();
          this.fellTree({
            node, idx: i, typeId: ty[i], form: fm[i], T,
            mat: M.subarray(o, o + 16),
            col: [C[i * 3], C[i * 3 + 1], C[i * 3 + 2]],
            basePos,
            trunkR: Math.max(0.22, Math.hypot(M[o], M[o + 1], M[o + 2]) * 0.28),
          }, fallDir, { leaveStump: false, dropTarget: -Math.min(2.2, Math.max(0.2, drop)) });
          count++;
        }
      }
    }
    return count;
  }

  // Detach a standing tree and spawn its real tumbling 3D mesh.
  fellTree(treeInfo, fallDirIn, opts = {}) {
    const { basePos, mat, typeId, form, T, col, idx, trunkR } = treeInfo;
    const key = this.treeKey(basePos.x, basePos.y, basePos.z);
    if (this.felledKeys.has(key)) return null;

    this.felledKeys.add(key);
    this.felledZones.push({ x: basePos.x, y: basePos.y, z: basePos.z, r2: 0.9 * 0.9 });
    this.syncFelled();
    this.save();

    // Extract original tree rotation & scale from its instanced 4x4 matrix
    _m4.fromArray(mat);
    _m4.decompose(_pos, _quat, _scl);
    const height = Math.max(3.0, (T.H || 10) * _scl.y);

    // Local planet up & tangent fall direction
    const U = basePos.clone().normalize();
    const fallDir = fallDirIn ? fallDirIn.clone() : new THREE.Vector3(1, 0, 0);
    fallDir.addScaledVector(U, -fallDir.dot(U));
    if (fallDir.lengthSq() < 1e-6) fallDir.set(0, 0, 1).addScaledVector(U, -U.z);
    fallDir.normalize();
    const hingeAxis = _hinge.crossVectors(U, fallDir).normalize().clone();

    // Sample terrain height where the mid-trunk will land so it rests flush on slopes/pits
    const landPt = basePos.clone().addScaledVector(fallDir, height * 0.52);
    const landU = landPt.clone().normalize();
    const landH = this.terrain.groundHeight(landU.x, landU.y, landU.z);
    const baseH = basePos.length() - R;
    const slopeTilt = Math.atan2(baseH - landH, height * 0.52);
    const targetAngle = Math.max(0.65, Math.min(Math.PI * 0.62, Math.PI * 0.48 + slopeTilt * 0.85));

    // Build real 3D mesh clone from plants.js active species model
    const pivot = new THREE.Group();
    const treeNode = new THREE.Group();
    treeNode.quaternion.copy(_quat);
    treeNode.scale.copy(_scl);

    const plants = this.terrain.plants;
    let built = false;
    if (plants && typeof plants.model === 'function') {
      const m = plants.model(typeId, idx % 3, form);
      const own = m && m.glb && !m.glb.tinted;
      if (m && m.bark && m.bark.mesh && m.bark.mesh.geometry) {
        const bMat = m.bark.mesh.material.clone();
        if (!own && plants.barkCol && plants.barkCol[typeId]) {
          const bc = plants.barkCol[typeId];
          bMat.color = new THREE.Color(bc[0], bc[1], bc[2]);
        }
        const bMesh = new THREE.Mesh(m.bark.mesh.geometry, bMat);
        bMesh.castShadow = true; bMesh.receiveShadow = true;
        treeNode.add(bMesh);
        built = true;
      }
      if (m && m.leaf && m.leaf.mesh && m.leaf.mesh.geometry) {
        const lMat = m.leaf.mesh.material.clone();
        if (col) {
          if (own && plants.leafLin3 && plants.leafLin3[typeId]) {
            const L = plants.leafLin3[typeId];
            lMat.color = new THREE.Color(col[0] / L[0], col[1] / L[1], col[2] / L[2]);
          } else {
            lMat.color = new THREE.Color(col[0], col[1], col[2]);
          }
        }
        const lMesh = new THREE.Mesh(m.leaf.mesh.geometry, lMat);
        lMesh.castShadow = true; lMesh.receiveShadow = true;
        treeNode.add(lMesh);
      }
    }
    if (!built) {
      // Fallback tapered trunk + leafy crown if species model hasn't finished streaming
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.34, T.H || 8, 8).translate(0, (T.H || 8) * 0.5, 0), this.stumpMat);
      tr.castShadow = true;
      treeNode.add(tr);
    }

    pivot.add(treeNode);
    this.root.add(pivot);

    // Optional cut tree stump left in the ground when chopped (not when dug out)
    let stump = null;
    if (opts.leaveStump !== false) {
      stump = new THREE.Mesh(this.stumpGeo, this.stumpMat);
      const rSt = Math.max(0.18, Math.min(0.65, (trunkR || 0.28) * 0.85));
      stump.scale.set(rSt, 1.0, rSt);
      stump.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), U);
      stump.castShadow = true; stump.receiveShadow = true;
      this.root.add(stump);
    }

    const entry = {
      pivot, treeNode, stump,
      basePos: basePos.clone(),
      U, fallDir, hingeAxis,
      baseQuat: _quat.clone(),
      height,
      angle: 0.04,
      angVel: 0.14,
      targetAngle,
      dropOffset: 0,
      dropTarget: opts.dropTarget || 0,
      dropVel: 0,
      bounces: 0,
      settled: false,
      justHit: false,
      timberYield: Math.max(1, Math.round(height * 0.35)),
      species: T.name || 'Tree',
    };
    this.active.push(entry);
    // Keep at most 48 fallen trees in active scene memory
    if (this.active.length > 48) {
      const old = this.active.shift();
      this.root.remove(old.pivot);
      if (old.stump) this.root.remove(old.stump);
    }
    return entry;
  }

  update(camPos, dt) {
    if (!this.active.length) return;
    const stepDt = Math.min(0.05, Math.max(0.001, dt));
    for (let i = 0; i < this.active.length; i++) {
      const t = this.active[i];
      if (!t.settled) {
        stepTreeFall(t, stepDt);
        if (t.justHit) {
          const d = t.basePos.distanceTo(camPos);
          if (d < 24) this.impactShake = Math.max(this.impactShake, (1 - d / 24) * 0.45);
        }
      }
      const dx = t.basePos.x + t.U.x * t.dropOffset - camPos.x;
      const dy = t.basePos.y + t.U.y * t.dropOffset - camPos.y;
      const dz = t.basePos.z + t.U.z * t.dropOffset - camPos.z;
      const far = dx * dx + dy * dy + dz * dz > 1800 * 1800;
      t.pivot.visible = !far;
      if (!far) {
        t.pivot.position.set(dx, dy, dz);
        _qTilt.setFromAxisAngle(t.hingeAxis, t.angle);
        t.pivot.quaternion.copy(_qTilt);
      }
      if (t.stump) {
        t.stump.visible = !far;
        if (!far) t.stump.position.set(t.basePos.x - camPos.x, t.basePos.y - camPos.y, t.basePos.z - camPos.z);
      }
    }
    if (this.impactShake > 0.002) this.impactShake *= Math.exp(-stepDt * 6.0);
    else this.impactShake = 0;
  }
}
