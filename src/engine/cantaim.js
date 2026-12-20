// CAST FEEL (CANT.md "How casting feels now"): the pure maths behind aiming a Verse
// and the tables that give each kind of effect its own look and sound.
// No three.js, no DOM: tested in tests/cantfeel.test.mjs.
//
// - aimSpec(comp, strength): what shape a Verse's aim takes (self ring, ground ring
//   at the aimed point, a push cone, a fire line, a ballistic BOLT arc), its range
//   and the radius it really works at (the same numbers cantfx.js uses).
// - marchHeight(): a cheap ray-march of the view ray against the ground's height
//   function (no chunk meshes), with bisection at the crossing.
// - boltPath(): the BOLT's flight under the moon's gravity (physics.js gravityAt).
// - effectKind() / fxParams() / soundParams(): one visual and sound language per
//   kind of effect, scaled by the Marks (WIDE larger, SWIFT faster, DEEP denser,
//   SOFT muted) and by the Verse's strength; Vulgar Verses add the Choir's tear.

import { gravityAt } from './physics.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const hasMark = (comp, m) => !!(comp && comp.clauses && comp.clauses.some((c) => (c.marks || []).includes(m)));

// ---------------------------------------------------------------- ranges
// How far each Vector reaches from the eye. TOUCH is the lexicon's own "<= 6.5 m"
// (cant.js, and the fire system's K reach); the rest are feel numbers chosen so a
// Verse lands where you can see it clearly on the ground (a RING you throw a stone's
// length, a FIELD a little farther, an ANCHOR at arm's-length-plus).
export const RANGE = { SELF: 0, TOUCH: 6.5, RING: 18, FIELD: 24, ANCHOR: 10 };
export const STAR_CALL_RANGE = 40;          // Star-Call drags its fragment onto ground you can see
export const ROOT_FELL_RANGE = 14;          // the tree a Root-Fell can snap (was cantfx's own 14 m)
// A push or pull is a cone from the hand: its length and half-angle.
export const CONE = { TOUCH: 8, RING: 12, FIELD: 14, ANCHOR: 8, HALF_DEG: 18, WIDE_HALF_DEG: 30, WIDE_LEN: 1.4 };
// BOLT: a ballistic projectile (CANT.md: "obeying bodies.js gravity"). 38 m/s is a
// strong sling cast (sling stones leave the pouch at ~30-45 m/s); SWIFT doubles it
// (lexicon: "doubles Bolt muzzle velocity"). Flights longer than 4 s fizzle out of reach.
export const BOLT = { SPEED: 38, SWIFT_MULT: 2, MAX_T: 4, DT: 1 / 30 };

// ---------------------------------------------------------------- the Verse's own numbers
// Radius and duration exactly as cantfx.js has always computed them (CANT COSTS: a
// weak Verse reaches less): rad = (WIDE ? 6.5 : 3.2) x (0.85 + 0.15 deep) x (0.55 + 0.45 s).
export function verseRadius(comp, strength = 1) {
  const wide = hasMark(comp, 'WIDE');
  const deep = (comp && comp.deepTier) || 1;
  return (wide ? 6.5 : 3.2) * (0.85 + 0.15 * deep) * (0.55 + 0.45 * clamp(strength, 0, 1));
}
// dur = (LONG ? 30 : 12) s x powerMult (powerMult already carries the strength once cast)
export function verseDuration(comp, powerMult) {
  const pm = powerMult === undefined ? ((comp && comp.powerMult) || 1) : powerMult;
  return (hasMark(comp, 'LONG') ? 30 : 12) * pm;
}

