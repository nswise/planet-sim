// Background worker: builds chunks so the page never stutters. One of the
// workers also shapes the whole planet first (plates, erosion, rivers).
import { PlanetShape, R } from './planet.js';
import { buildChunk } from './chunkgen.js';
import { buildWorldMap } from './tectonics.js';
import { placePlants } from './placement.js';
import { placeRocks } from './rockplace.js'; // ROCKS hook

let shape = null;
self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'seed') {
    shape = new PlanetShape(m.seed);
    if (m.makeMap) {
      const map = buildWorldMap(m.seed, R, (x, y, z) => shape.moisture(x, y, z), 256,
        (msg) => self.postMessage({ type: 'progress', gen: m.gen, msg }));
      shape.setMap(map);
      self.postMessage({ type: 'map', gen: m.gen, map });
    }
    return;
  }
  if (m.type === 'map') { shape.setMap(m.map); return; }
  if (m.type === 'build') {
    const res = buildChunk(shape, m.ox, m.oy, m.oz, m.s);
    const tr = [];
    // the plants growing on this chunk (placement.js)
    if (res) { res.plants = placePlants(shape, res, m.ox, m.oy, m.oz, m.s); if (res.plants) tr.push(res.plants.buffer); }
    // ROCKS hook (rocks specialist): the rocks lying on this chunk (rockplace.js)
    if (res) { res.rocks = placeRocks(shape, res, m.ox, m.oy, m.oz, m.s); if (res.rocks) tr.push(res.rocks.buffer); }
    if (res) for (const part of [res.ground, res.water]) if (part) for (const k in part) tr.push(part[k].buffer);
    self.postMessage({ type: 'done', key: m.key, gen: m.gen, res }, tr);
  }
};
