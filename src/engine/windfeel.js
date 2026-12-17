// Pure deterministic wind gust, aerodynamic player push, camera buffet,
// and spindrift/streak intensity math (zero Three.js dependency, unit-tested).

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/**
 * Evaluate realistic multi-octave turbulent gust envelope at time `realT` (seconds).
 * Returns live wind speed (m/s), gust factor (0..1 pulse), and scaled (u, v) m/s.
 */
export function liveWindGust(windU, windV, baseSpeed, peakGustRatio, realT) {
  const spd = Math.max(0, baseSpeed);
  if (spd < 0.05) return { speed: 0, u: 0, v: 0, pulse: 0 };
  // Layered non-periodic gust surges (3..11 s eddies) so violent storms come in dramatic waves
  const w1 = 0.5 + 0.5 * Math.sin(realT * 0.72 + Math.sin(realT * 0.29) * 1.6);
  const w2 = 0.5 + 0.5 * Math.sin(realT * 1.95 + Math.cos(realT * 0.61) * 1.3);
  const pulse = clamp(w1 * 0.68 + w2 * 0.32, 0, 1);
  // Sharp gust crests: quiet lulls at ~0.82x, fierce gusts up to peakGustRatio (e.g. 1.6x)
  const excess = Math.max(0, peakGustRatio - 1.0);
  const mul = 0.85 + (0.15 + excess) * (pulse * pulse);
  return {
    speed: spd * mul,
    u: windU * mul,
    v: windV * mul,
    pulse,
  };
}

/**
 * Compute physical wind effects on a walking/standing player on the sphere:
 * - `pushE`, `pushN`: aerodynamic shove velocity (m/s) along local East/North
 * - `shake`: camera micro-buffet amplitude (metres, 0 outdoors in light breeze -> ~0.045 m in violent storm gusts)
 * - `driftIntensity`: 0..1 blowing snow / dust / debris density
 * - `streakIntensity`: 0..1 fast wind-shear streak visibility
 * Sheltered interiors (cottages, caves) and underwater suppress wind completely.
 */
export function computeWindFeel({
  windU = 0,
  windV = 0,
  liveSpeed = 0,
  gustPulse = 0,
  shelter = 0,
  underwater = false,
  alt = 2,
}) {
  if (underwater || alt > 1800) {
    return { pushE: 0, pushN: 0, shake: 0, driftIntensity: 0, streakIntensity: 0 };
  }
  const openAir = clamp(1 - shelter * 1.15, 0, 1);
  const effSpd = liveSpeed * openAir;

  // Aerodynamic drag force scales with v^2 above ~11 m/s (40 km/h).
  // At 30 m/s (108 km/h): ~2.2 m/s push; at 47 m/s (169 km/h gust): ~4.4 m/s — genuinely hard to fight head-on!
  const over = Math.max(0, effSpd - 11.0);
  const pushMag = clamp((over * over) * 0.0042, 0, 4.6);
  const invLen = Math.hypot(windU, windV) > 1e-4 ? 1 / Math.hypot(windU, windV) : 0;
  const pushE = windU * invLen * pushMag;
  const pushN = windV * invLen * pushMag;

  // Visceral camera micro-buffet in gale/storm gusts (> 13 m/s = 47 km/h)
  const gale = clamp((effSpd - 13.0) / 30.0, 0, 1);
  const shake = gale * gale * (0.012 + 0.036 * gustPulse);

  // Blowing spindrift / dust / leaves kick up starting around 8.5 m/s (31 km/h), roaring by 28 m/s (100 km/h)
  const driftIntensity = clamp((effSpd - 8.5) / 22.0, 0, 1);
  const streakIntensity = clamp((effSpd - 11.5) / 24.0, 0, 1);

  return { pushE, pushN, shake, driftIntensity, streakIntensity };
}