// The radius the effect really works at, per Verse: the very numbers cantfx.js
// passes to the terrain, the fire and the creatures (so the ring shows the truth).
export function effectRadius(comp, rad) {
  if (!comp || !comp.clauses || !comp.clauses.length) return rad;
  const id = comp.idiom && comp.idiom.id;
  if (id === 'quarry_blast') return rad * 0.55;
  if (id === 'root_fell') return 1.2;
  if (id === 'dry_well_siphon') return rad;
  if (id === 'hearth_ward') return rad;
  if (id === 'glacier_step') return 2.4;
  if (id === 'ash_quench') return rad * 2.5;
  if (id === 'star_call') return 3.8;
  if (id === 'founders_ear') return 18;
  if (id === 'nail_drive') return rad;
  const c = comp.clauses[0], v = c.verb, n = c.noun;
  if (n === 'STONE' && (v === 'REND' || v === 'SEVER')) return Math.min(3.5, rad * 0.42);
  if (n === 'STONE' && v === 'SHAPE') return Math.min(3.2, rad * 0.38);
  if (n === 'EMBER' && (v === 'HUSH' || v === 'PULL')) return rad * 2;
  if (n === 'EMBER') return 1.0;                          // one fuel cell catches; the fire spreads itself
  if (n === 'WATER' && (v === 'HUSH' || v === 'SHAPE')) return 2.2;
  if (n === 'BEAST' || n === 'DREAD' || n === 'HOLLOW' || n === 'FLESH') return rad * 4;
  if (v === 'SEE') return 22;
  if (n === 'BELL' && v === 'WAKE') return 25;
  return rad;
}

// ---------------------------------------------------------------- kinds of effect
// One visual/sound language per kind (CANT.md section 1 palette).
export const KINDS = ['push', 'pull', 'fire', 'quench', 'light', 'veil', 'stone', 'water', 'wind',
  'bell', 'sight', 'storm', 'ward', 'beast', 'star'];

const IDIOM_KIND = {
  quarry_blast: 'stone', founders_span: 'stone', root_fell: 'stone', dry_well_siphon: 'water',
  hearth_ward: 'ward', glacier_step: 'water', gale_sled: 'wind', ash_quench: 'quench',
  star_call: 'star', founders_ear: 'sight', cold_forge: 'fire', dead_air_shroud: 'veil',
  blind_the_pupil: 'veil', nail_drive: 'ward', borrowed_eyes: 'beast',
};

export function effectKind(comp) {
  if (!comp || !comp.clauses || !comp.clauses.length) return 'push';
  const id = comp.idiom && comp.idiom.id;
  if (id && IDIOM_KIND[id]) return IDIOM_KIND[id];
  const c = comp.clauses[0], v = c.verb, n = c.noun;
  if (n === 'FLESH' || n === 'BEAST' || n === 'DREAD' || n === 'HOLLOW') return 'beast';
  if (c.vector === 'ANCHOR' || v === 'BIND') return 'ward';
  switch (n) {
    case 'STONE': return v === 'PUSH' ? 'push' : v === 'PULL' ? 'pull' : 'stone';
    case 'EMBER': return v === 'HUSH' || v === 'PULL' ? 'quench' : 'fire';
    case 'LIGHT': return v === 'VEIL' || v === 'HUSH' ? 'veil' : 'light';
    case 'WIND': return v === 'PUSH' ? 'push' : v === 'PULL' ? 'pull' : 'wind';
    case 'FORCE': return v === 'PULL' ? 'pull' : 'push';
    case 'WEIGHT': return v === 'HUSH' ? 'wind' : 'stone';
    case 'BELL': return v === 'HUSH' ? 'veil' : 'bell';
    case 'WATER': return v === 'PULL' ? 'pull' : 'water';
    case 'VEIN': case 'OMEN': case 'PATH': return v === 'WAKE' && n === 'PATH' ? 'wind' : 'sight';
    case 'STORM': return 'storm';
    default: return 'push';
  }
}

