// BODIES (slice 4): the first-person view's maths - pure, tested in node
// (tests/s4bodies.test.mjs); fpview.js draws it.
//
// Camera space: +x right, +y up, -z forward, metres; the view's own camera has a
// fixed 58 deg vertical field so the hands keep their size whatever field of view
// the player chose for the world.
//   - Poses: where the right hand (and the left, for two-handed things, the bow,
//     the lantern and casting) rests for every class of held thing, how it is
//     gripped (finger curls), and key-framed moves over the weapon's own timing
//     (weapons.js phases: wind-up, the blow, recovery; the bow's draw; the
//     sling's whirl): a sword's diagonal cut, an axe's overhead chop, a spear's
//     two-handed thrust, a knife's stab, a fist's jab, a block per class.
//   - Work: digging (pick, shovel), felling (axe chops), packing earth, the Earth
//     Rite: looped moves while the work key is held.
//   - Casting the Cant: the left hand raised, fingers spread, a glow in the palm
//     in the Voice's colour; the release thrusts it out.
//   - Feel: idle breathing, walk and run bob tied to the steps (one dip per
//     footstep, a sway per stride; onStep for SOUND), the hands lagging behind
//     the look (a spring), taking up and putting away, a jolt when you are hit,
//     the lantern swinging on its bail.
//   - Arms: two-bone IK from a shoulder below the view to each hand.

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;

export const FP_FOV = 58;
export const SHOULDER = { r: [0.21, -0.34, 0.1], l: [-0.21, -0.34, 0.1] };
export const ARM = { upper: 0.3, fore: 0.27 };

// ---------- finger grips: curls of [thumb, index, middle, ring, little] 0..1, spread ----------
export const GRIPS = {
  relax: { c: [0.25, 0.3, 0.35, 0.4, 0.45], spread: 0.05 },
  fist: { c: [0.85, 1, 1, 1, 1], spread: 0 },
  grip: { c: [0.7, 0.82, 0.86, 0.9, 0.92], spread: 0 },      // round a haft of ~3 cm
  bowgrip: { c: [0.65, 0.75, 0.8, 0.85, 0.88], spread: 0 },
  pinch: { c: [0.55, 0.55, 0.6, 0.95, 1], spread: 0 },       // two fingers hooked on the string
  open: { c: [0.05, 0.05, 0.08, 0.12, 0.18], spread: 0.32 }, // casting: spread, palm out
  hook: { c: [0.4, 0.75, 0.8, 0.85, 0.85], spread: 0 },      // a lantern's bail
};
export function blendGrip(a, b, k, out = { c: [0, 0, 0, 0, 0], spread: 0 }) {
  const A = GRIPS[a] || GRIPS.relax, B = GRIPS[b] || GRIPS.relax;
  for (let i = 0; i < 5; i++) out.c[i] = A.c[i] + (B.c[i] - A.c[i]) * k;
  out.spread = A.spread + (B.spread - A.spread) * k;
  return out;
}

