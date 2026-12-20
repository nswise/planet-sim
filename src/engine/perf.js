// PERF: a small built-in profiler for play-tests (PERF.md). It times each
// system of the frame on the main thread (performance.now() around each block,
// averaged over the last second), the GPU time of the draw where the browser
// allows it (EXT_disjoint_timer_query_webgl2), and reads renderer.info: draw
// calls, triangles, textures, geometries and shader programs. Shown in the F3
// info panel and returned by window.__moon.perf().
//
// Cost: one performance.now() per system per frame and no allocation in the
// frame (the text for the panel is only made when the panel asks, 4 times a second).
// Chrome rounds performance.now() to 0.1 ms (with jitter) on normal pages, so a
// single frame's figure is coarse; averaged over ~60 frames it is good to ~0.01 ms.

// the systems, in the order main.js's frame runs them
export const PS = {
  move: 0,       // walking/flying physics, ground and wall raycasts, collisions
  terrain: 1,    // chunk streaming, plants, rocks, river ribbons (lod.js)
  world: 2,      // builder aim, placed objects, falling trees, thrown props, lantern, door prompt
  minimap: 3,
  dig: 4,
  weather: 5,    // weatherhook.js: seasons, clouds, rain, wind
  fire: 6,       // fire spread, flames, puddles
  foot: 7,       // footprints
  sky: 8,        // light, sky and aerial-perspective uniforms
  sound: 9,
  shadow: 10,    // shadow box placement and the decision to redraw it
  gloam: 11,
  cant: 12,
  body: 13,      // body, first hour and creature-hunt hooks
  creatures: 14,
  render: 15,    // renderer.render: the CPU side of drawing (the GPU's own time is separate)
  hud: 16,
  combat: 17,    // COMBAT hook (combat.js): hit reactions, bursts, health bars, statuses (the creatures' real ground is in 'creatures')
};
export const PS_NAMES = Object.keys(PS);
const NS = PS_NAMES.length;

export class FrameProfiler {
  constructor(renderer = null) {
    this.acc = new Float64Array(NS);     // ms summed over the current window
    this.avg = new Float64Array(NS);     // ms per frame, last full window
    this.peak = new Float64Array(NS);    // worst single frame in the last window
    this.peakAcc = new Float64Array(NS);
    this.mark = 0;
    this.frameStart = 0;
    this.frames = 0;
    this.winStart = 0;
    this.frameAcc = 0; this.frameMs = 0; this.framePeakAcc = 0; this.framePeak = 0;  // whole frames (rAF to rAF)
    this.jsAcc = 0; this.jsMs = 0;       // the frame's own JavaScript (begin to end)
    this.fps = 0;
    this.lastBegin = 0;
    this.shadowFrames = 0; this.shadowFramesWin = 0; this.shadowRate = 0; // shadow redraws a second
    // GPU timer (where available): a few queries in flight, read back frames later
    this.gpu = null;
    this.gpuAcc = 0; this.gpuN = 0; this.gpuMs = -1;
    this.gpuShAcc = 0; this.gpuShN = 0; this.gpuShMs = -1;   // frames that redrew the shadow map
    this.gpuNoAcc = 0; this.gpuNoN = 0; this.gpuNoMs = -1;   // frames that did not
    this.info = { calls: 0, triangles: 0, points: 0, lines: 0, geometries: 0, textures: 0, programs: 0 };
    if (renderer) this.attachGpu(renderer);
  }

  attachGpu(renderer) {
    try {
      const gl = renderer.getContext();
      const ext = gl && gl.getExtension && gl.getExtension('EXT_disjoint_timer_query_webgl2');
      if (!ext || !gl.createQuery) return;
      this.gpu = { gl, ext, free: [], busy: [], cur: null };
      for (let i = 0; i < 6; i++) this.gpu.free.push({ q: gl.createQuery(), shadow: false });
    } catch (e) { this.gpu = null; }
  }

  // start of the frame (call first thing in the rAF callback)
  begin(now) {
    if (this.lastBegin) {
      const f = now - this.lastBegin;
      this.frameAcc += f;
      if (f > this.framePeakAcc) this.framePeakAcc = f;
    }
    this.lastBegin = now;
    if (!this.winStart) this.winStart = now;
    this.frameStart = this.mark = now;
  }

  // the time since the last mark belongs to system i
  lap(i) {
    const t = performance.now();
    const d = t - this.mark;
    this.acc[i] += d;
    if (d > this.peakAcc[i]) this.peakAcc[i] = d;
    this.mark = t;
  }

  // around renderer.render: GPU timing (one query at a time; skipped when all are busy)
  gpuBegin(shadowRedraw) {
    const g = this.gpu;
    if (!g || g.cur || !g.free.length) return;
    const e = g.free.pop();
    e.shadow = !!shadowRedraw;
    g.gl.beginQuery(g.ext.TIME_ELAPSED_EXT, e.q);
    g.cur = e;
  }

  gpuEnd() {
    const g = this.gpu;
    if (!g || !g.cur) return;
    g.gl.endQuery(g.ext.TIME_ELAPSED_EXT);
    g.busy.push(g.cur);
    g.cur = null;
  }

