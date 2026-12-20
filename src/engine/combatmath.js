// COMBAT (slice 1): the pure maths of a fight, testable in node (no three.js).
// - Each species' body: real mass, the step it can climb, what it bleeds, and
//   its hit volume as one or two capsules laid out like the drawn model
//   (sizes measured from assets/creatures/*.glb with tools/combat/measure-creatures.mjs).
// - What a strike along the crosshair meets: a ray against those capsules, with
//   a forgiving reach (the weapon's reach plus the creature's own radius) and a
//   small cone for swings; arrows and stones swept along their path.
// - How a blow moves a body: impulse from the blow's energy and the moving mass
//   (p = sqrt(2 m E)), knockback dv = p / M (heavier creatures move less),
//   flinch, stagger.
// - Standing on the real ground: step-up limits, gravity, landing harm.
// - What a Verse of the Cant does to a creature (damage, throw, burn, hush).
// Frame: positions in metres from the moon's centre; a creature's local frame is
// the one creatures.js draws it in: x = U x H (its left), y = U (up), z = H (forward).
// COMBAT.md is not a separate file: the design is in WEAPONS.md and CREATURES.md.

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ---------- the bodies ----------
// kg: adult mass. step: the highest ledge it climbs without help (a pit deeper
// than this holds it). bleed: blood | ichor | hemolymph | ash | splinter.
// caps: capsules [ax, ay, az, bx, by, bz, r] in local metres at scale 1.
// Masses: grey wolf 30-50 kg (Mech 1974, "Canis lupus", Mammalian Species 37);
// red deer stag 160-240 kg (Clutton-Brock et al. 1982); common raven 0.7-1.6 kg;
// brown trout 0.5-2 kg; adult people 60-80 kg. The fantasy and horror kinds are
// scaled from a person of 70 kg at 1.75 m by (height ratio)^3 and their build
// (one clearly marked guess each). Steps: wolf ~0.6 m and troll ~1.2 m (the
// design); people 0.55-0.6 m (a knee-high ledge, as the player's STEP_UP 0.58).
// Model sizes (height x width x length, m, measured): wolf 0.95 x 0.38 x 1.97,
// stag 1.89 x 0.86 x 1.64, people 1.56-2.05 tall, troll 2.68, orc 2.10, goblin
// 1.16, dwarf 1.36, wight 1.84, spider 0.62 x 2.55 x 1.87 (legs), Choir stalker
// 3.08, star-spawn 3.44 x 3.80, mi-go 0.49-2.21 (it hovers) x 2.69 (wings),
// shoggoth 1.72 x 3.71 x 3.76, raven 0.16 x 1.21 (wings), trout 0.66 long.
const up = (h, r) => [0, r, 0, 0, Math.max(r, h - r), 0, r];   // an upright body of height h
export const BODIES = {
  raven: { kg: 1.2, step: 0, bleed: 'blood', caps: [[0, -0.2, -0.25, 0, -0.2, 0.25, 0.1], [-0.5, -0.2, 0, 0.5, -0.2, 0, 0.08]] },
  stag: { kg: 190, step: 0.9, bleed: 'blood', caps: [[0, 1.05, -0.5, 0, 1.05, 0.38, 0.33], [0, 1.25, 0.45, 0, 1.65, 0.72, 0.16]] },
  wolf: { kg: 40, step: 0.6, bleed: 'blood', caps: [[0, 0.56, -0.55, 0, 0.56, 0.42, 0.26], [0, 0.62, 0.42, 0, 0.72, 0.86, 0.14]] },
  trout: { kg: 1.5, step: 0, bleed: 'blood', caps: [[0, 0.01, -0.3, 0, 0.01, 0.26, 0.08]] },
  pilgrim: { kg: 68, step: 0.58, bleed: 'blood', caps: [up(1.64, 0.27)] },
  warden: { kg: 80, step: 0.58, bleed: 'blood', caps: [up(1.95, 0.3)] },
  traveller: { kg: 72, step: 0.58, bleed: 'blood', caps: [up(1.85, 0.28)] },
  villager: { kg: 70, step: 0.58, bleed: 'blood', caps: [up(1.76, 0.27)] },
  scribe: { kg: 62, step: 0.58, bleed: 'blood', caps: [up(1.63, 0.27)] },
  scout: { kg: 64, step: 0.6, bleed: 'blood', caps: [up(1.56, 0.27)] },
  heard_cantor: { kg: 66, step: 0.58, bleed: 'blood', caps: [up(1.64, 0.27)] },
  elf: { kg: 62, step: 0.6, bleed: 'blood', caps: [up(1.9, 0.26)] },
  dwarf: { kg: 80, step: 0.55, bleed: 'blood', caps: [up(1.36, 0.3)] },     // guess: short and broad
  orc: { kg: 135, step: 0.8, bleed: 'blood', caps: [up(2.1, 0.38)] },       // guess: (2.1/1.75)^3 x 70 = 121 kg, heavier build
  goblin: { kg: 30, step: 0.5, bleed: 'blood', caps: [up(1.16, 0.22)] },    // guess: (1.16/1.75)^3 x 70 = 20 kg, wiry
  troll: { kg: 420, step: 1.2, bleed: 'blood', caps: [up(2.68, 0.58)] },    // guess: (2.68/1.75)^3 x 70 = 251 kg, a much heavier build
  wight: { kg: 50, step: 0.58, bleed: 'ash', caps: [up(1.84, 0.25)] },      // guess: a gaunt dead thing
  giant_spider: { kg: 85, step: 0.9, bleed: 'hemolymph', caps: [[0, 0.38, -0.62, 0, 0.38, 0.45, 0.28], [-1.0, 0.22, 0, 1.0, 0.22, 0, 0.15]] },   // guess
  choir_stalker: { kg: 160, step: 1.0, bleed: 'ichor', caps: [up(3.08, 0.32)] },
  star_spawn: { kg: 1500, step: 1.5, bleed: 'ichor', caps: [up(3.44, 0.62), [-1.6, 2.2, 0, 1.6, 2.2, 0, 0.35]] },
  mi_go: { kg: 70, step: 1.5, bleed: 'ichor', caps: [[0, 0.9, 0, 0, 1.85, 0, 0.38], [-1.15, 1.6, 0, 1.15, 1.6, 0, 0.2]] },
  shoggoth: { kg: 8000, step: 1.5, bleed: 'ichor', caps: [[-1.0, 0.86, 0, 1.0, 0.86, 0, 0.86], [0, 0.86, -1.0, 0, 0.86, 1.0, 0.86]] },   // guess: ~11 m3 of something denser than water, half of it
};
const DEFAULT_BODY = { kg: 70, step: 0.58, bleed: 'blood', caps: [up(1.8, 0.28)] };
export const bodyOf = (id) => BODIES[id] || DEFAULT_BODY;
export const massOf = (a) => bodyOf(a.id).kg * Math.pow(a.scale || 1, 3);
export const stepOf = (a) => bodyOf(a.id).step * (a.scale || 1);
// The widest a body reaches from its axis (m, scaled): reach is measured to this.
export function bodyRadius(a) {
  const b = bodyOf(a.id), sc = a.scale || 1;
  let m = 0;
  for (const c of b.caps) m = Math.max(m, c[6] + Math.max(Math.hypot(c[0], c[2]), Math.hypot(c[3], c[5])));
  return m * sc;
}
// The top of the body above its feet (m, scaled): where its name and health ride.
export function bodyTop(a) {
  const b = bodyOf(a.id), sc = a.scale || 1;
  let m = 0;
  for (const c of b.caps) m = Math.max(m, c[1] + c[6], c[4] + c[6]);
  return m * sc;
}

