// Weather: a coarse map of the whole sky (128 x 64 cells, by latitude and
// longitude). Each cell holds humidity. Wind carries the humidity around,
// oceans and warm land add more, and when the air holds more than it can
// (cold air and mountains hold less) the extra falls as rain or snow.
// Snow piles up on the ground where it is cold and melts where it is warm.
//
// The results go into a small texture used by the clouds, the terrain
// (snow cover, cloud shadows) and the rain/snow particles.

import * as THREE from 'three';
import { temperature, clamp, circulation, dailySwing } from './climate.js';
import { makeNoise3, mulberry32, hashString } from './noise.js';
import { AIR, WATER } from './materials.js';

export const GW = 128, GH = 64;

export const PRESETS = {
  natural: { evap: 1.0, sat: 0.0, wind: 1.0, storm: 0 },
  clear: { evap: 0.3, sat: 0.4, wind: 0.8, storm: 0 },
  cloudy: { evap: 1.3, sat: -0.06, wind: 1.0, storm: 0 },
  rain: { evap: 1.7, sat: -0.18, wind: 1.2, storm: 0.3 },
  storm: { evap: 2.3, sat: -0.27, wind: 2.0, storm: 1 },
};

const MAX_RAIN = 7000, MAX_SNOW = 4000;

export class Weather {
  constructor(world, group) {
    this.world = world;
    const n = GW * GH;
    this.lat = new Float32Array(n); this.lon = new Float32Array(n); this.cosLat = new Float32Array(n);
    this.dir = new Float32Array(n * 3);
    this.elev = new Float32Array(n); this.ocean = new Uint8Array(n); this.baseM = new Float32Array(n);
    this.hum = new Float32Array(n); this.hum2 = new Float32Array(n);
    this.cloud = new Float32Array(n); this.precip = new Float32Array(n); this.snow = new Float32Array(n);
    this.T = new Float32Array(n);
    this.u = new Float32Array(n); this.v = new Float32Array(n); this.psi = new Float32Array(n);
    this.noise = makeNoise3(mulberry32(hashString(world.seedText + ':weather')));
    this.time = 0; this.windClock = 99;
    this.preset = 'natural';
    this.p = { ...PRESETS.natural };
    this.windMult = 1;
    this.rainFillsLand = true;
    this.cloudR = world.R + world.maxH * 0.82 + 1;

    for (let y = 0; y < GH; y++) {
      for (let x = 0; x < GW; x++) {
        const i = x + y * GW;
        const lat = ((y + 0.5) / GH - 0.5) * Math.PI;
        const lon = ((x + 0.5) / GW) * Math.PI * 2 - Math.PI;
        const cl = Math.cos(lat);
        const dx = cl * Math.cos(lon), dy = Math.sin(lat), dz = cl * Math.sin(lon);
        this.lat[i] = lat; this.lon[i] = lon; this.cosLat[i] = cl;
        this.dir[i * 3] = dx; this.dir[i * 3 + 1] = dy; this.dir[i * 3 + 2] = dz;
        this.elev[i] = world.height.sample(dx, dy, dz);
        this.ocean[i] = this.elev[i] < 0 ? 1 : 0;
        this.baseM[i] = world.moist.sample(dx, dy, dz);
        this.hum[i] = this.baseM[i] * 0.6;
      }
    }

    // Texture: R cloud, G rain, B snow on the ground, A humidity.
    this.data = new Uint8Array(n * 4);
    this.tex = new THREE.DataTexture(this.data, GW, GH, THREE.RGBAFormat);
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.wrapS = THREE.RepeatWrapping;
    this.tex.wrapT = THREE.ClampToEdgeWrapping;

    // Warm up two days so the planet starts with real weather.
    this.step(48, world.clim);

    this.initParticles(group);
  }

  setPreset(name) {
    this.preset = name;
    this.p = { ...PRESETS[name] };
  }

  cellAt(lat, lon) {
    let x = Math.floor(((lon + Math.PI) / (Math.PI * 2)) * GW) % GW;
    if (x < 0) x += GW;
    const y = clamp(Math.floor(((lat + Math.PI / 2) / Math.PI) * GH), 0, GH - 1);
    return x + y * GW;
  }