// ---------- rest poses per class: [x, y, z, rx, ry, rz] of each hand ----------
// r: right hand; l: left hand (null: out of view); two: the left hand is on the
// held thing at `two` m along its haft from the right hand; grip: finger grips.
export const REST = {
  none:   { r: [0.22, -0.36, -0.42, 0.25, 0.15, -0.2], l: [-0.24, -0.4, -0.44, 0.25, -0.15, 0.2], grip: ['relax', 'relax'], low: true },
  fist:   { r: [0.17, -0.25, -0.4, 0.15, 0.25, -0.35], l: [-0.17, -0.27, -0.44, 0.15, -0.25, 0.35], grip: ['fist', 'fist'] },
  knife:  { r: [0.2, -0.26, -0.42, 0.1, 0.1, -0.15], l: null, grip: ['grip', 'relax'] },
  seax:   { r: [0.22, -0.27, -0.43, 0.25, 0.1, -0.25], l: null, grip: ['grip', 'relax'] },
  sword:  { r: [0.22, -0.28, -0.44, 0.35, 0.12, -0.3], l: null, grip: ['grip', 'relax'] },
  axe:    { r: [0.2, -0.33, -0.38, 0.35, 0.25, -0.5], l: null, two: 0.32, grip: ['grip', 'grip'] },
  club:   { r: [0.2, -0.32, -0.38, 0.35, 0.25, -0.5], l: null, two: 0.28, grip: ['grip', 'grip'] },
  pick:   { r: [0.2, -0.34, -0.38, 0.3, 0.25, -0.55], l: null, two: 0.34, grip: ['grip', 'grip'] },
  shovel: { r: [0.2, -0.34, -0.36, 0.25, 0.3, -0.6], l: null, two: 0.42, grip: ['grip', 'grip'] },
  spear:  { r: [0.2, -0.3, -0.3, 0.05, 0.12, 0.0], l: null, two: 0.5, grip: ['grip', 'grip'] },
  bow:    { r: [0.1, -0.26, -0.36, 0.1, 0.2, -0.2], l: [-0.06, -0.16, -0.55, 0.0, 0.0, 0.25], grip: ['relax', 'bowgrip'], leftHolds: true },
  sling:  { r: [0.22, -0.24, -0.45, 0.2, 0.1, -0.2], l: null, grip: ['fist', 'relax'] },
};
export const classOf = (w, toolId) => {
  if (w && w.cls) return w.cls === 'fist' ? 'fist' : w.cls;
  if (toolId === 'hands' || toolId === 'rite' || !toolId) return 'none';
  return 'none';
};
// the left hand when only the right holds something (lantern, casting, nothing)
export const LEFT_LANTERN = [-0.24, -0.26, -0.48, 0.15, -0.2, 0.15];
export const LEFT_CAST = [-0.14, -0.13, -0.5, -1.15, -0.25, 0.25];
export const LEFT_IDLE = [-0.26, -0.48, -0.4, 0.3, -0.2, 0.25];