// ---------------------------------------------------------------- the aim's shape
// shape: 'self' (ring at your feet), 'area' (ground ring at the aimed point),
// 'cone' (push/pull from the hand), 'line' (to one point: fire, a tree), 'arc' (BOLT).
export function aimSpec(comp, strength = 1) {
  const rad = verseRadius(comp, strength);
  const kind = effectKind(comp);
  const base = { shape: 'area', range: RANGE.TOUCH, radius: effectRadius(comp, rad), rad, kind, tree: false, len: 0, halfDeg: 0, speed: 0, dash: false };
  if (!comp || !comp.clauses || !comp.clauses.length) return base;
  const c = comp.clauses[0], v = c.verb, n = c.noun, vec = c.vector || 'TOUCH';
  const id = comp.idiom && comp.idiom.id;
  const wide = hasMark(comp, 'WIDE');
  const selfLike = { ...base, shape: 'self', range: 0 };
  if (id) {
    if (id === 'founders_span' || id === 'gale_sled' || id === 'dead_air_shroud' || id === 'blind_the_pupil' ||
        id === 'borrowed_eyes' || id === 'founders_ear' || id === 'cold_forge') return { ...selfLike, dash: id === 'founders_span' };
    if (id === 'star_call') return { ...base, range: STAR_CALL_RANGE };
    if (id === 'root_fell') return { ...base, shape: 'line', range: ROOT_FELL_RANGE, tree: true };
    if (id === 'quarry_blast') {
      const len = CONE.TOUCH * (wide ? CONE.WIDE_LEN : 1);
      return { ...base, shape: 'cone', range: RANGE.TOUCH, len, halfDeg: wide ? CONE.WIDE_HALF_DEG : CONE.HALF_DEG };
    }
    return { ...base, range: RANGE[vec] || RANGE.TOUCH };
  }
  if (vec === 'SELF') {
    const dash = (v === 'PUSH' || v === 'WAKE') && (n === 'WIND' || n === 'FORCE' || n === 'PATH');
    return { ...selfLike, dash, lift: v === 'PULL' && (n === 'WIND' || n === 'FORCE') };
  }
  if (vec === 'BOLT') {
    const speed = BOLT.SPEED * (hasMark(comp, 'SWIFT') ? BOLT.SWIFT_MULT : 1);
    return { ...base, shape: 'arc', range: speed * BOLT.MAX_T, speed };
  }
  if (kind === 'push' || kind === 'pull') {
    const len = (CONE[vec] || CONE.TOUCH) * (wide ? CONE.WIDE_LEN : 1);
    return { ...base, shape: 'cone', range: len, len, halfDeg: wide ? CONE.WIDE_HALF_DEG : CONE.HALF_DEG };
  }
  if (v === 'SEE' || (n === 'BELL' && v === 'WAKE')) return selfLike;
  if (n === 'EMBER' && (v === 'WAKE' || v === 'PUSH' || v === 'SHAPE')) return { ...base, shape: 'line', range: RANGE[vec] || RANGE.TOUCH, tree: true };
  if (n === 'WEIGHT' && v === 'WAKE') return { ...base, shape: 'line', range: Math.max(12, RANGE[vec] || 0), tree: true, radius: 1.2 };
  return { ...base, range: RANGE[vec] || RANGE.TOUCH };
}

// Whether a hit at `hitDist` (m along the ray, < 0 for none) can be used: the
// distance to aim at (clamped to range) and why it cannot when it cannot.
export function clampAim(hitDist, range) {
  if (!(hitDist >= 0)) return { dist: range, ok: false, why: 'nothing' };
  if (hitDist > range) return { dist: range, ok: false, why: 'far' };
  return { dist: hitDist, ok: true, why: null };
}

// The message when an aim cannot be released.
export function aimRefusal(spec, why, hitDist) {
  const reach = `${spec.range.toFixed(spec.range < 10 ? 1 : 0)} m`;
  if (why === 'far') return `Out of range: that ground is ${Math.round(hitDist)} m away, this Verse reaches ${reach}`;
  return `Aim at the ground: this Verse reaches ${reach}`;
}

// ---------------------------------------------------------------- ray-march against the height function
// o: eye {x,y,z} (m from the moon's centre), d: unit direction, far: m.
// heightAt(ux, uy, uz) -> surface height above R0 under a unit direction (ground or water).
// Returns the distance to the first crossing, -1 for none within far, or -2 when the
// eye is already below the height field (a cave, a dug shaft): then only meshes can tell.
// Adaptive steps (0.35..4 m, smaller near the ground) and 5 bisections: ~20-30 height
// samples for a level look across 24 m (planet.js height ~9 us each in node: ~0.25 ms).
export function marchHeight(o, d, far, heightAt, R0, maxSteps = 48) {
  const gapAt = (t) => {
    const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
    const r = Math.hypot(x, y, z);
    return r - R0 - heightAt(x / r, y / r, z / r);
  };
  let g = gapAt(0);
  if (g < 0) return -2;
  let t = 0;
  for (let i = 0; i < maxSteps; i++) {
    const step = clamp(g * 0.6 + t * 0.02, 0.35, 4);
    let t1 = t + step;
    if (t1 > far) t1 = far;
    const g1 = gapAt(t1);
    if (g1 <= 0) {
      let a = t, b = t1;
      for (let k = 0; k < 5; k++) { const m = 0.5 * (a + b); if (gapAt(m) <= 0) b = m; else a = m; }
      return b;
    }
    if (t1 >= far) return -1;
    t = t1; g = g1;
  }
  return -1;
}

