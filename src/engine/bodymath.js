// BODY: the player's body in Survival mode, the pure part (body.js is the
// browser side; BODY.md has the rules and numbers; tests/body.test.mjs).
//
// Five quantities, each 0..100 on the HUD:
//   Health   - falls, hypothermia, severe hunger, burning, the Eye Turns.
//   Warmth   - the body's core temperature, 35..37 C shown as 0..100. It follows
//              a heat balance: metabolism (+ shivering, + a fire's radiant heat)
//              against dry heat loss through clothing and the air film
//              (wind), breathing, and the evaporation of wet clothing; in water,
//              loss through the body's own tissue straight to the water.
//   Wetness  - clothing: soaked by rain and snow under the open sky and by
//              swimming; dried by air, wind and warmth, much faster by a fire.
//   Fatigue  - rises when work goes past what a person keeps up all day
//              (running, digging, felling, swimming, a heavy pack), recovers
//              at rest and in sleep by a hearth.
//   Food     - "Hunger" on the HUD (100 = fed): falls slowly with the energy
//              spent (days, not minutes); foods give it back by their kcal.
//
// Figures (sources in comments where used):
//   - body: 75 kg, skin area 1.9 m2 (Du Bois formula for 75 kg, 1.78 m),
//     heat capacity 3.47 kJ/kg/K (so 260 kJ per kelvin of core temperature);
//   - 1 met = 58.2 W/m2 (ISO 8996): 110 W for this body; activities from the
//     Compendium of Physical Activities (Ainsworth et al. 2011): digging 6 met,
//     chopping wood 6.3, swimming 7, standing 1.3, sitting 1.0, sleeping 0.95;
//   - walking: the Pandolf equation (Pandolf, Givoni & Goldman 1977) for load
//     carriage, M = 1.5 W + 2 (W + L)(L / W)^2 + eta (W + L)(1.5 V^2 + 0.35 V G),
//     with its speed and grade terms scaled by g / 9.81 (the moon's 7.8 m/s2);
//     running: the ACSM running equation (VO2 = 0.2 v + 3.5 ml/kg/min, v in
//     m/min; 20.1 kJ per litre of oxygen), its speed term also scaled by g;
//   - clothing: 1 clo = 0.155 m2K/W; outdoor layers with a cloak 1.8 clo; wet
//     clothing keeps only ~40 % of its insulation (Havenith and others measure
//     30-80 % losses depending on fabric);
//   - the air film: convection hc = 8.3 V^0.6 W/m2K (ASHRAE Fundamentals, a
//     person in moving air; at least 3.1 in still air) plus radiation 4.7 W/m2K;
//   - water: the body's tissue insulation ~0.10 m2K/W holding still (core
//     falls ~2.5 C/h in 10 C water, Hayward et al. 1975), about half that
//     while swimming (swimmers cool ~35 % faster than those who keep still);
//   - shivering lifts metabolism by up to ~3 met (330 W) as the core cools;
//   - wind chill: the 2001 JAG/TI index (Environment Canada / US NWS),
//     WCI = 13.12 + 0.6215 T - 11.37 V^0.16 + 0.3965 T V^0.16 (T in C, V in
//     km/h at 10 m), for the "feels like" line and the numb-hands warning;
//   - a fire pit: a modest campfire releases ~20 kW, ~30 % of it as radiation
//     (6 kW), falling off as 1 / (4 pi d^2); 0.6 m2 of you faces it;
//   - evaporating water takes 2.43 MJ/kg (at skin temperature); soaked clothes
//     hold ~1.5 kg of water;
//   - falls: on the moon (7.8 m/s2) a landing faster than 12 m/s (a 9 m drop)
//     hurts, ~17 m/s (18.5 m) is grave and 22 m/s (31 m) kills; on Earth half of
//     falls from 4 storeys (12-15 m, ~16 m/s) are fatal;
//   - food energy: ~8,000 kcal fills the bar (about three Earth days at rest,
//     gentle on purpose: people go weeks without food, but grow weak);
//     bilberries ~57 kcal/100 g, wild mushrooms ~30, roast mushrooms ~36
//     (water cooked out), hazelnuts ~630, a trail ration (hardtack and dried
//     meat) ~360 kcal/100 g.
//
// No browser, no three.js.

