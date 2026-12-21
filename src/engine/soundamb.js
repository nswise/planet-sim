// SOUND AMBIENCE (slice 4, pure): which ambience beds play, how loud, and the
// scattered one-shots over them (birds, owls, drips, knocks, far bells), from
// what the frame knows. No browser: tests/sound.test.mjs. sound.js plays the
// beds (soundbank.js BEDS, looped) at these levels, smoothed.
//
// Layers, under the soundscape's own wind, rain, surf, river and fire (audio.js):
//   grass    wind in grass and low plants, by day and night on grassy ground,
//            louder with wind
//   cold     a thin cold wind with a whistle, in the cold (snow, ice, high)
//   leaves   leaves in a wood (forest, wetland), with the wind
//   insects  insects on warm nights, not in rain or cold
//   gloam    the hum of the Gloam wind where it pools
//   ithrax   Ithrax's low drone when the Eye watches (the Watched side, as the
//            Heard meter rises, and always in the Wink)
//   farside  the Far Side's near silence (a low room tone; odd distant knocks
//            are one-shots)
//   village  people and work near a settlement
//   crater   the hum of a fresh ringfall crater's star-iron
//   dg_* / ks_*  dungeon beds by kind, and one per Voice for the Keystones

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const ramp = (x, a, b) => clamp((x - a) / (b - a), 0, 1);

export const LAYERS = ['grass', 'cold', 'leaves', 'insects', 'gloam', 'ithrax', 'farside', 'village', 'crater',
  'dg_earth', 'dg_founder', 'dg_fire', 'dg_water', 'dg_metal', 'ks_saal', 'ks_oumbra', 'ks_ithrax', 'ks_hollow'];

// The dungeon bed for a kind (dungeonmath.js KINDS).
export const DUNGEON_BED = {
  barrow: 'dg_earth', heard_catacomb: 'dg_earth', keystone: 'dg_founder', founder_vault: 'dg_founder',
  ringfall_pit: 'dg_metal', lava_tube: 'dg_fire', tidal_rift: 'dg_water',
  keystone_saal: 'ks_saal', keystone_oumbra: 'ks_oumbra', keystone_ithrax: 'ks_ithrax', keystone_hollow: 'ks_hollow',
};
export const dungeonBed = (kind) => DUNGEON_BED[kind] || (kind ? 'dg_founder' : null);
// The build of a dungeon kind, for footsteps (dungeonmath.js: barrows are timber
// and earth, the rest Founder stone).
export const dungeonStyle = (kind) => (kind === 'barrow' || kind === 'heard_catacomb' || kind === 'lava_tube' || kind === 'tidal_rift' ? 'barrow' : kind ? 'founder' : null);

// The state (all optional):
//   wind (m/s), rain (mm/h), snow (0..1 of precipitation as snow), tempC,
//   sunDot (sun height, < 0 at night), biome (atlas), alt (m above the ground),
//   cave, indoor (0..1), underwater, gloam (0..1), heardTier (0..4),
//   watched (0..1, heard.js watchedShare), eclRed (the Wink, 0..1),
//   dungeon (kind inside or null), village (0..1, nearness to a settlement),
//   crater (0..1, nearness to a ringfall crater)
// Writes each layer's level (0..1) into out and returns it.
export function ambienceTargets(s = {}, out = {}) {
  for (const k of LAYERS) out[k] = 0;
  if (s.underwater) return out;
  const air = 1 - ramp(s.alt || 0, 60, 600);                 // high up, the ground's sounds fall away
  const shelter = Math.max(s.cave || 0, (s.indoor || 0) * 0.75);
  const open = air * (1 - shelter);
  const wind = s.wind || 0, temp = s.tempC === undefined ? 12 : s.tempC, rain = s.rain || 0;
  const night = ramp(-(s.sunDot === undefined ? 0.5 : s.sunDot), -0.02, 0.12);
  const watched = s.watched === undefined ? 1 : s.watched;
  const biome = s.biome || 'downs';
  const coldness = Math.max(ramp(-temp, -2, 8), s.snow || 0, biome === 'ice' || biome === 'tundra' ? 0.8 : 0, biome === 'highland' ? 0.4 : 0);
  const grassy = biome === 'downs' || biome === 'steppe' || biome === 'wetland' || biome === 'forest' ? 1 : biome === 'highland' ? 0.5 : biome === 'desert' ? 0.15 : 0;
  const wooded = biome === 'forest' ? 1 : biome === 'wetland' ? 0.5 : biome === 'downs' ? 0.2 : 0;
  const windK = 0.25 + 0.75 * ramp(wind, 1, 14);

  out.grass = open * grassy * (1 - coldness) * windK * 0.55;
  out.leaves = open * wooded * (1 - coldness * 0.7) * (0.3 + 0.7 * ramp(wind, 0.5, 10)) * 0.6;
  out.cold = open * coldness * (0.3 + 0.7 * ramp(wind, 2, 18)) * 0.6;
  // insects: warm (from 12 C, full at 20 C), night, dry, still air, on growing ground
  out.insects = open * night * ramp(temp, 12, 20) * (1 - ramp(rain, 0.2, 2)) * (1 - ramp(wind, 6, 12)) * Math.max(grassy, wooded) * 0.5;
  // the Gloam wind where it pools (above the soundscape's own faint hum)
  out.gloam = air * ramp(s.gloam || 0, 0.35, 0.85) * 0.5;
  // the Eye watches: the Watched side, rising with the Heard meter, and in the Wink
  const tier = s.heardTier || 0;
  const eye = Math.max(watched * ramp(tier, 1.5, 4) * 0.8, ramp(s.eclRed || 0, 0.1, 0.5));
  out.ithrax = eye * (1 - 0.6 * shelter) * 0.6;
  // the Far Side's silence (the room tone is barely there; it covers the hiss of nothing)
  out.farside = (1 - watched) * air * (1 - shelter) * 0.4;
  out.village = open * clamp(s.village || 0, 0, 1) * (1 - 0.6 * night) * (1 - ramp(rain, 1, 6) * 0.5) * 0.45;
  out.crater = air * clamp(s.crater || 0, 0, 1) * 0.5;
  // dungeons: the bed of the kind you are in; caves without a dungeon get the earth bed
  const bed = s.dungeon ? dungeonBed(s.dungeon) : (s.cave || 0) > 0.4 ? 'dg_earth' : null;
  if (bed) out[bed] = Math.max(out[bed], s.dungeon ? 0.55 : 0.4 * ramp(s.cave || 0, 0.4, 0.8));
  return out;
}

