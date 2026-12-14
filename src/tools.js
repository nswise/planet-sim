// What happens when you click on the planet with each tool.

import { AIR, WATER, CORE, DIRT, MATS } from './materials.js';
import { SPECIES, fitness } from './flora.js';
import { temperature, clamp } from './climate.js';

export const TOOLS = [
  { id: 'look', name: 'Look', tip: 'Drag to turn the planet, scroll to zoom.' },
  { id: 'dig', name: 'Dig', tip: 'Hold to dig. Soft ground goes fast, stone is slow, the core cannot be dug.' },
  { id: 'raise', name: 'Raise', tip: 'Hold to pile up the chosen material.' },
  { id: 'smooth', name: 'Smooth', tip: 'Hold to round off sharp edges and fill small holes.' },
  { id: 'plant', name: 'Plant', tip: 'Hold to sow seeds. Plants only thrive where the climate suits them.' },
  { id: 'fire', name: 'Fire', tip: 'Click to set plants alight. Fire spreads when it is dry; rain puts it out.' },
  { id: 'meteor', name: 'Meteor', tip: 'Click to call down a meteor. Brush size sets how big.' },
  { id: 'storm', name: 'Storm', tip: 'Click to pour moist air into the sky there; a storm grows and drifts with the wind.' },
];

const isSolid = (m) => m !== AIR && m !== WATER;

// Gradual sculpting around a point (grid coordinates, blocks are 1 wide).
// op 'dig' empties the ground (slower in hard material), 'raise' fills it with
// mat, 'smooth' evens out bumps. amt is roughly "blocks of change" this call.
export function sculpt(w, gx, gy, gz, rad, amt, op, mat = DIRT) {
  const N = w.N, vox = w.vox, dens = w.dens, ri = Math.ceil(rad);
  const cx = Math.floor(gx), cy = Math.floor(gy), cz = Math.floor(gz);
  const limit = w.c - 2.5, O = [1, -1, N, -N, N * N, -N * N];
  const changes = [];
  for (let dz = -ri; dz <= ri; dz++) for (let dy = -ri; dy <= ri; dy++) for (let dx = -ri; dx <= ri; dx++) {
    const X = cx + dx, Y = cy + dy, Z = cz + dz;
    if (X < 1 || Y < 1 || Z < 1 || X >= N - 1 || Y >= N - 1 || Z >= N - 1) continue;
    const dist = Math.hypot(X + 0.5 - gx, Y + 0.5 - gy, Z + 0.5 - gz);
    if (dist > rad) continue;
    const fall = 1 - dist / rad;
    const i = X + N * (Y + N * Z), m = vox[i];
    if (m === CORE) continue;
    if (op === 'dig') {
      if (m === AIR) continue;
      if (m === WATER) { if (Math.random() < amt * fall * 4) changes.push([i, AIR, 0]); continue; }
      const nd = dens[i] - (amt * 255 * fall) / MATS[m].hardness;
      changes.push(nd < 128 ? [i, AIR, nd] : [i, -1, nd]);
    } else if (op === 'raise') {
      if (mat === WATER) {
        if (m === AIR && w.radius(X, Y, Z) < limit && Math.random() < amt * fall * 4) changes.push([i, WATER, 0]);
        continue;
      }
      if (w.radius(X, Y, Z) > limit) continue;
      let nd = dens[i] + amt * 255 * fall;
      if (!isSolid(m) && nd > 127) {
        let touch = false;
        for (const o of O) if (isSolid(vox[i + o])) { touch = true; break; }
        if (!touch) nd = 126;
      }
      changes.push(!isSolid(m) && nd > 127 ? [i, mat, nd] : [i, -1, nd]);
    } else if (op === 'smooth') {
      let sum = 0;
      const tally = new Map();
      for (let ez = -1; ez <= 1; ez++) for (let ey = -1; ey <= 1; ey++) for (let ex = -1; ex <= 1; ex++) {
        const j = i + ex + N * (ey + N * ez);
        sum += dens[j];
        if (isSolid(vox[j]) && vox[j] !== CORE) tally.set(vox[j], (tally.get(vox[j]) || 0) + 1);
      }
      const nd = dens[i] + (sum / 27 - dens[i]) * Math.min(1, amt * fall * 3);
      const nowSolid = nd >= 127.5;
      if (nowSolid && !isSolid(m)) {
        let best = DIRT, bc = 0;
        for (const [k, v] of tally) if (v > bc) { best = k; bc = v; }
        changes.push([i, best, nd]);
      } else if (!nowSolid && isSolid(m)) changes.push([i, AIR, nd]);
      else changes.push([i, -1, nd]);
    }
  }
  for (const [i, m, d] of changes) {
    if (m < 0) w.setDensity(i, d);
    else w.set(i, m, d);
  }
}

