// Dynamic physics-animated falling/tumbling trees when felled or dug under.
// Detaches the exact instanced tree from plants.js, clones its real 3D species
// bark + leaf meshes, and tips/bounces it smoothly onto the local terrain slope
// under planet gravity (7.8 m/s^2).

import * as THREE from 'three';
import { TYPES } from './placement.js';
import { R } from './planet.js';
import { stepTreeFall } from './realismmath.js';
export { stepTreeFall };

const _m4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scl = new THREE.Vector3();
const _hinge = new THREE.Vector3();
const _qTilt = new THREE.Quaternion();

// Procedural cut-timber growth-ring cap texture for realistic felled tree stumps
function makeCutWoodTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#c89f6d';
  g.fillRect(0, 0, 128, 128);
  // Concentric growth rings + slightly darker heartwood center
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, '#966b41');
  grad.addColorStop(0.55, '#c79c68');
  grad.addColorStop(0.9, '#dfc092');
  grad.addColorStop(1, '#5d432c');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(92, 58, 28, 0.32)';
  g.lineWidth = 1.4;
  for (let r = 8; r < 60; r += 6) {
    g.beginPath();
    g.arc(64, 64, r, 0, Math.PI * 2);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Measure the true base trunk radius from a species' bark BufferGeometry (vertices near y = 0..1.4)
const _baseRadiusCache = new WeakMap();
function measureBaseTrunkRadius(geo) {
  if (!geo || !geo.attributes || !geo.attributes.position) return 0;
  if (_baseRadiusCache.has(geo)) return _baseRadiusCache.get(geo);
  const pos = geo.attributes.position;
  let sumR = 0, cnt = 0, maxR = 0;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y >= 0.18 && y <= 1.05) {
      const r = Math.hypot(pos.getX(i), pos.getZ(i));
      if (r > 0.02 && r < 2.0) {
        sumR += r; cnt++;
        if (r > maxR) maxR = r;
      }
    }
  }
  const rad = cnt > 0 ? (sumR / cnt) * 0.88 : 0;
  _baseRadiusCache.set(geo, rad);
  return rad;
}

// Horizontal tangent distance squared + radial height difference between planet-centred points A and B
function tangentDistSq(ax, ay, az, bx, by, bz) {
  const dx = ax - bx, dy = ay - by, dz = az - bz;
  const bl = Math.hypot(bx, by, bz) || 1;
  const rad = (dx * bx + dy * by + dz * bz) / bl;
  return { t2: Math.max(0, dx * dx + dy * dy + dz * dz - rad * rad), rad };
}

export class FallingTrees {
  constructor(scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.active = [];        // live falling + settled fallen trees
    this.felledKeys = new Set();
    this.felledZones = [];   // synced to terrain.plants.felledZones & collision.js (column-matched!)
    // Unit-radius (r=1) open-ended bark cylinder + separate cut-wood top disc so stump matches exact trunk radius 1:1
    this.stumpSideGeo = new THREE.CylinderGeometry(0.96, 1.12, 0.65, 11, 1, true);
    this.stumpSideGeo.translate(0, 0.08, 0); // extends -0.245 m into ground, +0.405 m above ground
    this.stumpCapGeo = new THREE.CircleGeometry(0.96, 11);
    this.stumpCapGeo.rotateX(-Math.PI / 2);
    this.stumpCapGeo.translate(0, 0.405, 0);
    this.stumpFallbackBark = new THREE.MeshLambertMaterial({ color: 0x624b36 });
    this.stumpCapMat = new THREE.MeshLambertMaterial({ map: makeCutWoodTexture(), color: 0xead4b2 });
    this.impactShake = 0;
    this.fp = null;
  }

  // Horizontal grid key on the sphere (~0.75 m buckets) so height changes from digging don't change a tree's identity
  treeKey(x, y, z) {
    const l = Math.hypot(x, y, z) || 1;
    const ux = (x / l) * R, uy = (y / l) * R, uz = (z / l) * R;
    return `${Math.round(ux * 1.33)},${Math.round(uy * 1.33)},${Math.round(uz * 1.33)}`;
  }