// ---------- capsules in the world ----------
// A creature's capsules as world segments, written into a reused Float64Array
// (7 numbers each: ax ay az bx by bz r). Returns how many.
const CAPS = new Float64Array(7 * 4);
export function capsulesOf(a, out = CAPS) {
  const b = bodyOf(a.id), sc = a.scale || 1, p = a.pos;
  const L = Math.hypot(p.x, p.y, p.z) || 1;
  const ux = p.x / L, uy = p.y / L, uz = p.z / L;
  // forward H, made tangent; a creature with none faces any way (upright bodies do not care)
  let hx = a.H ? a.H.x : 0, hy = a.H ? a.H.y : 0, hz = a.H ? a.H.z : 0;
  const hd = hx * ux + hy * uy + hz * uz;
  hx -= ux * hd; hy -= uy * hd; hz -= uz * hd;
  let hl = Math.hypot(hx, hy, hz);
  if (hl < 1e-6) {
    // any tangent
    if (Math.abs(uy) < 0.9) { hx = -uz; hy = 0; hz = ux; } else { hx = 0; hy = uz; hz = -uy; }
    hl = Math.hypot(hx, hy, hz);
  }
  hx /= hl; hy /= hl; hz /= hl;
  // x = U x H
  const xx = uy * hz - uz * hy, xy = uz * hx - ux * hz, xz = ux * hy - uy * hx;
  const n = Math.min(b.caps.length, 4);
  for (let i = 0; i < n; i++) {
    const c = b.caps[i], o = i * 7;
    for (let e = 0; e < 2; e++) {
      const lx = c[e * 3] * sc, ly = c[e * 3 + 1] * sc, lz = c[e * 3 + 2] * sc;
      out[o + e * 3] = p.x + xx * lx + ux * ly + hx * lz;
      out[o + e * 3 + 1] = p.y + xy * lx + uy * ly + hy * lz;
      out[o + e * 3 + 2] = p.z + xz * lx + uz * ly + hz * lz;
    }
    out[o + 6] = c[6] * sc;
  }
  return n;
}

