// CREATURES step 3: what a creature can sense of the player. Sight (range,
// field of view, light, fog, movement, a light carried at night), hearing (the
// player's noise against the place's background) and smell carried by the wind
// (from far downwind, hardly at all upwind). Pure: no three.js, no browser;
// creaturemind.js turns these into awareness, creaturehunt.js feeds them from
// the running world. CREATURES.md has the figures and sources.
//
// Units: metres, seconds, m/s, dB(A) at 1 m. Vectors are plain {x, y, z}.

import { CREATURE_SPECS } from './creaturemath.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ---------- each kind's senses ----------
// fov: total field of view (deg). sight: m at which it picks out a MOVING person
// in full daylight; still: the same for a person standing still (prey animals
// see movement far better than shape). night: share of its daytime sight left
// in darkness (a tapetum lucidum keeps deer and wolves seeing well at night).
// ear: dB of extra hearing over a person's (detection radius x 10^(ear/20)).
// scent: m downwind / in calm air / upwind at which it smells a person.
//
// Sources, roughly (CREATURES.md): deer see ~300+ deg with eyes on the sides,
// detect motion well and stationary shapes poorly, and see well in dim light
// (rod-rich retinas, tapetum); wolves ~250 deg, strong motion detection and
// night vision; ravens have sharp eyes and find carcasses from the air; people
// ~190 deg with poor night vision. Deer are commonly reported to wind a person
// at several hundred metres downwind; wolves smell prey 1.5-2.5 km downwind in
// good conditions (Mech & Boitani, Wolves, 2003). We cap the downwind ranges at
// a few hundred metres: the living world only lives within ~150 m of you.
export const SENSES = {
  stag:  { fov: 310, sight: 150, still: 35, night: 0.7, ear: 6, scent: [260, 40, 5], gain: 1.4 },
  wolf:  { fov: 250, sight: 130, still: 45, night: 0.85, ear: 10, scent: [300, 60, 8], gain: 1.2 },
  raven: { fov: 300, sight: 120, still: 90, night: 0.2, ear: 0, scent: [0, 0, 0], gain: 1.6 },
  trout: { fov: 300, sight: 6, still: 3.5, night: 0.4, ear: 0, scent: [0, 0, 0], gain: 3.0 },
  npc:   { fov: 190, sight: 90, still: 60, night: 0.3, ear: 0, scent: [0, 0, 0], gain: 1.0 },
  monster: { fov: 200, sight: 85, still: 45, night: 0.75, ear: 4, scent: [70, 15, 3], gain: 1.0 },
  horror:  { fov: 360, sight: 70, still: 55, night: 1.0, ear: 6, scent: [0, 0, 0], gain: 0.9 },
};
// The profile for a creature id: its own, else its kind's (air/land wildlife share
// the stag's or raven's), else a person's.
export function senseProfile(id) {
  if (SENSES[id]) return SENSES[id];
  const spec = CREATURE_SPECS[id];
  const k = spec ? spec.kind : 'npc';
  if (k === 'air') return SENSES.raven;
  if (k === 'land') return SENSES.stag;
  if (k === 'water') return SENSES.trout;
  return SENSES[k] || SENSES.npc;
}

// ---------- the player's noise ----------
// Source levels, dB(A) at 1 m (our estimates from published measurements):
// footfalls on leaf litter ~40-50, a jog or run ~55-65, swimming splashes ~50,
// a spade or pick in stony ground ~85-90 (pick on rock is louder), an axe
// biting into a trunk ~90-95 at the user's ear, a crackling camp fire ~45-55,
// a spoken Verse is handled by cantcost.js (voice 50 dB for loudness 1).
export const NOISE_DB = { still: 20, walk: 45, run: 60, swim: 50, dig: 86, fell: 92, fire: 50 };
// A thrown stone or rolling boulder striking the ground: ~60 dB + 10 log10(E/1 J)
// on rock (a 0.72 kg stone at 20 m/s, 144 J: ~82 dB), 12 dB less on soft ground.
export function impactDb(energyJ, soft = false) {
  return 60 + 10 * Math.log10(Math.max(1, energyJ || 0)) - (soft ? 12 : 0);
}
// The background a sound must stand out of: 30 dB in still woods (cantcost.js),
// rising with wind in the leaves (~45 dB in a gale) and with rain.
export function ambientDb(windMs = 0, rainMmH = 0) {
  return 30 + clamp(1.5 * ((windMs || 0) - 2), 0, 18) + clamp(2 * Math.sqrt(Math.max(0, rainMmH || 0)), 0, 10);
}
// How far (m) a creature with `ear` dB hears a sound of L dB(A) at 1 m over the
// ambient level: free-field inverse-square spreading (-6 dB per doubling),
// 10^((L + ear - ambient) / 20), capped at 250 m.
export function hearRadius(L, ear = 0, ambient = 30) {
  if (!(L > 0)) return 0;
  return clamp(Math.pow(10, (L + ear - ambient) / 20), 0, 250);
}

