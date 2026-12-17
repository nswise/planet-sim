// Full-sphere player collision and asset hitboxes (trees, rocks, boulders, and
// modular world structures). Works purely in planet-centred metres and the
// local up direction U — zero flat-world assumptions.

import { TYPES } from './placement.js';
import { SH, PATCH_ROUND } from './rockplace.js';
import { NEAR_LEVEL } from './lod.js';

export const PLAYER_R = 0.42;   // m: player body radius
export const EYE_H = 1.7;       // m: eye height above feet
export const HEAD_CLEAR = 0.18; // m: top of head above eye
export const STEP_UP = 0.58;    // m: max ledge / step / low rock height the player steps onto

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// Resolve player position `pos` (Vector3, eye position in planet-centred metres)
// against nearby trees, boulders, and placed world objects.
// Returns { floorR, ceilR, hitCount } where floorR / ceilR are radial limits (m from planet centre).
export function resolveAssetCollisions(pos, U, terrain, worldObjects, baseFloorR, fallingTrees = null) {
  let floorR = baseFloorR;
  let ceilR = Infinity;
  let hitCount = 0;
  let sheltered = false;

  const shown = terrain.shown;
  const px0 = pos.x, py0 = pos.y, pz0 = pos.z;

  // Gather nearby placed world objects once
  const objs = worldObjects ? worldObjects.near(pos, 32) : null;

  // Two passes prevent corner penetration when wedged between two trees or walls
  for (let pass = 0; pass < 2; pass++) {
    const curR = pos.length();
    const feetR = curR - EYE_H;
    const headR = curR + HEAD_CLEAR;

    // 1. Modular world structures (oriented boxes, doorways, floors, stairs, pillars, monoliths)
    if (objs && objs.length) {
      for (let oi = 0; oi < objs.length; oi++) {
        const inst = objs[oi];
        const cols = inst.colliders;
        if (!cols || !cols.length) continue;
        const sc = inst.scale || 1;
        const ox = inst.pos.x, oy = inst.pos.y, oz = inst.pos.z;
        const dx = pos.x - ox, dy = pos.y - oy, dz = pos.z - oz;
        // Project into object's local frame (right = +X, up = +Y, fwd = +Z)
        const rx = inst.right.x, ry = inst.right.y, rz = inst.right.z;
        const ux = inst.up.x, uy = inst.up.y, uz = inst.up.z;
        const fx = inst.fwd.x, fy = inst.fwd.y, fz = inst.fwd.z;
        let lx = (dx * rx + dy * ry + dz * rz) / sc;
        let ly = (dx * ux + dy * uy + dz * uz) / sc; // eye height in local Y
        let lz = (dx * fx + dy * fy + dz * fz) / sc;
        const fY = ly - EYE_H / sc;
        const hY = ly + HEAD_CLEAR / sc;
        const pr = PLAYER_R / sc;
        const step = STEP_UP / sc;
        const objBaseR = inst.baseR;

        for (let ci = 0; ci < cols.length; ci++) {
          const c = cols[ci];
          // Skip closed-door / gate colliders once the door is swung open!
          if ((c.isDoor || inst.isGate) && inst.doorOpen) continue;
          if (c.type === 'box') {
            const x0 = c.min[0], y0 = c.min[1], z0 = c.min[2];
            const x1 = c.max[0], y1 = c.max[1], z1 = c.max[2];
            const cx = clamp(lx, x0, x1);
            const cz = clamp(lz, z0, z1);
            const ex = lx - cx, ez = lz - cz;
            const d2 = ex * ex + ez * ez;
            if (d2 >= pr * pr) continue;
            // Check walkable top surface (foundations, floors, steps, roofs, crates)
            if (c.walkable !== false && fY >= y1 - step && fY <= y1 + 0.5 / sc) {
              const topR = objBaseR + y1 * sc + EYE_H;
              if (topR > floorR) floorR = topR;
              continue;
            }
            // Check ceiling (doorway lintel, roof underside, tall hall ceilings)
            if (fY < y0 && hY <= y1) {
              if (y0 - hY < 14 / sc && (x1 - x0) * (z1 - z0) >= 2.2) sheltered = true;
              if (hY >= y0 - 0.6 / sc) {
                const cR = objBaseR + y0 * sc - HEAD_CLEAR;
                if (cR < ceilR) ceilR = cR;
              }
            }
            // Horizontal solid pushout
            if (hY <= y0 + 0.04 / sc || fY >= y1 - 0.04 / sc) continue;
            let pushX = 0, pushZ = 0;
            if (d2 > 1e-8) {
              const d = Math.sqrt(d2);
              const pen = (pr - d) * sc;
              pushX = (ex / d) * pen;
              pushZ = (ez / d) * pen;
            } else {
              // Inside box XZ: push out along nearest wall face
              const dL = lx - x0, dR = x1 - lx, dB = lz - z0, dF = z1 - lz;
              const m = Math.min(dL, dR, dB, dF);
              if (m === dL) pushX = -(dL + pr) * sc;
              else if (m === dR) pushX = (dR + pr) * sc;
              else if (m === dB) pushZ = -(dB + pr) * sc;
              else pushZ = (dF + pr) * sc;
            }
            pos.x += rx * pushX + fx * pushZ;
            pos.y += ry * pushX + fy * pushZ;
            pos.z += rz * pushX + fz * pushZ;
            lx += pushX / sc; lz += pushZ / sc;
            hitCount++;
          } else if (c.type === 'cyl') {
            const cx = c.pos[0], cy = c.pos[1], cz = c.pos[2];
            const cr = c.r, y0 = cy, y1 = cy + c.h;
            const ex = lx - cx, ez = lz - cz;
            const d2 = ex * ex + ez * ez;
            const rr = cr + pr;
            if (d2 >= rr * rr) continue;
            if (c.walkable !== false && fY >= y1 - step && fY <= y1 + 0.5 / sc) {
              const topR = objBaseR + y1 * sc + EYE_H;
              if (topR > floorR) floorR = topR;
              continue;
            }
            if (hY <= y0 + 0.04 / sc || fY >= y1 - 0.04 / sc) continue;
            const d = Math.sqrt(d2) || 1e-4;
            const pen = (rr - d) * sc;
            const pushX = (ex / d) * pen, pushZ = (ez / d) * pen;
            pos.x += rx * pushX + fx * pushZ;
            pos.y += ry * pushX + fy * pushZ;
            pos.z += rz * pushX + fz * pushZ;
            lx += pushX / sc; lz += pushZ / sc;
            hitCount++;
          }
        }
      }
    }

    // 2a. Tree trunk cylinder hitboxes (stored on 1 m parent chunks in terrain.plantShown when 0.5 m chunks are active!)
    const plantChunks = terrain.plantShown || (terrain.plants && terrain.plants.shown) || shown;
    for (let ni = 0; ni < plantChunks.length; ni++) {
      const node = plantChunks[ni];
      if (node.l > NEAR_LEVEL) continue;
      const s = node.size;
      if (px0 < node.ox - 14 || px0 > node.ox + s + 14 ||
          py0 < node.oy - 14 || py0 > node.oy + s + 14 ||
          pz0 < node.oz - 14 || pz0 > node.oz + s + 14) continue;
      const pl = node.plants;
      if (pl && pl.n) {
        const M = pl.mat, ty = pl.type;
        const czList = terrain.plants ? terrain.plants.clearZones : null;
        const fzList = terrain.plants ? terrain.plants.felledZones : null;
        for (let i = 0; i < pl.n; i++) {
          const T = TYPES[ty[i]];
          if (!T || !T.tree || T.H <= 2) continue; // walk freely through grass, ferns & soft shrubs
          const o = i * 16;
          const bx = node.ox + M[o + 12], by = node.oy + M[o + 13], bz = node.oz + M[o + 14];
          const dx = pos.x - bx, dy = pos.y - by, dz = pos.z - bz;
          if (dx * dx + dy * dy + dz * dz > 16 * 16) continue;
          // Skip trees cleared by a placed structure or already felled/undermined
          let cleared = false;
          if (czList && czList.length) {
            for (let z = 0; z < czList.length; z++) {
              const cx = bx - czList[z].x, cy = by - czList[z].y, cz = bz - czList[z].z;
              if (cx * cx + cy * cy + cz * cz < czList[z].r2) { cleared = true; break; }
            }
          }
          if (!cleared && fzList && fzList.length) {
            for (let z = 0; z < fzList.length; z++) {
              const cx = bx - fzList[z].x, cy = by - fzList[z].y, cz = bz - fzList[z].z;
              const d2 = cx * cx + cy * cy + cz * cz;
              if (d2 > 340) continue;
              const fl = Math.hypot(fzList[z].x, fzList[z].y, fzList[z].z) || 1;
              const rad = (cx * fzList[z].x + cy * fzList[z].y + cz * fzList[z].z) / fl;
              if (Math.abs(rad) < 18 && d2 - rad * rad < fzList[z].r2) { cleared = true; break; }
            }
          }
          if (cleared) continue;
          // Separate tangent offset from radial height difference along local U
          const hDiff = dx * U.x + dy * U.y + dz * U.z; // eye height relative to tree base
          const sw = Math.hypot(M[o], M[o + 1], M[o + 2]);
          const sh = Math.hypot(M[o + 4], M[o + 5], M[o + 6]);
          const trunkH = T.H * sh * 0.72;
          if (hDiff - EYE_H > trunkH || hDiff + HEAD_CLEAR < -0.5) continue;
          const trunkR = clamp(sw * (0.036 * T.H + 0.065) * (T.special ? 1.45 : 1.0), 0.16, 1.35);
          const tx = dx - U.x * hDiff, ty2 = dy - U.y * hDiff, tz = dz - U.z * hDiff;
          const d2 = tx * tx + ty2 * ty2 + tz * tz;
          const rr = trunkR + PLAYER_R;
          if (d2 >= rr * rr) continue;
          const d = Math.sqrt(d2) || 1e-4;
          const pen = rr - d;
          pos.x += (tx / d) * pen;
          pos.y += (ty2 / d) * pen;
          pos.z += (tz / d) * pen;
          hitCount++;
        }
      }
    }

    // 2b. Stones, boulders & great rocks in nearby fine chunks (0.5 m chunks hold their own rocks)
    for (let ni = 0; ni < shown.length; ni++) {
      const node = shown[ni];
      if (node.l > NEAR_LEVEL) continue;
      // Fast AABB reject against chunk box expanded by 14 m
      const s = node.size;
      if (px0 < node.ox - 14 || px0 > node.ox + s + 14 ||
          py0 < node.oy - 14 || py0 > node.oy + s + 14 ||
          pz0 < node.oz - 14 || pz0 > node.oz + s + 14) continue;

      // 2b. Stones, boulders, great boulders & sea stacks
      const rk = node.rocks;
      if (rk && rk.n) {
        const M = rk.mat, cls = rk.cls, sz = rk.size, shArr = rk.shape;
        const czList = terrain.rocks ? terrain.rocks.clearZones : null;
        for (let i = 0; i < rk.n; i++) {
          if (cls[i] === 0 || shArr[i] >= PATCH_ROUND) continue; // walk over pebbles
          const size = sz[i];
          if (size < 0.45) continue;
          const o = i * 16;
          const bx = node.ox + M[o + 12], by = node.oy + M[o + 13], bz = node.oz + M[o + 14];
          const dx = pos.x - bx, dy = pos.y - by, dz = pos.z - bz;
          const maxRange = size * 1.6 + 2.5;
          if (dx * dx + dy * dy + dz * dz > maxRange * maxRange) continue;
          if (czList && czList.length) {
            let cleared = false;
            for (let z = 0; z < czList.length; z++) {
              const cx = bx - czList[z].x, cy = by - czList[z].y, cz = bz - czList[z].z;
              if (cx * cx + cy * cy + cz * cz < czList[z].r2) { cleared = true; break; }
            }
            if (cleared) continue;
          }
          const shape = shArr[i];
          const radH = size * (shape === SH.BLOCK_LONG ? 0.52 : 0.44);
          const halfY = size * (shape === SH.STACK ? 1.45 : shape === SH.SLAB ? 0.22 : shape === SH.SLAB_THICK ? 0.34 : 0.42);
          const hDiff = dx * U.x + dy * U.y + dz * U.z; // eye height relative to rock centre
          const tx = dx - U.x * hDiff, ty2 = dy - U.y * hDiff, tz = dz - U.z * hDiff;
          const d2 = tx * tx + ty2 * ty2 + tz * tz;
          const rockBaseR = Math.hypot(bx, by, bz);
          const rockTopR = rockBaseR + halfY;
          const rr = radH + PLAYER_R;
          if (d2 >= rr * rr) continue;
          // Walk/stand on top of flat rocks or climbable boulders
          if (feetR >= rockTopR - STEP_UP && feetR <= rockTopR + 0.45) {
            const topEye = rockTopR + EYE_H;
            if (topEye > floorR) floorR = topEye;
            continue;
          }
          if (feetR >= rockTopR - 0.05 || headR <= rockBaseR - halfY) continue;
          const d = Math.sqrt(d2) || 1e-4;
          const pen = rr - d;
          pos.x += (tx / d) * pen;
          pos.y += (ty2 / d) * pen;
          pos.z += (tz / d) * pen;
          hitCount++;
        }
      }
    }
    // 3. Settled fallen tree trunks (walkable logs you can step onto or cross like a bridge!)
    if (fallingTrees && fallingTrees.active && fallingTrees.active.length) {
      for (let ti = 0; ti < fallingTrees.active.length; ti++) {
        const ft = fallingTrees.active[ti];
        if (!ft.settled) continue;
        const len = Math.max(2.5, (ft.height || 10) * 0.72);
        const ax = ft.basePos.x + ft.U.x * (ft.dropOffset || 0);
        const ay = ft.basePos.y + ft.U.y * (ft.dropOffset || 0);
        const az = ft.basePos.z + ft.U.z * (ft.dropOffset || 0);
        const dx0 = pos.x - ax, dy0 = pos.y - ay, dz0 = pos.z - az;
        if (dx0 * dx0 + dy0 * dy0 + dz0 * dz0 > (len + 3) * (len + 3)) continue;
        // Trunk direction vector after tipping by ft.angle around hingeAxis
        const sA = Math.sin(ft.angle), cA = Math.cos(ft.angle);
        const dirX = ft.fallDir.x * sA + ft.U.x * cA;
        const dirY = ft.fallDir.y * sA + ft.U.y * cA;
        const dirZ = ft.fallDir.z * sA + ft.U.z * cA;
        const proj = clamp(dx0 * dirX + dy0 * dirY + dz0 * dirZ, 0, len);
        const cx = ax + dirX * proj, cy = ay + dirY * proj, cz = az + dirZ * proj;
        // Tapered log radius along trunk
        const logR = Math.max(0.14, (ft.stumpRadius || 0.26) * (1 - 0.55 * (proj / len)));
        const ex = pos.x - cx, ey = pos.y - cy, ez = pos.z - cz;
        const hDiff = ex * U.x + ey * U.y + ez * U.z; // eye height above log centerline
        const tx = ex - U.x * hDiff, ty = ey - U.y * hDiff, tz = ez - U.z * hDiff;
        const d2 = tx * tx + ty * ty + tz * tz;
        const rr = logR + PLAYER_R;
        if (d2 >= rr * rr) continue;
        const cR = Math.hypot(cx, cy, cz);
        const topR = cR + logR + EYE_H;
        // Allow stepping smoothly ONTO the fallen log if feet are near or above its top
        if (feetR >= cR + logR - STEP_UP && feetR <= cR + logR + 0.55) {
          if (topR > floorR) floorR = topR;
          continue;
        }
        if (feetR > cR + logR || headR < cR - logR) continue;
        const d = Math.sqrt(d2) || 1e-4;
        const pen = rr - d;
        pos.x += (tx / d) * pen;
        pos.y += (ty / d) * pen;
        pos.z += (tz / d) * pen;
        hitCount++;
      }
    }
  }

  return { floorR, ceilR, hitCount, sheltered };
}