import { meanTemp, warmSeason, LAPSE } from './seasons.js';
import { GRAVITY } from '../environment.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export const BODY_VERSION = 1;
export const BODY = {
  MASS: 75, AREA: 1.9, CP: 3470,                    // kg, m2, J/kg/K
  MET: 58.2 * 1.9,                                   // W per met for this body (110.6)
  T_CORE: 37, T_LOW: 35, T_MIN: 28,                  // core: full warmth, empty warmth, the floor of the model
  CLO: 1.8, CLO_M2KW: 0.155, WET_KEEP: 0.4,          // clothing
  H_RAD: 4.7,                                        // W/m2K
  TISSUE_R: 0.10, TISSUE_R_SWIM: 0.05,               // m2K/W in water: still / swimming (blood goes to the limbs)
  SHIVER_W: 330,                                     // W at most
  RESP: 0.1,                                         // share of metabolism lost breathing
  SOAK_KG: 1.5, LATENT: 2.43e6,                      // kg of water, J/kg
  FIRE_RAD_W: 6000, FIRE_FACING_M2: 0.6, FIRE_ABS: 0.9,
  WILDFIRE_RAD_W: 25000,                             // a burning 2 m cell (fire.js)
  BURN_RANGE: 1.4, BURN_HP_S: 12,                    // standing in flames
  FALL_SAFE: 12, FALL_DEADLY: 22,                    // m/s
  FULL_KCAL: 8000,                                   // a full bar: about three days at rest (Earth days)
  FATIGUE_SUSTAIN_W: 150, FATIGUE_W_PER_PT: 20,      // pts/h = (M - 150) / 20: 400 W tires you out in 8 h
  REST_PTS_H: 12.5,                                  // sleep by a hearth: 8 h restores all
  HEAL_PTS_H: 2, REST_HEAL_PTS_H: 6,
  HYPO_PTS_H_PER_K: 10,                              // health per hour per kelvin under 35 C
  STARVE_PTS_H: 1,
  REST_HOURS: 8, REST_REAL_S: 20,                    // a rest passes 8 h in about 20 s
};
export const REST_SCALE = (BODY.REST_HOURS * 3600) / BODY.REST_REAL_S;   // 1440 game s per real s
export const G_RATIO = GRAVITY / 9.81;

// ---------- the Survival start ----------
export const SURVIVAL_KIT = ['hands', 'pickaxe'];
export const STARTING_FOOD = [['trail ration', 2]];   // portions

// ---------- foods ----------
// kcalPerKg; portion: kg eaten at once; raw: share of its value eaten raw (cook it)
export const FOODS = {
  'wild berries':    { name: 'Wild berries', kcalPerKg: 570, portion: 0.25 },
  'mushrooms':       { name: 'Mushrooms', kcalPerKg: 300, portion: 0.3, raw: 0.5, note: 'better roasted by a fire' },
  'roast mushrooms': { name: 'Roast mushrooms', kcalPerKg: 360, portion: 0.25 },
  'hazelnuts':       { name: 'Hazelnuts', kcalPerKg: 6300, portion: 0.1 },
  'trail ration':    { name: 'Trail ration', kcalPerKg: 3600, portion: 0.5 },
  // CREATURES (creaturehunt.js): meat from a carcass. USDA FoodData Central,
  // game meat, deer: raw 120 kcal/100 g, roasted 158 kcal/100 g (roasting
  // drives off water). Raw meat yields less of its energy (cooking raises the
  // net energy of meat: Carmody et al. 2011, PNAS) and may upset the gut
  // (creaturemind.js RAW_MEAT).
  'raw meat':        { name: 'Raw meat', kcalPerKg: 1200, portion: 0.3, raw: 0.75, note: 'better and safer roasted by a fire' },
  'roast meat':      { name: 'Roast meat', kcalPerKg: 1580, portion: 0.25 },
};
// CREATURES: a hide cloak worn over the usual outdoor clothes. ISO 9920 /
// ASHRAE 55 garment tables put a heavy coat or cloak at ~0.6-0.9 clo; we take 0.8.
export const HIDE_CLOAK_CLO = 0.8;
// The clothing worn (clo) for gear owned (a Set or anything with has()).
export const wornClo = (gear) => BODY.CLO + (gear && gear.has && gear.has('hide_cloak') ? HIDE_CLOAK_CLO : 0);
export const isFood = (id) => Object.prototype.hasOwnProperty.call(FOODS, id);
// Food points from eating kg of a food.
export function foodPoints(id, kg) {
  const f = FOODS[id];
  if (!f || !(kg > 0)) return 0;
  return (kg * f.kcalPerKg * (f.raw || 1)) / BODY.FULL_KCAL * 100;
}