  pollGpu() {
    const g = this.gpu;
    if (!g || !g.busy.length) return;
    const gl = g.gl;
    const disjoint = gl.getParameter(g.ext.GPU_DISJOINT_EXT);
    while (g.busy.length) {
      const e = g.busy[0];
      if (!gl.getQueryParameter(e.q, gl.QUERY_RESULT_AVAILABLE)) break;
      g.busy.shift();
      if (!disjoint) {
        const ms = gl.getQueryParameter(e.q, gl.QUERY_RESULT) / 1e6;
        this.gpuAcc += ms; this.gpuN++;
        if (e.shadow) { this.gpuShAcc += ms; this.gpuShN++; } else { this.gpuNoAcc += ms; this.gpuNoN++; }
      }
      g.free.push(e);
    }
  }

  // end of the frame: renderer.info is read here (call after the last draw)
  end(renderer, shadowRedrawn) {
    const now = performance.now();
    this.jsAcc += now - this.frameStart;
    this.frames++;
    if (shadowRedrawn) this.shadowFramesWin++;
    this.pollGpu();
    if (renderer) {
      const r = renderer.info.render, m = renderer.info.memory, I = this.info;
      I.calls = r.calls; I.triangles = r.triangles; I.points = r.points; I.lines = r.lines;
      I.geometries = m.geometries; I.textures = m.textures;
      I.programs = renderer.info.programs ? renderer.info.programs.length : 0;
    }
    if (now - this.winStart >= 1000 && this.frames > 0) {
      const n = this.frames;
      for (let i = 0; i < NS; i++) { this.avg[i] = this.acc[i] / n; this.acc[i] = 0; this.peak[i] = this.peakAcc[i]; this.peakAcc[i] = 0; }
      this.frameMs = this.frameAcc / n; this.frameAcc = 0;
      this.framePeak = this.framePeakAcc; this.framePeakAcc = 0;
      this.jsMs = this.jsAcc / n; this.jsAcc = 0;
      this.fps = n * 1000 / (now - this.winStart);
      this.shadowRate = this.shadowFramesWin * 1000 / (now - this.winStart); this.shadowFramesWin = 0;
      this.gpuMs = this.gpuN ? this.gpuAcc / this.gpuN : -1;
      this.gpuShMs = this.gpuShN ? this.gpuShAcc / this.gpuShN : -1;
      this.gpuNoMs = this.gpuNoN ? this.gpuNoAcc / this.gpuNoN : -1;
      this.gpuAcc = this.gpuShAcc = this.gpuNoAcc = 0; this.gpuN = this.gpuShN = this.gpuNoN = 0;
      this.frames = 0;
      this.winStart = now;
    }
  }

  // a plain object for window.__moon.perf() (made on request only)
  snapshot(extra = {}) {
    const systems = {};
    for (let i = 0; i < NS; i++) systems[PS_NAMES[i]] = { ms: +this.avg[i].toFixed(3), peak: +this.peak[i].toFixed(2) };
    return {
      fps: Math.round(this.fps), frameMs: +this.frameMs.toFixed(2), worstFrameMs: +this.framePeak.toFixed(1),
      jsMs: +this.jsMs.toFixed(2),
      gpuMs: this.gpuMs < 0 ? null : +this.gpuMs.toFixed(2),
      gpuMsShadowFrames: this.gpuShMs < 0 ? null : +this.gpuShMs.toFixed(2),
      gpuMsOtherFrames: this.gpuNoMs < 0 ? null : +this.gpuNoMs.toFixed(2),
      shadowRedrawsPerS: +this.shadowRate.toFixed(1),
      drawCalls: this.info.calls, triangles: this.info.triangles, points: this.info.points, lines: this.info.lines,
      geometries: this.info.geometries, textures: this.info.textures, programs: this.info.programs,
      systems, ...extra,
    };
  }

  // the lines for the F3 panel (HTML)
  hudHtml(extra = '') {
    const parts = [];
    for (let i = 0; i < NS; i++) {
      const v = this.avg[i];
      if (v >= 0.05 || i === PS.render) parts.push(`${PS_NAMES[i]} ${v.toFixed(v >= 10 ? 0 : v >= 1 ? 1 : 2)}`);
    }
    const gpu = this.gpuMs < 0 ? 'gpu n/a' : `gpu ${this.gpuMs.toFixed(1)} ms` +
      (this.gpuShMs >= 0 && this.gpuNoMs >= 0 ? ` (shadow frames ${this.gpuShMs.toFixed(1)}, others ${this.gpuNoMs.toFixed(1)})` : '');
    const I = this.info;
    return `<span class="dim">perf: frame ${this.frameMs.toFixed(1)} ms (worst ${this.framePeak.toFixed(0)}) · js ${this.jsMs.toFixed(1)} ms · ${gpu}</span><br>` +
      `<span class="dim">js ms: ${parts.join(' · ')}</span><br>` +
      `<span class="dim">${I.calls} draws · ${(I.triangles / 1000).toFixed(0)}k tris · ${I.geometries} geo · ${I.textures} tex · ${I.programs} shaders · shadow ${this.shadowRate.toFixed(0)}/s${extra}</span>`;
  }
}
