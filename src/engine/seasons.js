// Seasons on the moon (weather, milestone 4).
//
// The moon is locked to the gas giant and orbits over the giant's equator, so
// its seasons come from the giant's own tilt (26.7°, like Saturn): over one
// year of about 145 local days (of 60.35 hours) the sun's noon height swings
// 26.7° north and south of the equator.
//
// Day 1 (the HUD's numbering) is the northern spring equinox. Northern summer
// peaks on day 37, the autumn equinox is on day 73, northern winter peaks on
// day 110. (Numbers from environment.js: DAY_HOURS, YEAR_DAYS, TILT_DEG.)
//
// Temperature: the yearly average by latitude is the same formula the planet
// uses for its biomes (28 °C at the equator, -20 °C at the poles), plus the
// season, which comes from the day's sunshine compared with the year's
// average. Land answers quickly and strongly, the sea slowly and weakly, so a
// continent's heart has hot summers and bitter winters while coasts stay mild.

import { TILT_DEG, YEAR_DAYS, DAY_HOURS, LAPSE_C_PER_KM, SWING_DRY, SWING_WET, SWING_SEA, SWING_LAG_HOURS } from '../environment.js';

const D2R = Math.PI / 180;
const S0 = 1361; // sunlight at 1 AU, W/m2
export const YEAR_HOURS = YEAR_DAYS * DAY_HOURS;
// How far each surface lags behind the sun (fraction of a year) and how many
// degrees it warms per W/m2 of extra daily sunshine.
const LAG_LAND = 0.07, LAG_SEA = 0.17;
const GAIN_LAND = 0.105, GAIN_COAST = 0.06, GAIN_SEA = 0.032;

// The sun's declination (degrees north of the equator) at a time in hours
// since day 0, 0:00.
export function declination(tHours) {
  return TILT_DEG * Math.sin((2 * Math.PI * tHours) / YEAR_HOURS);
}

// Average sunshine over a whole day at a latitude, with the sun at
// declination dec (both in degrees). W/m2 at the top of the air.
export function dailySun(latD, decD) {
  const p = latD * D2R, d = decD * D2R;
  const x = -Math.tan(p) * Math.tan(d);
  const h0 = x >= 1 ? 0 : x <= -1 ? Math.PI : Math.acos(x);
  return (S0 / Math.PI) * (h0 * Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.sin(h0));
}

// the year's average sunshine, by latitude (one value per degree)
const Q_YEAR = new Float32Array(181);
for (let l = 0; l <= 180; l++) {
  let s = 0;
  for (let k = 0; k < 48; k++) s += dailySun(l - 90, TILT_DEG * Math.sin((k / 48) * 2 * Math.PI));
  Q_YEAR[l] = s / 48;
}
const qYear = (latD) => {
  const f = Math.max(0, Math.min(180, latD + 90)), i = Math.min(179, f | 0), t = f - i;
  return Q_YEAR[i] * (1 - t) + Q_YEAR[i + 1] * t;
};

// The year's average temperature at sea level (°C), as planet.js has it.
export const meanTemp = (latD) => 28 - 48 * Math.pow(Math.abs(Math.sin(latD * D2R)), 1.4);

// Seasonal declinations felt by land and sea (they lag behind the sun).
export function lagged(tHours) {
  const ph = (2 * Math.PI * tHours) / YEAR_HOURS;
  return { land: TILT_DEG * Math.sin(ph - 2 * Math.PI * LAG_LAND), sea: TILT_DEG * Math.sin(ph - 2 * Math.PI * LAG_SEA) };
}