// ---------- the air ----------
// Wind chill (2001 JAG/TI index), C. Valid for T <= 10 C and V > 4.8 km/h;
// outside that it is the air temperature.
export function windChillC(T, windKmh) {
  if (!(T <= 10) || !(windKmh > 4.8)) return T;
  const v = Math.pow(windKmh, 0.16);
  return 13.12 + 0.6215 * T - 11.37 * v + 0.3965 * T * v;
}
// Convective heat transfer coefficient for a person in wind v m/s (W/m2K).
export const convectiveH = (v) => Math.max(3.1, 8.3 * Math.pow(Math.max(0, v), 0.6));
// Thermal resistance of the clothing (m2K/W), wet 0..1.
export const clothingR = (clo = BODY.CLO, wet = 0) => clo * BODY.CLO_M2KW * (1 - (1 - BODY.WET_KEEP) * clamp(wet, 0, 1));

// A fallback air temperature (C) before the weather is ready, and for tests:
// the planet's yearly mean by latitude (seasons.js meanTemp), the season,
// the lapse rate with height, and a day/night swing of +-5 C with the sun.
export function airTempFallback(latD, altM, tHours, sunUp = 0) {
  const season = 10 * Math.abs(Math.sin(latD * Math.PI / 180)) * warmSeason(tHours || 0, latD >= 0 ? 1 : -1);
  return meanTemp(latD) + season - LAPSE * Math.max(0, altM) + 5 * clamp(sunUp * 2, -1, 1);
}
// Caves keep close to the place's yearly mean temperature.
export const caveTempC = (latD, altM) => meanTemp(latD) - LAPSE * Math.max(0, altM);
// Fresh water's temperature from the air's (it lags and never goes below 0).
export const waterTempC = (airT) => clamp(4 + 0.7 * airT, 0, 30);

// Radiant heat flux (W/m2) at d m from a fire of radiant power P (W).
export const fireFlux = (d, P = BODY.FIRE_RAD_W) => P / (4 * Math.PI * Math.max(0.8, d) ** 2);

// ---------- metabolism ----------
// Pandolf (1977) walking cost (W): body W kg, load L kg, speed V m/s, grade G %, terrain eta.
export function pandolfW(L = 0, V = 1.4, G = 0, eta = 1.2, W = BODY.MASS, g = G_RATIO) {
  const l = Math.max(0, L);
  return 1.5 * W + 2 * (W + l) * (l / W) ** 2 + g * eta * (W + l) * (1.5 * V * V + 0.35 * V * G);
}
// ACSM running cost (W) at V m/s (load adds the Pandolf load term).
export function runningW(V = 4.5, L = 0, W = BODY.MASS, g = G_RATIO) {
  const vo2 = g * 0.2 * V * 60 + 3.5;                   // ml/kg/min
  return (vo2 * (W + Math.max(0, L)) / 1000) * 20100 / 60;
}
// Metabolic rate (W) of an activity. a: { kind, speed, load, grade }
// kinds: sleep, sit, stand, walk, run, swim, dig, fell
export function metabolicW(a = {}) {
  const k = a.kind || 'stand', L = a.load || 0, M = BODY.MET;
  switch (k) {
    case 'sleep': return 0.95 * M;
    case 'sit': return 1.0 * M;
    case 'walk': return Math.max(1.3 * M, pandolfW(L, a.speed || 1.4, a.grade || 0));
    case 'run': return runningW(a.speed || 4.5, L);
    case 'swim': return 7 * M;
    case 'dig': return 6 * M + 2 * BODY.MASS * (L / BODY.MASS) ** 2 * 1.5;
    case 'fell': return 6.3 * M + 2 * BODY.MASS * (L / BODY.MASS) ** 2 * 1.5;
    default: return Math.max(1.3 * M, 1.5 * BODY.MASS + 2 * (BODY.MASS + L) * (L / BODY.MASS) ** 2);   // standing (Pandolf's standing terms)
  }
}

