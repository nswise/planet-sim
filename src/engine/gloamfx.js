// GLOAM effects: the winds of magic seen near the player (GLOAM.md).
//
// gloam.js says how thick the Gloam is and which way it flows; this draws it:
//   - motes: up to 3,000 drifting points in a ball some 30 m round the eye,
//     wrapped in a 64 m box that moves with the Gloam wind (all done in the
//     vertex shader: the CPU only sets a few uniforms a frame);
//   - ribbons: up to 24 long translucent streamers (24-64 m) sliding along the
//     wind, slowly undulating, banded like oil on water, from pale bruised
//     violet to sickly green-gold where it runs thick;
//   - a faint violet vignette with a slight violet / green-gold fringe at the
//     screen's rim when the Gloam is strong (one uniform);
//   - small hooks elsewhere: fire.js flames burn violet where Gloam pools; the
//     minimap's needle drifts towards the Eye; the Earth Rite (key 5) works at
//     x10 in thin Gloam up to x60 in a Wink surge (digrates.js setRiteMultiplier)
//     and draws on the local pool while it works.
// Density follows the strength; brightness follows gloamVisibility(): faint by
// day, clear at night, in caves and in the Wink; it fades out above ~1 km.
// Additive and soft. A HUD meter (#gloamMeter) shows the local strength, the
// pool and how much the Choir has heard (attention, saved per planet).

import * as THREE from 'three';
import { gloamAt, gloamVisibility, riteMultiplier, GloamWell, attentionWord, compassDrift, setAuroraActivity, setGloamSeed, GLOAM } from './gloam.js';
import { activity as auroraActivity } from './aurora.js';
import { weatherState } from './weatherhook.js';
import { setRiteMultiplier } from './digrates.js';
import { findThermalVents } from './geysermath.js';
import { heardMeter, heardNorm, stageEffects } from './heard.js';   // BODY: the one Heard meter (heard.js)

const N_MOTES = 3000, BOX = 64;                  // motes, and the box they wrap in (m)
const N_RIB = 24, SEG = 48, BOX_R = 220;         // ribbons, segments each, their box (m)
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap = (x, b) => ((x % b) + b) % b;
const PREF_KEY = 'planet-sim-gloamfx';

const PALETTE = /* glsl */ `
const vec3 VIOLET_PALE = vec3(0.64, 0.50, 0.95);
const vec3 VIOLET_DEEP = vec3(0.40, 0.20, 0.78);
const vec3 GREEN_GOLD = vec3(0.80, 0.88, 0.36);`;

const MOTE_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${PALETTE}
attribute vec4 aSeed;
uniform vec3 uO, uUp;
uniform float uB, uTime, uScale, uThick;
varying vec3 vCol;
varying float vA;
void main() {
  vec3 p = mod(aSeed.xyz * uB - uO, uB) - 0.5 * uB;
  float ph = aSeed.w * 6.2831853;
  // each mote's own slow swirl on top of the wind
  p += vec3(sin(uTime * 0.37 + ph * 3.0), sin(uTime * 0.23 + ph * 5.0), cos(uTime * 0.31 + ph * 7.0)) * 0.8;
  p -= uUp * dot(p, uUp) * 0.55;              // keep them near eye level: a thick disc, not a cube
  float d = length(p);
  vA = (1.0 - smoothstep(0.2 * uB, 0.48 * uB, d)) * smoothstep(0.8, 2.5, d);
  float tw = 0.5 + 0.5 * sin(uTime * (1.3 + 2.1 * aSeed.x) + ph * 13.0);
  vA *= 0.35 + 0.65 * tw * tw;
  float th = clamp(uThick + (aSeed.y - 0.5) * 0.5, 0.0, 1.0);
  vCol = mix(mix(VIOLET_PALE, VIOLET_DEEP, aSeed.z), GREEN_GOLD, smoothstep(0.45, 0.95, th));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float size = mix(0.05, 0.14, aSeed.x) * (0.8 + 0.6 * tw);
  gl_PointSize = clamp(size * uScale / max(0.3, -mv.z), 1.0, 22.0);
  #include <logdepthbuf_vertex>
}`;
const MOTE_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uBright;
varying vec3 vCol;
varying float vA;
void main() {
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord - 0.5;
  float r2 = dot(c, c) * 4.0;
  float a = (exp(-r2 * 7.0) + 0.3 * exp(-r2 * 1.8)) * vA * uBright;   // a bright core, a soft glow
  if (a < 0.003) discard;
  gl_FragColor = vec4(vCol, min(a, 1.0));
}`;