// ---------- moves: key frames over one normalised action (0..1) ----------
// Each key: [time, dx, dy, dz, drx, dry, drz] added to the right hand's rest.
// Swings: the wind-up runs to 0.5, the blow 0.5-0.62, recovery to 1 (actionT maps).
export const MOVES = {
  fist: [[0, 0, 0, 0, 0, 0, 0], [0.45, 0.02, 0.02, 0.08, -0.1, 0, 0.1], [0.56, -0.08, 0.1, -0.3, -0.2, -0.15, 0.3], [0.7, -0.05, 0.07, -0.2, -0.1, -0.1, 0.2], [1, 0, 0, 0, 0, 0, 0]],
  knife: [[0, 0, 0, 0, 0, 0, 0], [0.45, 0.03, 0.04, 0.1, 0.15, 0, 0], [0.56, -0.07, 0.08, -0.3, -0.25, -0.1, 0], [0.72, -0.04, 0.05, -0.18, -0.1, 0, 0], [1, 0, 0, 0, 0, 0, 0]],
  seax: [[0, 0, 0, 0, 0, 0, 0], [0.45, 0.1, 0.18, 0.05, -0.6, 0.3, -0.6], [0.56, -0.14, -0.08, -0.18, 0.7, -0.5, 0.5], [0.66, -0.2, -0.12, -0.12, 0.8, -0.6, 0.6], [1, 0, 0, 0, 0, 0, 0]],
  sword: [[0, 0, 0, 0, 0, 0, 0], [0.45, 0.12, 0.2, 0.06, -0.7, 0.35, -0.7], [0.56, -0.16, -0.1, -0.2, 0.8, -0.55, 0.6], [0.66, -0.24, -0.14, -0.12, 0.9, -0.65, 0.7], [1, 0, 0, 0, 0, 0, 0]],
  axe: [[0, 0, 0, 0, 0, 0, 0], [0.45, 0.04, 0.3, 0.12, -1.1, 0.1, 0.2], [0.56, -0.06, -0.12, -0.22, 0.6, -0.1, -0.1], [0.68, -0.07, -0.16, -0.16, 0.7, -0.1, -0.1], [1, 0, 0, 0, 0, 0, 0]],
  club: [[0, 0, 0, 0, 0, 0, 0], [0.45, 0.05, 0.28, 0.12, -1.0, 0.15, 0.2], [0.56, -0.08, -0.1, -0.22, 0.6, -0.2, -0.1], [0.68, -0.09, -0.15, -0.15, 0.7, -0.2, -0.1], [1, 0, 0, 0, 0, 0, 0]],
  pick: [[0, 0, 0, 0, 0, 0, 0], [0.45, 0.02, 0.32, 0.14, -1.2, 0.05, 0.25], [0.56, -0.04, -0.14, -0.2, 0.7, 0, -0.1], [0.7, -0.04, -0.17, -0.15, 0.75, 0, -0.1], [1, 0, 0, 0, 0, 0, 0]],
  shovel: [[0, 0, 0, 0, 0, 0, 0], [0.45, 0.02, 0.12, 0.12, -0.5, 0, 0.1], [0.56, -0.05, -0.08, -0.25, 0.4, 0, 0], [0.7, -0.05, -0.08, -0.2, 0.4, 0, 0], [1, 0, 0, 0, 0, 0, 0]],
  spear: [[0, 0, 0, 0, 0, 0, 0], [0.45, 0.02, 0.0, 0.16, 0.05, 0, 0], [0.56, -0.05, 0.03, -0.42, -0.05, -0.05, 0], [0.72, -0.04, 0.02, -0.3, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]],
  sling: [[0, 0, 0, 0, 0, 0, 0], [0.5, 0, 0.06, -0.1, -0.3, 0, 0], [0.6, -0.08, 0.02, -0.22, 0.3, -0.2, 0.2], [1, 0, 0, 0, 0, 0, 0]],
};
// blocks: the right hand's offset (and the blade's turn) while right is held
export const BLOCK = {
  fist: [-0.03, 0.12, 0.05, -0.4, 0.2, 0.5],
  knife: [-0.06, 0.1, 0.02, 0.2, 0.3, 1.1],
  seax: [-0.08, 0.14, 0.0, 0.2, 0.3, 1.25],
  sword: [-0.1, 0.16, 0.0, 0.25, 0.3, 1.35],
  axe: [-0.1, 0.18, -0.02, 0.4, 0.2, 1.2],
  club: [-0.1, 0.18, -0.02, 0.4, 0.2, 1.2],
  pick: [-0.1, 0.18, -0.02, 0.4, 0.2, 1.2],
  shovel: [-0.12, 0.2, -0.02, 0.4, 0.2, 1.25],
  spear: [-0.04, -0.04, -0.12, -0.12, 0.05, 0],
};
// work loops (period s and keys, as MOVES; time wraps)
export const WORK = {
  pick: { T: 0.95, k: [[0, 0, 0.1, 0.1, -0.9, 0, 0.2], [0.55, 0.02, 0.3, 0.14, -1.2, 0, 0.25], [0.68, -0.04, -0.16, -0.2, 0.75, 0, -0.1], [0.8, -0.03, -0.1, -0.12, 0.5, 0, 0], [1, 0, 0.1, 0.1, -0.9, 0, 0.2]] },
  axe: { T: 0.85, k: [[0, 0.1, 0.05, 0.08, -0.2, 0.6, 0.6], [0.5, 0.16, 0.08, 0.12, -0.2, 0.8, 0.7], [0.64, -0.14, -0.04, -0.2, 0.1, -0.5, -0.2], [0.8, -0.1, -0.02, -0.12, 0, -0.3, 0], [1, 0.1, 0.05, 0.08, -0.2, 0.6, 0.6]] },
  shovel: { T: 1.1, k: [[0, 0, 0.04, 0.05, -0.2, 0, 0], [0.35, -0.02, -0.12, -0.24, 0.45, 0, 0], [0.55, -0.02, -0.08, -0.26, 0.55, 0, 0.1], [0.78, -0.1, 0.12, -0.12, -0.3, -0.3, 0.4], [1, 0, 0.04, 0.05, -0.2, 0, 0]] },
  pack: { T: 0.8, k: [[0, 0, 0.12, 0, -0.4, 0, 0], [0.5, 0, 0.16, 0.02, -0.5, 0, 0], [0.62, 0, -0.16, -0.08, 0.4, 0, 0], [1, 0, 0.12, 0, -0.4, 0, 0]] },
  hands: { T: 0.9, k: [[0, 0, 0, 0, 0, 0, 0], [0.4, -0.02, -0.12, -0.14, 0.6, 0, 0], [0.7, -0.06, -0.1, -0.05, 0.4, -0.2, 0.2], [1, 0, 0, 0, 0, 0, 0]] },
};

