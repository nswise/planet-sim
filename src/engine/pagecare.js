// PERF (PERF.md): no heavy work while the tab is hidden, and an optional frame cap.
//
// The frame loop runs on requestAnimationFrame, which the browser already
// holds to the display's refresh (60, 120, 144 Hz...) and stops while the tab
// is hidden, so the game never draws at an unbounded rate. What did go on in a
// hidden tab was the chunk workers: each finished chunk at once started the
// next one in the queue, so up to 8 cores kept building ground nobody could
// see. Here the terrain is told when the page is hidden (lod.js then starts
// no new chunk) and when it is back.
//
// #fps=N (or #fps=0, the default: the display's own rate) caps the frame rate,
// for a monitor faster than the GPU can keep up with. A cap that divides the
// display's rate (72 on 144 Hz, 60 on 120 Hz) gives the most even frames.

export function fpsCapFrom(hash) {
  const m = /(?:^|[#&?])fps=(\d+)/.exec(hash || '');
  const v = m ? +m[1] : 0;
  return v >= 15 ? Math.min(v, 1000) : 0;
}

// Lets a frame through at most maxFps times a second (0 = every frame).
// Pure, for the tests: ready(now) says whether to draw at time now (ms).
export class FrameGate {
  constructor(maxFps = 0) { this.set(maxFps); this.next = 0; }
  set(maxFps) { this.maxFps = maxFps > 0 ? maxFps : 0; this.period = this.maxFps ? 1000 / this.maxFps : 0; }
  ready(now) {
    if (!this.period) return true;
    // half a millisecond of slack, so a 60 Hz display under a 60 cap never skips
    if (now < this.next - 0.5) return false;
    // keep the rhythm, but never fall behind by more than a frame
    this.next = Math.max(this.next + this.period, now);
    return true;
  }
}

// Pauses the terrain's chunk building while the page is hidden.
export function installPageCare({ terrain }) {
  if (typeof document === 'undefined' || !document.addEventListener) return;
  const sync = () => { terrain.paused = document.hidden === true; };
  document.addEventListener('visibilitychange', sync);
  sync();
}
