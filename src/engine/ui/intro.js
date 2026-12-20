// FRONT END: the title shot and the intro's camera path and narration timeline
// (pure, tested in node: tests/frontend.test.mjs). Vectors are plain [x, y, z]
// arrays in metres from the moon's centre, the engine's frame (+Y north).
//
// The giant Ithrax hangs still over the Watched Hemisphere at +X (main.js: the
// moon is tidally locked to it). Its disc is 9.4 degrees in radius as seen from
// the moon (58,232 km across at 355,000 km), so the shots below look along +X
// to frame it and its rings; sky.js and giant.js draw it at infinity, so it
// looks right from anywhere near the moon.
//
// The intro moves the player's own position along the path (flying), so the
// engine streams the ground, lights the air and draws the sky from where the
// camera really is, and the path ends at eye height beside the waystation,
// where play begins. About 62 s:
//   0-12 s   high above the Watched side (9,000 km), on Ithrax and its rings
//   12-24 s  the view tips down past the Eye to the moon, falling to 1,500 km
//   24-38 s  down to 40 km over the Watched plains, 80 km short of the waystation
//   38-50 s  a low glide across the plains (400 m up, 4 km out)
//   50-58 s  down to 30 m, 120 m out, the waystation ahead
//   58-62 s  to eye height beside it; fade to black, then into play

export const INTRO_S = 62;
export const GIANT_DIR = [1, 0, 0];
const R_MOON = 3390000;     // m (planet.js R)

// ---------- small vector helpers (no allocation where an out is given) ----------
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
export function norm(a, out = [0, 0, 0]) { const l = len(a) || 1; out[0] = a[0] / l; out[1] = a[1] / l; out[2] = a[2] / l; return out; }
const add = (a, b, k = 1, out = [0, 0, 0]) => { out[0] = a[0] + b[0] * k; out[1] = a[1] + b[1] * k; out[2] = a[2] + b[2] * k; return out; };
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const ease = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
// spherical interpolation of unit vectors (falls back to a normalized lerp when nearly parallel)
export function slerp(a, b, t, out = [0, 0, 0]) {
  const c = clamp(dot(a, b), -1, 1);
  if (c > 0.9995) { out[0] = a[0] + (b[0] - a[0]) * t; out[1] = a[1] + (b[1] - a[1]) * t; out[2] = a[2] + (b[2] - a[2]) * t; return norm(out, out); }
  const th = Math.acos(c), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  out[0] = a[0] * wa + b[0] * wb; out[1] = a[1] * wa + b[1] * wb; out[2] = a[2] * wa + b[2] * wb;
  return norm(out, out);
}
// the tangent at unit vector u pointing towards direction d (north if d is straight up or down)
export function tangentTowards(u, d, out = [0, 0, 0]) {
  const k = dot(d, u);
  add(d, u, -k, out);
  if (len(out) < 1e-6) { out[0] = 0; out[1] = 1; out[2] = 0; add(out, u, -u[1], out); if (len(out) < 1e-6) { out[0] = 1; out[1] = 0; out[2] = 0; } }
  return norm(out, out);
}
// a point `dist` metres along the ground from unit u in tangent direction t (great circle)
export function along(u, t, dist, out = [0, 0, 0]) {
  const a = dist / R_MOON, c = Math.cos(a), s = Math.sin(a);
  out[0] = u[0] * c + t[0] * s; out[1] = u[1] * c + t[1] * s; out[2] = u[2] * c + t[2] * s;
  return norm(out, out);
}

// ---------- the intro path ----------
// site: [x, y, z] the waystation (m from the centre, on the ground).
// Returns keyframes { t, dir (unit), alt (m above the ground), look } where
// look is { dir } (a fixed direction) or { point } (looked at from the camera).
export function buildIntroPath(site) {
  const s = norm(site);
  const tg = tangentTowards(s, GIANT_DIR);        // on the ground, towards the giant: we glide in from the far side of it
  const back = (m) => along(s, tg, -m);
  const siteP = [site[0], site[1], site[2]];
  const lookAhead = (m) => { const d = along(s, tg, m); return [d[0] * R_MOON, d[1] * R_MOON, d[2] * R_MOON]; };   // a ground point past the site
  const hi = norm(add(s, tg, -0.5));
  return [
    { t: 0,  dir: hi, alt: 9.0e6, look: { dir: norm([1, 0.06, 0.03]) } },
    { t: 12, dir: norm(add(s, tg, -0.42)), alt: 8.2e6, look: { dir: norm([1, -0.02, -0.05]) } },
    { t: 24, dir: norm(add(s, tg, -0.22)), alt: 1.5e6, look: { point: siteP } },
    { t: 38, dir: back(80000), alt: 40000, look: { point: lookAhead(30000) } },
    { t: 50, dir: back(4000), alt: 400, look: { point: lookAhead(600) } },
    { t: 58, dir: back(120), alt: 30, look: { point: siteP } },
    { t: INTRO_S, dir: back(14), alt: 1.7, look: { point: siteP } },
  ];
}

