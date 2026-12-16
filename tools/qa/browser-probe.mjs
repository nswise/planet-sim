// QA gate, part 2: measures the running engine in headless Edge (Chrome DevTools Protocol).
//
//   npm run build:world                      (the probe tests build/world.js as it is)
//   node tools/qa/browser-probe.mjs all      (every scenario below, one after another)
//   node tools/qa/browser-probe.mjs orbit low forest      (some of them)
//   options: --secs=20 (measuring window), --gpu (use the real graphics card, not SwiftShader)
//
// Per scenario it waits until the chunks have loaded, then for --secs seconds
// records: frame time (requestAnimationFrame intervals), the main thread's
// time per frame for each engine function (CPU profiler, inclusive time),
// renderer.info (draw calls, triangles), an estimate of GPU memory (every
// buffer and texture in the scene, the shadow map and the canvas), the JS
// heap of the page and of every worker, the chunk jobs' round trips, and a
// float32 precision scan of everything drawn (the vertex transform done the
// way the GPU does it, in single precision, compared with doubles).
// The pole scenarios walk or fly straight north over a pole with W held down
// and log the position and the camera's heading.
//
// Writes tools/qa/out/<scenario>.json and .png, and prints a summary.
// The browser profile (which keeps the world map in IndexedDB) is kept in
// tools/qa/.cache/edge-profile, so only the first run waits for the map.

import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const outDir = path.join(here, 'out');
fs.mkdirSync(outDir, { recursive: true });
const argv = process.argv.slice(2);
const opt = (k, d) => { const a = argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split('=')[1] : d; };
const SECS = +opt('secs', 20), GPU = argv.includes('--gpu'), W = 1400, H = 850;
const LOAD_TIMEOUT = +opt('load', 900);

// hour for local noon at a longitude: (180 - lon) / 360 * 60.35
const noon = (lon) => (((180 - lon) / 360) * 60.35 + 60.35) % 60.35;
export const SCENARIOS = {
  orbit: { hash: `lat=22&lon=30&alt=9000000&pitch=-89&hour=${noon(30).toFixed(2)}`, kind: 'still' },
  low: { hash: `lat=47.2&lon=12.5&alt=300&pitch=-12&hour=${noon(12.5).toFixed(2)}`, kind: 'still' },
  forest: { hash: `lat=47.2&lon=12.5&alt=0&walk=1&pitch=-5&hour=${noon(12.5).toFixed(2)}`, kind: 'walk', keys: ['KeyW'] },
  'pole-walk-N': { hash: 'lat=89.9996&lon=20&alt=0&walk=1&yaw=0&pitch=-5&hour=10', kind: 'pole', keys: ['KeyW', 'ShiftLeft'], pole: 1 },
  'pole-walk-S': { hash: 'lat=-89.9996&lon=20&alt=0&walk=1&yaw=180&pitch=-5&hour=10', kind: 'pole', keys: ['KeyW', 'ShiftLeft'], pole: -1 },
  'pole-fly-N': { hash: 'lat=89.85&lon=20&alt=300&yaw=0&pitch=0&hour=10', kind: 'pole', keys: ['KeyW'], pole: 1 },
  'pole-fly-S': { hash: 'lat=-89.85&lon=20&alt=300&yaw=180&pitch=0&hour=10', kind: 'pole', keys: ['KeyW'], pole: -1 },
};

// ---------- hardware ----------
function hardware() {
  const ps = (c) => { try { return spawnSync('powershell', ['-NoProfile', '-Command', c], { encoding: 'utf8' }).stdout.trim(); } catch { return '?'; } };
  return {
    cpu: ps('(Get-CimInstance Win32_Processor | Select-Object -First 1 | ForEach-Object { $_.Name + \', \' + $_.NumberOfCores + \' cores / \' + $_.NumberOfLogicalProcessors + \' threads\' })'),
    ramGB: +(+ps('(Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory') / 2 ** 30).toFixed(1),
    gpus: ps('(Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name + \' (\' + [math]::Round($_.AdapterRAM / 1MB) + \' MB reported)\' }) -join \'; \''),
  };
}