// ---------------------------------------------------------------- the BOLT's flight
// p0, v0: {x,y,z} start (m from the centre) and velocity (m/s). Integrates gravity
// toward the centre (gravityAt(r): 7.8 m/s2 at the surface) with semi-implicit Euler
// at BOLT.DT, until the path dips under the height field or maxT runs out.
// out: Float64Array(3n) for the points; returns { n, hit, x, y, z, t }.
export function boltPath(p0, v0, heightAt, R0, out, maxT = BOLT.MAX_T, dt = BOLT.DT) {
  let x = p0.x, y = p0.y, z = p0.z, vx = v0.x, vy = v0.y, vz = v0.z;
  const cap = out ? Math.floor(out.length / 3) : 0;
  let n = 0;
  const put = () => { if (n < cap) { out[n * 3] = x; out[n * 3 + 1] = y; out[n * 3 + 2] = z; n++; } };
  put();
  let gPrev = Math.hypot(x, y, z) - R0 - heightAt(x / Math.hypot(x, y, z), y / Math.hypot(x, y, z), z / Math.hypot(x, y, z));
  for (let t = dt; t <= maxT + 1e-9; t += dt) {
    const r = Math.hypot(x, y, z), g = gravityAt(r);
    vx -= (x / r) * g * dt; vy -= (y / r) * g * dt; vz -= (z / r) * g * dt;
    const px = x, py = y, pz = z;
    x += vx * dt; y += vy * dt; z += vz * dt;
    const r1 = Math.hypot(x, y, z), gap = r1 - R0 - heightAt(x / r1, y / r1, z / r1);
    if (gap <= 0) {
      // the crossing, by the share of the last step above ground
      const f = gPrev > 0 ? gPrev / (gPrev - gap) : 1;
      x = px + (x - px) * f; y = py + (y - py) * f; z = pz + (z - pz) * f;
      put();
      return { n, hit: true, x, y, z, t: t - dt + dt * f };
    }
    gPrev = gap;
    put();
  }
  return { n, hit: false, x, y, z, t: maxT };
}

// ---------------------------------------------------------------- cones (push / pull)
// Distance along the cone's axis of a point, or -1 when it is outside the cone.
// o: apex, d: unit axis, len: m, tanHalf: tan(half angle), pad: the target's radius.
export function inCone(px, py, pz, o, d, len, tanHalf, pad = 0) {
  const dx = px - o.x, dy = py - o.y, dz = pz - o.z;
  const t = dx * d.x + dy * d.y + dz * d.z;
  if (t < -pad || t > len + pad) return -1;
  const ex = dx - d.x * t, ey = dy - d.y * t, ez = dz - d.z * t;
  const perp = Math.hypot(ex, ey, ez);
  return perp <= Math.max(0, t) * tanHalf + pad + 0.3 ? Math.max(0, t) : -1;
}
// The push: an impulse J (N s) from the Verse, weaker toward the cone's end.
// 4,000 N s x power: a strong shove peaks near 1 kN for ~0.3 s (~300 N s), so the Cant
// hits like a dozen people; a 0.8 m granite boulder (~720 kg) leaves at ~5.5 m/s.
export const PUSH = { J: 4000, DV_MAX: 14, CREATURE_M: 2.5, LIFT: 0.25 };
export function pushDeltaV(power, mass, t, len, deepTier = 1) {
  const J = PUSH.J * Math.max(0, power) * (0.85 + 0.15 * deepTier);
  const fall = 1 - 0.5 * clamp(len > 0 ? t / len : 0, 0, 1);
  return Math.min(PUSH.DV_MAX, (J * fall) / Math.max(1e-3, mass));
}