// Today's average temperature at sea level over land (inland 0..1: how far
// from the sea's calming influence) and over the sea. lag: from lagged().
export function landTemp(latD, lag, inland) {
  return meanTemp(latD) + landAnom(latD, lag, inland);
}
// The sea's yearly average: warm water spreads wide across the tropics
// (about 29 °C at the equator, 25 °C at 20°, 18 °C at 35°, 10 °C at 50°) and
// never falls below the -1.8 °C at which sea water freezes.
export const meanSea = (latD) => -1.8 + 30.5 * Math.pow(Math.cos(latD * D2R), 2.2);
// Cold seas warm little in summer: the sunshine goes into melting ice.
const seaGain = (latD) => GAIN_SEA * Math.min(1, Math.max(0.12, meanSea(latD) / 10));
// Snow and ice reflect the sun: high latitudes warm less per W/m2.
const polarGain = (latD) => 1 - 0.45 * Math.min(1, Math.max(0, (Math.abs(latD) - 55) / 25));
export function seaTemp(latD, lag) {
  return Math.max(-1.8, meanSea(latD) + seaGain(latD) * (dailySun(latD, lag.sea) - qYear(latD)));
}
// The seasonal part only (warmer or colder than the yearly average), used
// to compare land with sea for the monsoon lows and highs.
export const landAnom = (latD, lag, inland) => (GAIN_COAST + (GAIN_LAND - GAIN_COAST) * inland) * polarGain(latD) * (dailySun(latD, lag.land) - qYear(latD));
export const seaAnom = (latD, lag) => seaGain(latD) * (dailySun(latD, lag.sea) - qYear(latD));
// The air over the sea: over open water it is the water's temperature; where
// the sea has frozen over, the ice lets the air get as cold as over land.
export function seaAirTemp(latD, lag) {
  const w = seaTemp(latD, lag);
  if (w > -1.0) return w;
  const ice = Math.min(-1.8, meanTemp(latD) + landAnom(latD, lag, 0.5));
  return w + (ice - w) * Math.min(1, (-1.0 - w) / 0.8);
}
export const seaFrozen = (latD, lag) => seaTemp(latD, lag) <= -1.75;
export const qYearAt = qYear;

// Day and night: the extra warmth (°C) at a place now. cosH is the cosine of
// the sun's hour angle shifted by the afternoon lag; dryness 0..1; seaF 0..1;
// cloud 0..1 damps the swing.
export const SWING_LAG = (SWING_LAG_HOURS / DAY_HOURS) * 2 * Math.PI;
export function swing(dryness, seaF, cloud) {
  const land = SWING_WET + (SWING_DRY - SWING_WET) * dryness;
  return (land * (1 - seaF) + SWING_SEA * seaF) * (1 - 0.6 * cloud);
}
export const LAPSE = LAPSE_C_PER_KM / 1000; // °C per metre

// How deep into its warm half of the year a hemisphere is, -1..1, as the land
// feels it (monsoons) or the sea (typhoons). sign: +1 north, -1 south.
export function warmSeason(tHours, sign, sea = false) {
  const ph = (2 * Math.PI * tHours) / YEAR_HOURS - 2 * Math.PI * (sea ? LAG_SEA : LAG_LAND);
  return Math.sin(ph) * sign;
}

// The date, as words: "day 30 of 145, early summer".
export function dateWords(tHours, latD) {
  const day = Math.floor(tHours / DAY_HOURS);
  const dy = ((day % Math.round(YEAR_DAYS)) + Math.round(YEAR_DAYS)) % Math.round(YEAR_DAYS);
  const year = Math.floor(day / Math.round(YEAR_DAYS)) + 1;
  // season for the hemisphere we stand in, from the sun's position in the year
  let f = (((tHours / YEAR_HOURS) % 1) + 1) % 1;          // 0 = northern spring equinox
  if (latD < 0) f = (f + 0.5) % 1;
  const names = ['spring', 'summer', 'autumn', 'winter'];
  // seasons centred on the equinoxes and solstices
  const g = (f + 0.125) % 1, k = Math.floor(g * 4), within = g * 4 - k;
  const part = within < 0.33 ? 'early ' : within > 0.67 ? 'late ' : 'mid-';
  let season = part + names[k];
  if (Math.abs(latD) < 12) season = Math.sin(2 * Math.PI * ((tHours / YEAR_HOURS) - LAG_LAND)) * Math.sign(latD || 1) > 0.2 ? 'high-sun season' : 'low-sun season';
  return { day: dy, year, season, text: `year ${year}, day ${dy + 1} of ${Math.round(YEAR_DAYS)} · ${season}` };
}