// ---------- the heat balance ----------
// env: { T (air C), wind (m/s at body height), shelter 0..1, inWater, waterT, fireQ (W/m2 incident), rain (mm/h), snow 0..1 }
//      clo: clothing worn (default BODY.CLO; wornClo() adds a hide cloak)
// s: { core (C), wet 0..1 }; M: metabolic W.
// Returns { net, metab, shiver, dry, resp, evap, water, fire, dryRate (/h), wetRate (/h) }.
export function heatBalance(env, s, M) {
  const A = BODY.AREA;
  const warm01 = clamp((s.core - BODY.T_LOW) / (BODY.T_CORE - BODY.T_LOW), 0, 1);
  // shivering as the core cools (from 36.6 C, full by 35.2 C); hard work
  // already makes the heat, so it shivers less (exercise suppresses shivering)
  // and a tired or hungry body cannot keep it up (shivering burns glycogen)
  const tired = 1 - 0.7 * clamp((s.fatigue || 0) / 100, 0, 1);
  const fed = 0.4 + 0.6 * clamp((s.food === undefined ? 100 : s.food) / 30, 0, 1);
  const shiver = BODY.SHIVER_W * sstep(0, 1, (36.6 - s.core) / 1.4) * clamp(1 - (M - 150) / 400, 0, 1) * tired * fed;
  // vasoconstriction: the skin cools from 33 C (warm) to 29 C (cold), cutting the loss
  const Tskin = 29 + 4 * sstep(0.2, 0.8, warm01);
  const fire = (env.fireQ || 0) * BODY.FIRE_FACING_M2 * BODY.FIRE_ABS;
  const metab = M + shiver;
  let dry = 0, water = 0, evap = 0;
  const T = env.T === undefined ? 15 : env.T;
  const resp = BODY.RESP * metab * (T < 10 ? 1 + (10 - T) / 40 : 1);   // cold air takes a little more
  if (env.inWater) {
    const Tw = env.waterT === undefined ? waterTempC(T) : env.waterT;
    const Rt = env.still ? BODY.TISSUE_R : BODY.TISSUE_R_SWIM;
    water = A * (s.core - Tw) / (Rt + clothingR(env.clo || BODY.CLO, 1) * 0.15);   // CREATURES: env.clo (a hide cloak)
    water = Math.max(0, water);
  } else {
    const v = env.wind || 0;
    const Ra = 1 / (convectiveH(v) + BODY.H_RAD);
    dry = A * (Tskin - T) / (clothingR(env.clo || BODY.CLO, s.wet) + Ra);
    // wet clothing dries by evaporation, and some of that heat comes from you
    // (the rest from the air, the wind and the fire)
    const dr = dryRate(env, s.wet);
    const kgH = dr * BODY.SOAK_KG * Math.min(1, s.wet * 1.5);
    const fromYou = 0.5 * (1 - clamp(fire / 250, 0, 0.8));
    evap = s.wet > 0 ? kgH * BODY.LATENT / 3600 * fromYou : 0;
  }
  const net = metab + fire - dry - resp - evap - water;
  return { net, metab, shiver, dry, resp, evap, water, fire, Tskin };
}
// How fast clothes dry (share of a full soak per hour): air, wind, warmth, fire.
export function dryRate(env, wet = 1) {
  if (env.inWater) return 0;
  const T = env.T === undefined ? 15 : env.T;
  const air = 0.12 * (1 + (env.wind || 0) / 3) * clamp((T + 10) / 25, 0.1, 1.6) * (env.rain > 0.2 && (env.shelter || 0) < 0.5 ? 0 : 1);
  const fire = 3 * (env.fireQ || 0) / 300;
  return wet > 0 ? air + fire : 0;
}
// How fast clothes soak (share per hour): rain and snow under the open sky, swimming.
export function wetRate(env) {
  if (env.inWater) return 3600 / 3;                     // soaked in a few seconds
  const open = 1 - clamp(env.shelter || 0, 0, 1);
  const snowF = clamp(env.snow || 0, 0, 1);
  return (env.rain || 0) * 0.15 * (1 - 0.7 * snowF) * open;
}

// ---------- falls ----------
// Health lost landing at v m/s (downwards); none into deep water.
export function fallDamage(v, inWater = false) {
  const s = Math.abs(v || 0);
  if (inWater || s <= BODY.FALL_SAFE) return 0;
  return Math.min(100, 100 * ((s - BODY.FALL_SAFE) / (BODY.FALL_DEADLY - BODY.FALL_SAFE)) ** 1.4);
}

// ---------- the state ----------
const W_OF = (core) => clamp((core - BODY.T_LOW) / (BODY.T_CORE - BODY.T_LOW) * 100, 0, 100);

