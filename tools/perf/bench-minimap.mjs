// Times the minimap's terrain bake (minimap.js), which runs on the page's thread
// each time you move 14% of its range or dig. Build and run like bench.mjs:
//   npx esbuild tools/perf/bench-minimap.mjs --bundle --platform=node --format=esm \
//     --alias:three=./vendor/three.module.js --outfile=/tmp/bench-mm.mjs --log-level=error && node /tmp/bench-mm.mjs
import './stubs.mjs';
import * as THREE from 'three';
import { PlanetShape, R } from '../../src/engine/planet.js';
import { buildWorldMap } from '../../src/engine/tectonics.js';
import { riverSpawn } from '../../src/engine/riverribbons.js';
import { Minimap } from '../../src/engine/minimap.js';

const shape = new PlanetShape('Talveno');
const map = buildWorldMap('Talveno', R, (x, y, z) => shape.moisture(x, y, z), 256, () => {});
shape.setMap(map);
const terrain = { ready: true, seed: 'Talveno', shape, map, finest: 0.5, edits: { n: 0 },
  groundWater(x, y, z, out) { shape.heightWater(x, y, z, 1, out); return out; },
  groundHeight(x, y, z) { return shape.height(x, y, z, 1); } };
const sp = riverSpawn(shape, map, 28, -16);
const deg = Math.PI / 180, la = sp.lat * deg, lo = sp.lon * deg;
const U = new THREE.Vector3(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo));
const N = new THREE.Vector3(0, 1, 0).addScaledVector(U, -U.y).normalize();
const E = new THREE.Vector3().crossVectors(N, U);
const pos = U.clone().multiplyScalar(R + 600);
const mm = new Minimap(document.createElement('canvas'), {});
mm.setVisible?.(true); mm.visible = true;
const ctx = { terrain, pos, U, N, E, headingYaw: 0, worldObjects: { items: [] }, fallingTrees: { active: [] }, livingWorld: { agents: [] } };
const times = [];
let worst = 0;
for (let k = 0; k < 40; k++) {
  pos.addScaledVector(N, 30);                     // 30 m: past 14% of the 180 m range, so it rebakes
  const a = performance.now();
  mm.update(ctx);
  const t = performance.now() - a;
  times.push(t); worst = Math.max(worst, t);
}
const avg = times.slice(5).reduce((s, v) => s + v, 0) / (times.length - 5);
console.log('minimap update that rebakes: avg', avg.toFixed(2), 'ms, worst', worst.toFixed(2), 'ms');
// and the frames between bakes
const t2 = [];
for (let k = 0; k < 200; k++) { pos.addScaledVector(N, 0.08); const a = performance.now(); mm.update(ctx); t2.push(performance.now() - a); }
const peaks = t2.filter((v) => v > 2).length;
console.log('minimap update while walking 0.08 m a frame: avg', (t2.reduce((s, v) => s + v, 0) / t2.length).toFixed(3), 'ms; frames over 2 ms:', peaks, '/ 200');
// the progressive bake (PERF): every frame a 1 ms slice, as main.js does
const t3 = []; let bakes = 0, wasActive = false;
for (let k = 0; k < 600; k++) {
  pos.addScaledVector(N, 0.5);                    // 30 m/s: a rebake is wanted every ~50 frames
  const a = performance.now();
  if (k % 5 === 0) mm.update(ctx);
  mm.bakeStep(1.0);
  t3.push(performance.now() - a);
  const act = !!(mm.bake && mm.bake.active);
  if (wasActive && !act) bakes++;
  wasActive = act;
}
t3.sort((x, y) => x - y);
console.log('progressive bake at 30 m/s: avg', (t3.reduce((s, v) => s + v, 0) / t3.length).toFixed(3), 'ms/frame, 99th percentile', t3[Math.floor(t3.length * 0.99)].toFixed(2), 'ms, worst', t3[t3.length - 1].toFixed(2), 'ms;', bakes, 'bakes finished in 600 frames');
{
  const f = mm.finishBake.bind(mm); const ft = [];
  mm.finishBake = (...a) => { const t = performance.now(); f(...a); ft.push(performance.now() - t); };
  for (let k = 0; k < 400; k++) { pos.addScaledVector(N, 0.5); if (k % 5 === 0) mm.update(ctx); mm.bakeStep(1.0); }
  console.log('finishBake (colours, vents, putImageData):', ft.map((v) => v.toFixed(2)).join(' '), 'ms');
}