// Closest approach of segments p(s) = P0 + s (P1 - P0) and q(t) = Q0 + t (Q1 - Q0),
// s, t in 0..1. Scalars in, the result in SEG (reused): { d, s, t }.
export const SEG = { d: 0, s: 0, t: 0 };
export function segSeg6(p0x, p0y, p0z, p1x, p1y, p1z, q0x, q0y, q0z, q1x, q1y, q1z) {
  const ux = p1x - p0x, uy = p1y - p0y, uz = p1z - p0z;
  const vx = q1x - q0x, vy = q1y - q0y, vz = q1z - q0z;
  const wx = p0x - q0x, wy = p0y - q0y, wz = p0z - q0z;
  const a = ux * ux + uy * uy + uz * uz, b = ux * vx + uy * vy + uz * vz, c = vx * vx + vy * vy + vz * vz;
  const d = ux * wx + uy * wy + uz * wz, e = vx * wx + vy * wy + vz * wz;
  const D = a * c - b * b;
  let s, t;
  if (a < 1e-12 && c < 1e-12) { s = 0; t = 0; }
  else if (a < 1e-12) { s = 0; t = clamp(e / c, 0, 1); }
  else if (c < 1e-12) { t = 0; s = clamp(-d / a, 0, 1); }
  else {
    s = D > 1e-12 ? clamp((b * e - c * d) / D, 0, 1) : 0;
    t = (b * s + e) / c;
    if (t < 0) { t = 0; s = clamp(-d / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - d) / a, 0, 1); }
  }
  const dx = wx + s * ux - t * vx, dy = wy + s * uy - t * vy, dz = wz + s * uz - t * vz;
  SEG.d = Math.sqrt(dx * dx + dy * dy + dz * dz); SEG.s = s; SEG.t = t;
  return SEG;
}

// The segment p0 -> p1 against a creature's capsules, padded by pad m.
// Returns the share along the segment (0..1) where it first comes within reach of
// the body, or -1. HIT.x/y/z: the nearest point on the body's axis (for blood).
export const HIT = { s: -1, gap: 0, x: 0, y: 0, z: 0, cap: 0, r: 0 };
export function segmentHitsBody(a, p0, p1, pad = 0) {
  const n = capsulesOf(a);
  let best = -1, gapBest = 0, ci = 0, bx = 0, by = 0, bz = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 7;
    const r = segSeg6(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, CAPS[o], CAPS[o + 1], CAPS[o + 2], CAPS[o + 3], CAPS[o + 4], CAPS[o + 5]);
    const gap = r.d - CAPS[o + 6];
    if (gap > pad) continue;
    if (best < 0 || r.s < best) {
      best = r.s; gapBest = gap; ci = i;
      bx = CAPS[o] + (CAPS[o + 3] - CAPS[o]) * r.t; by = CAPS[o + 1] + (CAPS[o + 4] - CAPS[o + 1]) * r.t; bz = CAPS[o + 2] + (CAPS[o + 5] - CAPS[o + 2]) * r.t;
    }
  }
  HIT.s = best; HIT.gap = gapBest; HIT.cap = ci; HIT.x = bx; HIT.y = by; HIT.z = bz; HIT.r = n ? CAPS[ci * 7 + 6] : 0;
  return best;
}
// A point (a thrown body's centre) against the capsules: true when within pad m of the surface.
export function pointInBody(a, p, pad = 0) {
  const n = capsulesOf(a);
  for (let i = 0; i < n; i++) {
    const o = i * 7;
    const r = segSeg6(p.x, p.y, p.z, p.x, p.y, p.z, CAPS[o], CAPS[o + 1], CAPS[o + 2], CAPS[o + 3], CAPS[o + 4], CAPS[o + 5]);
    if (r.d <= CAPS[o + 6] + pad) return true;
  }
  return false;
}
// The point of the body nearest to p (on its capsules' surface side): into out.
export function nearestOnBody(a, p, out) {
  const n = capsulesOf(a);
  let bd = Infinity;
  for (let i = 0; i < n; i++) {
    const o = i * 7;
    const r = segSeg6(p.x, p.y, p.z, p.x, p.y, p.z, CAPS[o], CAPS[o + 1], CAPS[o + 2], CAPS[o + 3], CAPS[o + 4], CAPS[o + 5]);
    if (r.d - CAPS[o + 6] < bd) {
      bd = r.d - CAPS[o + 6];
      out.x = CAPS[o] + (CAPS[o + 3] - CAPS[o]) * r.t; out.y = CAPS[o + 1] + (CAPS[o + 4] - CAPS[o + 1]) * r.t; out.z = CAPS[o + 2] + (CAPS[o + 5] - CAPS[o + 2]) * r.t;
      out.r = CAPS[o + 6];
    }
  }
  out.gap = bd;
  return out;
}