export class BodyState {
  constructor() { this.reset(); }
  reset() {
    this.health = 100; this.core = BODY.T_CORE; this.wet = 0; this.fatigue = 0; this.food = 85;
    this.last = null;     // the last step's balance, for the HUD and tests
    return this;
  }
  get warmth() { return W_OF(this.core); }
  set warmth(w) { this.core = BODY.T_LOW + clamp(w, 0, 100) / 100 * (BODY.T_CORE - BODY.T_LOW); }
  get wetness() { return this.wet * 100; }
  get alive() { return this.health > 0; }

  // Step by gdt game seconds. env as heatBalance's, plus { burning, eyeTurns: { warmth, health } (pts/h) };
  // act: { kind, speed, load, grade, resting (by a hearth: sleep), restMul }.
  step(gdt, env = {}, act = {}) {
    let left = Math.max(0, gdt || 0);
    const out = { fallDmg: 0 };
    while (left > 1e-9) {
      const dt = Math.min(60, left); left -= dt;
      const h = dt / 3600;
      const kind = act.resting ? 'sleep' : act.kind;
      const M = metabolicW({ ...act, kind });
      const b = heatBalance(env, this, M);
      // core temperature
      this.core += (b.net * dt) / (BODY.MASS * BODY.CP);
      if (this.core > BODY.T_CORE) this.core = BODY.T_CORE;        // surplus shed by sweating
      if (env.eyeTurns && env.eyeTurns.warmth) this.core -= env.eyeTurns.warmth * h * (BODY.T_CORE - BODY.T_LOW) / 100;
      if (this.core < BODY.T_MIN) this.core = BODY.T_MIN;
      // wetness
      const wr = wetRate(env), dr = dryRate(env, this.wet);
      this.wet = clamp(this.wet + (wr - dr) * h, 0, 1);
      // fatigue
      const rm = act.restMul === undefined ? 1 : act.restMul;
      const Mt = M + b.shiver;                                        // shivering is work too
      let fr = (Mt - BODY.FATIGUE_SUSTAIN_W) / BODY.FATIGUE_W_PER_PT;
      if (Mt < BODY.FATIGUE_SUSTAIN_W) fr -= 2;                       // standing or sitting still lets you get your breath back
      if (act.resting) fr = -BODY.REST_PTS_H * rm;
      this.fatigue = clamp(this.fatigue + fr * h, 0, 100);
      // food: energy spent (half the cost of work over resting counts: the bar is gentle)
      const Meff = BODY.MET + 0.5 * Math.max(0, Mt - BODY.MET);
      this.food = clamp(this.food - (Meff * 3600 / 4184) * h / BODY.FULL_KCAL * 100, 0, 100);
      // health
      let dh = 0;
      if (this.core < BODY.T_LOW) dh -= BODY.HYPO_PTS_H_PER_K * (BODY.T_LOW - this.core);
      if (this.food < 10) dh -= BODY.STARVE_PTS_H * (10 - this.food) / 10;
      if (env.eyeTurns && env.eyeTurns.health) dh -= env.eyeTurns.health;
      const well = this.core > 36.5 && this.food > 30 && this.fatigue < 70;
      if (well && dh >= 0) dh += act.resting ? BODY.REST_HEAL_PTS_H * rm : BODY.HEAL_PTS_H;
      this.health += dh * h;
      if (env.burning) this.health -= BODY.BURN_HP_S * dt;
      this.health = clamp(this.health, 0, 100);
      this.last = b;
      if (this.health <= 0) break;
    }
    return out;
  }
  fall(v, inWater = false) { const d = fallDamage(v, inWater); this.health = clamp(this.health - d, 0, 100); return d; }
  // Eat kg of a food: returns the food points gained.
  eat(id, kg) { const p = foodPoints(id, kg); this.food = clamp(this.food + p, 0, 100); return p; }

  toJSON() {
    return { health: +this.health.toFixed(2), core: +this.core.toFixed(4), wet: +this.wet.toFixed(4), fatigue: +this.fatigue.toFixed(2), food: +this.food.toFixed(2) };
  }
  fromJSON(o) {
    this.reset();
    if (!o) return this;
    const num = (v, d, a, b) => (Number.isFinite(+v) ? clamp(+v, a, b) : d);
    this.health = num(o.health, 100, 0, 100);
    this.core = num(o.core, BODY.T_CORE, BODY.T_MIN, BODY.T_CORE);
    this.wet = num(o.wet, 0, 0, 1);
    this.fatigue = num(o.fatigue, 0, 0, 100);
    this.food = num(o.food, 85, 0, 100);
    if (this.health <= 0) this.health = 25;      // never load a dead body
    return this;
  }
}