// ---------- the part that runs in the page ----------
// Installed before the page's own scripts: counts frames and times each
// requestAnimationFrame callback (the engine's whole step()).
const PRELUDE = `(() => {
  const Q = window.__qa = { frames: [], cb: [], chunk: [], finish: [], cam: [], posLog: [], hooked: false };
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (f) => raf((t) => { const a = performance.now(); f(t); const b = performance.now(); if (Q.rec) { Q.frames.push(a); Q.cb.push(b - a); } });
  const hook = setInterval(() => {
    const m = window.__moon; if (!m || !m.terrain) return;
    const T = m.terrain; if (Q.hooked) return; Q.hooked = true;
    // chunk jobs: dispatch -> worker reply (one job per worker at a time, so this is the build time plus the copy back)
    const sent = new Map(), dispatch = T.dispatch.bind(T), onDone = T.onDone.bind(T), finish = T.finish.bind(T);
    T.dispatch = (w) => { const before = new Set((T.want || []).map((n) => n.key)); const r = dispatch(w); if (r) { for (const n of T.nodes.values()) if (n.state === 2 && !sent.has(n.key)) sent.set(n.key, { t: performance.now(), l: n.l }); } return r; };
    T.onDone = (msg, w) => { if (msg && msg.type === 'done' && sent.has(msg.key)) { const s = sent.get(msg.key); Q.chunk.push([s.l, performance.now() - s.t]); sent.delete(msg.key); } return onDone(msg, w); };
    T.finish = (n, res) => { const a = performance.now(); const r = finish(n, res); Q.finish.push([n.l, performance.now() - a]); return r; };
    // the renderer and the camera, from the scene's draw callback
    const sc = T.scene, prevB = sc.onBeforeRender;
    sc.onBeforeRender = function (r, s, c, ...rest) { Q.renderer = r; Q.camera = c; Q.tR = performance.now(); return prevB && prevB.call(this, r, s, c, ...rest); };
    clearInterval(hook);
  }, 20);
})();`;