// The camera at time t: writes out.pos ([x,y,z], m from the centre) and
// out.look (unit view direction). groundAt(unitDir) gives the ground height
// above R there (m; the sea counts as 0).
const _d = [0, 0, 0], _la = [0, 0, 0], _lb = [0, 0, 0];
function lookDir(k, camPos, out) {
  if (k.look.dir) { out[0] = k.look.dir[0]; out[1] = k.look.dir[1]; out[2] = k.look.dir[2]; return out; }
  const p = k.look.point;
  out[0] = p[0] - camPos[0]; out[1] = p[1] - camPos[1]; out[2] = p[2] - camPos[2];
  return norm(out, out);
}
export function sampleIntroCamera(path, t, groundAt, out = { pos: [0, 0, 0], look: [0, 0, 1], seg: 0 }) {
  const T = clamp(t, 0, path[path.length - 1].t);
  let i = 0;
  while (i < path.length - 2 && T > path[i + 1].t) i++;
  const a = path[i], b = path[i + 1];
  const f = ease((T - a.t) / Math.max(1e-6, b.t - a.t));
  slerp(a.dir, b.dir, f, _d);
  // altitude in log space: a steady feeling of descent from orbit to eye height
  const la = Math.log(a.alt + 1), lb = Math.log(b.alt + 1);
  const alt = Math.exp(la + (lb - la) * f) - 1;
  const g = Math.max(0, groundAt ? groundAt(_d) || 0 : 0);
  const r = R_MOON + g + alt;
  out.pos[0] = _d[0] * r; out.pos[1] = _d[1] * r; out.pos[2] = _d[2] * r;
  lookDir(a, out.pos, _la); lookDir(b, out.pos, _lb);
  slerp(_la, _lb, f, out.look);
  out.seg = i; out.alt = alt;
  return out;
}

// ---------- the narration timeline ----------
// [start, end] in seconds for each line (intro.text.js INTRO_LINES, same order)
export const LINE_TIMES = [[1.5, 8.5], [9.5, 17.5], [18.5, 25.5], [26.5, 33.5], [34.5, 42], [43, 50], [51, 58.5]];
export const LINE_FADE = 0.8;      // s in and out
export const FADE_OUT = [59.3, 62];  // the screen goes to black before play

// { line: index or -1, alpha: 0..1, black: 0..1, done }
export function sampleIntroText(t, out = { line: -1, alpha: 0, black: 0, done: false }) {
  out.line = -1; out.alpha = 0;
  for (let i = 0; i < LINE_TIMES.length; i++) {
    const [a, b] = LINE_TIMES[i];
    if (t >= a && t <= b) {
      out.line = i;
      out.alpha = Math.min(1, (t - a) / LINE_FADE, (b - t) / LINE_FADE);
      break;
    }
  }
  const [fa, fb] = FADE_OUT;
  out.black = t < 0.6 ? 1 - t / 0.6 : t <= fa ? 0 : Math.min(1, (t - fa) / (fb - fa));
  out.done = t >= INTRO_S;
  return out;
}

// ---------- the title shot ----------
// From where the player stands (unit up u), a slow drifting look at the giant
// and its rings: up to 7 degrees of slow sway (periods of 47 and 71 s). If the
// giant is below the horizon (the Far Side), look along the horizon towards it,
// 14 degrees up, at the stars and the ring arc.
const _t = [0, 0, 0], _e = [0, 0, 0], _b = [0, 0, 0];
export function titleLook(u, t, out = [0, 0, 1]) {
  const up = dot(GIANT_DIR, u);
  if (up > 0.12) { _b[0] = GIANT_DIR[0]; _b[1] = GIANT_DIR[1]; _b[2] = GIANT_DIR[2]; }
  else { tangentTowards(u, GIANT_DIR, _t); const a = 14 * Math.PI / 180; add([_t[0] * Math.cos(a), _t[1] * Math.cos(a), _t[2] * Math.cos(a)], u, Math.sin(a), _b); norm(_b, _b); }
  // sway: a little sideways and a little down, so the ground's edge comes and goes
  tangentTowards(u, _b, _t);
  _e[0] = _t[1] * u[2] - _t[2] * u[1]; _e[1] = _t[2] * u[0] - _t[0] * u[2]; _e[2] = _t[0] * u[1] - _t[1] * u[0];   // sideways on the ground
  const sx = Math.sin(t * 2 * Math.PI / 71) * 0.10, sy = -0.05 - 0.07 * (0.5 + 0.5 * Math.sin(t * 2 * Math.PI / 47));
  out[0] = _b[0] + _e[0] * sx + u[0] * sy; out[1] = _b[1] + _e[1] * sx + u[1] * sy; out[2] = _b[2] + _e[2] * sx + u[2] * sy;
  return norm(out, out);
}