// ---------- warnings ----------
// Short lines for the toasts, with hysteresis (on, off thresholds). flags: the last state.
export const WARNINGS = [
  { id: 'soaked', text: 'You are soaked', on: (s) => s.wet > 0.8, off: (s) => s.wet < 0.55 },
  { id: 'numb', text: 'Your hands are numb', on: (s, e) => e.feelsLike < -10 && s.warmth < 70, off: (s, e) => e.feelsLike > -5 || s.warmth > 85 },
  { id: 'cold', text: 'You are shivering', on: (s) => s.warmth < 45, off: (s) => s.warmth > 60 },
  { id: 'freezing', text: 'The cold is in your bones: find a fire', on: (s) => s.core < 35.1, off: (s) => s.core > 35.5 },
  { id: 'hungry', text: 'You are hungry', on: (s) => s.food < 25, off: (s) => s.food > 35 },
  { id: 'starving', text: 'You are starving', on: (s) => s.food < 8, off: (s) => s.food > 15 },
  { id: 'tired', text: 'You are worn out: rest by a fire', on: (s) => s.fatigue > 85, off: (s) => s.fatigue < 70 },
  { id: 'burning', text: 'You are burning!', on: (s, e) => !!e.burning, off: (s, e) => !e.burning },
  { id: 'hurt', text: 'You are badly hurt', on: (s) => s.health < 25, off: (s) => s.health > 35 },
];
// Returns the warnings that just came on; updates flags in place.
export function checkWarnings(s, e, flags) {
  const fired = [];
  for (const w of WARNINGS) {
    if (!flags[w.id] && w.on(s, e)) { flags[w.id] = true; fired.push(w); }
    else if (flags[w.id] && w.off(s, e)) flags[w.id] = false;
  }
  return fired;
}

// ---------- collapse: the dropped pile ----------
export const DROP_SHARE = 0.5;
// Take `share` of every material out of the pack's items (not gear, not focuses)
// into a pile: returns { items } (kg by id, with name, kind). Mutates items.
export function dropShare(items, share = DROP_SHARE) {
  const pile = {};
  for (const [id, it] of Object.entries(items || {})) {
    if (!it || !(it.kg > 1e-6) || it.kind === 'focus') continue;
    const kg = it.kg * share;
    if (kg < 1e-4) continue;
    pile[id] = { name: it.name, kind: it.kind, kg };
    if (it.mineral !== undefined) pile[id].mineral = it.mineral;
    if (it.n) { const n = Math.floor(it.n * share); if (n) { pile[id].n = n; it.n -= n; } }
    it.kg -= kg;
    if (it.kg <= 1e-6) delete items[id];
  }
  return { items: pile };
}
// Put a pile's items back into a pack's items object.
export function takePile(items, pile) {
  let kg = 0;
  for (const [id, p] of Object.entries((pile && pile.items) || {})) {
    if (!(p.kg > 0)) continue;
    const it = items[id] || (items[id] = { name: p.name, kind: p.kind, kg: 0 });
    it.kg += p.kg; kg += p.kg;
    if (p.mineral !== undefined && it.mineral === undefined) it.mineral = p.mineral;
    if (p.n) it.n = (it.n || 0) + p.n;
  }
  return kg;
}
export const pileKg = (pile) => Object.values((pile && pile.items) || {}).reduce((s, p) => s + (p.kg || 0), 0);

// ---------- the kit by mode ----------
// kit: { survival: [ids] | null, creative: [ids] | null } (saved per planet).
// Returns the gear set a pack should hold in `mode`. starter: digrates STARTER_KIT.
export function gearFor(mode, kit, starter) {
  if (mode === 'survival') return new Set(kit && Array.isArray(kit.survival) ? kit.survival : SURVIVAL_KIT);
  return new Set([...starter, ...((kit && Array.isArray(kit.creative)) ? kit.creative : [])]);
}