// Runs in the page once loaded: precision, NaN, memory estimate, draw stats.
function pageScan() {
  const Q = window.__qa, M = window.__moon, T = M.terrain, scene = T.scene, cam = Q.camera, r = Q.renderer;
  const f = Math.fround;
  const out = { pos: [M.pos.x, M.pos.y, M.pos.z], alt: M.pos.length() - M.R };
  out.gl = (() => { try { const gl = r.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch (e) { return String(e); } })();
  out.info = { calls: r.info.render.calls, triangles: r.info.render.triangles, points: r.info.render.points, lines: r.info.render.lines, geometries: r.info.memory.geometries, textures: r.info.memory.textures, programs: r.info.programs ? r.info.programs.length : null };
  out.terrain = { ...T.stats };
  out.hud = document.getElementById('hud').innerText.replace(/\n/g, ' | ');
  // ---- precision: emulate the GPU's single-precision vertex transform ----
  cam.updateMatrixWorld(); scene.updateMatrixWorld();
  const view = cam.matrixWorldInverse.elements;
  const pxPerRad = (H) => (H / 2) / Math.tan((cam.fov * Math.PI / 180) / 2);
  const PX = pxPerRad(innerHeight);
  let worst = { px: 0 }, worst1k = { px: 0 }, maxAbsLocal = 0, maxAbsLocalNear = 0, nan = 0, verts = 0, bigLocalNear = 0;
  const mul = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
  const mulF = (m, x, y, z) => { // the GPU: float32 matrix, float32 vertex, float32 arithmetic
    const o = [0, 0, 0];
    for (let i = 0; i < 3; i++) o[i] = f(f(f(f(f(m[i]) * f(x)) + f(f(m[4 + i]) * f(y))) + f(f(m[8 + i]) * f(z))) + f(m[12 + i]));
    return o;
  };
  const mm = (a, b) => { const o = new Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + i] * b[j * 4 + k]; o[j * 4 + i] = s; } return o; };
  const seen = new Set(); const geoBytes = { ground: 0, water: 0, plants: 0, rocks: 0, clouds: 0, other: 0 };
  const texs = new Set();
  const kindOf = (o) => { let p = o; while (p) { if (p === T.root) return o.material && o.material === T.waterMat ? 'water' : 'ground'; if (T.plants && p === T.plants.group) return 'plants'; if (T.rocks && p === T.rocks.group) return 'rocks'; p = p.parent; } return o.material && o.material.type === 'ShaderMaterial' && o.renderOrder >= 20 && o.renderOrder < 30 ? 'clouds' : 'other'; };
  const perKind = {};
  scene.traverseVisible((o) => {
    const g = o.geometry; if (!g || !g.attributes || !g.attributes.position) return;
    for (const mat of [].concat(o.material || [])) for (const k in mat) { const v = mat[k]; if (v && v.isTexture) texs.add(v); }
    for (const mat of [].concat(o.material || [])) if (mat.uniforms) for (const k in mat.uniforms) { const v = mat.uniforms[k].value; if (v && v.isTexture) texs.add(v); }
    const kind = kindOf(o);
    if (!seen.has(g)) { seen.add(g); for (const k in g.attributes) geoBytes[kind] += g.attributes[k].array.byteLength; if (g.index) geoBytes[kind] += g.index.array.byteLength; }
    if (o.isInstancedMesh) { geoBytes[kind] += o.instanceMatrix.array.byteLength + (o.instanceColor ? o.instanceColor.array.byteLength : 0); }
    const P = g.attributes.position.array, st = g.attributes.position.itemSize || 3;
    const mats = [];
    if (o.isInstancedMesh) { const A = o.instanceMatrix.array; for (let i = 0; i < o.count; i++) mats.push(mm(o.matrixWorld.elements, Array.from(A.subarray(i * 16, i * 16 + 16)))); }
    else mats.push(o.matrixWorld.elements);
    const pk = (perKind[kind] ||= { objects: 0, verts: 0, worstPx: 0, worstErrM: 0, worstDistM: 0, maxLocal: 0 });
    pk.objects++;
    // vertices: all for small meshes, a stride for big ones (at most ~40k per object)
    const nv = P.length / st, step = Math.max(1, Math.floor(nv * mats.length / 40000));
    let ctr = 0;
    for (const MW of mats) {
      const MV = mm(view, MW);
      for (let i = 0; i < nv; i++) {
        if ((ctr++ % step) !== 0) continue;
        const x = P[i * st], y = P[i * st + 1], z = P[i * st + 2];
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) { nan++; continue; }
        const e = mul(MV, x, y, z), a = mulF(MV, x, y, z);
        const d = Math.hypot(e[0], e[1], e[2]); const err = Math.hypot(a[0] - e[0], a[1] - e[1], a[2] - e[2]);
        verts++; pk.verts++;
        const local = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
        if (o.isInstancedMesh) { /* local = model size; the instance offset is in the matrix */ }
        if (local > maxAbsLocal) maxAbsLocal = local;
        if (local > pk.maxLocal) pk.maxLocal = local;
        if (d < 10000) { if (local > maxAbsLocalNear) maxAbsLocalNear = local; if (local > 10000) bigLocalNear++; }
        if (d < 0.5) continue;
        const px = (err / d) * PX;
        if (px > pk.worstPx) { pk.worstPx = px; pk.worstErrM = err; pk.worstDistM = d; }
        if (px > worst.px) worst = { px, err, d, kind, local };
        if (d < 1000 && px > worst1k.px) worst1k = { px, err, d, kind, local };
      }
    }
  });
  out.precision = { verticesChecked: verts, nan, worstPx: worst, worstWithin1km: worst1k, maxLocalCoord: maxAbsLocal, maxLocalCoordWithin10km: maxAbsLocalNear, verticesWithLocalOver10kmWithin10km: bigLocalNear, perKind };
  // float32 copies of the camera's absolute position handed to shaders
  const p = M.pos; out.precision.absCamFloat32ErrM = Math.hypot(f(p.x) - p.x, f(p.y) - p.y, f(p.z) - p.z);
  out.precision.absCamUlpM = Math.max(...[p.x, p.y, p.z].map((v) => { const a = Math.abs(f(v)); const b = new Float32Array([a]); const u = new Uint32Array(b.buffer); u[0]++; return b[0] - a; }));
  // ---- GPU memory estimate ----
  let texBytes = 0; const texList = [];
  for (const t of texs) {
    const img = t.image || t.source && t.source.data; if (!img) continue;
    const w = img.width || 0, h = img.height || 0, dpt = img.depth || 1;
    const bpp = t.type === 1015 /* FloatType */ ? 16 : t.type === 1016 /* HalfFloat */ ? 8 : 4;
    const b = w * h * dpt * bpp * (t.generateMipmaps !== false && t.minFilter !== 1006 && t.minFilter !== 1003 ? 4 / 3 : 1);
    texBytes += b; texList.push([t.name || t.uuid.slice(0, 6), w, h, dpt, Math.round(b / 2 ** 20)]);
  }
  const dpr = r.getPixelRatio(), cw = innerWidth * dpr, ch = innerHeight * dpr;
  const canvasBytes = cw * ch * (4 + 4) * 2 + cw * ch * 4 * 4 * 2; // front/back colour+depth, plus 4x MSAA colour+depth
  let shadowBytes = 0; scene.traverse((o) => { if (o.isLight && o.castShadow && o.shadow && o.shadow.mapSize) shadowBytes += o.shadow.mapSize.x * o.shadow.mapSize.y * 8; });
  const geoTotal = Object.values(geoBytes).reduce((a, b) => a + b, 0);
  out.gpuMemMB = { geometryByKind: Object.fromEntries(Object.entries(geoBytes).map(([k, v]) => [k, +(v / 2 ** 20).toFixed(1)])), geometry: +(geoTotal / 2 ** 20).toFixed(1), textures: +(texBytes / 2 ** 20).toFixed(1), shadowMap: +(shadowBytes / 2 ** 20).toFixed(1), canvas: +(canvasBytes / 2 ** 20).toFixed(1), total: +((geoTotal + texBytes + shadowBytes + canvasBytes) / 2 ** 20).toFixed(1), textureList: texList.sort((a, b) => b[4] - a[4]).slice(0, 12) };
  out.heapMB = performance.memory ? { used: +(performance.memory.usedJSHeapSize / 2 ** 20).toFixed(1), total: +(performance.memory.totalJSHeapSize / 2 ** 20).toFixed(1) } : null;
  return out;
}