// ---------- what a blow meets ----------
// Forgiveness (m beyond the body's surface): a swing sweeps an arc, a thrust is a
// line, a fist is short but wide; CONE (deg): a swing still catches a body just
// off the crosshair. Game numbers.
export const MELEE_PAD = { swing: 0.35, thrust: 0.2, fist: 0.3 };
export const MELEE_CONE_DEG = { swing: 28, thrust: 10, fist: 22 };
// Reach is measured ACROSS the ground from your body's axis, not along the view
// from the eye: the eye is 1.7 m up, so looking down at a wolf 1.5 m away the
// view runs 2 m before it meets its back, and a 1.2 m knife measured from the eye
// never got there (one of the reasons blows missed). You stoop and lean into a
// blow; the view may run this much further than the reach when it slopes down.
export const MELEE_EYE_SLACK = 1.3;
export const CLICK_SLACK_M = 0.6;      // a body marked at the click is still struck if it is this much further off at the blow
export const CLICK_CONE_DEG = 55;      // ... and within this angle of the view
const P0 = { x: 0, y: 0, z: 0 }, P1 = { x: 0, y: 0, z: 0 }, NB = { x: 0, y: 0, z: 0, r: 0, gap: 0 };
const blowKind = (w) => (!w ? 'swing' : w.cls === 'fist' ? 'fist' : w.blow === 'thrust' ? 'thrust' : 'swing');
// The share of a vector (vx, vy, vz) across the ground at the eye (up = eye's radial).
function across(vx, vy, vz, ux, uy, uz) {
  const v = vx * ux + vy * uy + vz * uz;
  return Math.sqrt(Math.max(0, vx * vx + vy * vy + vz * vz - v * v));
}
// The creature a blow along the view reaches: eye {x,y,z}, F unit view, w a weapon
// spec (reach, blow, cls). Under the crosshair first (nearest along the view),
// then the swing's cone. Returns { agent, dist, how: 'ray' | 'cone', x, y, z } or null.
export function meleePick(agents, eye, F, w, opts = {}) {
  const kind = blowKind(w);
  const reach = (w && w.reach) || 0.9;
  const pad = opts.pad ?? MELEE_PAD[kind];
  const cosCone = Math.cos(((opts.coneDeg ?? MELEE_CONE_DEG[kind]) * Math.PI) / 180);
  const EL = Math.hypot(eye.x, eye.y, eye.z) || 1, ux = eye.x / EL, uy = eye.y / EL, uz = eye.z / EL;
  const fAcross = across(F.x, F.y, F.z, ux, uy, uz);            // share of the view across the ground
  let best = null, bestT = Infinity, cone = null, coneCos = -2;
  for (const a of agents) {
    if (!a || a.dead || !a.pos) continue;
    if (opts.skip && opts.skip(a)) continue;
    // the creature's radius added to the reach: the widest its capsules reach, or the
    // radius its species keeps from others (creaturemath), whichever is larger
    const rB = Math.max(bodyRadius(a), ((a.spec && a.spec.radius) || 0) * (a.scale || 1)), lim0 = reach + rB, L = lim0 + MELEE_EYE_SLACK;
    const lim = L + 4;
    const dx = a.pos.x - eye.x, dy = a.pos.y - eye.y, dz = a.pos.z - eye.z;
    if (dx > lim || dx < -lim || dy > lim || dy < -lim || dz > lim || dz < -lim) continue;
    P0.x = eye.x; P0.y = eye.y; P0.z = eye.z;
    P1.x = eye.x + F.x * L; P1.y = eye.y + F.y * L; P1.z = eye.z + F.z * L;
    const s = segmentHitsBody(a, P0, P1, pad);
    if (s >= 0) {
      const t = s * L, tS = Math.max(0, t - HIT.r);               // to the axis, and to its skin
      // where the view meets it: its skin within the weapon's reach plus its radius
      // (and the pad) along the view, or its axis within that across the ground
      const ok = tS <= lim0 + pad || t * fAcross <= lim0;
      if (ok && t < bestT) { bestT = t; best = { agent: a, dist: t, how: 'ray', x: HIT.x, y: HIT.y, z: HIT.z }; }
      if (ok) continue;
    }
    if (cosCone >= 1) continue;
    // the cone: the body's nearest point within reach (to its surface) and near the view
    nearestOnBody(a, eye, NB);
    const ex = NB.x - eye.x, ey = NB.y - eye.y, ez = NB.z - eye.z, el = Math.hypot(ex, ey, ez) || 1e-6;
    if (el - NB.r > reach + pad + MELEE_EYE_SLACK) continue;
    if (el - NB.r > reach + pad && across(ex, ey, ez, ux, uy, uz) - NB.r > reach + pad) continue;
    const c = (ex * F.x + ey * F.y + ez * F.z) / el;
    if (c >= cosCone && c > coneCos) { coneCos = c; cone = { agent: a, dist: el, how: 'cone', x: NB.x, y: NB.y, z: NB.z }; }
  }
  return best || cone;
}
// A body marked at the click, at the moment the blow lands: still in reach (with
// slack) and roughly in front? Returns the same shape as meleePick or null.
export function stillInReach(a, eye, F, w) {
  if (!a || a.dead || !a.pos) return null;
  const reach = (w && w.reach) || 0.9;
  const EL = Math.hypot(eye.x, eye.y, eye.z) || 1;
  nearestOnBody(a, eye, NB);
  const ex = NB.x - eye.x, ey = NB.y - eye.y, ez = NB.z - eye.z, el = Math.hypot(ex, ey, ez) || 1e-6;
  if (el - NB.r > reach + CLICK_SLACK_M + MELEE_EYE_SLACK) return null;
  if (el - NB.r > reach + CLICK_SLACK_M && across(ex, ey, ez, eye.x / EL, eye.y / EL, eye.z / EL) - NB.r > reach + CLICK_SLACK_M) return null;
  if ((ex * F.x + ey * F.y + ez * F.z) / el < Math.cos((CLICK_CONE_DEG * Math.PI) / 180)) return null;
  return { agent: a, dist: el, how: 'held', x: NB.x, y: NB.y, z: NB.z };
}
// The first creature a moving body's path p0 -> p1 meets this frame (an arrow, a
// sling stone): { agent, s, x, y, z } or null.
export function sweepBodies(agents, p0, p1, pad = 0.03, skipUid = -1) {
  let best = null;
  const mx = Math.min(p0.x, p1.x) - 5, Mx = Math.max(p0.x, p1.x) + 5;
  const my = Math.min(p0.y, p1.y) - 5, My = Math.max(p0.y, p1.y) + 5;
  const mz = Math.min(p0.z, p1.z) - 5, Mz = Math.max(p0.z, p1.z) + 5;
  for (const a of agents) {
    if (!a || a.dead || a.uid === skipUid || !a.pos) continue;
    const p = a.pos;
    if (p.x < mx || p.x > Mx || p.y < my || p.y > My || p.z < mz || p.z > Mz) continue;
    const s = segmentHitsBody(a, p0, p1, pad);
    if (s < 0) continue;
    if (!best || s < best.s) best = { agent: a, s, x: HIT.x, y: HIT.y, z: HIT.z };
  }
  return best;
}