// Sample a key list at time u (0..1) with smooth (cosine-eased Catmull-Rom) steps.
export function sampleKeys(keys, u, out) {
  const n = keys.length;
  if (u <= keys[0][0]) { for (let i = 0; i < 6; i++) out[i] = keys[0][i + 1]; return out; }
  if (u >= keys[n - 1][0]) { for (let i = 0; i < 6; i++) out[i] = keys[n - 1][i + 1]; return out; }
  let j = 0;
  while (j < n - 2 && keys[j + 1][0] < u) j++;
  const a = keys[j], b = keys[j + 1], p0 = keys[Math.max(0, j - 1)], p3 = keys[Math.min(n - 1, j + 2)];
  const t = (u - a[0]) / Math.max(1e-6, b[0] - a[0]);
  const t2 = t * t, t3 = t2 * t;
  for (let i = 1; i <= 6; i++) {
    // Catmull-Rom (tension 0.5), with the ends' tangents clamped to stop overshoot at the stops
    const m1 = j === 0 ? 0 : (b[i] - p0[i]) * 0.5, m2 = j + 2 >= n ? 0 : (p3[i] - a[i]) * 0.5;
    out[i - 1] = (2 * t3 - 3 * t2 + 1) * a[i] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * b[i] + (t3 - t2) * m2;
  }
  return out;
}
// weapons.js state -> 0..1 over the whole move. phase: 'wind' | 'strike' | 'recover';
// t: s into the phase; w: the weapon spec (windS, recoverS).
export function actionT(phase, t, w) {
  if (phase === 'wind') return 0.5 * clamp(t / Math.max(0.05, w.windS || 0.3), 0, 1);
  if (phase === 'strike') return 0.5 + 0.12 * clamp(t / 0.08, 0, 1);
  if (phase === 'recover') return 0.62 + 0.38 * clamp(t / Math.max(0.05, w.recoverS || 0.4), 0, 1);
  return 0;
}

// ---------- the bow and the sling ----------
// draw c (0..1): where the right hand pulls the string to (toward the cheek) and the
// bow's bend; after loosing, the hand reaches back over the shoulder for the next
// arrow (recovery 0..1).
export function bowPose(c, recover, out) {
  const k = sstep(0, 1, c);
  const r = out.r || (out.r = [0, 0, 0, 0, 0, 0]);
  r[0] = 0.1 - 0.03 * k; r[1] = -0.26 + 0.16 * k; r[2] = -0.36 + 0.2 * k; r[3] = 0.1; r[4] = 0.2 - 0.1 * k; r[5] = -0.2 + 0.2 * k;
  out.bend = k;
  out.arrow = c > 0.02;
  if (recover > 0) {
    const q = Math.sin(clamp(recover, 0, 1) * Math.PI);
    r[0] += 0.12 * q; r[1] += 0.18 * q; r[2] += 0.25 * q; r[3] -= 0.6 * q;
    out.nock = recover > 0.6;
  } else out.nock = false;
  return out;
}
// the sling's pouch on its cord (radius m) whirling over the head: angle at time t for
// charge c (two to three turns a second as it speeds up).
export function slingAngle(t, c) { return t * TAU * (1.6 + 1.2 * clamp(c, 0, 1)); }