// ---------- CDP plumbing ----------
async function run(name, sc) {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const port = 9800 + Math.floor(Math.random() * 400);
  const prof = path.join(here, '.cache', 'edge-profile');
  fs.mkdirSync(prof, { recursive: true });
  const flags = GPU ? ['--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  const p = spawn(edge, ['--headless=new', ...flags, `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, `--window-size=${W},${H}`, '--disable-background-timer-throttling', '--disable-renderer-backgrounding', 'about:blank'], { stdio: 'ignore' });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let targets = [];
  for (let i = 0; i < 100; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.length) break; } catch {} await sleep(200); }
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pend = new Map(), logs = [], workers = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') logs.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 400));
    else if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) logs.push(m.params.type + ': ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
    else if (m.method === 'Target.attachedToTarget') workers.set(m.params.sessionId, m.params.targetInfo.type);
  };
  const cmd = (method, params = {}, sessionId) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify(sessionId ? { id: i, method, params, sessionId } : { id: i, method, params })); });
  const ev = async (expr) => { const r = await cmd('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || JSON.stringify(r.result.exceptionDetails)); return r.result?.result?.value; };
  await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Performance.enable');
  await cmd('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  await cmd('Page.addScriptToEvaluateOnNewDocument', { source: PRELUDE });
  const url = 'file:///' + path.join(root, 'world.html').replace(/\\/g, '/') + '#seed=Talveno&lazy=1&' + sc.hash;
  const t0 = Date.now();
  await cmd('Page.navigate', { url });
  // ---- wait for the map and the chunks ----
  let st = null, stable = 0;
  for (;;) {
    await sleep(2000);
    st = await ev(`window.__moon ? JSON.stringify({ ready: __moon.terrain.ready, s: __moon.terrain.stats, prog: __moon.terrain.progress }) : null`).catch(() => null);
    const s = st && JSON.parse(st);
    if (s && s.ready && s.s.queued === 0 && s.s.building === 0) { if (++stable >= 3) break; } else stable = 0;
    if ((Date.now() - t0) / 1000 > LOAD_TIMEOUT) { logs.push('load timeout: ' + st); break; }
  }
  const loadS = (Date.now() - t0) / 1000;
  const result = { scenario: name, url, loadS, swiftshader: !GPU };
  // ---- measure ----
  await cmd('Profiler.enable'); await cmd('Profiler.setSamplingInterval', { interval: 250 });
  if (sc.keys) for (const k of sc.keys) await ev(`dispatchEvent(new KeyboardEvent('keydown', { code: '${k}' })); 1`);
  if (sc.kind === 'pole') await ev(`(() => { const Q = __qa; Q.pt = setInterval(() => { const p = __moon.pos, c = Q.camera; let fw = null; if (c) { const d = c.getWorldDirection(new c.position.constructor()); fw = [d.x, d.y, d.z]; } Q.posLog.push([performance.now(), p.x, p.y, p.z, fw]); }, 100); return 1; })()`);
  await ev(`__qa.frames.length = 0; __qa.cb.length = 0; __qa.rec = true; 1`);
  await cmd('Profiler.start');
  await sleep(SECS * 1000);
  const prof2 = await cmd('Profiler.stop');
  await ev(`__qa.rec = false; clearInterval(__qa.pt); 1`);
  if (sc.keys) for (const k of sc.keys) await ev(`dispatchEvent(new KeyboardEvent('keyup', { code: '${k}' })); 1`);
  // frames
  const fr = await ev(`JSON.stringify({ f: __qa.frames, cb: __qa.cb })`).then(JSON.parse);
  const iv = fr.f.slice(1).map((t, i) => t - fr.f[i]).sort((a, b) => a - b), cb = [...fr.cb].sort((a, b) => a - b);
  const q = (a, p) => (a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : null);
  result.frames = { n: fr.f.length, fps: +(fr.f.length / SECS).toFixed(2), frameMsMedian: +q(iv, 0.5)?.toFixed(1), frameMsP95: +q(iv, 0.95)?.toFixed(1), stepMsMedian: +q(cb, 0.5)?.toFixed(2), stepMsP95: +q(cb, 0.95)?.toFixed(2), stepMsMax: +q(cb, 1)?.toFixed(1) };
  // CPU profile: inclusive main-thread ms per frame for named functions
  const pr = prof2.result.profile, byId = new Map(pr.nodes.map((n) => [n.id, n])), parent = new Map();
  for (const n of pr.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const incl = new Map(), dts = pr.timeDeltas;
  for (let i = 0; i < pr.samples.length; i++) {
    const dt = (dts[i + 1] ?? dts[i]) / 1000; const names = new Set();
    for (let n = pr.samples[i]; n !== undefined; n = parent.get(n)) { const cf = byId.get(n).callFrame; names.add(`${cf.functionName || '(anon)'}@${(cf.url || '').split('/').pop()}:${cf.lineNumber + 1}`); }
    for (const k of names) incl.set(k, (incl.get(k) || 0) + dt);
  }
  const perFrame = (ms) => +(ms / Math.max(1, fr.f.length)).toFixed(3);
  result.cpuTopInclusive = [...incl.entries()].sort((a, b) => b[1] - a[1]).filter(([k]) => !k.startsWith('(root)') && !k.startsWith('(program)') && !k.startsWith('(idle)')).slice(0, 40).map(([k, v]) => [k, perFrame(v)]);
  const pick = (re) => { let best = 0, key = null; for (const [k, v] of incl) if (re.test(k) && v > best) { best = v; key = k; } return { fn: key, msPerFrame: perFrame(best) }; };
  result.mainThreadMsPerFrame = {
    step: pick(/^step@world\.js/), terrainUpdate: pick(/^update@world\.js/), weatherFrame: pick(/^weatherFrame@/), render: pick(/^render@world\.js/),
    chunkArrival: pick(/^onDone@world\.js/), idle: perFrame(incl.get([...incl.keys()].find((k) => k.startsWith('(idle)'))) || 0),
  };
  // the rest
  Object.assign(result, await ev(`(${pageScan.toString()})()`));
  const chunkTimes = await ev(`JSON.stringify({ c: __qa.chunk, f: __qa.finish })`).then(JSON.parse);
  const byL = {}; for (const [l, ms] of chunkTimes.c) (byL[l] ||= []).push(ms);
  result.chunkJobMs = Object.fromEntries(Object.entries(byL).map(([l, a]) => { a.sort((x, y) => x - y); return [l, { n: a.length, median: +q(a, 0.5).toFixed(1), p95: +q(a, 0.95).toFixed(1) }]; }));
  const fin = chunkTimes.f.map((x) => x[1]).sort((a, b) => a - b);
  result.chunkFinishMainThreadMs = { n: fin.length, median: +(q(fin, 0.5) ?? 0).toFixed(2), p95: +(q(fin, 0.95) ?? 0).toFixed(2), max: +(q(fin, 1) ?? 0).toFixed(1) };
  const met = await cmd('Performance.getMetrics');
  const mv = Object.fromEntries(met.result.metrics.map((m) => [m.name, m.value]));
  result.pageHeapMB = +(mv.JSHeapUsedSize / 2 ** 20).toFixed(1);
  result.workerHeapMB = [];
  for (const [sid, type] of workers) if (type === 'worker') { const h = await cmd('Runtime.getHeapUsage', {}, sid); if (h.result) result.workerHeapMB.push(+(h.result.usedSize / 2 ** 20).toFixed(1)); }
  result.totalHeapMB = +(result.pageHeapMB + result.workerHeapMB.reduce((a, b) => a + b, 0)).toFixed(1);
  if (sc.kind === 'pole') result.pole = analysePole(await ev(`JSON.stringify(__qa.posLog)`).then(JSON.parse), sc.pole);
  const shot = await cmd('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(outDir, name + '.png'), Buffer.from(shot.result.data, 'base64'));
  result.consoleProblems = logs.slice(0, 20);
  fs.writeFileSync(path.join(outDir, name + '.json'), JSON.stringify(result, null, 1));
  ws.close(); p.kill();
  await sleep(1500);
  return result;
}

// The pole walk: did we cross, did we get stuck, how did the heading behave?
function analysePole(log, s) {
  const R = 3390000, deg = 180 / Math.PI;
  const rows = log.map(([t, x, y, z, fw]) => {
    const r = Math.hypot(x, y, z), lat = Math.asin(y / r) * deg, lon = Math.atan2(z, x) * deg;
    const axis = Math.hypot(x, z); // distance from the polar axis (m)
    // heading of the camera: angle from local north, clockwise towards east
    let hdg = null;
    if (fw) {
      const U = [x / r, y / r, z / r];
      let N = [-U[0] * U[1], 1 - U[1] * U[1], -U[2] * U[1]]; const nl = Math.hypot(...N); N = N.map((v) => v / nl);
      const E = [U[1] * N[2] - U[2] * N[1], U[2] * N[0] - U[0] * N[2], U[0] * N[1] - U[1] * N[0]];
      hdg = Math.atan2(fw[0] * E[0] + fw[1] * E[1] + fw[2] * E[2], fw[0] * N[0] + fw[1] * N[1] + fw[2] * N[2]) * deg;
    }
    return { t, lat, lon, axis, hdg, p: [x, y, z] };
  });
  if (rows.length < 2) return { samples: rows.length };
  // travel along a fixed great circle: the side of the pole we are on (sign of the
  // projection on the starting meridian's horizontal direction)
  const lon0 = rows[0].lon * Math.PI / 180, m = [Math.cos(lon0), Math.sin(lon0)];
  const side = rows.map((r) => r.p[0] * m[0] + r.p[2] * m[1]);
  let crossings = 0; for (let i = 1; i < side.length; i++) if (Math.sign(side[i]) !== Math.sign(side[i - 1]) && side[i] !== 0) crossings++;
  const travelled = rows.slice(1).reduce((a, r, i) => a + Math.hypot(r.p[0] - rows[i].p[0], r.p[1] - rows[i].p[1], r.p[2] - rows[i].p[2]), 0);
  const net = Math.hypot(rows.at(-1).p[0] - rows[0].p[0], rows.at(-1).p[1] - rows[0].p[1], rows.at(-1).p[2] - rows[0].p[2]);
  const minAxis = Math.min(...rows.map((r) => r.axis));
  const endSide = side.at(-1), startSide = side[0];
  // heading jumps between 100 ms samples
  let maxHdgJump = 0; for (let i = 1; i < rows.length; i++) if (rows[i].hdg !== null && rows[i - 1].hdg !== null) { let d = Math.abs(rows[i].hdg - rows[i - 1].hdg); if (d > 180) d = 360 - d; maxHdgJump = Math.max(maxHdgJump, d); }
  const verdict = crossings === 1 && Math.sign(endSide) !== Math.sign(startSide) && rows.at(-1).axis > 3 * minAxis + 5 ? 'crossed the pole and carried on'
    : crossings > 1 ? `went back and forth over the pole ${crossings} times (stuck at the pole)`
    : crossings === 0 && minAxis < 50 ? 'reached the pole and stopped or turned back' : 'did not reach the pole';
  return { samples: rows.length, start: { lat: +rows[0].lat.toFixed(5), lon: +rows[0].lon.toFixed(2), axisM: +rows[0].axis.toFixed(1) }, end: { lat: +rows.at(-1).lat.toFixed(5), lon: +rows.at(-1).lon.toFixed(2), axisM: +rows.at(-1).axis.toFixed(1) },
    minAxisM: +minAxis.toFixed(2), crossings, travelledM: +travelled.toFixed(1), netM: +net.toFixed(1), maxHeadingJumpDeg: +maxHdgJump.toFixed(1), verdict,
    trace: rows.filter((_, i) => i % Math.max(1, Math.floor(rows.length / 25)) === 0).map((r) => [+((r.t - rows[0].t) / 1000).toFixed(1), +r.lat.toFixed(5), +r.lon.toFixed(1), +r.axis.toFixed(1), r.hdg === null ? null : +r.hdg.toFixed(0)]) };
}

// ---------- main ----------
const names = argv.filter((a) => !a.startsWith('--'));
const list = names.length === 0 || names.includes('all') ? Object.keys(SCENARIOS) : names;
const hw = hardware();
console.log('hardware:', JSON.stringify(hw), GPU ? '(GPU)' : '(SwiftShader: rendering on the CPU)');
const all = { hardware: hw, when: new Date().toISOString(), results: {} };
for (const n of list) {
  if (!SCENARIOS[n]) { console.log('unknown scenario', n); continue; }
  console.log(`\n== ${n}`);
  const r = await run(n, SCENARIOS[n]);
  all.results[n] = r;
  const mt = r.mainThreadMsPerFrame;
  console.log(`load ${r.loadS.toFixed(0)} s | ${r.frames.fps} fps, frame ${r.frames.frameMsMedian} ms (p95 ${r.frames.frameMsP95}) | step ${r.frames.stepMsMedian} ms (p95 ${r.frames.stepMsP95}, max ${r.frames.stepMsMax})`);
  console.log(`main thread ms/frame: step ${mt.step.msPerFrame}, terrain.update ${mt.terrainUpdate.msPerFrame}, weatherFrame ${mt.weatherFrame.msPerFrame}, render ${mt.render.msPerFrame}, chunk arrival ${mt.chunkArrival.msPerFrame}`);
  console.log(`draw calls ${r.info.calls}, triangles ${r.info.triangles}, GPU memory est. ${r.gpuMemMB.total} MB (${JSON.stringify(r.gpuMemMB.geometryByKind)}, textures ${r.gpuMemMB.textures}), JS heap page ${r.pageHeapMB} MB + workers ${r.workerHeapMB.join('/')} MB`);
  console.log(`precision: worst ${r.precision.worstPx.px?.toFixed(3)} px (${r.precision.worstPx.kind}, error ${r.precision.worstPx.err?.toFixed(3)} m at ${r.precision.worstPx.d?.toFixed(0)} m), within 1 km ${r.precision.worstWithin1km.px?.toFixed(3)} px (${r.precision.worstWithin1km.kind}); NaN ${r.precision.nan}; float32 camera position error ${r.precision.absCamFloat32ErrM.toFixed(3)} m (ulp ${r.precision.absCamUlpM} m)`);
  console.log(`chunk jobs (worker round trip ms): ${JSON.stringify(r.chunkJobMs)}; main-thread finish: ${JSON.stringify(r.chunkFinishMainThreadMs)}`);
  if (r.pole) console.log('pole:', r.pole.verdict, JSON.stringify({ ...r.pole, trace: undefined }));
  for (const l of r.consoleProblems) console.log('  ' + l);
}
fs.writeFileSync(path.join(outDir, 'browser-summary.json'), JSON.stringify(all, null, 1));