// ---------- how a blow moves a body ----------
// Impulse of a blow of energy J (J) delivered by a moving mass m (kg): p = sqrt(2 m J).
export const blowImpulse = (J, mKg) => Math.sqrt(2 * Math.max(0, mKg) * Math.max(0, J));
// GAME NUMBERS (feel, not measurements): a living body takes most of a blow in its
// tissue and its stance, so the true dv = p / M of a sword cut on a wolf is
// ~0.6 m/s; KNOCK.FEEL lifts that so a hit reads on screen, heavier still moving less.
export const KNOCK = {
  FEEL: 3,           // x the true p / M
  MELEE_MAX: 5,      // m/s, a blow
  SPELL_MAX: 16,     // m/s, a Verse (PUSH may throw a wolf)
  FRICTION: 0.75,    // x g: a body skidding on its feet stops quickly
  STAGGER_DV: 1.4,   // m/s: a shove this hard staggers
  STAGGER_HARM: 0.22,// a hit taking this share of its life staggers
  BIG_HARM: 0.4,     // ... and this much staggers longer
};
export function knockDv(p, kg, max = KNOCK.MELEE_MAX) {
  return clamp((KNOCK.FEEL * Math.max(0, p)) / Math.max(0.5, kg), 0, max);
}
// The short show of a hit: lean (rad), its time (s), stagger (s, 0 = none).
export function hitShow(harm, dv, kg) {
  const h = clamp(harm || 0, 0, 1);
  const heavy = kg > 300 ? 0.55 : kg > 120 ? 0.8 : 1;        // big bodies sway less
  const lean = clamp((0.1 + 1.1 * h + 0.06 * dv) * heavy, 0.06, 0.55);
  let stagger = 0;
  if (h >= KNOCK.BIG_HARM) stagger = 1.1;
  else if (h >= KNOCK.STAGGER_HARM || dv >= KNOCK.STAGGER_DV) stagger = 0.6;
  return { lean, time: 0.32 + 0.25 * h, stagger };
}
// A damped spring for the lean: angle at time t (s) after a hit of peak `lean`.
export function leanAt(lean, t, time = 0.32) {
  if (t < 0 || t > time * 2.2) return 0;
  const w = Math.PI / time;
  return lean * Math.exp(-3 * t / time) * Math.sin(Math.min(Math.PI, w * t * 1.6) + 0.0001);
}

