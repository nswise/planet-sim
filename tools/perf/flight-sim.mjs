// Flies the camera low over the ground at a set speed and watches whether the
// streaming keeps up, in node, with the real Terrain (lod.js) and real chunk
// builds (chunkgen, placement, rockplace), but simulated time and simulated
// workers: each fake worker builds a chunk for real, then counts as busy for
// as long as that build took, so the queue behaves as with real workers.
// Each fake worker has its own copy of chunkgen.js (its own height-lattice
// cache), as each real worker does.
//
//   node tools/perf/flight-sim.mjs [--speed=150] [--alt=30] [--secs=12] [--cores=8] [--root=<repo>]
//
// Prints, for the ground under the camera and 300 m ahead of it, how often the
// chunk drawn there was as fine as the finest level the
// streaming aims for at that speed, the mean level drawn, and how often there
// was nothing drawn there at all (a hole). The map comes from the cache file
// tools/perf/chunk-bench.mjs writes (/tmp/planet-sim-map.bin).
import fs from 'node:fs'; import v8 from 'node:v8'; import path from 'node:path';
import { register } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const opt = (k, d) => { const a = args.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(opt('root', path.join(path.dirname(fileURLToPath(import.meta.url)), '../..')));
const three = pathToFileURL(path.join(root, 'vendor/three.module.js')).href;
register('data:text/javascript,' + encodeURIComponent(
  `export async function resolve(s, c, next) { return s === 'three' ? { url: ${JSON.stringify(three)}, shortCircuit: true } : next(s, c); }
   export async function load(u, c, next) { return /\.(jpe?g|png|txt)$/.test(u) ? { format: 'module', source: 'export default ""', shortCircuit: true } : next(u, c); }`));
const E = (f) => pathToFileURL(path.join(root, 'src/engine', f)).href;

const SPEED = +opt('speed', 150), ALT = +opt('alt', 30), SECS = +opt('secs', 12), CORES = +opt('cores', 8);
const map = v8.deserialize(fs.readFileSync(opt('map', '/tmp/planet-sim-map.bin')));

// simulated clock
const realNow = performance.now.bind(performance);
let sim = 0;
performance.now = () => sim;
Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: CORES }, configurable: true });
globalThis.indexedDB = undefined;       // no map cache: loadMap() gives nothing
globalThis.Blob = class { constructor() {} };
globalThis.URL.createObjectURL = () => 'blob:sim';

const { PlanetShape, R } = await import(E('planet.js'));
const { placePlants } = await import(E('placement.js'));
const { placeRocks } = await import(E('rockplace.js'));
const shape = new PlanetShape('Talveno'); shape.setMap(map);
const events = []; // [time, worker, message]
const CG = [];       // one chunkgen.js module (and height-lattice cache) per fake worker
for (let i = 0; i < 12; i++) CG.push(await import(E('chunkgen.js') + '?w=' + i));
let nWorker = 0, builds = 0, buildMs = 0;
class FakeWorker {
  constructor() { this.id = nWorker++; this.busy = 0; this.cg = CG[this.id]; }
  postMessage(m) {
    if (m.type === 'seed') { if (m.makeMap) events.push([sim, this, { type: 'map', gen: m.gen, map }]); return; }
    if (m.type !== 'build') return;
    const { buildChunk } = this.cg;
    const t0 = realNow();
    const res = buildChunk(shape, m.ox, m.oy, m.oz, m.s, { mask: m.mask });
    if (res && m.place !== false && m.plants !== false) res.plants = placePlants(shape, res, m.ox, m.oy, m.oz, m.s);
    if (res && m.place !== false) res.rocks = placeRocks(shape, res, m.ox, m.oy, m.oz, m.s);
    const dt = realNow() - t0;
    builds++; buildMs += dt;
    const start = Math.max(sim, this.busy);
    this.busy = start + dt;
    events.push([this.busy, this, { type: 'done', key: m.key, gen: m.gen, mask: m.mask || '', place: m.place !== false, res }]);
  }
}
globalThis.Worker = FakeWorker;

const THREE = await import(three);
const { finerMask } = await import(E('edits.js'));
const CHECK = args.includes('--check-masks'); // check lod.js's kept masks against fresh ones every frame
let maskChecked = 0, maskBad = 0;
// the finest level aimed for at a speed: this branch's rule (stream.js), also when timing another checkout
const { minSplitLevel } = await import(new URL('../../src/engine/stream.js', import.meta.url).href);
const { octree } = await import(new URL('../../src/engine/edits.js', import.meta.url).href);
const TREE = octree(0.5);
const { Terrain, LEVELS } = await import(E('lod.js'));
const scene = new THREE.Scene();
const terrain = new Terrain(scene, 'Talveno', new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial(), '', true);
await new Promise((r) => setTimeout(r, 50)); // setSeed's promise
// time the plants', rocks' and ribbons' own updates apart from the streaming's
let partMs = 0;
for (const o of [terrain.plants, terrain.rocks, terrain.ribbons]) if (o && o.update) {
  const f = o.update.bind(o);
  o.update = (...a) => { const t = realNow(); const r = f(...a); partMs += realNow() - t; return r; };
}
const deliver = () => {
  events.sort((a, b) => a[0] - b[0]);
  while (events.length && events[0][0] <= sim) { const [, w, m] = events.shift(); w.onmessage({ data: m }); }
};