// ---------- sight ----------
// Effective range (m) at which this profile spots the player. env: { light 0..1
// (1 full day), vis (m, the weather's visibility), moving, lit (a lantern or a
// fire beside the player), litRange (m, how far that light shows at night) }.
export function sightRange(prof, env = {}) {
  const light = clamp(env.light === undefined ? 1 : env.light, 0, 1);
  const base = env.moving ? prof.sight : prof.still;
  let r = base * (prof.night + (1 - prof.night) * light);
  // a light carried at night shows from afar (a lantern is seen at hundreds of metres in the dark)
  if (env.lit) r = Math.max(r, (env.litRange || 140) * (1 - light) * Math.max(0.3, prof.night));
  if (env.vis > 0) r = Math.min(r, env.vis * 0.7);
  return r;
}
// Is the direction (dx, dy, dz) inside the field of view around heading H, measured in
// the tangent plane (up U)? fovDeg 360 is always true.
export function inFov(H, U, dx, dy, dz, fovDeg) {
  if (fovDeg >= 359) return true;
  const up = dx * U.x + dy * U.y + dz * U.z;
  const tx = dx - U.x * up, ty = dy - U.y * up, tz = dz - U.z * up;
  const tl = Math.hypot(tx, ty, tz);
  if (tl < 1e-6) return true;
  const c = (tx * H.x + ty * H.y + tz * H.z) / tl;
  return c >= Math.cos((fovDeg / 2) * Math.PI / 180);
}

// ---------- smell ----------
// How far (m) a profile smells the player, for a creature in direction `cw` (cosine
// between the player->creature direction and the wind's direction of travel:
// +1 straight downwind, -1 straight upwind) in a wind of `speed` m/s. A narrow
// plume carries far downwind; across the wind little; upwind almost nothing.
// Very strong winds tear the plume apart; rain damps scent.
export function scentRange(prof, cw = 0, speed = 0, rain = 0) {
  const [down, calm, up] = prof.scent || [0, 0, 0];
  if (!(down > 0)) return 0;
  let r;
  if (!(speed > 0.5)) r = calm;
  else if (cw >= 0) r = calm + (down - calm) * cw * cw * clamp(1.4 - speed / 25, 0.6, 1);
  else r = up + (calm - up) * (1 + cw);
  if (rain > 0.5) r *= 0.7;
  return r;
}

// ---------- one look ----------
// What a creature senses of the player now. q: {
//   dist (m), fovOk (in its field of view), light, vis, moving, lit, litRange,
//   noiseDb (the player's loudest sound now), ambient (dB), earBonus (dB, e.g. the Choir's),
//   windCos, windSpeed, rain }
// Returns { see, hear, smell } each 0..1 (1 = unmistakable), total (the strongest,
// plus a little for each other sense) and cause ('sight' | 'sound' | 'scent' | null).
export function perceive(prof, q) {
  const d = Math.max(0, q.dist || 0);
  const strength = (r) => (r > 0 && d < r ? clamp(1.6 * (1 - d / r), 0, 1) : 0);
  const sr = sightRange(prof, q);
  const see = q.fovOk === false && d > 3 ? 0 : strength(sr);
  const hr = hearRadius(q.noiseDb || 0, prof.ear + (q.earBonus || 0), q.ambient || 30);
  const hear = strength(hr);
  const smell = strength(scentRange(prof, q.windCos || 0, q.windSpeed || 0, q.rain || 0));
  let total = Math.max(see, hear, smell);
  total += 0.25 * (see + hear + smell - total);
  let cause = null;
  if (total > 0) cause = see >= hear && see >= smell ? 'sight' : hear >= smell ? 'sound' : 'scent';
  return { see, hear, smell, total: clamp(total, 0, 1.5), cause, sightR: sr, hearR: hr };
}