// ---------- the real ground ----------
export const FALL = {
  V_SAFE: 6.0,       // m/s at landing (~2.3 m of fall at 7.8 m/s2): above this the fall hurts
  SNAP_DOWN: 0.35,   // m: walking down a slope or a ledge this high the feet follow at once
  SNAP_UP_STEP: 1.0, // x step: a floor that rises under the feet by more is a roof or a wall, not ground (no more, or a body in a pit's wall pops out)
  PROBE: 40,         // m below the feet a floor is looked for
};
// Can a body standing at feetR step to a floor at floorR (radii, m)?
export const canStep = (feetR, floorR, step) => floorR !== null && floorR !== undefined && floorR - feetR <= step + 1e-6;
// One vertical step of a body's feet: st = { feetR, vUp, air }, floorR the ground
// under it (radius), g gravity (m/s2). Returns the landing speed (m/s) if it
// landed this step, else 0. Pure.
export function verticalStep(st, floorR, dt, g, step = 0.6) {
  if (floorR === null || floorR === undefined) floorR = st.feetR;   // unknown: stay
  const gap = st.feetR - floorR;
  if (!st.air) {
    if (gap < -1e-4) {
      // the floor rose under it: a step, a raised floor, a rising mound
      if (-gap <= step * FALL.SNAP_UP_STEP) st.feetR = floorR;
      return 0;
    }
    if (gap <= FALL.SNAP_DOWN) { st.feetR = floorR; st.vUp = 0; return 0; }
    st.air = true; st.vUp = Math.min(st.vUp, 0);                 // walked off an edge, or the ground went from under it
  }
  st.vUp -= g * dt;
  st.feetR += st.vUp * dt;
  if (st.feetR <= floorR) {
    const v = -st.vUp;
    st.feetR = floorR; st.vUp = 0; st.air = false;
    return Math.max(0, v);
  }
  return 0;
}
// The energy a landing at v m/s puts into a body of kg (J) beyond what it takes in stride.
export const fallJ = (kg, v) => (v > FALL.V_SAFE ? 0.5 * kg * (v * v - FALL.V_SAFE * FALL.V_SAFE) : 0);

// ---------- statuses ----------
// Fire on a body: wood and cloth burn at ~20-60 kW/m2 of flame; we take a burning
// creature to take ~350 J a second of harm (fire-rated, a bane to horrors) for BURN.S
// seconds unless it rolls clear (game numbers), and it panics.
export const BURN = { S: 6, J_PER_S: 350, PANIC_S: 4, SPREAD_M: 1.2, CELL_M: 2.2 };