// ---------------------------------------------------------------- the look of each kind
// Colours from CANT.md section 1 (Voices) plus the kind's own matter (dust, ember,
// ice...). count: particles at impact; size: m; speed: m/s; life: s; ringR: shock ring
// radius (x the effect radius); dome/seal/crack/tear/bolt: extra parts; light: flash.
const HEX = { ITHRAX: 0xb48cff, OUMBRA: 0xf59e0b, SAAL: 0xd6b272, UNNAMED: 0xe879f9, FOUNDER: 0xfbbf24, CHOIR: 0x9d4dff };
export const VOICE_HEX = HEX;
export const FX_TABLE = {
  push:   { colors: [0xfde68a, 0xffffff], dust: 0x8a7a63, count: 70, dustCount: 60, size: 0.22, speed: 9,  life: 0.9, ringR: 1.0, motion: 'shock',    light: 0 },
  pull:   { colors: [0xc4b5fd, 0xffffff], dust: 0x8a7a63, count: 90, dustCount: 20, size: 0.16, speed: 7,  life: 0.9, ringR: 0.6, motion: 'converge', light: 0 },
  fire:   { colors: [0xff7a1a, 0xffc04d, 0xff3d00], dust: 0x3a3430, count: 80, dustCount: 18, size: 0.20, speed: 2.6, life: 1.6, ringR: 0.5, motion: 'rise', light: 2.2, lightHex: 0xff8a33 },
  quench: { colors: [0xdbeafe, 0x93c5fd], dust: 0xd8dde6, count: 50, dustCount: 70, size: 0.45, speed: 1.4, life: 2.4, ringR: 0.9, motion: 'mist', light: 0 },
  light:  { colors: [0xe9d5ff, 0xffffff], dust: 0, count: 60, dustCount: 0, size: 0.14, speed: 1.8, life: 1.8, ringR: 0.4, motion: 'motes', light: 3.0, lightHex: 0xd8c8ff, bloom: true },
  veil:   { colors: [0x6d28d9, 0x1e1b4b], dust: 0, count: 70, dustCount: 0, size: 0.24, speed: 2.2, life: 1.6, ringR: 0.5, motion: 'swirl', light: 0, dome: true },
  stone:  { colors: [0xd6b272, 0xfde68a], dust: 0x6b5d4f, count: 30, dustCount: 90, size: 0.12, speed: 7,  life: 1.4, ringR: 0.8, motion: 'chips', light: 0, crack: true },
  water:  { colors: [0xe0f2fe, 0x7dd3fc], dust: 0xe7eef5, count: 60, dustCount: 30, size: 0.14, speed: 4,  life: 1.2, ringR: 0.9, motion: 'shards', light: 0.8, lightHex: 0xbfe6ff },
  wind:   { colors: [0xf1f5f9, 0xcbd5e1], dust: 0x9aa3ad, count: 90, dustCount: 20, size: 0.12, speed: 5,  life: 1.3, ringR: 0.7, motion: 'spiral', light: 0 },
  bell:   { colors: [0xd6b272, 0xfde68a], dust: 0x7a6a55, count: 30, dustCount: 80, size: 0.18, speed: 3,  life: 1.8, ringR: 1.0, motion: 'ripple', light: 0, rings: 3 },
  sight:  { colors: [0xb48cff, 0xe9d5ff], dust: 0, count: 80, dustCount: 0, size: 0.12, speed: 1.2, life: 1.8, ringR: 1.0, motion: 'scan', light: 0.8, lightHex: 0xb48cff },
  storm:  { colors: [0xe0e7ff, 0xb48cff], dust: 0x6b6b7a, count: 60, dustCount: 50, size: 0.16, speed: 8,  life: 0.8, ringR: 1.0, motion: 'shock', light: 6.0, lightHex: 0xdcd6ff, bolt: true },
  ward:   { colors: [0xfbbf24, 0xff6b35, 0xfff1c1], dust: 0, count: 70, dustCount: 0, size: 0.14, speed: 2.4, life: 1.6, ringR: 0.9, motion: 'sparks', light: 1.2, lightHex: 0xffc266, dome: true, seal: true },
  beast:  { colors: [0xe879f9, 0x7e22ce], dust: 0x2a1033, count: 80, dustCount: 40, size: 0.26, speed: 3,  life: 1.8, ringR: 0.8, motion: 'tendrils', light: 0.6, lightHex: 0xd36bff, tear: true },
  star:   { colors: [0xff6b35, 0xffd27a, 0xffffff], dust: 0x4a3d33, count: 150, dustCount: 140, size: 0.30, speed: 16, life: 2.2, ringR: 1.6, motion: 'shock', light: 8.0, lightHex: 0xffb070, crack: true, fall: true },
};

