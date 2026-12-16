// The weather's outside heat terms (src/engine/heat.js): tidal heat from below,
// the giant's glow, blood-eclipse cooling, and the Coriolis parameter.
// Pure node tests: no three.js, no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  tidalProxy, giantExposure, giantHeatWm2, giantHeatFrom, GIANT_IR_W_M2,
  eclipseResponse, eclipseCoolingC, ECL_TAU_LAND, ECL_TAU_SEA,
  OMEGA, SIDEREAL_HOURS, coriolisF, crossIsobarAngle, FRICTION_SEA, geothermalC, snowKeep, steamFog,
} from '../src/engine/heat.js';
import { nextEclipse, eclipseGlobal } from '../src/engine/sky.js';
import { ORBIT_HOURS, DAY_HOURS, TIDAL_HEAT_W_M2 } from '../src/environment.js';

const D2R = Math.PI / 180;
const unit = (latD, lonD) => [Math.cos(latD * D2R) * Math.cos(lonD * D2R), Math.sin(latD * D2R), Math.cos(latD * D2R) * Math.sin(lonD * D2R)];

test('tidal proxy: area mean 2.0 W/m2 within 1%', () => {
  // equal-area Fibonacci points, independent of the module's own quadrature
  const N = 200000, ga = Math.PI * (3 - Math.sqrt(5));
  let s = 0;
  for (let k = 0; k < N; k++) {
    const y = 1 - (2 * (k + 0.5)) / N, r = Math.sqrt(1 - y * y), a = k * ga;
    s += tidalProxy(r * Math.cos(a), y, r * Math.sin(a));
  }
  const mean = s / N;
  assert.ok(Math.abs(mean - TIDAL_HEAT_W_M2) / TIDAL_HEAT_W_M2 < 0.01, `mean ${mean}`);
  assert.equal(TIDAL_HEAT_W_M2, 2.0);
});

test('tidal proxy: peaks on the equator and at +X and -X', () => {
  const at = (la, lo) => tidalProxy(...unit(la, lo));
  const px = at(0, 0), mx = at(0, 180), q = at(0, 90), pole = at(90, 0);
  assert.ok(Math.abs(px - mx) < 1e-9, 'the two bulges are alike');
  for (let la = -85; la <= 85; la += 5) for (let lo = -175; lo <= 180; lo += 5) assert.ok(at(la, lo) <= px + 1e-9, `${la},${lo}`);
  assert.ok(px > q && q > pole, `+X ${px}, equator 90E ${q}, pole ${pole}`);
  // along any meridian the equator is the hottest latitude
  for (const lo of [0, 45, 90, 135, 180, -90]) for (const la of [10, 30, 60]) {
    assert.ok(at(0, lo) > at(la, lo) && at(0, lo) > at(-la, lo), `meridian ${lo}, lat ${la}`);
  }
  // the bulges stand out along the equator
  assert.ok(px > 1.5 * q);
});

test('giant heat: zero on the Far Side, largest at +X', () => {
  const t = 1234.5;
  assert.equal(giantExposure(-1, 0, 0), 0);
  for (const [la, lo] of [[0, 180], [0, 120], [0, -100], [40, 150], [-60, -170], [10, 100]]) assert.equal(giantHeatWm2(...unit(la, lo), t), 0, `${la},${lo}`);
  const top = giantHeatWm2(1, 0, 0, t);
  for (let la = -80; la <= 80; la += 10) for (let lo = -80; lo <= 80; lo += 10) {
    assert.ok(giantHeatWm2(...unit(la, lo), t) <= top + 1e-12, `${la},${lo}`);
  }
  assert.ok(giantHeatWm2(...unit(0, 45), t) < top && giantHeatWm2(...unit(0, 45), t) > 0);
  // the infrared term alone is in the locked 0.5-2 W/m2 range at +X
  const h = giantHeatFrom(1, t);
  assert.ok(h.ir >= 0.5 && h.ir <= 2 && h.ir === GIANT_IR_W_M2);
});