// ---------- the Cant on a creature ----------
// What one clause of a Verse does to a creature it reaches. Returns null when this
// clause touches no creature, else { area, J, mat, edge, push (+1 push / -1 pull),
// throw (m/s radial), burn (s), stagger (s), flee (s), hush (s), quell (put out) }.
// area: 'cone' (from the hand), 'spot' (at the aimed point, radius r m), 'around'
// (radius r m about the caster), 'wide' (r m about the aimed point).
// J scales with the Verse's power where it is a blow. Game numbers, chosen against
// weaponmath HEALTH (a wolf ~1,000 J, a person ~800, a troll 5,000).
export function clauseOnCreatures(verb, noun, vector, rad = 2, power = 1) {
  const self = vector === 'SELF';
  const p = Math.max(0.2, power);
  const spot = (r) => (self ? { area: 'around', r } : { area: 'spot', r });
  switch (noun) {
    case 'WIND': case 'FORCE':
      if (self) return null;                                          // a SELF push throws you, not them
      if (verb === 'PUSH' || verb === 'WAKE') return { area: 'cone', push: 1, J: 0, mat: 'cant', edge: 'blunt', stagger: 0.8 };
      if (verb === 'PULL') return { area: 'cone', push: -1, J: 0, mat: 'cant', edge: 'blunt', stagger: 0.5 };
      return null;
    case 'STONE':
      if (verb === 'PUSH' || verb === 'PULL') return { area: 'cone', push: verb === 'PUSH' ? 1 : -1, J: 250 * p, mat: 'stone', edge: 'blunt', stagger: 0.8 };
      if (verb === 'REND' || verb === 'SEVER') return { ...spot(Math.min(3.5, rad * 0.42) + 0.6), J: 1100 * p, mat: 'cant', edge: 'blunt', stagger: 1.0 };
      if (verb === 'SHAPE') return { ...spot(Math.min(3.2, rad * 0.38) + 0.4), J: 1400 * p, mat: 'cant', edge: 'blunt', stagger: 1.2, throw: 3 };
      return null;
    case 'EMBER':
      if (verb === 'WAKE' || verb === 'PUSH' || verb === 'SHAPE') return { ...spot(2.6), J: 200 * p, mat: 'fire', edge: 'blunt', burn: BURN.S * Math.min(2, p), flee: BURN.S + BURN.PANIC_S };
      if (verb === 'HUSH' || verb === 'PULL') return { ...spot(rad * 2), quell: true };
      return null;
    case 'STORM':
      return { ...spot(3.2), J: 3200 * p, mat: 'fire', edge: 'blunt', stagger: 1.5, burn: 2.5, flee: 6 };
    case 'BELL':
      if (verb === 'WAKE') return { area: 'around', r: 22, stagger: 1.2, flee: 3 };
      return null;
    case 'LIGHT':
      if (verb === 'WAKE' || verb === 'SHAPE') return self ? null : { area: 'spot', r: 4, stagger: 0.7, horrorOnly: true };
      return null;
    case 'WATER':
      if (verb === 'HUSH' || verb === 'SHAPE') return { ...spot(2.4), stagger: 0.8 };   // the ice plate: footing goes
      return null;
    case 'FLESH':
      if (verb === 'REND' || verb === 'SEVER' || verb === 'PUSH') return { ...spot(Math.max(1.5, rad * 0.5)), J: 1300 * p, mat: 'cant', edge: 'cut', stagger: 0.8 };
      if (verb === 'HUSH') return { ...spot(rad * 2), stagger: 2.0 };
      return null;
    case 'BEAST': case 'DREAD': case 'HOLLOW': {
      const r = rad * 4;
      if (verb === 'HUSH') return { area: self ? 'around' : 'wide', r, hush: 8 };
      const harm = noun === 'HOLLOW' ? { J: 1600 * p, mat: 'cant', edge: 'blunt', horrorMul: 2 } : verb === 'SEVER' ? { J: 900 * p, mat: 'cant', edge: 'blunt', horrorOnly: true } : null;
      if (verb === 'PUSH' || verb === 'SEVER' || (noun === 'DREAD' && verb === 'WAKE')) return { area: self ? 'around' : 'wide', r, flee: noun === 'DREAD' ? 18 : 10, stagger: verb === 'SEVER' ? 1.5 : 0, ...(harm || {}) };
      if (noun === 'HOLLOW' && verb !== 'SEE') return { area: self ? 'around' : 'wide', r: Math.max(2, rad), ...harm, stagger: 1.0 };
      return null;
    }
    default: return null;
  }
}
// The idioms that reach creatures.
export function idiomOnCreatures(id, rad = 2, power = 1) {
  const p = Math.max(0.2, power);
  switch (id) {
    case 'quarry_blast': return { area: 'spot', r: rad * 0.55 + 1, J: 1200 * p, mat: 'cant', edge: 'blunt', stagger: 1.0 };
    case 'star_call': return { area: 'star', r: 6.5, J: 9000 * p, mat: 'fire', edge: 'blunt', throw: 9, burn: 4, stagger: 2 };
    case 'ash_quench': return { area: 'spot', r: rad * 2.5, quell: true };
    case 'glacier_step': return { area: 'spot', r: 2.6, stagger: 0.8 };
    case 'dead_air_shroud': return null;
    default: return null;
  }
}
// The dv a Verse's push gives a body of kg at distance t along a cone of length len
// (the same law as the props: cantaim.js pushDeltaV, J = 4,000 N s x power).
export function verseDv(power, kg, t, len, deep = 1) {
  const J = 4000 * Math.max(0, power) * (0.85 + 0.15 * deep);
  const fall = 1 - 0.5 * clamp(len > 0 ? t / len : 0, 0, 1);
  return clamp((J * fall) / Math.max(1, kg), 0, KNOCK.SPELL_MAX);
}
// Is p inside a cone from o along unit d of length len and half-angle tan tanH,
// padded by pad? Returns the distance along the axis or -1 (as cantaim.js inCone).
export function inConeP(p, o, d, len, tanH, pad = 0) {
  const vx = p.x - o.x, vy = p.y - o.y, vz = p.z - o.z;
  const t = vx * d.x + vy * d.y + vz * d.z;
  if (t < -pad || t > len + pad) return -1;
  const px = vx - d.x * t, py = vy - d.y * t, pz = vz - d.z * t;
  const rr = Math.max(0.6, t * tanH) + pad;
  return px * px + py * py + pz * pz <= rr * rr ? Math.max(0, t) : -1;
}