  isFelled(x, y, z) {
    if (this.felledKeys.has(this.treeKey(x, y, z))) return true;
    for (let i = 0; i < this.felledZones.length; i++) {
      const f = this.felledZones[i];
      const { t2, rad } = tangentDistSq(x, y, z, f.x, f.y, f.z);
      if (t2 < f.r2 && Math.abs(rad) < 18) return true;
    }
    return false;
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
        this.felledZones.push({ x: z.x, y: z.y, z: z.z, r2: 1.25 * 1.25 });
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

  // Snapshot standing trees within horizontal tangent radius `horizRadius` of `center`
  // (called BEFORE ModifyTerrain so we know their original bases before chunks remesh!).
  // Uses `terrain.plantShown` because 0.5 m chunks host their trees on their 1 m parent chunks.
  findTreesNear(center, horizRadius = 3.2) {
    const shown = this.terrain.plantShown || (this.terrain.plants && this.terrain.plants.shown) || this.terrain.shown;
    if (!shown) return [];
    const r2 = horizRadius * horizRadius;
    const out = [];
    const seen = new Set();
    for (let ni = 0; ni < shown.length; ni++) {
      const node = shown[ni];
      if (!node.plants || !node.plants.n) continue;
      const s = node.size;
      if (center.x < node.ox - horizRadius - 8 || center.x > node.ox + s + horizRadius + 8 ||
          center.y < node.oy - horizRadius - 8 || center.y > node.oy + s + horizRadius + 8 ||
          center.z < node.oz - horizRadius - 8 || center.z > node.oz + s + horizRadius + 8) continue;
      const pl = node.plants, M = pl.mat, ty = pl.type, fm = pl.form, C = pl.col;
      for (let i = 0; i < pl.n; i++) {
        const T = TYPES[ty[i]];
        if (!T || !T.tree || T.H <= 1.8) continue;
        const o = i * 16;
        const bx = node.ox + M[o + 12], by = node.oy + M[o + 13], bz = node.oz + M[o + 14];
        const { t2, rad } = tangentDistSq(bx, by, bz, center.x, center.y, center.z);
        if (t2 > r2 || Math.abs(rad) > 8.0) continue;
        const key = this.treeKey(bx, by, bz);
        if (seen.has(key) || this.isFelled(bx, by, bz)) continue;
        seen.add(key);
        out.push({
          node, idx: i, typeId: ty[i], form: fm[i], T,
          mat: Float32Array.from(M.subarray(o, o + 16)),
          col: [C[i * 3], C[i * 3 + 1], C[i * 3 + 2]],
          basePos: new THREE.Vector3(bx, by, bz),
          horizDist: Math.sqrt(t2),
        });
      }
    }
    return out;
  }

  // Find the closest standing tree trunk intersected by ray (origin `camPos`, unit dir `rayDir`) within `maxDist`.
  findAimedTree(camPos, rayDir, maxDist = 4.8) {
    const shown = this.terrain.plantShown || (this.terrain.plants && this.terrain.plants.shown) || this.terrain.shown;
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
        if (this.isFelled(bx, by, bz)) continue;
        const br = Math.hypot(bx, by, bz) || 1;
        const ux = bx / br, uy = by / br, uz = bz / br;
        const along = dx * rayDir.x + dy * rayDir.y + dz * rayDir.z;
        if (along < 0.4 || along > bestD) continue;
        const px = camPos.x + rayDir.x * along - bx;
        const py = camPos.y + rayDir.y * along - by;
        const pz = camPos.z + rayDir.z * along - bz;
        const hOnTrunk = px * ux + py * uy + pz * uz;
        if (hOnTrunk < -2.5 || hOnTrunk > Math.min(T.H * 0.75, 12.0)) continue;
        const tx = px - ux * hOnTrunk, ty2 = py - uy * hOnTrunk, tz = pz - uz * hOnTrunk;
        const sw = Math.hypot(M[o], M[o + 1], M[o + 2]);
        // Generous aim-assist cylinder so slender birches are easy to target (separate from visual stump radius!)
        const aimR = Math.max(0.42, Math.min(1.25, sw * (0.04 * T.H + 0.16)));
        if (tx * tx + ty2 * ty2 + tz * tz <= aimR * aimR) {
          bestD = along;
          best = {
            node, idx: i, typeId: ty[i], form: fm[i], T,
            mat: Float32Array.from(M.subarray(o, o + 16)),
            col: [C[i * 3], C[i * 3 + 1], C[i * 3 + 2]],
            basePos: new THREE.Vector3(bx, by, bz),
            dist: along,
          };
        }
      }
    }
    return best;
  }

  // Check if a terrain dig (`center`, `radius`) undermined any standing trees and make them tumble!
  // Accepts optional `preTrees` captured right before ModifyTerrain so chunk remeshing can never drop a tree upright.
  checkUndermined(center, radius, preTrees = null) {
    const rad = typeof radius === 'object' ? Math.max(radius.x, radius.y, radius.z) : radius;
    const searchR = rad + 1.85;
    const list = preTrees && preTrees.length ? preTrees : this.findTreesNear(center, searchR);
    let count = 0;

    for (let k = 0; k < list.length; k++) {
      const tr = list[k];
      const basePos = tr.basePos;
      if (this.isFelled(basePos.x, basePos.y, basePos.z)) continue;

      const u = basePos.clone().normalize();
      const origH = basePos.length() - R;
      const curH = this.terrain.groundHeight(u.x, u.y, u.z);
      const centerDrop = origH - curH;

      // Also check root-ring support (0.75 m out in 4 tangent directions around the trunk)
      const tX = new THREE.Vector3(Math.abs(u.y) < 0.9 ? 0 : 1, Math.abs(u.y) < 0.9 ? 1 : 0, 0).cross(u).normalize();
      const tZ = new THREE.Vector3().crossVectors(u, tX).normalize();
      let maxRingDrop = centerDrop, deepestDir = null;
      const probe = new THREE.Vector3();
      for (const [cx, cz] of [[0.75, 0], [-0.75, 0], [0, 0.75], [0, -0.75]]) {
        probe.copy(basePos).addScaledVector(tX, cx).addScaledVector(tZ, cz);
        const pu = probe.clone().normalize();
        const ph = this.terrain.groundHeight(pu.x, pu.y, pu.z);
        const dr = origH - ph;
        if (dr > maxRingDrop) {
          maxRingDrop = dr;
          deepestDir = new THREE.Vector3().addScaledVector(tX, cx).addScaledVector(tZ, cz).normalize();
        }
      }

      // Tip & tumble if dig directly cuts roots (<= rad + 0.95 m horizontally) OR ground dropped >= 0.22 m under trunk/roots
      if (tr.horizDist <= rad + 0.95 || centerDrop >= 0.20 || maxRingDrop >= 0.55) {
        const fallDir = new THREE.Vector3(center.x - basePos.x, center.y - basePos.y, center.z - basePos.z);
        fallDir.addScaledVector(u, -fallDir.dot(u));
        if (fallDir.lengthSq() < 0.04 && deepestDir) fallDir.copy(deepestDir);
        if (fallDir.lengthSq() < 1e-4) fallDir.copy(tX);
        fallDir.normalize();
        this.fellTree(tr, fallDir, {
          leaveStump: false,
          dropTarget: -Math.min(3.5, Math.max(0.25, centerDrop)),
        });
        count++;
      }
    }
    return count;
  }

  // Detach a standing tree and spawn its real tumbling 3D mesh.
  fellTree(treeInfo, fallDirIn, opts = {}) {
    const { basePos, mat, typeId, form, T, col, idx } = treeInfo;
    if (this.isFelled(basePos.x, basePos.y, basePos.z)) return null;

    const key = this.treeKey(basePos.x, basePos.y, basePos.z);
    this.felledKeys.add(key);
    this.felledZones.push({ x: basePos.x, y: basePos.y, z: basePos.z, r2: 1.25 * 1.25 });
    this.syncFelled();
    this.save();

    // Extract original tree rotation & scale from its instanced 4x4 matrix
    _m4.fromArray(mat);
    _m4.decompose(_pos, _quat, _scl);
    // True world height (avoid double-multiplying T.H when placement already scaled M to T.H)
    const height = Math.max(3.5, Math.min(42, (T.H || 10) * Math.min(1.35, Math.max(0.65, _scl.y))));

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
    const targetAngle = Math.max(0.65, Math.min(Math.PI * 0.65, Math.PI * 0.48 + slopeTilt * 0.85));

    // Build real 3D mesh clone from plants.js active species model & measure exact visual trunk radius
    const pivot = new THREE.Group();
    const treeNode = new THREE.Group();
    treeNode.quaternion.copy(_quat);
    treeNode.scale.copy(_scl);

    const plants = this.terrain.plants;
    let built = false;
    let stumpBarkMat = this.stumpFallbackBark;
    let measuredRad = 0;

    if (plants && typeof plants.model === 'function') {
      const m = plants.model(typeId, idx % 3, form);
      const own = m && m.glb && !m.glb.tinted;
      if (m && m.bark && m.bark.mesh && m.bark.mesh.geometry) {
        const bMat = m.bark.mesh.material.clone();
        if (!own && plants.barkCol && plants.barkCol[typeId]) {
          const bc = plants.barkCol[typeId];
          bMat.color = new THREE.Color(bc[0], bc[1], bc[2]);
        }
        stumpBarkMat = bMat;
        measuredRad = measureBaseTrunkRadius(m.bark.mesh.geometry) * Math.max(_scl.x, _scl.z);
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
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.24, T.H || 8, 8).translate(0, (T.H || 8) * 0.5, 0), this.stumpFallbackBark);
      tr.castShadow = true;
      treeNode.add(tr);
    }

    pivot.add(treeNode);
    this.root.add(pivot);

    // Realistic cut stump matching the exact 1:1 trunk radius of the felled tree (only when chopped, not dug out!)
    const stumpPos = basePos.clone();
    let stump = null;
    if (opts.leaveStump !== false) {
      const fallbackRad = Math.max(0.08, Math.min(0.42, Math.max(_scl.x, _scl.z) * (0.014 * (T.H || 8) + 0.045)));
      const exactR = measuredRad > 0.04 ? Math.min(0.55, measuredRad) : fallbackRad;
      stump = new THREE.Group();
      const side = new THREE.Mesh(this.stumpSideGeo, stumpBarkMat);
      const cap = new THREE.Mesh(this.stumpCapGeo, this.stumpCapMat);
      side.castShadow = true; side.receiveShadow = true;
      cap.castShadow = true; cap.receiveShadow = true;
      stump.add(side, cap);
      stump.scale.set(exactR, 1.0, exactR);
      stump.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), U);
      this.root.add(stump);
      // Offset felled trunk pivot slightly past the cut stump so the clean growth-ring top stays visible!
      basePos.addScaledVector(U, 0.36).addScaledVector(fallDir, exactR * 1.15);
    }

    const entry = {
      pivot, treeNode, stump, stumpPos,
      basePos: basePos.clone(),
      U, fallDir, hingeAxis,
      baseQuat: _quat.clone(),
      height,
      angle: 0.05,
      angVel: 0.22,
      targetAngle,
      dropOffset: 0,
      dropTarget: opts.dropTarget || 0,
      dropVel: 0,
      bounces: 0,
      settled: false,
      justHit: false,
      timberYield: Math.max(1, Math.round(height * 0.35)),
      species: T.name || 'Tree',
      stumpRadius: stump ? stump.scale.x : 0,
    };
    this.active.push(entry);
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
          if (this.onImpact && d < 34) this.onImpact(d);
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
        if (!far) t.stump.position.set(t.stumpPos.x - camPos.x, t.stumpPos.y - camPos.y, t.stumpPos.z - camPos.z);
      }
    }
    if (this.impactShake > 0.002) this.impactShake *= Math.exp(-stepDt * 6.0);
    else this.impactShake = 0;
  }
}