test('giant heat: Watched nights are warmer than Watched noons (full giant at midnight)', () => {
  const e = nextEclipse(0);
  const noon = e.peak, midnight = noon + DAY_HOURS / 2;
  assert.ok(giantHeatWm2(1, 0, 0, midnight) > giantHeatWm2(1, 0, 0, noon) + 5);
});

test('eclipse cooling: zero outside eclipses, grows during one, decays after', () => {
  const e = nextEclipse(0);
  assert.ok(e && e.end - e.start > 2.5 && e.end - e.start < 4, `eclipse ${e && e.end - e.start} h`);
  const cool = (t) => eclipseCoolingC(1, 0.3, 0, 1, eclipseResponse(t, ECL_TAU_LAND), eclipseResponse(t, ECL_TAU_SEA));
  // long before and long after: nothing
  assert.equal(eclipseGlobal(e.start - 2), 0);
  assert.equal(cool(e.start - 2), 0);
  assert.equal(cool(e.peak - DAY_HOURS / 2), 0);
  assert.ok(cool(e.end + 12) < 0.01);
  // grows through the eclipse
  const a = cool(e.start + 0.5), b = cool(e.start + 1.5), c = cool(e.end);
  assert.ok(a > 0 && b > a && c > b, `${a} ${b} ${c}`);
  // a few degrees over land (3-8 C ballpark)
  assert.ok(c >= 3 && c <= 8, `peak ${c}`);
  // decays after it
  const d1 = cool(e.end + 0.5), d2 = cool(e.end + 1.5), d3 = cool(e.end + 4);
  assert.ok(d1 < c && d2 < d1 && d3 < d2 && d3 >= 0, `${d1} ${d2} ${d3}`);
  // the sea cools less than land
  const sea = eclipseCoolingC(0, 1, 0, 1, eclipseResponse(e.end, ECL_TAU_LAND), eclipseResponse(e.end, ECL_TAU_SEA));
  assert.ok(sea > 0 && sea < c / 3, `sea ${sea}`);
  // no cooling where the sun is down
  assert.equal(eclipseCoolingC(1, 0, 0, -0.2, 1, 1), 0);
});

test('Coriolis: 2 Omega sin(lat) from the ~60 h sidereal spin, not 24 h', () => {
  assert.equal(SIDEREAL_HOURS, ORBIT_HOURS);
  assert.ok(SIDEREAL_HOURS > 59 && SIDEREAL_HOURS < 61, `${SIDEREAL_HOURS} h`);
  assert.ok(Math.abs(OMEGA - (2 * Math.PI) / (SIDEREAL_HOURS * 3600)) < 1e-15);
  for (const la of [-60, -10, 0, 15, 45, 90]) assert.ok(Math.abs(coriolisF(la) - 2 * OMEGA * Math.sin(la * D2R)) < 1e-15);
  const fEarth45 = 2 * (2 * Math.PI / 86164) * Math.sin(45 * D2R);
  assert.ok(coriolisF(45) / fEarth45 < 0.45 && coriolisF(45) / fEarth45 > 0.35);
  // weaker spin: the wind crosses the isobars more steeply, straight down the gradient at the equator
  assert.ok(Math.abs(crossIsobarAngle(0, FRICTION_SEA) - Math.PI / 2) < 1e-9);
  assert.ok(crossIsobarAngle(45, FRICTION_SEA) > 20 * D2R && crossIsobarAngle(45, FRICTION_SEA) < crossIsobarAngle(15, FRICTION_SEA));
});

test('geothermal: warmer air, less snow and more steam over hot spots and vents', () => {
  assert.equal(geothermalC(TIDAL_HEAT_W_M2), 0);
  assert.ok(geothermalC(8) > 1 && geothermalC(8) < 2);
  assert.ok(geothermalC(2, 1) > geothermalC(2, 0));
  assert.equal(snowKeep(2), 1);
  assert.ok(snowKeep(8) < 1 && snowKeep(2, 1) < snowKeep(2, 0));
  assert.equal(steamFog(2, 0, 0, 1), 0);
  assert.ok(steamFog(10, 0, 0, 1) > 0 && steamFog(2, 1, 0, 1) > steamFog(10, 0, 0, 1));
  assert.ok(steamFog(2, 1, -10, 1) > steamFog(2, 1, 25, 1));
});