// The look of one cast: the kind's table scaled by Marks and strength.
// WIDE: larger (ring x1.6, spread x1.3); SWIFT: faster (speed x1.7, life x0.7);
// DEEP: denser (count x(1 + 0.45 per extra tier)); SOFT: muted (opacity x0.45, colour
// pulled to Founder gold, no flash); Vulgar: adds the Choir's violet tear and sparks.
export function fxParams(kind, comp, strength = 1) {
  const t = FX_TABLE[kind] || FX_TABLE.push;
  const wide = hasMark(comp, 'WIDE'), swift = hasMark(comp, 'SWIFT'), soft = !!(comp && comp.hasSoft) || hasMark(comp, 'SOFT');
  const deep = (comp && comp.deepTier) || 1;
  const s = clamp(strength, 0.2, 1);
  const dens = (1 + 0.45 * Math.max(0, deep - 1)) * (0.5 + 0.5 * s);
  const vulgar = !!(comp && comp.vulgarity === 'VULGAR');
  const p = {
    kind,
    colors: soft ? t.colors.map((c) => mixHex(c, HEX.FOUNDER, 0.55)) : t.colors.slice(),
    dust: t.dust,
    count: Math.round(t.count * dens * (wide ? 1.3 : 1)),
    dustCount: Math.round(t.dustCount * dens * (wide ? 1.4 : 1)),
    size: t.size * (wide ? 1.2 : 1),
    speed: t.speed * (swift ? 1.7 : 1) * (0.6 + 0.4 * s),
    life: t.life * (swift ? 0.7 : 1),
    ringScale: t.ringR * (wide ? 1.6 : 1),
    opacity: (soft ? 0.45 : 1) * (0.55 + 0.45 * s),
    motion: t.motion,
    light: soft ? 0 : t.light * (0.5 + 0.5 * s) * (vulgar ? 1.3 : 1),
    lightHex: t.lightHex || t.colors[0],
    dome: !!t.dome, seal: !!t.seal || soft, crack: !!t.crack, bolt: !!t.bolt, fall: !!t.fall,
    rings: t.rings || 1, bloom: !!t.bloom,
    tear: !!t.tear || vulgar, choir: vulgar ? HEX.CHOIR : 0,
    soft, vulgar, swift, wide, deep,
  };
  return p;
}

export function mixHex(a, b, k) {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  const r = Math.round(ar + (br - ar) * k), g = Math.round(ag + (bg - ag) * k), bl = Math.round(ab + (bb - ab) * k);
  return (r << 16) | (g << 8) | bl;
}

// The colour of a Verse's own glow (crosshair, hand, preview): its primary Voice,
// Founder gold when sealed SOFT, the Unnamed's magenta when forbidden.
export function verseHex(comp) {
  if (!comp) return HEX.SAAL;
  if (comp.hasSoft) return HEX.FOUNDER;
  return HEX[comp.primaryVoice] || HEX.SAAL;
}