// ---------- feel ----------
// Walk / run bob. st: { phase, dist }; ds: ground distance moved this frame (m); speed:
// m/s; onGround. Returns { x, y, rz, step } (step: a footfall this frame, for SOUND).
export const STRIDE = { walk: 1.5, run: 2.3 };   // m per two steps (a walking step ~0.75 m, a running stride longer)
export function bob(st, ds, speed, onGround, dt, out) {
  const run = sstep(3.2, 5.5, speed);
  const stride = STRIDE.walk + (STRIDE.run - STRIDE.walk) * run;
  const before = st.phase;
  if (onGround) st.phase += (ds / stride) * TAU;
  // the strength follows the speed with a little lag, so a stop settles
  const want = onGround ? sstep(0.3, 1.4, speed) * (1 + 1.4 * run) : 0;
  st.amp += (want - st.amp) * Math.min(1, dt * 8);
  const a = st.amp;
  out.x = Math.sin(st.phase) * 0.011 * a;
  out.y = -Math.abs(Math.sin(st.phase)) * 0.012 * a + 0.006 * a;
  out.rz = Math.sin(st.phase) * 0.018 * a;
  out.rx = Math.abs(Math.cos(st.phase)) * 0.01 * a;
  out.step = onGround && Math.floor(before / Math.PI) !== Math.floor(st.phase / Math.PI);
  return out;
}
// Breathing (fatigue 0..100 deepens and quickens it).
export function breath(t, fatigue, out) {
  const f = clamp((fatigue || 0) / 100, 0, 1);
  const hz = 0.25 + 0.35 * f, a = 0.0035 + 0.006 * f;
  const s = Math.sin(t * TAU * hz);
  out.y = s * a; out.rx = -s * a * 1.4; out.x = Math.sin(t * 0.37) * 0.0015;
  return out;
}
// The hands lag behind the look: a damped spring on the turn rate (rad/s yaw + left,
// pitch + up). st: { x, vx, y, vy }; returns offsets.
export function lookSway(st, yawRate, pitchRate, dt, out) {
  const tx = clamp(yawRate * 0.012, -0.05, 0.05), ty = clamp(-pitchRate * 0.01, -0.04, 0.04);
  const w = 11, h = Math.min(dt, 0.08);
  st.vx += (w * w * (tx - st.x) - 2 * w * 0.8 * st.vx) * h; st.x += st.vx * h;
  st.vy += (w * w * (ty - st.y) - 2 * w * 0.8 * st.vy) * h; st.y += st.vy * h;
  out.x = st.x; out.y = st.y; out.ry = st.x * 1.6; out.rx = -st.y * 1.6; out.rz = st.x * 1.2;
  return out;
}
// Taking up / putting away: 0 = away (below the view), 1 = in hand.
export function raiseOffset(k, out = { y: 0, rx: 0 }) { const e = sstep(0, 1, k); out.y = -0.4 * (1 - e); out.rx = 0.9 * (1 - e); return out; }
// A jolt when you are hit: decays in ~0.35 s; dir: +1 from the right, -1 the left.
export function hitJolt(t, dir, out) {
  if (t < 0 || t > 0.6) { out.x = out.y = out.z = out.rz = 0; return out; }
  const k = Math.exp(-9 * t) * Math.sin(t * 30 + 0.6);
  out.x = -0.03 * dir * k; out.y = -0.035 * k; out.z = 0.04 * k; out.rz = 0.12 * dir * k;
  return out;
}
// The lantern on its bail: a pendulum (length L m) driven by the hand's acceleration.
export function lanternSwing(st, ax, az, dt, L = 0.16, g = 7.8) {
  const h = Math.min(dt, 0.05);
  const w2 = g / L;
  st.vx += (-w2 * Math.sin(st.x) - ax / L * Math.cos(st.x) - 1.2 * st.vx) * h; st.x += st.vx * h;
  st.vz += (-w2 * Math.sin(st.z) - az / L * Math.cos(st.z) - 1.2 * st.vz) * h; st.z += st.vz * h;
  st.x = clamp(st.x, -1, 1); st.z = clamp(st.z, -1, 1);
  return st;
}

// ---------- arms: two-bone IK ----------
// S: shoulder, T: wrist (camera space), a: upper, b: fore length, pole: a direction the
// elbow bends toward. Writes the elbow into E and returns how far the reach was clamped.
export function ikElbow(S, T, a, b, pole, E) {
  let dx = T[0] - S[0], dy = T[1] - S[1], dz = T[2] - S[2];
  let d = Math.hypot(dx, dy, dz);
  const dMax = (a + b) * 0.999, dMin = Math.abs(a - b) + 1e-4;
  const dc = clamp(d, dMin, dMax);
  if (d < 1e-6) { dx = 0; dy = 0; dz = -1; d = 1; }
  const ux = dx / d, uy = dy / d, uz = dz / d;
  // the elbow's distance along the reach, and off it
  const x = (a * a - b * b + dc * dc) / (2 * dc);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  // the pole's part perpendicular to the reach
  let px = pole[0], py = pole[1], pz = pole[2];
  const pd = px * ux + py * uy + pz * uz;
  px -= pd * ux; py -= pd * uy; pz -= pd * uz;
  let pl = Math.hypot(px, py, pz);
  if (pl < 1e-6) { px = 0; py = -1; pz = 0; pl = 1; }
  E[0] = S[0] + ux * x + (px / pl) * h;
  E[1] = S[1] + uy * x + (py / pl) * h;
  E[2] = S[2] + uz * x + (pz / pl) * h;
  return d - dc;
}
