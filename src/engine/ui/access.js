// POLISH (slice 4): the pure parts of the accessibility options (tested in
// node: tests/polish.test.mjs). polish.js wires them to the page.
//
//   - mouse smoothing: each mouse movement is blended with the ones before it
//     (an exponential average of the deltas). 0 = the raw mouse;
//   - hold or toggle (run, crouch, guard/draw): in toggle mode one press turns
//     the action on and the next turns it off; the modules still see an
//     ordinary key (or button) held down and let go, so none of them changes;
//   - reduce motion: a factor other parts multiply their bob, sway and shake
//     by (window.__access.motion(), 1 or 0.25), and flashes they skip.

// ---------- mouse smoothing ----------
export function makeSmoother() { return { x: 0, y: 0, out: { x: 0, y: 0 } }; }
// a: 0..0.9 (settings.access.mouseSmooth). Returns st.out (no allocation).
export function smoothMouse(st, dx, dy, a) {
  if (!(a > 0)) { st.x = dx; st.y = dy; st.out.x = dx; st.out.y = dy; return st.out; }
  const k = a > 0.95 ? 0.95 : a;
  st.x = st.x * k + dx * (1 - k);
  st.y = st.y * k + dy * (1 - k);
  st.out.x = st.x; st.out.y = st.y;
  return st.out;
}
export function resetSmoother(st) { st.x = 0; st.y = 0; st.out.x = 0; st.out.y = 0; }

// ---------- hold or toggle ----------
// One per action. type: 'down' | 'up'; repeat: a key's auto-repeat.
// Returns 'pass' (let the event through), 'swallow' (stop it), or 'release'
// (stop it and send the modules a synthetic 'up': the action ends).
export function makeToggle() { return { on: false, waitUp: false }; }
export function toggleStep(st, type, repeat = false, mode = 'toggle') {
  if (mode !== 'toggle') return 'pass';
  if (type === 'down') {
    if (repeat) return st.on ? 'swallow' : 'pass';
    if (!st.on) { st.on = true; st.waitUp = true; return 'pass'; }
    st.on = false; st.waitUp = true;   // this press ends it; its own 'up' is swallowed below
    return 'release';
  }
  if (type === 'up') {
    if (st.waitUp) { st.waitUp = false; return 'swallow'; }
    if (st.on) return 'swallow';
    return 'pass';
  }
  return 'pass';
}
// A menu opened, the window lost focus or the mode changed: is something held to let go?
export function toggleReset(st) { const was = st.on; st.on = false; st.waitUp = false; return was; }

// ---------- reduce motion ----------
export const MOTION_REDUCED = 0.25;
export function motionFactor(access) { return access && access.reduceMotion ? MOTION_REDUCED : 1; }
