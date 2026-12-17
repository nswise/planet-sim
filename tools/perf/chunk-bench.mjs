// Times chunk builds in node from the source modules (no browser): the ground
// and water (chunkgen.js), the plants (placement.js) and the rocks
// (rockplace.js), separately, at several places and voxel sizes, best of 3
// warm runs, as the worker would build them.
//   node tools/perf/chunk-bench.mjs [mapCacheFile] [--places=start,north] [--sizes=0.5,1,8] [--root=<repo>] [--reps=3] [--warm]
// The world map takes ~25 s to build; it is kept in mapCacheFile (default
// /tmp/planet-sim-map.bin, v8-serialised) so later runs start at once. Delete
// the file after changing tectonics.js or the seed.
import fs from 'node:fs'; import v8 from 'node:v8';
import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const opt = (k, d) => { const a = args.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const cacheFile = args.find((x) => !x.startsWith('--')) || '/tmp/planet-sim-map.bin';
// --root=<repo> times another checkout's engine (e.g. an older main) the same way
const root = path.resolve(opt('root', path.join(path.dirname(fileURLToPath(import.meta.url)), '../..')));
const mod = (f) => import(pathToFileURL(path.join(root, 'src/engine', f)).href);
const { PlanetShape, R } = await mod('planet.js');
const { buildWorldMap } = await mod('tectonics.js');
const { buildChunk } = await mod('chunkgen.js');
const { placePlants } = await mod('placement.js');
const { placeRocks } = await mod('rockplace.js');
const shape = new PlanetShape('Talveno'), shape2 = new PlanetShape('Talveno');
let map;
if (fs.existsSync(cacheFile)) map = v8.deserialize(fs.readFileSync(cacheFile));
else {
  const t0 = performance.now();
  map = buildWorldMap('Talveno', R, (x, y, z) => shape.moisture(x, y, z), 256);
  console.log('map built in', ((performance.now() - t0) / 1000).toFixed(1), 's');
  fs.writeFileSync(cacheFile, v8.serialize(map));
}
shape.setMap(map); shape2.setMap(map);
// Each build alone, as a worker's first build in a new place: the height
// lattice's cache (field.js) is emptied between builds by switching between two
// equal shapes (chunkgen.js makes a new lattice for a new shape). --warm keeps it,
// as when the same chunk is built again.
const warmCache = args.includes('--warm');
const ALL = { start: [28, -16], north: [70, 10], desert: [22, 100], equator: [0, 40], coast: [-12, -60], highlands: [45, 140] };
const names = opt('places', Object.keys(ALL).join(',')).split(',');
const sizes = opt('sizes', '0.5,1,8,64,1024').split(',').map(Number);
const reps = +opt('reps', 3);
const out = [0, 0];
let tot = 0;
for (const name of names) {
  const [la, lo] = ALL[name];
  const a = la * Math.PI / 180, b = lo * Math.PI / 180;
  const u = [Math.cos(a) * Math.cos(b), Math.sin(a), Math.cos(a) * Math.sin(b)];
  shape.heightWater(...u, 1, out);
  const row = [name.padEnd(9), ('h=' + out[0].toFixed(0)).padEnd(7)];
  for (const s of sizes) {
    const r = R + out[0];
    const ox = u[0] * r - 16 * s, oy = u[1] * r - 16 * s, oz = u[2] * r - 16 * s;
    let bg = 1e9, bp = 1e9, br = 1e9, nv = 0;
    for (let k = 0; k < reps; k++) {
      const sh = warmCache || k % 2 ? shape : shape2;
      let t = performance.now();
      const res = buildChunk(sh, ox, oy, oz, s, { mask: '' });
      bg = Math.min(bg, performance.now() - t);
      t = performance.now();
      if (res && s >= 1) placePlants(shape, res, ox, oy, oz, s);
      bp = Math.min(bp, performance.now() - t);
      t = performance.now();
      if (res) placeRocks(shape, res, ox, oy, oz, s);
      br = Math.min(br, performance.now() - t);
      nv = res && res.ground ? res.ground.pos.length / 3 : 0;
    }
    tot += bg + bp + br;
    row.push(`s${s}: ${(bg + bp + br).toFixed(0)}ms (g${bg.toFixed(0)} p${bp.toFixed(0)} r${br.toFixed(0)}) ${nv}v`);
  }
  console.log(row.join('  '));
}
console.log('total', tot.toFixed(0), 'ms');