// the path: a great circle from the start area (28 N, 16 W) heading east-north-east
const la = 28 * Math.PI / 180, lo = -16 * Math.PI / 180;
const U0 = new THREE.Vector3(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo));
const N0 = new THREE.Vector3(0, 1, 0).sub(U0.clone().multiplyScalar(U0.y)).normalize();
const E0 = new THREE.Vector3().crossVectors(N0, U0).normalize();
const H0 = E0.clone().multiplyScalar(0.9).addScaledVector(N0, 0.44).normalize();
const HW = [0, 0];
const at = (dist, alt) => {
  const a = dist / R, u = U0.clone().multiplyScalar(Math.cos(a)).addScaledVector(H0, Math.sin(a));
  terrain.groundWater(u.x, u.y, u.z, HW);
  return { u, g: Math.max(HW[0], HW[1]), p: u.clone().multiplyScalar(R + Math.max(HW[0], HW[1]) + alt) };
};
const leafLevel = (p) => {
  for (const n of terrain.shown) if (p.x >= n.ox && p.x < n.ox + n.size && p.y >= n.oy && p.y < n.oy + n.size && p.z >= n.oz && p.z < n.oz + n.size) return n.l;
  return -1;
};

// warm up: hover at the start until the ground is fully loaded (as after arriving)
let frame = 0, updMs = 0;
const step = (dist, alt) => {
  sim += 1000 / 60; frame++;
  deliver();
  const c = at(dist, alt);
  const t = realNow(), b = buildMs;
  terrain.update(c.p, frame);
  updMs += realNow() - t - (buildMs - b); // (the fake workers build inside postMessage: not the page's time)
  if (CHECK && terrain.prevSplit) for (const n of terrain.nodes.values()) {
    if (n.maskCall !== terrain.updCalls || n.l === 0) continue;
    maskChecked++;
    if (n.maskC !== finerMask(n.l, n.x, n.y, n.z, (k) => terrain.prevSplit.has(k))) maskBad++;
  }
  return c;
};
for (let i = 0; i < 60 * 60 && (i < 120 || terrain.stats.queued || terrain.stats.building); i++) step(0, ALT);
const warm = { secs: (sim / 1000).toFixed(1), builds };
builds = 0; buildMs = 0; updMs = 0; partMs = 0;

// fly
const st = { n: 0, ok: [0, 0], lvl: [0, 0], hole: [0, 0], aim: 0, shown: 0, queued: 0 };
const t0 = realNow();
let dist = 0;
for (let f = 0; f < SECS * 60; f++) {
  // speed up over the first second, as from the keys
  const v = SPEED * Math.min(1, (f + 1) / 60);
  dist += v / 60;
  const c = step(dist, ALT);
  if (f < 120) continue; // measure after 2 s at full speed
  // the finest level aimed for here: the speed rule, and the distance to the ground
  const aimSpeed = minSplitLevel(v, TREE.splitAt, TREE.sizeOf, TREE.LEVELS) - 1;
  for (const [k, ahead] of [[0, 0], [1, 300]]) {
    const q = at(dist + ahead, 0);
    const p = q.u.clone().multiplyScalar(R + q.g + 0.3); // just above the ground
    const camD = Math.max(ALT, ahead);
    let aim = 0; while (aim < LEVELS - 1 && 1.75 * 32 * 0.5 * 2 ** (aim + 1) < camD) aim++;
    aim = Math.max(aim, aimSpeed);
    const l = leafLevel(p);
    if (l < 0) st.hole[k]++;
    else { st.lvl[k] += l; if (l <= aim) st.ok[k]++; }
    if (k === 0) st.aim += aim;
  }
  st.n++; st.shown += terrain.stats.shown; st.queued += terrain.stats.queued;
}
const pc = (x) => (100 * x / st.n).toFixed(0) + '%';
console.log(`speed ${SPEED} m/s, ${ALT} m up, ${terrain.workers.length} workers, root ${path.basename(root)}: warm-up ${warm.secs} s (${warm.builds} builds)`);
console.log(`  under camera: at aimed level ${pc(st.ok[0])}, mean level ${(st.lvl[0] / Math.max(1, st.n - st.hole[0])).toFixed(2)} (aim ${(st.aim / st.n).toFixed(2)}), holes ${pc(st.hole[0])}`);
console.log(`  300 m ahead:  at aimed level ${pc(st.ok[1])}, mean level ${(st.lvl[1] / Math.max(1, st.n - st.hole[1])).toFixed(2)}, holes ${pc(st.hole[1])}`);
console.log(`  flight: ${builds} builds, ${(buildMs / Math.max(1, builds)).toFixed(1)} ms each, mean shown ${(st.shown / st.n).toFixed(0)}, mean queued ${(st.queued / st.n).toFixed(0)}, Terrain.update ${(updMs / (SECS * 60)).toFixed(2)} ms a frame, of which LOD and queue ${((updMs - partMs) / (SECS * 60)).toFixed(2)} ms (${((realNow() - t0) / 1000).toFixed(0)} s real)`);
if (CHECK) console.log(`  masks checked ${maskChecked}, wrong ${maskBad}`);
process.exit(0);