// Ambient one-shots: { id, rate (per minute at full), where: 'near'|'far'|'room' }.
// rate is scaled by the condition's weight (0..1) each frame.
export const ONE_SHOTS = {
  bird: { id: 'bird_day', perMin: 5, where: 'near' },
  owl: { id: 'owl', perMin: 1.2, where: 'far' },
  drip: { id: 'drip', perMin: 9, where: 'room' },
  knock: { id: 'knock', perMin: 0.7, where: 'far' },
  bell: { id: 'bell_far', perMin: 1.0, where: 'far' },
  ice: { id: 'ice_creak', perMin: 2.5, where: 'room' },
  hammer: { id: 'hammer', perMin: 6, where: 'near' },
  whisper: { id: 'whisper', perMin: 1.5, where: 'room' },
};
export const ONE_SHOT_IDS = Object.keys(ONE_SHOTS);

// The weight (0..1) of each one-shot kind for state s (as ambienceTargets).
export function oneShotWeights(s = {}, out = {}) {
  for (const k of ONE_SHOT_IDS) out[k] = 0;
  if (s.underwater) return out;
  const t = ambienceTargets(s, oneShotWeights._t || (oneShotWeights._t = {}));
  const day = ramp(s.sunDot === undefined ? 0.5 : s.sunDot, 0.02, 0.2);
  const night = 1 - ramp(s.sunDot === undefined ? 0.5 : s.sunDot, -0.12, 0.02);
  const rain = s.rain || 0;
  const living = (s.watched === undefined ? 1 : s.watched) * (1 - ramp(rain, 0.5, 4));
  out.bird = day * living * Math.min(1, (t.grass + t.leaves) * 2.2);
  out.owl = night * living * Math.min(1, t.leaves * 2.5);
  const k = s.dungeon || null;
  out.drip = k ? (k === 'lava_tube' ? 0 : k === 'tidal_rift' || k === 'keystone_saal' ? 1 : 0.6) : ramp(s.cave || 0, 0.5, 0.9) * 0.7;
  out.knock = (1 - (s.watched === undefined ? 1 : s.watched)) * (1 - ramp(s.cave || 0, 0.3, 0.7)) + (k === 'keystone_hollow' ? 0.8 : 0);
  out.bell = k === 'keystone_saal' ? 1 : 0;
  out.ice = k === 'keystone_ithrax' ? 1 : t.cold > 0.2 && (s.biome === 'ice') ? 0.4 : 0;
  out.hammer = t.village > 0.05 ? day * Math.min(1, t.village * 2.5) : 0;
  out.whisper = k === 'heard_catacomb' || k === 'keystone' ? 0.8 : k ? 0.15 : (s.heardTier || 0) >= 3 ? 0.3 : 0;
  return out;
}

// A one-shot scheduler: Poisson arrivals (each kind's own clock), so they come
// irregularly, never in step. rng() -> [0, 1). step(dt, weights, fire) calls
// fire(kind) for each arrival; at most one per kind per step.
export class AmbientEvents {
  constructor(rng = Math.random) {
    this.rng = rng;
    this.left = {};
    for (const k of ONE_SHOT_IDS) this.left[k] = this._exp();
    this.fired = 0;
  }
  _exp() { return -Math.log(1 - this.rng() * 0.999999); }   // a unit exponential wait
  step(dt, w, fire) {
    let n = 0;
    for (const k of ONE_SHOT_IDS) {
      const rate = (ONE_SHOTS[k].perMin / 60) * (w[k] || 0);   // per second
      if (rate <= 0) continue;
      this.left[k] -= rate * dt;
      if (this.left[k] <= 0) { this.left[k] = this._exp(); fire(k); n++; this.fired++; }
    }
    return n;
  }
}

// Where an ambient one-shot sounds from, around the ears: 'near' 8-25 m,
// 'far' 120-400 m, 'room' 3-14 m; a random bearing, a little above or below.
// Writes { x, y, z } offsets in the listener's frame (x right, y up, -z ahead).
export function oneShotPlace(where, rng, out = { x: 0, y: 0, z: 0, d: 0 }) {
  const [lo, hi] = where === 'far' ? [120, 400] : where === 'room' ? [3, 14] : [8, 25];
  const d = lo + (hi - lo) * rng(), a = rng() * Math.PI * 2;
  out.x = Math.cos(a) * d; out.z = Math.sin(a) * d; out.y = (rng() - 0.3) * (where === 'room' ? 2 : 6);
  out.d = d;
  return out;
}
