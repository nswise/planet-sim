// Player physics shared by the first-person controller and the tests.
// Pure functions on plain {x, y, z} objects (THREE.Vector3 works too), so
// node can test them without three.js or a browser.
//
// Locked design (PACK.md, master context section 0):
// - gravity 7.8 m/s2 at the reference radius; inverse-square above it and the
//   uniform-density approximation (linear in r) inside it, for deep caves;
// - the heading is POLE-SAFE: it is a tangent vector carried along by
//   parallel transport (the smallest rotation that takes the old "up" onto the
//   new one), never rebuilt from north/east, so walking over a pole keeps a
//   steady heading and comes out going south.
import { GRAVITY, MOON_RADIUS_KM } from '../environment.js';

export const RADIUS_M = MOON_RADIUS_KM * 1000;

/** Gravity (m/s2, magnitude) at distance r (m) from the moon's centre. */
export function gravityAt(r, radius = RADIUS_M, g0 = GRAVITY) {
  if (!(r > 0)) return 0;
  if (r < radius) return g0 * (r / radius);
  const q = radius / r;
  return g0 * q * q;
}

const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
function cross(a, b, out) {
  const x = a.y * b.z - a.z * b.y, y = a.z * b.x - a.x * b.z, z = a.x * b.y - a.y * b.x;
  out.x = x; out.y = y; out.z = z; return out;
}
function normalizeInto(v) {
  const l = Math.hypot(v.x, v.y, v.z);
  if (l > 0) { v.x /= l; v.y /= l; v.z /= l; }
  return l;
}
// any unit vector perpendicular to u (for a heading that has to be made up)
function anyTangent(u, out) {
  const ax = Math.abs(u.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  cross(ax, u, out); normalizeInto(out); return out;
}

/**
 * Carry the tangent heading `fwd` (unit, perpendicular to oldUp) onto the
 * tangent plane of newUp by the minimal rotation oldUp -> newUp. Writes fwd in
 * place and returns it, re-orthonormalised against newUp.
 */
export function transportHeading(fwd, oldUp, newUp) {
  const c = dot(oldUp, newUp);
  const k = cross(oldUp, newUp, { x: 0, y: 0, z: 0 });
  const s = normalizeInto(k);
  if (s > 1e-12) {
    // Rodrigues: v' = v c + (k x v) s + k (k.v)(1 - c)
    const kv = dot(k, fwd), kx = cross(k, fwd, { x: 0, y: 0, z: 0 });
    fwd.x = fwd.x * c + kx.x * s + k.x * kv * (1 - c);
    fwd.y = fwd.y * c + kx.y * s + k.y * kv * (1 - c);
    fwd.z = fwd.z * c + kx.z * s + k.z * kv * (1 - c);
  } else if (c < 0) {
    // exactly opposite ups (a teleport to the antipode): mirror the heading
    fwd.x = -fwd.x; fwd.y = -fwd.y; fwd.z = -fwd.z;
  }
  // remove round-off so fwd stays exactly tangent
  const d = dot(fwd, newUp);
  fwd.x -= newUp.x * d; fwd.y -= newUp.y * d; fwd.z -= newUp.z * d;
  if (normalizeInto(fwd) < 1e-9) anyTangent(newUp, fwd);
  return fwd;
}

/** Turn the tangent heading by `angle` radians about up; + turns right (towards fwd x up). */
export function yawHeading(fwd, up, angle) {
  if (!angle) return fwd;
  const r = cross(fwd, up, { x: 0, y: 0, z: 0 });
  const c = Math.cos(angle), s = Math.sin(angle);
  fwd.x = fwd.x * c + r.x * s; fwd.y = fwd.y * c + r.y * s; fwd.z = fwd.z * c + r.z * s;
  normalizeInto(fwd);
  return fwd;
}

/** Heading from compass yaw (0 = north, + = east) at up; north is +Y projected, with a fallback at the poles. */
export function headingFromYaw(up, yaw, out = { x: 0, y: 0, z: 0 }) {
  const n = { x: -up.x * up.y, y: 1 - up.y * up.y, z: -up.z * up.y };
  if (normalizeInto(n) < 1e-6) { n.x = 1 - up.x * up.x; n.y = -up.y * up.x; n.z = -up.z * up.x; normalizeInto(n); }
  const e = cross(n, up, { x: 0, y: 0, z: 0 });
  out.x = n.x * Math.cos(yaw) + e.x * Math.sin(yaw);
  out.y = n.y * Math.cos(yaw) + e.y * Math.sin(yaw);
  out.z = n.z * Math.cos(yaw) + e.z * Math.sin(yaw);
  normalizeInto(out);
  return out;
}

/** Peak height (m) of a jump with take-off speed v0 under surface gravity. */
export function jumpHeight(v0, g = GRAVITY) { return (v0 * v0) / (2 * g); }