// ---------------------------------------------------------------- the sound of each kind
// Layers synthesised in cantsound.js (WebAudio, no files): 'thump' (falling sine),
// 'noise' (filtered noise burst with a sweep), 'tones' (oscillators), 'crackle' (pops),
// 'bell' (inharmonic partials 1 : 2.76 : 5.40, a struck bar/bell), 'wrong' (detuned
// saws through a ring modulator, sliding down: the Choir's tongue).
// Each kind has cast (leaves the hand), travel (in flight) and impact layers.
const SOUND_TABLE = {
  push:   { cast: [['noise', 'bandpass', 500, 1800, 1.2, 0.25, 0.5]], impact: [['thump', 70, 32, 0.35, 1], ['noise', 'lowpass', 900, 250, 0.8, 0.5, 0.6]] },
  pull:   { cast: [['noise', 'bandpass', 1600, 400, 1.5, 0.35, 0.5]], impact: [['noise', 'bandpass', 300, 1200, 2, 0.45, 0.6, 0.35], ['thump', 50, 90, 0.2, 0.4]] },
  fire:   { cast: [['noise', 'highpass', 1500, 3000, 0.7, 0.2, 0.4]], impact: [['noise', 'lowpass', 400, 1200, 0.9, 0.9, 0.6], ['crackle', 10, 1400, 4200, 0.9, 0.5]] },
  quench: { cast: [['noise', 'bandpass', 1200, 900, 0.9, 0.25, 0.3]], impact: [['noise', 'highpass', 4000, 2500, 0.6, 1.4, 0.7]] },
  light:  { cast: [['tones', [1318.5, 1975.5], 'sine', 0.6, 0.4, 1.0]], impact: [['tones', [1760, 2637, 3520], 'sine', 1.4, 0.5, 1.0], ['noise', 'highpass', 6000, 8000, 0.5, 0.6, 0.12]] },
  veil:   { cast: [['noise', 'bandpass', 900, 300, 1.4, 0.5, 0.4]], impact: [['noise', 'lowpass', 700, 200, 0.7, 1.2, 0.5], ['tones', [146.8, 155.6], 'sine', 1.2, 0.3, 0.97]] },
  stone:  { cast: [['thump', 110, 60, 0.15, 0.5]], impact: [['thump', 90, 40, 0.4, 1], ['crackle', 9, 300, 1400, 0.5, 0.8], ['noise', 'lowpass', 800, 200, 0.8, 0.7, 0.5]] },
  water:  { cast: [['tones', [2093, 2349], 'sine', 0.3, 0.3, 1.0]], impact: [['crackle', 14, 2800, 6500, 0.7, 0.5], ['tones', [2637, 3136, 3951], 'triangle', 0.9, 0.35, 1.0]] },
  wind:   { cast: [['noise', 'bandpass', 300, 900, 3.5, 0.6, 0.5]], impact: [['noise', 'bandpass', 400, 1400, 4, 1.2, 0.6]] },
  bell:   { cast: [['bell', 98, 0.8, 0.5]], impact: [['bell', 65.4, 2.6, 1], ['thump', 45, 25, 0.9, 0.8]] },
  sight:  { cast: [['tones', [587.3, 880], 'sine', 0.5, 0.4, 1.5]], impact: [['tones', [1174.7], 'sine', 1.0, 0.5, 1.0], ['noise', 'bandpass', 2000, 6000, 5, 0.8, 0.2]] },
  storm:  { cast: [['noise', 'highpass', 2500, 5000, 0.7, 0.15, 0.5]], impact: [['noise', 'highpass', 1800, 600, 0.6, 0.25, 1.0], ['thump', 60, 28, 1.2, 0.9]] },
  ward:   { cast: [['tones', [523.25, 783.99], 'sine', 0.5, 0.35, 1.0]], impact: [['bell', 392, 1.6, 0.6], ['tones', [1046.5, 1568], 'sine', 1.2, 0.35, 1.0]] },
  beast:  { cast: [['tones', [123.5, 130.8], 'sawtooth', 0.6, 0.4, 0.9]], impact: [['tones', [92.5, 98, 138.6], 'sawtooth', 1.6, 0.5, 0.88], ['noise', 'bandpass', 700, 400, 2, 1.4, 0.4]] },
  star:   { cast: [['noise', 'bandpass', 3000, 200, 1.2, 1.2, 0.7]], impact: [['thump', 55, 20, 1.6, 1.2], ['noise', 'lowpass', 1500, 150, 0.7, 2.0, 1.0], ['crackle', 18, 600, 3000, 1.4, 0.7]] },
};
// travel: a hum while a bolt or streak flies (pitch by Voice), the same for all kinds.
const TRAVEL = { ITHRAX: 880, OUMBRA: 330, SAAL: 110, UNNAMED: 123.5, FOUNDER: 523.25, NEUTRAL: 220 };

