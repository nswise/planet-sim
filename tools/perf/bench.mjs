// Times the main thread's per-frame JavaScript in node, with the real engine
// modules and real chunks (no GPU, no drawing). Run from the repo root:
//   npx esbuild tools/perf/bench.mjs --bundle --platform=node --format=esm \
//     --alias:three=./vendor/three.module.js --loader:.jpg=dataurl --loader:.png=dataurl \
//     --loader:.txt=text --outfile=/tmp/bench.mjs --log-level=error && node /tmp/bench.mjs
// The chunk workers are stood in for by the real worker code (worker.js) run on
// a queue in this process, outside the timed parts, so the timings are what the
// page's own thread does: streaming (terrain.update), taking in finished chunks
// (Terrain.finish: geometry, plants, rocks), and the walking raycasts (three.js
// Raycaster against WalkRay, walkcast.js), over 1000 frames at 5 m/s.
import './stubs.mjs';
import * as THREE from 'three';
import { Terrain, NEAR_LEVEL } from '../../src/engine/lod.js';
import { R } from '../../src/engine/planet.js';
import { riverSpawn } from '../../src/engine/riverribbons.js';
import { WalkRay } from '../../src/engine/walkcast.js';

// ---- the workers: worker.js's handler on a queue
const Q = [];
let current = null;
globalThis.postMessage = (m) => { current.replies.push(m); };
await import('../../src/engine/worker.js');
const handle = globalThis.onmessage;
globalThis.Worker = class { constructor() { this.replies = []; } postMessage(m) { Q.push([this, m]); } terminate() {} };
let arriveMs = 0, arrived = 0;
function pump(maxJobs) {
  let n = 0;
  while (Q.length && n < maxJobs) {
    const [w, m] = Q.shift();
    current = w;
    handle({ data: m });
    if (m.type === 'build') n++;
    const reps = w.replies.splice(0);
    for (const r of reps) {
      const a = performance.now();
      w.onmessage({ data: r });               // Terrain.onDone -> finish (main thread) -> dispatch
      if (r.type === 'done') { arriveMs += performance.now() - a; arrived++; }
    }
  }
}

const mat = new THREE.MeshBasicMaterial();
const scene = new THREE.Scene();
const t0 = performance.now();
const terrain = new Terrain(scene, 'Talveno', mat, mat, 'x', true);
while (!terrain.ready) { pump(1); await new Promise((r) => setTimeout(r, 5)); }
console.log('map ready in', ((performance.now() - t0) / 1000).toFixed(1), 's;', terrain.workers.length, 'workers');
const sp = riverSpawn(terrain.shape, terrain.map, 28, -16);
const deg = Math.PI / 180;
const la = sp.lat * deg, lo = sp.lon * deg;
const U = new THREE.Vector3(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo));
const pos = U.clone().multiplyScalar(R + terrain.groundHeight(U.x, U.y, U.z) + 1.7);
let frame = 0;
const tb = performance.now();
const maxBuild = +(process.env.BUILD_S || 600) * 1000;
let calm = 0;
while (performance.now() - tb < maxBuild) {
  terrain.update(pos, ++frame);
  pump(8);
  calm = terrain.stats.queued || Q.length ? 0 : calm + 1;
  if (calm > 30) break;
}
console.log('built', terrain.stats.shown, 'chunks shown in', ((performance.now() - tb) / 1000).toFixed(0), 's;', terrain.stats.queued, 'queued;', (terrain.stats.tris / 1000).toFixed(0), 'k tris;',
  arrived, 'chunks taken in at', (arriveMs / Math.max(1, arrived)).toFixed(2), 'ms each');
let meshes = 0, inst = 0, objs = 0;
scene.traverse((o) => { objs++; if (o.isMesh) meshes++; if (o.isInstancedMesh && o.visible) inst += o.count; });
console.log('scene objects', objs, 'meshes', meshes, 'instances', inst);

// walk north at 5 m/s, 60 frames a second
const N = new THREE.Vector3(0, 1, 0).addScaledVector(U, -U.y).normalize();
const step = N.clone().multiplyScalar(5 / 60);
const times = { terrain: 0, walkThree: 0, walkGrid: 0 };
const FR = +(process.env.FRAMES || 1000);
const ray = new THREE.Raycaster(), wr = new WalkRay(), o = new THREE.Vector3(), d = new THREE.Vector3();
let agree = 0, cmp = 0, worst = 0, gridFirst = 0;
arriveMs = 0; arrived = 0;
let near = [];
const rays = (u, RC) => {
  const out = [];
  for (const off of [-0.85, -0.25]) { o.copy(u).multiplyScalar(off); d.copy(step).normalize(); RC.set(o, d); RC.near = 0.02; RC.far = 0.6; out.push(RC.intersectObjects(near, false)[0]?.distance ?? -1); }
  o.copy(u).multiplyScalar(0.8); RC.set(o, d.copy(u).negate()); RC.near = 0.01; RC.far = 30; const h = RC.intersectObjects(near, false); out.push(h[0]?.distance ?? -1);
  const nrm = h[0] ? h[0].face.normal.clone() : null;
  o.set(0, 0, 0); RC.set(o, u); RC.near = 0.05; RC.far = 24; out.push(RC.intersectObjects(near, false)[0]?.distance ?? -1);
  return { out, nrm };
};
for (let i = 0; i < FR; i++) {
  pos.add(step);
  const u = pos.clone().normalize();
  let a = performance.now();
  terrain.update(pos, ++frame);
  times.terrain += performance.now() - a;
  scene.updateMatrixWorld();
  near = [];
  for (const n of terrain.shown) {
    if (n.l > NEAR_LEVEL || !n.group || !n.group.visible) continue;
    const g = n.group.position, s = n.size;
    if (g.x > 4 || g.x + s < -4 || g.y > 4 || g.y + s < -4 || g.z > 4 || g.z + s < -4) continue;
    for (const c of n.group.children) if (c.geometry && c.geometry.attributes.aMat) near.push(c);
  }
  a = performance.now();
  const A = rays(u, ray);
  times.walkThree += performance.now() - a;
  a = performance.now();
  const B = rays(u, wr);
  const tg = performance.now() - a;
  times.walkGrid += tg;
  if (i < 3) gridFirst += tg;
  for (let k = 0; k < 4; k++) { cmp++; const e = Math.abs(A.out[k] - B.out[k]); if (e < 1e-3) agree++; else worst = Math.max(worst, e); }
  if (A.nrm && B.nrm && A.nrm.angleTo(B.nrm) > 1e-3) worst = Math.max(worst, 99);
  pump(2);   // a few chunks arrive each frame, as from the workers
}
for (const k in times) console.log(k.padEnd(10), (times[k] / FR).toFixed(3), 'ms/frame');
console.log('rays agreeing (three vs grid)', agree, '/', cmp, 'worst difference', worst.toFixed(4), 'm; grid build in the first 3 frames', gridFirst.toFixed(1), 'ms');
console.log('chunks taken in while walking', arrived, 'at', (arriveMs / Math.max(1, arrived)).toFixed(2), 'ms each; near walk meshes', near.length);
process.exit(0);