const RIB_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 aRib;     // the ribbon's seeds
attribute vec2 aSS;      // along it 0..1, across it -1..1
uniform vec3 uO, uUp, uDir;
uniform float uB, uTime;
varying float vA, vSide, vS;
void main() {
  vec3 base = mod(aRib.xyz * uB - uO, uB) - 0.5 * uB;
  base -= uUp * dot(base, uUp);
  base += uUp * mix(-1.0, 16.0, aRib.w * aRib.w);          // from the ground to treetops
  vec3 f = uDir, side = normalize(cross(uUp, f));
  float L = mix(24.0, 64.0, fract(aRib.x * 7.31));
  float s = (aSS.x - 0.5) * L;
  float ph = aRib.y * 6.2831853;
  // slow meanders, like a streak of oil drawn out on slow water
  float w1 = sin(s * 0.12 + uTime * 0.33 + ph), w2 = sin(s * 0.05 - uTime * 0.19 + ph * 2.3);
  vec3 P = base + f * s + side * (w1 * 1.8 + w2 * 3.5) + uUp * (1.2 * sin(s * 0.07 + uTime * 0.25 + ph * 3.1));
  vec3 view = normalize(P + vec3(1e-3));
  vec3 across = normalize(cross(f, view) + vec3(1e-4));
  across = normalize(mix(across, uUp, 0.35 + 0.35 * sin(s * 0.045 + uTime * 0.15 + ph * 1.7)));
  float width = mix(0.7, 3.0, fract(aRib.z * 5.13)) * sin(3.14159 * aSS.x);
  P += across * aSS.y * width * 0.5;
  vA = (1.0 - smoothstep(0.28 * uB, 0.5 * uB, length(base))) * smoothstep(1.5, 5.0, length(P)) *
       smoothstep(0.0, 0.15, aSS.x) * (1.0 - smoothstep(0.85, 1.0, aSS.x));
  vSide = aSS.y; vS = s * 0.06 + uTime * 0.04 + ph;
  vec4 mv = modelViewMatrix * vec4(P, 1.0);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const RIB_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${PALETTE}
uniform float uBright, uThick;
varying float vA, vSide, vS;
void main() {
  #include <logdepthbuf_fragment>
  float e = 1.0 - abs(vSide);
  float a = e * e * (3.0 - 2.0 * e);
  float streak = 0.65 + 0.35 * sin(vS * 23.0 + vSide * 3.0);
  float band = 0.5 + 0.5 * sin(vS * 5.0 + vSide * 1.3);       // thin-film bands, held to the Gloam palette
  vec3 col = mix(VIOLET_PALE, VIOLET_DEEP, band);
  col = mix(col, GREEN_GOLD, smoothstep(0.5, 1.0, uThick * 0.8 + band * 0.35));
  a *= vA * streak * uBright * 0.22;
  if (a < 0.002) discard;
  gl_FragColor = vec4(col, a);
}`;

const SCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const SCREEN_FRAG = /* glsl */ `
uniform vec4 uG;          // amount, time, aspect, surge
varying vec2 vUv;
void main() {
  vec2 c = (vUv - 0.5) * vec2(uG.z, 1.0);
  float r = length(c) / (0.5 * length(vec2(uG.z, 1.0)));       // 0 centre .. 1 corner
  float vig = smoothstep(0.55, 1.05, r), ring = smoothstep(0.62, 0.9, r);
  vec2 dn = c / max(length(c), 1e-4);
  // a slight fringe, as if the edges of the eye split the light: violet one way, green-gold the other
  vec3 fringe = mix(vec3(0.55, 0.3, 1.0), vec3(0.8, 0.9, 0.35), 0.5 + 0.5 * dot(dn, vec2(0.8, -0.6)));
  float breathe = 0.85 + 0.15 * sin(uG.y * 0.6) + 0.25 * uG.w * sin(uG.y * 2.1);
  vec3 col = mix(vec3(0.16, 0.05, 0.26), fringe, ring * 0.6);
  gl_FragColor = vec4(col, uG.x * (0.03 + 0.28 * vig + 0.08 * ring) * breathe);
}`;

let FX = null;
// Draw `amount` units of Gloam where the player stands; returns what was drawn.
export function drawGloam(amount) { return FX ? FX.draw(amount) : 0; }
// The Gloam where the player stands this frame (null before the effects start):
// gloamAt()'s answer plus the eased strength, how visible it is, the pool,
// the Earth Rite's multiplier and the attention drawn so far.
export function gloamHere() {
  if (!FX) return null;
  const H = FX.here;
  return { ...H, dir: H.dir.slice(), smooth: FX.s, visibility: FX.vis, poolLeft: FX.well.pool, poolFraction: FX.well.fraction,
    riteMul: FX.riteMul, attention: FX.well.attention };
}

export class GloamFx {
  // deps: { terrain, fire, minimap, dig, $ }
  constructor(scene, deps = {}) {
    this.d = deps;
    setAuroraActivity(auroraActivity);   // aurora.js, through its export
    this.seed = null;
    this.here = { strength: 0, dir: [1, 0, 0], speed: 0, surge: 0, field: 0, pool: 0, parts: {} };
    this.s = 0; this.vis = 0; this.bright = 0;
    this.well = new GloamWell(heardMeter);   // BODY: attention is the shared Heard meter
    // BODY: what the living world reads (main.js passes last.heard to creatures.js, 0..1);
    // value is left at 0 as before (nothing fed it): an owner's choice to wire.
    this.last = { value: 0, heard: 0 };
    this.riteMul = GLOAM.RITE_MIN;
    this.enabled = true;
    try { this.enabled = (globalThis.localStorage && localStorage.getItem(PREF_KEY)) !== 'off'; } catch (e) { /* default on */ }
    this.driftM = [0, 0, 0]; this.driftR = [0, 0, 0];
    this.vents = []; this.ventAt = null; this.ventT = 0;
    this.frame = 0; this.lastSave = 0; this.ms = 0;
    this.group = new THREE.Group();
    this.group.renderOrder = 27;
    // motes
    const mg = new THREE.BufferGeometry();
    const seeds = new Float32Array(N_MOTES * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    mg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N_MOTES * 3), 3));
    mg.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    mg.setDrawRange(0, 0);
    this.mu = { uO: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uB: { value: BOX }, uTime: { value: 0 },
      uScale: { value: 500 }, uThick: { value: 0 }, uBright: { value: 0 } };
    this.motes = new THREE.Points(mg, new THREE.ShaderMaterial({ uniforms: this.mu, vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.motes.frustumCulled = false; this.motes.renderOrder = 28;
    // ribbons
    const nv = N_RIB * (SEG + 1) * 2;
    const rib = new Float32Array(nv * 4), ss = new Float32Array(nv * 2), idx = [];
    for (let r = 0; r < N_RIB; r++) {
      const a = [Math.random(), Math.random(), Math.random(), Math.random()];
      for (let k = 0; k <= SEG; k++) for (let sd = 0; sd < 2; sd++) {
        const v = (r * (SEG + 1) + k) * 2 + sd;
        rib.set(a, v * 4); ss[v * 2] = k / SEG; ss[v * 2 + 1] = sd ? 1 : -1;
      }
      for (let k = 0; k < SEG; k++) {
        const v = (r * (SEG + 1) + k) * 2;
        idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    rg.setAttribute('aRib', new THREE.BufferAttribute(rib, 4));
    rg.setAttribute('aSS', new THREE.BufferAttribute(ss, 2));
    rg.setIndex(idx);
    rg.setDrawRange(0, 0);
    this.ru = { uO: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uDir: { value: new THREE.Vector3(1, 0, 0) },
      uB: { value: BOX_R }, uTime: { value: 0 }, uThick: { value: 0 }, uBright: { value: 0 } };
    this.ribbons = new THREE.Mesh(rg, new THREE.ShaderMaterial({ uniforms: this.ru, vertexShader: RIB_VERT, fragmentShader: RIB_FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    this.ribbons.frustumCulled = false; this.ribbons.renderOrder = 27;
    // the screen tint (one big triangle over the whole screen, drawn last)
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.su = { uG: { value: new THREE.Vector4(0, 0, 1, 0) } };
    this.screen = new THREE.Mesh(sg, new THREE.ShaderMaterial({ uniforms: this.su, vertexShader: SCREEN_VERT, fragmentShader: SCREEN_FRAG,
      transparent: true, depthTest: false, depthWrite: false }));
    this.screen.frustumCulled = false; this.screen.renderOrder = 999; this.screen.visible = false;
    this.group.add(this.ribbons, this.motes);
    scene.add(this.group, this.screen);   // the screen outside the group, so it is drawn after everything
    // the minimap needle (drawn by minimap.js through its overlay hook)
    this.needle = 0;
    if (deps.minimap) deps.minimap.overlay = (ctx, S, cx, cy, rad) => this.drawNeedle(ctx, S, cx, cy, rad);
    const btn = this.$('gloamBtn');
    if (btn) { btn.classList.toggle('active', this.enabled); btn.onclick = () => this.toggle(); }
    FX = this;
    if (typeof window !== 'undefined') {
      window.__gloam = this;
      addEventListener('pagehide', () => this.well.save());
    }
  }

  $(id) { return this.d.$ ? this.d.$(id) : null; }
  toggle(force) {
    this.enabled = force !== undefined ? !!force : !this.enabled;
    const b = this.$('gloamBtn'); if (b) b.classList.toggle('active', this.enabled);
    try { localStorage.setItem(PREF_KEY, this.enabled ? 'on' : 'off'); } catch (e) { /* no storage */ }
  }
  draw(amount, opts) { return this.well.draw(amount, opts); }
  // BODY: the Cant's counter (cantfx.js reads and adds to gloamFx.heard) is the Heard meter
  get heard() { return heardMeter.total; }
  set heard(v) { const add = (+v || 0) - heardMeter.total; if (add > 0) heardMeter.add(add, 'cant'); else heardMeter.total = v; }

  // ctx: { pos, U, N, E, dt, sunDir, alt, cave, digHeld, keys, frameNo, t (optional game hours) }
  update(ctx) {
    const t0 = performance.now();
    const { pos, U, N, E, dt } = ctx;
    const ws = weatherState(), t = ctx.t !== undefined ? ctx.t : ws.clock;   // game hours (ctx.t: tools and tests)
    const terrain = this.d.terrain;
    if (terrain && terrain.seed !== this.seed) { this.seed = terrain.seed; setGloamSeed(this.seed || 'Talveno'); }
    if (terrain && terrain.fp && terrain.fp !== this.well.fp) this.well.load(terrain.fp);
    this.frame++;
    if (t == null) { this.group.visible = false; this.screen.visible = false; return; }
    // ---------- the field here (every other frame; eased, so caves and vents fade in) ----------
    if (this.frame % 2 === 0 || !this.here.speed) {
      const env = { cave: ctx.cave || 0, vent: this.ventNear(pos, terrain, ws), N: [N.x, N.y, N.z], E: [E.x, E.y, E.z] };
      const h = ws.here;
      if (h) { env.windE = h.u || 0; env.windN = h.v || 0; if (h.geothermalWm2) env.geothermalWm2 = h.geothermalWm2; }
      gloamAt(pos, t, env, this.here);
    }
    const H = this.here, k = Math.min(1, dt * 1.5);
    this.s += (H.strength - this.s) * k;
    const sunUp = U.x * ctx.sunDir.x + U.y * ctx.sunDir.y + U.z * ctx.sunDir.z;
    this.vis = gloamVisibility(sunUp, ctx.cave || 0, H.surge);
    const altF = 1 - sstep(150, 1500, ctx.alt || 0);
    this.bright = this.s * this.vis * altF;
    // ---------- drawing it: the well, the Earth Rite ----------
    this.well.step(dt, this.s);
    const dig = this.d.dig;
    const rite = dig && dig.active && dig.tool && dig.tool.id === 'rite';
    const working = rite && (ctx.digHeld || (ctx.keys && (ctx.keys.KeyF || ctx.keys.KeyR)));
    if (working) this.draw(GLOAM.RITE_DRAW_PER_S * dt);
    this.riteMul = riteMultiplier(this.s * (GLOAM.RITE_FLOOR + (1 - GLOAM.RITE_FLOOR) * this.well.fraction));   // a drained pool weakens it
    setRiteMultiplier(this.riteMul);
    if ((this.well.dirty || heardMeter.dirty) && performance.now() - this.lastSave > 5000) { this.well.save(); this.lastSave = performance.now(); }
    // BODY: the Heard stage's small effects (heard.js stageEffects): compass drift, vignette, creatures
    const hfx = stageEffects(heardMeter.total);
    this.last.heard = heardNorm(heardMeter.total);
    // ---------- violet flames where it pools ----------
    if (this.d.fire) this.d.fire.gloamViolet = H.pool * clamp(this.s / 0.7, 0, 1);
    // ---------- the compass needle drifts towards the Eye ----------
    const ex = 1 - U.x * U.x, ey = -U.x * U.y, ez = -U.x * U.z;      // +X along the ground
    const eyeBear = Math.atan2(ex * E.x + ey * E.y + ez * E.z, ex * N.x + ey * N.y + ez * N.z);
    const wob = 0.12 * Math.sin(performance.now() / 1000 * 0.9) * (0.5 + H.surge);
    this.needle = compassDrift(eyeBear, Math.max(H.pool, hfx.drift), wob);
    // ---------- motes and ribbons ----------
    const show = this.enabled && this.bright > 0.004;
    const realT = (performance.now() / 1000) % 3600;
    const d = H.dir, v = H.speed;
    for (let i = 0; i < 3; i++) { this.driftM[i] = wrap(this.driftM[i] + d[i] * v * dt, BOX); this.driftR[i] = wrap(this.driftR[i] + d[i] * v * 0.8 * dt, BOX_R); }
    if (show) {
      const dens = sstep(0.04, 0.85, this.s);
      this.motes.visible = true; this.ribbons.visible = true;
      this.motes.geometry.setDrawRange(0, Math.round(N_MOTES * dens));
      this.ribbons.geometry.setDrawRange(0, Math.round(N_RIB * sstep(0.12, 0.9, this.s)) * SEG * 6);
      const mu = this.mu, ru = this.ru;
      mu.uO.value.set(wrap(pos.x - this.driftM[0], BOX), wrap(pos.y - this.driftM[1], BOX), wrap(pos.z - this.driftM[2], BOX));
      ru.uO.value.set(wrap(pos.x - this.driftR[0], BOX_R), wrap(pos.y - this.driftR[1], BOX_R), wrap(pos.z - this.driftR[2], BOX_R));
      mu.uUp.value.copy(U); ru.uUp.value.copy(U);
      ru.uDir.value.set(d[0], d[1], d[2]);
      mu.uTime.value = ru.uTime.value = realT;
      mu.uThick.value = ru.uThick.value = clamp(this.s + 0.3 * H.surge, 0, 1);
      mu.uBright.value = Math.min(1, this.bright * 1.6);
      ru.uBright.value = Math.min(1, this.bright * 1.4);
      const hpx = typeof innerHeight !== 'undefined' ? innerHeight * Math.min(typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1, 2) : 800;
      mu.uScale.value = hpx / (2 * Math.tan((65 * Math.PI) / 360));
    } else { this.motes.visible = false; this.ribbons.visible = false; }
    // the screen: only when it is strong, and kept faint
    const scr = Math.max(this.enabled ? sstep(0.6, 0.92, this.s) * (0.35 + 0.65 * this.vis) * altF : 0, hfx.vignette);   // BODY: the Hum darkens the edges
    this.screen.visible = scr > 0.01;
    if (this.screen.visible) {
      const asp = typeof innerWidth !== 'undefined' ? innerWidth / Math.max(1, innerHeight) : 1.6;
      this.su.uG.value.set(scr * 0.7, realT, asp, H.surge);
    }
    this.group.visible = this.motes.visible;
    // ---------- the meter ----------
    if (this.frame % 10 === 0) this.hud();
    this.ms = this.ms * 0.95 + (performance.now() - t0) * 0.05;
  }

  // vents nearby (0..1), from the map's vent layer and the dry-thermal vents (geysermath.js)
  ventNear(pos, terrain, ws) {
    let v = ws.here && ws.here.vent ? ws.here.vent : 0;
    const now = performance.now();
    if (terrain && terrain.map && now - this.ventT > 3000 && (!this.ventAt || this.ventAt.distanceTo(pos) > 60)) {
      this.ventT = now;
      this.ventAt = (this.ventAt || new THREE.Vector3()).copy(pos);
      try { this.vents = findThermalVents(terrain.map, terrain.seed, pos, 1500); } catch (e) { this.vents = []; }
    }
    for (const w of this.vents) {
      const dd = Math.hypot(w.x - pos.x, w.y - pos.y, w.z - pos.z);
      v = Math.max(v, (w.w || 1) * Math.exp(-dd / 320));
    }
    return clamp(v, 0, 1);
  }

  hud() {
    const fill = this.$('gloamFill'), pool = this.$('gloamPool'), txt = this.$('gloamTxt');
    if (fill) fill.style.width = `${Math.round(this.s * 100)}%`;
    if (pool) pool.style.width = `${Math.round(this.well.fraction * this.s * 100)}%`;
    if (txt) {
      const a = this.well.attention, H = this.here;
      const s = `${this.s.toFixed(2)}${H.surge > 0.3 ? ' · the Wink' : H.pool > 0.3 ? ' · pooling' : ''} · Rite ×${Math.round(this.riteMul)} · heard ${a < 10 ? a.toFixed(1) : Math.round(a)} (${attentionWord(a)})`;
      if (txt.textContent !== s) txt.textContent = s;
    }
  }

  // the minimap's Gloam needle: north, drifting towards the Eye where Gloam pools
  drawNeedle(ctx, S, cx, cy, rad) {
    const p = Math.max(this.here.pool, stageEffects(heardMeter.total).drift);   // BODY: heard drifts it too
    if (!(this.s > 0.02) && !(p > 0)) return;
    const a = this.needle, r1 = rad - 3, r0 = rad - 15;
    const x1 = cx + Math.sin(a) * r1, y1 = cy - Math.cos(a) * r1, x0 = cx + Math.sin(a) * r0, y0 = cy - Math.cos(a) * r0;
    ctx.save();
    ctx.strokeStyle = `rgba(${Math.round(170 + 40 * p)}, ${Math.round(120 + 100 * p)}, 255, ${0.45 + 0.5 * Math.max(p, this.s)})`;
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.fillStyle = p > 0.5 ? '#d9f28a' : '#b48cff';
    ctx.beginPath(); ctx.arc(x1, y1, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}