// gain: loudness, from the Verse's own loudness (its Audibility before the place),
// so a quiet sealed Verse is barely audible and a loud Vulgar one is loud:
// 0.10 x clamp(sqrt(baseAud/6), 0.35, 1.8), SOFT x0.35; Vulgar adds the 'wrong' layer
// (louder with the Audibility) and detunes the rest a little flat.
export function soundParams(kind, comp, loudness) {
  const t = SOUND_TABLE[kind] || SOUND_TABLE.push;
  const soft = !!(comp && comp.hasSoft);
  const vulgar = !!(comp && comp.vulgarity === 'VULGAR');
  const loud = Number.isFinite(loudness) ? loudness : 4;
  const gain = 0.10 * clamp(Math.sqrt(Math.max(0, loud) / 6), 0.35, 1.8) * (soft ? 0.35 : 1);
  const wrong = vulgar ? [['wrong', 110 + 40 * Math.min(3, loud / 8), 1.1 + Math.min(1.2, loud / 20), clamp(0.35 + loud / 30, 0.35, 1)]] : [];
  return {
    kind, gain, soft, vulgar,
    detune: vulgar ? -38 : 0,                   // cents: the Choir's flat
    lowpass: soft ? 1400 : 0,                   // sealed Verses are muffled too
    cast: t.cast.concat(vulgar ? wrong.map((w) => ['wrong', w[1] * 1.5, 0.5, w[3] * 0.6]) : []),
    travel: [['tones', [TRAVEL[(comp && comp.hasSoft) ? 'FOUNDER' : (comp && comp.primaryVoice)] || 220], vulgar ? 'sawtooth' : 'triangle', 1, 0.35, 1.0]],
    impact: t.impact.concat(wrong),
  };
}

// The Verse's own loudness for sound (its Audibility before the place's exposure):
// audibilityDelta / exposureMult, as cantcost.js reads it for the body cost.
export function verseLoudness(comp) {
  if (!comp) return 0;
  const e = comp.exposureMult > 0 ? comp.exposureMult : 1;
  return Math.max(0, (comp.audibilityDelta || 0) / e);
}

// Camera kick (radians of pitch at peak) for an impact of this kind and strength.
export function kickFor(kind, comp, strength = 1, dist = 0) {
  const base = { push: 0.022, stone: 0.012, bell: 0.03, storm: 0.03, star: 0.07, beast: 0.01 }[kind] || 0;
  if (!base) return 0;
  const id = comp && comp.idiom && comp.idiom.id;
  const k = base * (id === 'quarry_blast' ? 1.8 : 1) * (hasMark(comp, 'WIDE') ? 1.3 : 1) * (0.5 + 0.5 * clamp(strength, 0.2, 1.5)) * (comp && comp.hasSoft ? 0.5 : 1);
  return k / (1 + Math.max(0, dist) / 25);
}

// ---------------------------------------------------------------- putting a fire out (HUSH EMBER, Ash-Quench)
// fire.js has no quench call of its own (the old Verses called a missing
// fire.extinguishNear and did nothing), so this does what rain does in fire.js:
// burning cells within r are soaked (rainOut) and end now (an early end leaves them
// only scorched), and fire on its way into cells within r is stopped. Returns the
// number of burning cells put out.
export function quenchFire(fire, p, r) {
  if (!fire || !Array.isArray(fire.burning) || !p) return 0;
  const r2 = r * r;
  let n = 0;
  for (const c of fire.burning) {
    const dx = c.x - p.x, dy = c.y - p.y, dz = c.z - p.z;
    if (dx * dx + dy * dy + dz * dz > r2) continue;
    c.rainOut = true;
    const te = fire.clock + 0.01;
    if (te < c.tEnd) { c.tEnd = te; if (fire.ends && typeof fire.ends.push === 'function') fire.ends.push(te, c); }
    n++;
  }
  if (fire.cells && typeof fire.cells.values === 'function') {
    for (const c of fire.cells.values()) {
      if (c.state !== 0 || !Number.isFinite(c.tPend)) continue;
      const dx = c.x - p.x, dy = c.y - p.y, dz = c.z - p.z;
      if (dx * dx + dy * dy + dz * dz <= r2) c.tPend = Infinity;
    }
  }
  return n;
}