// Where a clause's area meets a creature: at = { pos (caster's eye), dir (aim, unit),
// aimP (the aimed point), spec: { len, halfDeg } }. Returns the distance from the
// clause's source (m) or -1. Bodies are measured to their nearest point.
const NB2 = { x: 0, y: 0, z: 0, r: 0, gap: 0 };
export function verseReach(e, a, at) {
  if (!e || !a || !a.pos) return -1;
  if (e.horrorOnly && !(a.spec && a.spec.kind === 'horror')) return -1;
  if (e.area === 'cone') {
    const len = (at.spec && at.spec.len) || 10, tanH = Math.tan((((at.spec && at.spec.halfDeg) || 18) * Math.PI) / 180);
    nearestOnBody(a, at.pos, NB2);
    return inConeP(NB2, at.pos, at.dir, len, tanH, NB2.r + 0.3);
  }
  const c = e.area === 'around' ? at.pos : at.aimP;
  if (!c) return -1;
  nearestOnBody(a, c, NB2);
  const dd = Math.hypot(NB2.x - c.x, NB2.y - c.y, NB2.z - c.z) - NB2.r;
  return dd <= (e.r || 0) ? Math.max(0, dd) : -1;
}
// What one clause does to one creature it reaches at distance t: the blow's energy
// (falling off to half at the area's edge), the shove (dv m/s and its unit
// direction, with a lift share), and statuses. power: the Verse's power, deep: its tier.
export function verseOnCreature(e, a, at, t, power = 1, deep = 1) {
  const kg = massOf(a);
  const len = e.area === 'cone' ? ((at.spec && at.spec.len) || 10) : Math.max(0.5, e.r || 1);
  const fall = 1 - 0.5 * clamp(t / len, 0, 1);
  const horror = a.spec && a.spec.kind === 'horror';
  const out = { J: 0, mat: e.mat || 'cant', edge: e.edge || 'blunt', dv: 0, dx: 0, dy: 0, dz: 0, lift: 0,
    burn: e.burn || 0, stagger: e.stagger || 0, flee: e.flee || 0, hush: e.hush || 0, quell: !!e.quell };
  if (e.J) out.J = e.J * fall * (horror && e.horrorMul ? e.horrorMul : 1);
  // the direction: along the aim for a cone, out from the centre for an area
  let dx, dy, dz;
  if (e.area === 'cone') { dx = at.dir.x; dy = at.dir.y; dz = at.dir.z; }
  else {
    const c = e.area === 'around' ? at.pos : at.aimP;
    dx = a.pos.x - c.x; dy = a.pos.y - c.y; dz = a.pos.z - c.z;
    const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
  }
  if (e.push) {
    let dv = verseDv(power, kg, t, len, deep);
    if (e.push < 0) {
      // toward the caster, no faster than will bring it to your feet (as the props: cantfx.js)
      const tx = at.pos.x - a.pos.x, ty = at.pos.y - a.pos.y, tz = at.pos.z - a.pos.z, tl = Math.hypot(tx, ty, tz) || 1;
      dx = tx / tl; dy = ty / tl; dz = tz / tl;
      dv = Math.min(dv, 1.5 + 0.9 * Math.sqrt(t));
    }
    out.dv = dv; out.lift = 0.25;                                 // cantaim.js PUSH.LIFT
  } else if (out.J > 0) {
    // a blow of the Cant moves the body as a blow would: J delivered by ~a person's weight of force
    out.dv = knockDv(blowImpulse(out.J, 10), kg, KNOCK.SPELL_MAX * 0.5);
  }
  if (e.throw) { out.dv = Math.max(out.dv, clamp((e.throw * 70) / Math.max(30, kg), 0, e.throw)); out.lift = Math.max(out.lift, 0.8); }
  out.dx = dx; out.dy = dy; out.dz = dz;
  return out;
}

// ---------- death ----------
// Does it fall on its side (a long body: four legs, a bird, a fish) rather than topple over?
export function fallsOnSide(id) {
  const c = bodyOf(id).caps[0];
  return Math.abs(c[1] - c[4]) < 0.05 && Math.hypot(c[0] - c[3], c[2] - c[5]) > 0.3;
}
// How far a body lying toward the local direction (lx, lz) (unit, in its own frame)
// pokes below its feet, so it can be lifted to lie on the ground (m, scaled).
export function lyingLift(a, lx, lz) {
  const b = bodyOf(a.id), sc = a.scale || 1;
  let m = 0;
  for (const c of b.caps) m = Math.max(m, c[0] * lx + c[2] * lz + c[6], c[3] * lx + c[5] * lz + c[6]);
  return Math.max(0, m) * sc;
}
// The time a body of height h takes to topple (s): a rod pivoting at its foot, from a
// small lean, ~ 1.7 sqrt(h / g) (a rod falling from 5 deg); clamped for feel.
export function toppleTime(a, g = 7.8) {
  const h = Math.max(0.3, bodyTop(a));
  return clamp(1.7 * Math.sqrt(h / g), 0.35, 1.3);
}
// The angle (rad) of a toppling body t s into a fall of time T: a quick start, a
// hard landing, and one small bounce.
export function toppleAngle(t, T) {
  if (t <= 0) return 0;
  const half = Math.PI / 2;
  if (t < T) { const k = t / T; return half * k * k; }
  const u = t - T;
  return half - 0.12 * Math.exp(-u * 9) * Math.abs(Math.sin(u * 14));
}
