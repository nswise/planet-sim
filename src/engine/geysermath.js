// Pure deterministic geothermal vent discovery & geyser eruption cycles (no Three.js dependency).
// Matches landforms/dry-thermal.js HOT_C = 2400 m cellFeature grid exactly.

import { RM, smooth, hash3, mapAt, mget } from './landforms/dry-util.js';
import { heatMask } from './landforms/dry-thermal.js';
import { hashString } from '../noise.js';

const HOT_C = 2400, HOT_M = 320, SALT = 700;

// Pure deterministic eruption cycle for a geyser (0 = simmering, 1 = full boiling jet).
export function geyserEruption(timeS, period, phase) {
  const cyc = ((timeS / period + phase) % 1 + 1) % 1;
  if (cyc > 0.22) return 0;
  const rise = smooth(0.0, 0.04, cyc);
  const fall = 1 - smooth(0.12, 0.22, cyc);
  return rise * fall;
}

// Find deterministic geothermal vents (0: hot spring, 1: geyser, 2: fumarole field)
// within `radiusM` metres of planet-centred `pos` ({x, y, z}).
export function findThermalVents(map, seedStr, pos, radiusM = 950, heightFn = null) {
  if (!map) return [];
  const seed = hashString(String(seedStr || 'planet') + '/drylands');
  const len = Math.hypot(pos.x, pos.y, pos.z) || 1;
  const px = (pos.x / len) * RM, py = (pos.y / len) * RM, pz = (pos.z / len) * RM;
  const ci = Math.floor(px / HOT_C), cj = Math.floor(py / HOT_C), ck = Math.floor(pz / HOT_C);
  const span = HOT_C - 2 * HOT_M;
  const r2Max = radiusM * radiusM;
  const out = [];

  for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) {
    const i = ci + di, j = cj + dj, k = ck + dk;
    const fx = i * HOT_C + HOT_M + span * hash3(seed, i, j, k, SALT);
    const fy = j * HOT_C + HOT_M + span * hash3(seed, i, j, k, SALT + 1);
    const fz = k * HOT_C + HOT_M + span * hash3(seed, i, j, k, SALT + 2);
    const fr = Math.hypot(fx, fy, fz);
    const dr = fr - RM;
    if (Math.abs(dr) >= HOT_M) continue;
    const s = Math.sqrt(1 - (dr / HOT_M) ** 2);
    if (s <= 0.05) continue;
    const r0 = hash3(seed, i, j, k, SALT + 3);
    if (r0 > 0.65) continue;

    const ux = fx / fr, uy = fy / fr, uz = fz / fr;
    const dx = ux * RM - px, dy = uy * RM - py, dz = uz * RM - pz;
    if (dx * dx + dy * dy + dz * dz > r2Max) continue;

    mapAt(map, ux, uy, uz);
    const heat = heatMask(mget(map.volc), mget(map.tidal));
    const hMap = mget(map.height);
    if (r0 > 0.65 * heat || hMap < 5) continue;
    const w = smooth(0, 0.3, s) * smooth(0, 0.15, 0.65 * heat - r0);
    if (w <= 0.1) continue;

    const r1 = hash3(seed, i, j, k, SALT + 4);
    const r2 = hash3(seed, i, j, k, SALT + 5);
    const r3 = hash3(seed, i, j, k, SALT + 6);
    const kind = r1 < 0.4 ? 0 : r1 < 0.7 ? 1 : 2;
    const h = heightFn ? heightFn(ux, uy, uz) : hMap;
    const rad = RM + h;
    out.push({
      x: ux * rad, y: uy * rad, z: uz * rad,
      ux, uy, uz,
      kind, w, s, r1, r2, r3,
      spread: kind === 0 ? (10 + 18 * r2) * s : kind === 1 ? 1.4 : (22 + 45 * r2) * s,
      period: 48 + r2 * 42,
      phase: r3,
    });
  }
  return out;
}
