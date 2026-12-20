// Runs the game's own frame loop (main.js) in node, with a stand-in renderer
// (three-shim.mjs) and the chunk workers run in-process, to catch mistakes in
// the PERF hooks without a browser. Build from the repo root, then run:
//   npx esbuild tools/perf/smoke-main.mjs --bundle --platform=node --format=esm \
//     --alias:three=./tools/perf/three-shim.mjs --loader:.jpg=dataurl --loader:.png=dataurl \
//     --loader:.txt=text --outfile=/tmp/smoke.mjs --log-level=error && node /tmp/smoke.mjs
// HASH='#depth=log' runs it with the old depth buffer.
import './stubs.mjs';

globalThis.location.hash = process.env.HASH || '';
// game clock: 60 frames a second
const realNow = performance.now.bind(performance);
let simT = realNow();
performance.now = () => simT;
let raf = null;
globalThis.requestAnimationFrame = (cb) => { raf = cb; return 1; };

// the chunk workers, in-process on a queue (as in bench.mjs)
const Q = [];
let current = null;
globalThis.postMessage = (m) => { current.replies.push(m); };
await import('../../src/engine/worker.js');
const handle = globalThis.onmessage;
globalThis.Worker = class { constructor() { this.replies = []; } postMessage(m) { Q.push([this, m]); } terminate() {} };
function pump(maxJobs) {
  let n = 0;
  while (Q.length && n < maxJobs) {
    const [w, m] = Q.shift();
    current = w;
    handle({ data: m });
    if (m.type === 'build') n++;
    for (const r of w.replies.splice(0)) w.onmessage({ data: r });
  }
}
const fire = (type, ev) => { for (const fn of (globalThis.__listeners.get(type) || [])) fn(ev); };

await import('../../src/engine/main.js');
const M = globalThis.__moon;
let frames = 0, errors = 0;
const step = (n, jobs = 1) => {
  for (let i = 0; i < n; i++) {
    simT += 1000 / 60;
    const cb = raf; raf = null;
    try { cb(simT); } catch (e) { errors++; if (errors < 4) console.log('FRAME ERROR', e && e.stack); if (!raf) raf = cb; }
    pump(jobs);
    frames++;
  }
};
const t0 = realNow();
while (!M.terrain.ready && realNow() - t0 < 120000) { step(1, 1); await new Promise((r) => setTimeout(r, 2)); }
console.log('terrain ready after', frames, 'frames,', ((realNow() - t0) / 1000).toFixed(0), 's; depth', M.pipe.mode);
// let the ground near the start build (a few hundred chunks)
const tb = realNow();
while (realNow() - tb < (+(process.env.BUILD_S || 150)) * 1000) { step(1, 6); if (frames % 50 === 0) await new Promise((r) => setTimeout(r, 1)); if (!Q.length && M.terrain.stats.queued === 0 && frames > 400) break; }
console.log('built for', ((realNow() - tb) / 1000).toFixed(0), 's:', M.terrain.stats.shown, 'chunks shown');
// walk forward (W) for 5 s, light the lantern, then fly up (G) for 3 s
fire('keydown', { code: 'KeyL', preventDefault() {} }); fire('keyup', { code: 'KeyL' });
fire('keydown', { code: 'KeyW', preventDefault() {} });
step(300, 1);
const p1 = M.perf();
fire('keydown', { code: 'KeyG', preventDefault() {} }); fire('keyup', { code: 'KeyG' });
fire('keydown', { code: 'Space', preventDefault() {} });
step(180, 1);
fire('keyup', { code: 'Space' }); fire('keyup', { code: 'KeyW' });
const p2 = M.perf();
console.log('walking:', JSON.stringify({ fps: p1.fps, shadowRedrawsPerS: p1.shadowRedrawsPerS, depth: p1.depth, systems: Object.fromEntries(Object.entries(p1.systems).map(([k, v]) => [k, v.ms])) }));
console.log('flying :', JSON.stringify({ fps: p2.fps, shadowRedrawsPerS: p2.shadowRedrawsPerS }));
console.log('light pool:', M.lightPool.active, 'in use of', M.lightPool.size, '; markers', M.lightPool.markers.size, '; lantern hidden as a marker:', M.lightPool.markers.size > 0);
console.log('renders', M.renderer.renders, 'shadow redraws', M.renderer.shadowRedraws, 'render targets used', M.renderer.targets.length, 'frames', frames, 'errors', errors);
const hud = globalThis.document.getElementById('hud').innerHTML;
console.log('F3 panel has the perf lines:', /perf: frame/.test(hud) && /js ms:/.test(hud) && /shaders/.test(hud));
process.exit(errors ? 1 : 0);
