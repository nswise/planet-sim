// Pure deterministic ambient & SFX synthesis math for the procedural soundscape (no Web Audio / Three.js dependency).

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// Compute continuous ambient gains and shelter muffling filter frequency from live world state.
export function computeAmbientMix({
  windSpeed = 0,
  gust = 1,
  rainRate = 0,
  snowFrac = 0,
  alt = 0,
  caveShade = 0,
  indoorShade = 0,
  underwater = false,
  nearFire = 0,
  nearWater = 0,
  nearRiver = 0,
  gloam = 0,
  gloamFxOn = true,
}) {
  // Thin out atmospheric sounds in high altitude / space
  const air = 1 - clamp((alt - 4000) / 26000, 0, 1);
  const shelter = Math.max(caveShade, indoorShade * 0.72);

  // Wind scales smoothly from quiet breeze to roaring hurricane / violent storm
  const effWind = Math.max(0, windSpeed) * Math.max(0.8, gust);
  const windNorm = clamp(effWind / 36, 0, 1);
  const stormNorm = clamp((effWind - 14) / 30, 0, 1);
  const windGain = underwater ? 0.01 : air * (0.014 + 0.44 * windNorm * windNorm) * (1 - 0.52 * shelter);
  const windFreq = 160 + 680 * windNorm;
  // Howling resonant gale whistle over alpine ridges, cliffs, and violent storms (> 50 km/h)
  const galeGain = underwater ? 0 : air * (stormNorm * stormNorm) * 0.24 * (1 - 0.62 * shelter);
  const galeFreq = 520 + 620 * stormNorm;

  // Rain patter (liquid rain only; snowfall is silent!)
  const liquidRain = Math.max(0, rainRate) * (1 - clamp(snowFrac, 0, 1));
  const rainGain = underwater ? 0 : air * clamp(Math.sqrt(liquidRain / 12), 0, 1) * 0.24 * (1 - 0.45 * shelter);

  // Ocean coast surf ONLY near actual sea level (never inland rivers!)
  const surfGain = underwater ? 0.14 : air * clamp(nearWater, 0, 1) * 0.13 * (1 - 0.45 * shelter);

  // Soft, peaceful babbling stream / river flow (gentle volume so inland riverbanks feel tranquil)
  const riverGain = underwater ? 0 : air * clamp(nearRiver, 0, 1) * 0.065 * (1 - 0.50 * shelter);

  // Hearth / wildfire crackle
  const fireGain = underwater ? 0 : clamp(nearFire, 0, 1) * 0.18;

  // Faint eerie harmonic Gloam hum when magic winds pool strongly
  const gloamGain = (!gloamFxOn || underwater) ? 0 : clamp((gloam - 0.52) / 0.45, 0, 1) * 0.055;

  // Low-pass shelter filter: crisp outdoors (16 kHz), cozy inside cottages (1.1 kHz), deep in caves (460 Hz), muted underwater (260 Hz)
  let muffleHz = 16000;
  if (underwater) muffleHz = 260;
  else if (caveShade > 0.01 || indoorShade > 0.01) {
    const caveHz = 16000 * Math.pow(460 / 16000, clamp(caveShade, 0, 1));
    const indHz = 16000 * Math.pow(1100 / 16000, clamp(indoorShade, 0, 1));
    muffleHz = Math.min(caveHz, indHz);
  }

  return { windGain, windFreq, galeGain, galeFreq, rainGain, surfGain, riverGain, fireGain, gloamGain, muffleHz };
}

// Surface-matched procedural footstep synthesis parameters.
export function footstepParams(surface) {
  switch (surface) {
    case 'snow': return { freq: 1450, q: 1.6, dur: 0.11, gain: 0.16, toneHz: 0, crunch: true };
    case 'mud':  return { freq: 520,  q: 2.2, dur: 0.12, gain: 0.18, toneHz: 145, crunch: false };
    case 'wet':  return { freq: 1100, q: 1.8, dur: 0.09, gain: 0.13, toneHz: 210, crunch: false };
    case 'sand': return { freq: 980,  q: 1.1, dur: 0.10, gain: 0.12, toneHz: 0, crunch: false };
    case 'wood': return { freq: 380,  q: 3.5, dur: 0.065, gain: 0.16, toneHz: 125, crunch: false };
    case 'rock': return { freq: 1650, q: 3.0, dur: 0.055, gain: 0.14, toneHz: 280, crunch: false };
    case 'soil':
    default:     return { freq: 620,  q: 1.4, dur: 0.085, gain: 0.11, toneHz: 95, crunch: false };
  }
}
