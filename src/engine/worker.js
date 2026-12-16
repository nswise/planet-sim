// Background worker: builds chunks so the page never stutters. One of the
// workers also shapes the whole planet first (plates, erosion, rivers).
import { PlanetShape, R } from './planet.js';
import { buildChunk } from './chunkgen.js';
import { buildWorldMap } from './tectonics.js';
import { placePlants } from './placement.js';
import { placeRocks } from './rockplace.js'; // ROCKS hook
import { WORKER_OPS, applyOps, measureOp, opBound } from './edits.js'; // VOXEL: digging
import { Lattice } from './field.js';                                  // VOXEL: height lattice for volume measure

let shape = null, lat = null;
const HW = [0, 0];
self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'seed') {
    shape = new PlanetShape(m.seed);
    lat = new Lattice(shape);
    WORKER_OPS.clear();
    if (m.makeMap) {
      const map = buildWorldMap(m.seed, R, (x, y, z) => shape.moisture(x, y, z), 256,
        (msg) => self.postMessage({ type: 'progress', gen: m.gen, msg }));
      shape.setMap(map);
      self.postMessage({ type: 'map', gen: m.gen, map });
    }
    return;
  }
  if (m.type === 'map') { shape.setMap(m.map); return; }
  if (m.type === 'edits') { WORKER_OPS.setAll(m.ops); return; }
  if (m.type === 'edit') { WORKER_OPS.push(m.op); return; }
  if (m.type === 'measure') {
    const op = m.op, b = opBound(op) + 4;
    if (!lat || lat.shape !== shape) lat = new Lattice(shape);
    lat.begin(op[4] - b, op[5] - b, op[6] - b, op[4] + b, op[5] + b, op[6] + b);
    const ops = WORKER_OPS.n ? WORKER_OPS.near(op[4] - b, op[5] - b, op[6] - b, op[4] + b, op[5] + b, op[6] + b, 4) : null;
    const nOps = ops ? ops.length / 12 : 0;
    const field = (px, py, pz, d) => {
      lat.heightWater(px, py, pz, d, HW);
      let v = R + HW[0] - Math.hypot(px, py, pz);
      if (nOps) v = applyOps(ops, nOps, v, px, py, pz, d);
      return v;
    };
    const r = measureOp(shape, field, op);
    self.postMessage({ type: 'measured', id: m.id, removed: r.removed, added: r.added }, [r.removed.buffer]);
    return;
  }
  if (m.type === 'build') {
    const res = buildChunk(shape, m.ox, m.oy, m.oz, m.s, { mask: m.mask });
    const tr = [];
    const doPlace = m.place !== false;
    // the plants growing on this chunk (placement.js). VOXEL: plants: false for the
    // 0.5 m chunks, whose plants come from their 1 m parent (lod.js)
    if (res && doPlace && m.plants !== false) { res.plants = placePlants(shape, res, m.ox, m.oy, m.oz, m.s); if (res.plants) tr.push(res.plants.buffer); }
    // ROCKS hook (rocks specialist): the rocks lying on this chunk (rockplace.js)
    if (res && doPlace) { res.rocks = placeRocks(shape, res, m.ox, m.oy, m.oz, m.s); if (res.rocks) tr.push(res.rocks.buffer); }
    if (res) for (const part of [res.ground, res.water]) if (part) for (const k in part) tr.push(part[k].buffer);
    self.postMessage({ type: 'done', key: m.key, gen: m.gen, mask: m.mask || '', place: doPlace, res }, tr);
  }
};