  // Add a lot of moist air around a direction: grows a storm there.
  addStorm(nx, ny, nz, strength = 1) {
    const lat = Math.asin(ny), lon = Math.atan2(nz, nx);
    const c = this.cellAt(lat, lon);
    const cx = c % GW, cy = (c / GW) | 0;
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -9; dx <= 9; dx++) {
        const y = cy + dy;
        if (y < 0 || y >= GH) continue;
        const x = (cx + dx + GW) % GW;
        const d2 = (dx * dx) / 2.2 + dy * dy;
        this.hum[x + y * GW] += 0.9 * strength * Math.exp(-d2 / 10);
      }
    }
  }

  computeWind() {
    const { psi, u, v, noise, cosLat, lat } = this;
    const t = this.time;
    for (let i = 0; i < GW * GH; i++) {
      const dx = this.dir[i * 3], dy = this.dir[i * 3 + 1], dz = this.dir[i * 3 + 2];
      psi[i] = noise(dx * 1.7 + t * 0.004, dy * 1.7, dz * 1.7 - t * 0.003);
    }
    const wm = this.p.wind * this.windMult;
    for (let y = 0; y < GH; y++) {
      const yu = Math.min(GH - 1, y + 1), yd = Math.max(0, y - 1);
      for (let x = 0; x < GW; x++) {
        const i = x + y * GW;
        const dPdy = (psi[x + yu * GW] - psi[x + yd * GW]) * 0.5;
        const dPdx = (psi[((x + 1) % GW) + y * GW] - psi[((x - 1 + GW) % GW) + y * GW]) * 0.5;
        const cl = Math.max(cosLat[i], 0.2);
        // trade winds out to the edge of the tropics, westerlies, polar easterlies
        const zonal = -Math.cos(circulation(lat[i])) * 0.45;
        u[i] = ((zonal + dPdy * 14) * wm) / cl;
        v[i] = ((-dPdx * 14) / cl) * wm * 0.6;
      }
    }
  }

  sampleHum(px, py) {
    py = clamp(py, 0, GH - 1);
    const x0 = Math.floor(px), y0 = Math.floor(py);
    const tx = px - x0, ty = py - y0;
    const xa = ((x0 % GW) + GW) % GW, xb = (xa + 1) % GW;
    const ya = y0, yb = Math.min(GH - 1, y0 + 1);
    const h = this.hum;
    return (h[xa + ya * GW] * (1 - tx) + h[xb + ya * GW] * tx) * (1 - ty) +
           (h[xa + yb * GW] * (1 - tx) + h[xb + yb * GW] * tx) * ty;
  }

  // Advance the weather by dtH game hours.
  step(dtH, clim) {
    if (dtH <= 0) return;
    const subs = Math.min(8, Math.ceil(dtH / 1.0));
    const dt = dtH / subs;
    const n = GW * GH, k = this.world.k, p = this.p;
    for (let s = 0; s < subs; s++) {
      this.time += dt;
      this.windClock += dt;
      if (this.windClock > 1) { this.windClock = 0; this.computeWind(); }
      // carry humidity with the wind
      for (let y = 0; y < GH; y++) {
        for (let x = 0; x < GW; x++) {
          const i = x + y * GW;
          this.hum2[i] = this.sampleHum(x - this.u[i] * dt, y - this.v[i] * dt);
        }
      }
      const t = this.hum; this.hum = this.hum2; this.hum2 = t;
      const hum = this.hum;
      for (let i = 0; i < n; i++) {
        const sl = clim.sunLag, sd = this.dir[i * 3] * sl[0] + this.dir[i * 3 + 1] * sl[1] + this.dir[i * 3 + 2] * sl[2];
        const T = temperature(this.lat[i], Math.max(this.elev[i], 0), this.baseM[i], clim) + dailySwing(sd, !this.ocean[i], this.baseM[i]);
        this.T[i] = T;
        const warm = clamp((T + 10) / 40, 0.05, 1.3);
        const ev = (this.ocean[i] ? 0.05 : 0.018 * this.baseM[i]) * warm * p.evap * (1 + clim.humid * 2);
        let h = hum[i] + ev * dt;
        const eU = Math.max(this.elev[i], 0) / k;
        const sat = clamp(0.55 + 0.012 * T - eU * 0.018 + p.sat - clim.humid * 0.3, 0.2, 1.3);
        const pr = Math.max(h - sat, 0) * 0.4;
        h -= pr * dt;
        h *= 1 - 0.004 * dt;
        hum[i] = h;
        this.precip[i] = pr;
        this.cloud[i] = clamp((h - sat * 0.65) / (sat * 0.4), 0, 1);
        let sn = this.snow[i];
        if (T < 0.5) sn += pr * dt * 4;
        else sn -= (0.012 * T + pr * 1.5) * dt;
        if (T < -8) sn = Math.max(sn, 0.8);
        this.snow[i] = clamp(sn, 0, 1.5);
      }
    }
    // texture
    const d = this.data;
    for (let i = 0; i < n; i++) {
      d[i * 4] = Math.min(255, this.cloud[i] * 255);
      d[i * 4 + 1] = Math.min(255, this.precip[i] * 2550);
      d[i * 4 + 2] = Math.min(255, this.snow[i] * 255);
      d[i * 4 + 3] = Math.min(255, this.hum[i] * 255);
    }
    this.tex.needsUpdate = true;
    this.buildSpawnTables();
  }

  buildSpawnTables() {
    // cumulative tables so drops are spawned where it actually rains
    const n = GW * GH;
    this.rainCells = []; this.rainCum = []; this.snowCells = []; this.snowCum = [];
    this.landRainCells = []; this.landRainCum = []; this.stormCells = [];
    let rs = 0, ss = 0, ls = 0;
    this.stormSum = 0;
    for (let i = 0; i < n; i++) {
      const pr = this.precip[i];
      if (pr < 0.004) continue;
      const w = pr * this.cosLat[i];
      if (this.T[i] > 0.5) {
        rs += w; this.rainCells.push(i); this.rainCum.push(rs);
        if (!this.ocean[i]) { ls += w; this.landRainCells.push(i); this.landRainCum.push(ls); }
        if (pr > 0.05 && this.T[i] > 6) { this.stormCells.push(i); this.stormSum += pr; }
      } else {
        ss += w; this.snowCells.push(i); this.snowCum.push(ss);
      }
    }
    this.rainTotal = rs; this.snowTotal = ss; this.landRainTotal = ls;
  }

  pick(cells, cum, total) {
    const r = Math.random() * total;
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; }
    return cells[lo];
  }

  // a random direction inside a weather cell
  randomDirIn(i, out) {
    const x = i % GW, y = (i / GW) | 0;
    const lat = ((y + Math.random()) / GH - 0.5) * Math.PI;
    const lon = ((x + Math.random()) / GW) * Math.PI * 2 - Math.PI;
    const cl = Math.cos(lat);
    out[0] = cl * Math.cos(lon); out[1] = Math.sin(lat); out[2] = cl * Math.sin(lon);
    return out;
  }

  // ---------------- particles: rain, snow, lightning ----------------
  initParticles(group) {
    this.rDir = new Float32Array(MAX_RAIN * 3); this.rR = new Float32Array(MAX_RAIN);
    this.rKill = new Float32Array(MAX_RAIN); this.rAlive = new Uint8Array(MAX_RAIN);
    const rg = new THREE.BufferGeometry();
    this.rPos = new Float32Array(MAX_RAIN * 6);
    rg.setAttribute('position', new THREE.BufferAttribute(this.rPos, 3));
    rg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), this.cloudR + 5);
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xa9c4e6, transparent: true, opacity: 0.3, depthWrite: false }));
    this.rain.renderOrder = 4;
    this.rain.frustumCulled = false;
    group.add(this.rain);

    this.sDir = new Float32Array(MAX_SNOW * 3); this.sR = new Float32Array(MAX_SNOW);
    this.sKill = new Float32Array(MAX_SNOW); this.sAlive = new Uint8Array(MAX_SNOW); this.sPh = new Float32Array(MAX_SNOW);
    const sg = new THREE.BufferGeometry();
    this.sPos = new Float32Array(MAX_SNOW * 3);
    sg.setAttribute('position', new THREE.BufferAttribute(this.sPos, 3));
    this.snowPts = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.35, transparent: true, opacity: 0.9, depthWrite: false }));
    this.snowPts.renderOrder = 4;
    this.snowPts.frustumCulled = false;
    group.add(this.snowPts);

    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(16 * 3), 3));
    this.bolt = new THREE.Line(bg, new THREE.LineBasicMaterial({ color: 0xe8f0ff, transparent: true, opacity: 1 }));
    this.bolt.visible = false; this.bolt.frustumCulled = false; this.bolt.renderOrder = 5;
    group.add(this.bolt);
    this.boltT = 0; this.flash = 0;
    this.tmp = [0, 0, 0];
  }

  // Called every frame. dt real seconds, dtH game hours this frame.
  update(dt, dtH, clim) {
    // the sky map is updated ten times a second, the particles every frame
    this.accH = (this.accH || 0) + dtH;
    this.accT = (this.accT || 0) + dt;
    if (this.accT >= 0.1) {
      this.step(this.accH, clim);
      this.accH = 0; this.accT = 0;
    }
    const world = this.world, R = world.seaR, tmp = this.tmp;

    // rain drops
    const rainWanted = Math.min(MAX_RAIN, this.rainTotal * 900);
    let spawn = Math.min(400, rainWanted * dt * 1.5);
    for (let k = 0; k < MAX_RAIN; k++) {
      const p6 = k * 6;
      if (this.rAlive[k]) {
        this.rR[k] -= 32 * dt;
        if (this.rR[k] < this.rKill[k]) this.rAlive[k] = 0;
      } else if (spawn >= 1 && this.rainTotal > 0) {
        spawn--;
        const c = this.pick(this.rainCells, this.rainCum, this.rainTotal);
        this.randomDirIn(c, tmp);
        this.rDir[k * 3] = tmp[0]; this.rDir[k * 3 + 1] = tmp[1]; this.rDir[k * 3 + 2] = tmp[2];
        this.rR[k] = this.cloudR - Math.random() * 3;
        this.rKill[k] = R + Math.max(this.elev[c], 0) - 0.5;
        this.rAlive[k] = 1;
      }
      if (this.rAlive[k]) {
        const r = this.rR[k], dx = this.rDir[k * 3], dy = this.rDir[k * 3 + 1], dz = this.rDir[k * 3 + 2];
        this.rPos[p6] = dx * r; this.rPos[p6 + 1] = dy * r; this.rPos[p6 + 2] = dz * r;
        this.rPos[p6 + 3] = dx * (r - 0.9); this.rPos[p6 + 4] = dy * (r - 0.9); this.rPos[p6 + 5] = dz * (r - 0.9);
      } else {
        this.rPos[p6] = this.rPos[p6 + 1] = this.rPos[p6 + 2] = this.rPos[p6 + 3] = this.rPos[p6 + 4] = this.rPos[p6 + 5] = 0;
      }
    }
    this.rain.geometry.attributes.position.needsUpdate = true;

    // snow flakes
    const snowWanted = Math.min(MAX_SNOW, this.snowTotal * 1200);
    let sspawn = Math.min(300, snowWanted * dt * 0.25);
    for (let k = 0; k < MAX_SNOW; k++) {
      const p3 = k * 3;
      if (this.sAlive[k]) {
        this.sR[k] -= 3.2 * dt;
        this.sPh[k] += dt;
        if (this.sR[k] < this.sKill[k]) this.sAlive[k] = 0;
      } else if (sspawn >= 1 && this.snowTotal > 0) {
        sspawn--;
        const c = this.pick(this.snowCells, this.snowCum, this.snowTotal);
        this.randomDirIn(c, tmp);
        this.sDir[p3] = tmp[0]; this.sDir[p3 + 1] = tmp[1]; this.sDir[p3 + 2] = tmp[2];
        this.sR[k] = this.cloudR - Math.random() * 3;
        this.sKill[k] = R + Math.max(this.elev[c], 0) - 0.3;
        this.sPh[k] = Math.random() * 10;
        this.sAlive[k] = 1;
      }
      if (this.sAlive[k]) {
        const r = this.sR[k], w = Math.sin(this.sPh[k] * 2) * 0.004;
        this.sPos[p3] = (this.sDir[p3] + w) * r; this.sPos[p3 + 1] = this.sDir[p3 + 1] * r; this.sPos[p3 + 2] = (this.sDir[p3 + 2] - w) * r;
      } else {
        this.sPos[p3] = this.sPos[p3 + 1] = this.sPos[p3 + 2] = 0;
      }
    }
    this.snowPts.geometry.attributes.position.needsUpdate = true;

    // rain collects on land as water blocks, which then flow downhill
    if (this.rainFillsLand && dtH > 0 && this.landRainTotal > 0) {
      let expect = Math.min(3, this.landRainTotal * dtH * 0.1);
      while (expect > 0) {
        if (expect < 1 && Math.random() > expect) break;
        expect--;
        const c = this.pick(this.landRainCells, this.landRainCum, this.landRainTotal);
        this.randomDirIn(c, tmp);
        const s = world.surfaceAt(tmp[0], tmp[1], tmp[2]);
        if (!s || s.mat === WATER) continue;
        const up = s.ground - world.downDeltaI(s.ground);
        if (this.occupied && this.occupied(up)) continue; // don't drown a plant
        if (world.vox[up] === AIR && world.radiusI(up) >= world.seaR + 0.5) world.set(up, WATER);
      }
    }

    // lightning
    this.flash = Math.max(0, this.flash - dt * 5);
    if (this.boltT > 0) { this.boltT -= dt; if (this.boltT <= 0) this.bolt.visible = false; }
    const strikeRate = this.stormCells.length ? this.stormSum * (0.15 + this.p.storm * 1.2) : 0;
    if (Math.random() < strikeRate * dt) this.strike();
  }

  strike() {
    const c = this.stormCells[(Math.random() * this.stormCells.length) | 0];
    const d = this.randomDirIn(c, this.tmp);
    const top = this.cloudR - 1, bottom = this.world.seaR + Math.max(this.elev[c], 0);
    const pos = this.bolt.geometry.attributes.position.array;
    // two side directions to zig-zag along
    const ax = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const t1 = [d[1] * ax[2] - d[2] * ax[1], d[2] * ax[0] - d[0] * ax[2], d[0] * ax[1] - d[1] * ax[0]];
    const l1 = Math.hypot(...t1); t1[0] /= l1; t1[1] /= l1; t1[2] /= l1;
    const t2 = [d[1] * t1[2] - d[2] * t1[1], d[2] * t1[0] - d[0] * t1[2], d[0] * t1[1] - d[1] * t1[0]];
    let ox = 0, oy = 0;
    for (let s = 0; s < 16; s++) {
      const f = s / 15, r = top + (bottom - top) * f;
      if (s > 0 && s < 15) { ox += (Math.random() - 0.5) * 1.4; oy += (Math.random() - 0.5) * 1.4; }
      else if (s === 15) { ox *= 0.3; oy *= 0.3; }
      pos[s * 3] = d[0] * r + t1[0] * ox + t2[0] * oy;
      pos[s * 3 + 1] = d[1] * r + t1[1] * ox + t2[1] * oy;
      pos[s * 3 + 2] = d[2] * r + t1[2] * ox + t2[2] * oy;
    }
    this.bolt.geometry.attributes.position.needsUpdate = true;
    this.bolt.visible = true;
    this.boltT = 0.18;
    this.flash = 1;
    this.lastStrike = { dir: [d[0], d[1], d[2]] };
    if (this.onStrike) this.onStrike(d[0], d[1], d[2]);
  }

  // Short text for the hover box.
  describe(i) {
    const pr = this.precip[i], cl = this.cloud[i], T = this.T[i];
    if (pr > 0.004) {
      const word = T > 0.5 ? (pr > 0.05 ? 'heavy rain' : 'rain') : (pr > 0.05 ? 'heavy snow' : 'snow');
      return pr > 0.05 && T > 6 && this.p.storm > 0 ? 'thunderstorm' : word;
    }
    if (cl > 0.6) return 'overcast';
    if (cl > 0.2) return 'some clouds';
    return 'clear';
  }
}