export class Tools {
  constructor(app) {
    this.app = app;
    this.tool = 'look';
    this.brush = 3;
    this.mat = DIRT;
    this.species = -1; // -1: best fit for the spot
    this.timer = 0;
    this.xyz = [0, 0, 0];
  }

  sphere(x, y, z, rad, fn) {
    const w = this.app.world, N = w.N, ri = Math.ceil(rad), r2 = rad * rad + 0.5;
    for (let dz = -ri; dz <= ri; dz++) for (let dy = -ri; dy <= ri; dy++) for (let dx = -ri; dx <= ri; dx++) {
      if (dx * dx + dy * dy + dz * dz > r2) continue;
      const X = x + dx, Y = y + dy, Z = z + dz;
      if (!w.inb(X, Y, Z)) continue;
      fn(X + N * (Y + N * Z), X, Y, Z);
    }
  }

  // hit: result of world.raycast. first: true on the click itself.
  apply(dt, hit, first) {
    const { world, physics, flora, weather } = this.app;
    const w = world, vox = w.vox, b = this.brush, c = w.c;
    const hx = hit.x + 0.5 - c, hy = hit.y + 0.5 - c, hz = hit.z + 0.5 - c;
    const hr = Math.hypot(hx, hy, hz);
    switch (this.tool) {
      case 'dig':
        sculpt(w, hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, b + 0.5, dt * 2.2, 'dig');
        break;
      case 'raise':
        if (hit.prev < 0) break;
        w.xyz(hit.prev, this.xyz);
        sculpt(w, this.xyz[0] + 0.5, this.xyz[1] + 0.5, this.xyz[2] + 0.5, b + 0.5, dt * 2.2, 'raise', this.mat);
        break;
      case 'smooth':
        sculpt(w, hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, b + 0.5, dt * 2.5, 'smooth');
        break;
      case 'plant': {
        this.timer += dt;
        const clim = w.clim, mean = { decl: 0, offset: clim.offset, lapse: clim.lapse };
        while (this.timer > 0.08) {
          this.timer -= 0.08;
          const rr = b * 1.6;
          const px = hx + (Math.random() * 2 - 1) * rr, py = hy + (Math.random() * 2 - 1) * rr, pz = hz + (Math.random() * 2 - 1) * rr;
          const l = Math.hypot(px, py, pz);
          const spot = flora.findSpot(px / l, py / l, pz / l);
          if (!spot) continue;
          const cl = flora.climateOf(spot.cell);
          const T = temperature(cl.lat, cl.elev, cl.moist, mean), M = clamp(cl.moist + clim.humid, 0, 1);
          let s = this.species;
          if (s < 0) {
            let bf = 0.15;
            for (let k = 0; k < SPECIES.length; k++) {
              if (!SPECIES[k].ground.includes(spot.mat)) continue;
              const f = fitness(SPECIES[k], T, M) + Math.random() * 0.1;
              if (f > bf) { bf = f; s = k; }
            }
          } else if (!SPECIES[s].ground.includes(spot.mat)) s = -1;
          if (s >= 0) flora.add(spot.cell, s, 0.08);
        }
        break;
      }
      case 'fire':
        if (!first) { this.timer += dt; if (this.timer < 0.2) break; this.timer = 0; }
        flora.forEachNear(hit.x, hit.y, hit.z, b * 1.5 + 1, (id) => flora.ignite(id));
        break;
      case 'meteor':
        if (first) physics.launchMeteor(hx, hy, hz, b);
        break;
      case 'storm':
        if (first) weather.addStorm(hx / hr, hy / hr, hz / hr, 0.6 + b * 0.15);
        break;
    }
  }
}
