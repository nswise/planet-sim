// Finds a dense forest on land near a starting point, for the browser probe's
// "forest" walk: builds the level-2 chunk (4 m voxels, ~128 m) at candidate
// places, places its plants with the engine's own placePlants(), and counts trees.
//   node tools/qa/run.mjs forest [--seed=Talveno] [--lat=22 --lon=30]
import fs from 'fs';
import v8 from 'v8';
import path from 'path';
import { PlanetShape, R } from '../../src/engine/planet.js';
import { buildChunk, CH } from '../../src/engine/chunkgen.js';
import { placePlants, TYPES, PER } from '../../src/engine/placement.js';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const SEED = arg('seed', 'Talveno'), lat0 = +arg('lat', 22), lon0 = +arg('lon', 30);
const cache = 'tools/qa/.cache';
const f = fs.readdirSync(cache).filter((n) => n.startsWith('map-') && n.includes(`-${SEED}-`)).map((n) => path.join(cache, n)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
if (!f) { console.log('no cached map: run `node tools/qa/run.mjs terrain` first'); process.exit(1); }
const shape = new PlanetShape(SEED); shape.setMap(v8.deserialize(fs.readFileSync(f)));
const LEVELS = +(/export const LEVELS = (\d+)/.exec(fs.readFileSync('src/engine/lod.js', 'utf8')) || [0, 20])[1];
const ROOT = CH * 2 ** (LEVELS - 1), deg = Math.PI / 180, HW = [0, 0];
const isTree = TYPES.map((t) => !!t.tree);
const found = [];
for (let ring = 0; ring <= 24 && found.length < 6; ring++) for (let k = 0; k < Math.max(1, ring * 8); k++) {
  const a = (k / Math.max(1, ring * 8)) * 2 * Math.PI, la = lat0 + ring * 0.75 * Math.sin(a), lo = lon0 + ring * 0.75 * Math.cos(a);
  const d = [Math.cos(la * deg) * Math.cos(lo * deg), Math.sin(la * deg), Math.cos(la * deg) * Math.sin(lo * deg)];
  shape.heightWater(d[0], d[1], d[2], 2, HW);
  if (HW[0] < 20 || HW[0] < HW[1] + 1) continue;
  const p = d.map((v) => v * (R + HW[0])), L = 2, s = CH * 2 ** L;
  const o = p.map((v) => -ROOT / 2 + Math.floor((v + ROOT / 2) / s) * s);
  const res = buildChunk(shape, o[0], o[1], o[2], 2 ** L);
  if (!res || !res.ground) continue;
  const P = placePlants(shape, res, o[0], o[1], o[2], 2 ** L);
  let trees = 0; if (P) for (let i = 0; i < P.length; i += PER) if (isTree[P[i]]) trees++;
  if (trees > 60) found.push({ lat: +la.toFixed(3), lon: +lo.toFixed(3), ground: +HW[0].toFixed(0), treesPer128m: trees });
}
console.log(JSON.stringify(found.sort((a, b) => b.treesPer128m - a.treesPer128m)));