// ---------- foraging (E with nothing else to do, Survival) ----------
// A forage spot is a ~25 m patch of ground; each gives up to FORAGE.PER_CELL
// finds and one more grows back each local day. What you find depends on what
// grows there and the season: dead wood under trees (fallen branches: ~1 kg),
// berries in the warm half of the year, mushrooms under trees in the damp late
// season, hazelnuts under broadleaf trees in autumn.
export const FORAGE = { CELL_M: 25, PER_CELL: 3, REGROW_H: 60.35, KEEP: 300 };
const fhash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 100000) / 100000; };
export function forageKey(x, y, z) {
  const c = FORAGE.CELL_M;
  return `${Math.round(x / c)},${Math.round(y / c)},${Math.round(z / c)}`;
}
// How many finds a spot has left at game time tH. ledger: { key: [used, tLast] }
export function forageLeft(ledger, key, tH) {
  const e = ledger[key];
  if (!e) return FORAGE.PER_CELL;
  const grown = Math.floor(Math.max(0, tH - e[1]) / FORAGE.REGROW_H);
  return clamp(FORAGE.PER_CELL - e[0] + grown, 0, FORAGE.PER_CELL);
}
// What one forage finds. ctx: { key, tH, trees (count within 8 m), broadleaf (bool),
// season (seasons.js warmSeason, -1 deep winter .. 1 high summer), T (air C),
// wet (ground wetness 0..1), lat }. Returns [{ id, name, kind, kg }] and uses the spot.
export function forage(ledger, ctx) {
  const left = forageLeft(ledger, ctx.key, ctx.tH);
  if (left <= 0) return { finds: [], spent: true };
  const n = FORAGE.PER_CELL - left;
  const r = (salt) => fhash(`${ctx.key}|${n}|${salt}|${Math.floor(ctx.tH / FORAGE.REGROW_H)}`);
  const finds = [];
  const s = ctx.season || 0, T = ctx.T === undefined ? 15 : ctx.T, trees = ctx.trees || 0;
  const frozen = T < 0 && s < -0.3;
  if (trees > 0) finds.push({ id: 'timber', name: 'Timber', kind: 'timber', kg: 0.8 + 0.6 * r('w') });   // fallen branches
  if (!frozen && s > 0.15 && T > 6 && Math.abs(ctx.lat || 0) < 66 && r('b') < 0.55) finds.push({ id: 'wild berries', name: FOODS['wild berries'].name, kind: 'food', kg: 0.25 });
  if (!frozen && trees > 0 && s > -0.4 && T > 3 && r('m') < 0.3 + 0.4 * clamp(ctx.wet || 0, 0, 1)) finds.push({ id: 'mushrooms', name: FOODS.mushrooms.name, kind: 'food', kg: 0.3 });
  if (!frozen && ctx.broadleaf && s > -0.1 && s < 0.7 && r('n') < 0.35) finds.push({ id: 'hazelnuts', name: FOODS.hazelnuts.name, kind: 'food', kg: 0.1 });
  if (!finds.length) return { finds, spent: false };
  const e = ledger[ctx.key];
  if (e) { const grown = Math.floor(Math.max(0, ctx.tH - e[1]) / FORAGE.REGROW_H); e[0] = Math.max(0, e[0] - grown) + 1; e[1] = ctx.tH; }
  else ledger[ctx.key] = [1, ctx.tH];
  // keep the ledger small: forget the oldest spots
  const keys = Object.keys(ledger);
  if (keys.length > FORAGE.KEEP) { keys.sort((a, b) => ledger[a][1] - ledger[b][1]); for (const k of keys.slice(0, keys.length - FORAGE.KEEP)) delete ledger[k]; }
  return { finds, spent: false };
}

// ---------- the saved run (per planet) ----------
// { v, body, kit: { survival, creative }, started, start, hearth, piles: [{ x, y, z, items, t }], forage }
export const MAX_PILES = 4;
export const PILE_RANGE = 2.5;
export class BodyRun {
  constructor(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
    this.storage = storage; this.fp = null;
    this.state = new BodyState();
    this.reset();
  }
  reset() {
    this.state.reset();
    this.kit = { survival: null, creative: null };
    this.started = false; this.start = null; this.hearth = null; this.piles = []; this.forage = {};
    this.dirty = false;
    return this;
  }
  static key(fp) { return 'planet-sim-body-' + fp; }
  // The pack's gear for a mode (and the start's food the first time in Survival).
  // pack: { gear: Set, items, _add? }; starter: digrates STARTER_KIT. Returns { gaveFood }.
  applyKit(pack, mode, starter, from = null) {
    if (from && from !== mode) this.rememberKit(pack, from, starter);
    pack.gear = gearFor(mode, this.kit, starter);
    let gaveFood = false;
    if (mode === 'survival' && !this.started) {
      this.started = true; gaveFood = true;
      for (const [id, n] of STARTING_FOOD) {
        const f = FOODS[id], it = pack.items[id] || (pack.items[id] = { name: f.name, kind: 'food', kg: 0 });
        it.kg += f.portion * n;
      }
      this.kit.survival = [...pack.gear];
    }
    pack.dirty = true; this.dirty = true;
    return { gaveFood };
  }
  // Note what the pack owns now as `mode`'s kit (Creative keeps only what is beyond the starter set).
  rememberKit(pack, mode, starter) {
    if (mode === 'survival') this.kit.survival = [...pack.gear];
    else this.kit.creative = [...pack.gear].filter((id) => !starter.includes(id));
    this.dirty = true;
  }
  respawnPoint() { return this.hearth || this.start; }
  // Collapse at `at` ({ x, y, z }): half the pack's materials fall into a pile
  // there; returns { pile, to } (to: where you wake, or null).
  collapse(items, at) {
    const pile = dropShare(items, DROP_SHARE);
    let p = null;
    if (pileKg(pile) > 1e-4) {
      p = { x: at.x, y: at.y, z: at.z, items: pile.items, t: Date.now() };
      this.piles.push(p);
      while (this.piles.length > MAX_PILES) this.piles.shift();   // the oldest is lost
    }
    const s = this.state;
    s.health = 35; s.core = Math.max(s.core, 36.2); s.fatigue = Math.max(s.fatigue, 60); s.food = Math.max(s.food, 15);
    this.dirty = true;
    return { pile: p, to: this.respawnPoint() };
  }
  nearestPile(pos, range = Infinity) {
    let best = null, bd = range * range;
    for (const p of this.piles) {
      const d = (p.x - pos.x) ** 2 + (p.y - pos.y) ** 2 + (p.z - pos.z) ** 2;
      if (d <= bd) { bd = d; best = p; }
    }
    return best;
  }
  // Recover the pile within PILE_RANGE of pos into items; returns kg (0 if none).
  recover(items, pos, range = PILE_RANGE) {
    const p = this.nearestPile(pos, range);
    if (!p) return 0;
    const kg = takePile(items, p);
    this.piles.splice(this.piles.indexOf(p), 1);
    this.dirty = true;
    return kg;
  }
  setHearth(p) { this.hearth = { x: p.x, y: p.y, z: p.z }; this.dirty = true; }
  setStart(p) { if (!this.start) { this.start = { x: p.x, y: p.y, z: p.z }; this.dirty = true; } }

  toJSON() {
    const pt = (p) => (p ? { x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2) } : null);
    return {
      v: BODY_VERSION, body: this.state.toJSON(), kit: this.kit, started: this.started,
      start: pt(this.start), hearth: pt(this.hearth),
      piles: this.piles.map((p) => ({ ...pt(p), items: p.items, t: p.t })),
      forage: this.forage,
    };
  }
  fromJSON(o) {
    this.reset();
    if (!o || o.v !== BODY_VERSION) return this;
    this.state.fromJSON(o.body);
    const ids = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string') : null);
    this.kit = { survival: ids(o.kit && o.kit.survival), creative: ids(o.kit && o.kit.creative) };
    this.started = !!o.started;
    const pt = (p) => (p && [p.x, p.y, p.z].every(Number.isFinite) ? { x: p.x, y: p.y, z: p.z } : null);
    this.start = pt(o.start); this.hearth = pt(o.hearth);
    this.piles = Array.isArray(o.piles) ? o.piles.filter((p) => pt(p) && p.items).map((p) => ({ ...pt(p), items: p.items, t: p.t || 0 })) : [];
    this.forage = o.forage && typeof o.forage === 'object' ? o.forage : {};
    return this;
  }
  loadForPlanet(fp) {
    this.fp = fp; this.reset();
    if (!this.storage || !fp) return this;
    try { this.fromJSON(JSON.parse(this.storage.getItem(BodyRun.key(fp)) || 'null')); } catch { this.reset(); }
    return this;
  }
  save() {
    if (!this.storage || !this.fp) return false;
    try { this.storage.setItem(BodyRun.key(this.fp), JSON.stringify(this.toJSON())); this.dirty = false; return true; } catch { return false; }
  }
}
