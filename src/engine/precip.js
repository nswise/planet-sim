// Rain, snow, lightning and thunder near the camera (weather, milestone 4).
//
// A box of falling drops (or flakes) travels with the camera: thin streaks
// for rain, slanted by the wind; slow white flakes for snow, drifting and
// fluttering. How many fall comes from the rain rate under the clouds above
// you. In thunderstorms lightning flashes light the sky and the clouds, and
// the thunder comes after it at the speed of sound (343 m/s), so a gap of
// three seconds means the strike was about a kilometre away.

import * as THREE from 'three';

const N_RAIN = 7000, N_SNOW = 5000, N_DRIFT = 3400, N_STREAKS = 1600, BOX = 36, HEIGHT = 26;

const rainVert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 seed;            // x, z in -1..1, phase 0..1, end of streak 0/1
uniform float time, fall, box, height, streak;
uniform vec2 wind;               // m/s in the box's x and z
varying float vA;
void main() {
  float T = height / fall;
  float ph = fract(seed.z + time / T);
  vec3 vel = vec3(wind.x, -fall, wind.y);
  vec3 p = vec3(seed.x * box, height * 0.5, seed.y * box) + vel * (ph * T);
  p.xz = mod(p.xz + box, 2.0 * box) - box;
  p -= vel * streak * seed.w;
  vA = 1.0 - seed.w * 0.7;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
}`;
const rainFrag = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 color; uniform float alpha;
varying float vA;
void main() {
  #include <logdepthbuf_fragment>
  gl_FragColor = vec4(color, alpha * vA);
}`;
const snowVert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 seed;
uniform float time, fall, box, height, size;
uniform vec2 wind;
void main() {
  float T = height / fall;
  float ph = fract(seed.z + time / T);
  vec3 p = vec3(seed.x * box, height * 0.5 - ph * height, seed.y * box);
  p.xz += wind * (ph * T) + vec2(sin(time * 1.3 + seed.w * 40.0), cos(time * 1.1 + seed.w * 31.0)) * 0.4;
  p.xz = mod(p.xz + box, 2.0 * box) - box;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = size * (0.6 + seed.w) / max(0.5, -mvPosition.z) * 60.0;
  #include <logdepthbuf_vertex>
}`;
const snowFrag = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 color; uniform float alpha;
void main() {
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord - 0.5;
  float a = 1.0 - smoothstep(0.2, 0.5, length(c));
  if (a <= 0.0) discard;
  gl_FragColor = vec4(color, alpha * a);
}`;

const driftVert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 seed;            // x, z in -1..1, yFrac 0..1, size/phase
uniform float time, box, height, size;
uniform vec2 wind;
varying float vFade;
varying float vSoft;
void main() {
  // Tight ground-hugging sheets of blowing snow spindrift / dust / debris driven fast downwind
  float spd = length(wind);
  vec2 posXZ = seed.xy * box + wind * (time * 0.78 + seed.w * 2.5);
  posXZ = mod(posXZ + box, 2.0 * box) - box;
  float h = (seed.z * seed.z) * height - 2.3;
  h += sin(time * (2.0 + spd * 0.08) + seed.w * 37.0 + posXZ.x * 0.3) * (0.35 + spd * 0.025);
  vec3 p = vec3(posXZ.x, h, posXZ.y);
  float edge = 1.0 - smoothstep(box * 0.62, box * 0.98, max(abs(posXZ.x), abs(posXZ.y)));
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  float dist = -mvPosition.z;
  vFade = edge * smoothstep(0.7, 2.6, dist);
  // Half are crisp fast snow/grit flecks, half are wide wispy ground-hugging mist puffs
  float isPuff = step(0.62, seed.w);
  vSoft = isPuff;
  float sz = mix(size * (0.55 + seed.w * 0.9), size * (3.8 + seed.w * 2.6), isPuff);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = clamp(sz / max(0.9, dist) * 85.0, 2.0, 96.0);
  #include <logdepthbuf_vertex>
}`;
const driftFrag = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 color; uniform float alpha;
varying float vFade;
varying float vSoft;
void main() {
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c);
  float a = mix(1.0 - smoothstep(0.10, 0.50, r), pow(max(0.0, 1.0 - r * 2.0), 2.2) * 0.28, vSoft);
  if (a <= 0.002) discard;
  gl_FragColor = vec4(color, alpha * a * vFade);
}`;
const streakVert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 seed;            // x, z in -1..1, yFrac 0..1, end 0/1
uniform float time, box, height, streakLen;
uniform vec2 wind;
varying float vA;
void main() {
  float spd = max(length(wind), 0.01);
  vec2 dir = wind / spd;
  float ph = seed.x * 13.7 + seed.y * 29.3 + seed.z * 7.1;
  vec2 posXZ = seed.xy * box + wind * (time * 0.95);
  posXZ = mod(posXZ + box, 2.0 * box) - box;
  float y = (seed.z - 0.35) * height + sin(time * 3.2 + ph + posXZ.x * 0.15) * 0.85;
  vec3 vel = vec3(dir.x, sin(ph + time * 2.4) * 0.08, dir.y) * (streakLen * (0.6 + 0.032 * spd));
  vec3 p = vec3(posXZ.x, y, posXZ.y) - vel * seed.w;
  float edge = 1.0 - smoothstep(box * 0.65, box * 0.98, max(abs(posXZ.x), abs(posXZ.y)));
  vA = (1.0 - seed.w * 0.85) * edge;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
}`;

export class Precip {
  constructor(scene) {
    // rain: two vertices per drop (head and tail of the streak)
    const rs = new Float32Array(N_RAIN * 8);
    for (let i = 0; i < N_RAIN; i++) {
      const x = Math.random() * 2 - 1, z = Math.random() * 2 - 1, ph = Math.random();
      rs.set([x, z, ph, 0, x, z, ph, 1], i * 8);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('seed', new THREE.BufferAttribute(rs, 4));
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N_RAIN * 6), 3));
    this.rainU = { time: { value: 0 }, fall: { value: 8 }, box: { value: BOX }, height: { value: HEIGHT }, streak: { value: 0.045 }, wind: { value: new THREE.Vector2() }, color: { value: new THREE.Color(0.75, 0.8, 0.88) }, alpha: { value: 0.35 } };
    this.rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({ uniforms: this.rainU, vertexShader: rainVert, fragmentShader: rainFrag, transparent: true, depthWrite: false }));
    const ss = new Float32Array(N_SNOW * 4);
    for (let i = 0; i < N_SNOW; i++) ss.set([Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random(), Math.random()], i * 4);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('seed', new THREE.BufferAttribute(ss, 4));
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N_SNOW * 3), 3));
    this.snowU = { time: { value: 0 }, fall: { value: 1.1 }, box: { value: BOX * 0.7 }, height: { value: HEIGHT * 0.7 }, size: { value: 0.09 }, wind: { value: new THREE.Vector2() }, color: { value: new THREE.Color(1, 1, 1) }, alpha: { value: 0.85 } };
    this.snow = new THREE.Points(sg, new THREE.ShaderMaterial({ uniforms: this.snowU, vertexShader: snowVert, fragmentShader: snowFrag, transparent: true, depthWrite: false }));

    // Blowing snow spindrift / dust / leaf drift layer (active in strong winds even when dry!)
    const ds = new Float32Array(N_DRIFT * 4);
    for (let i = 0; i < N_DRIFT; i++) ds.set([Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random(), Math.random()], i * 4);
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('seed', new THREE.BufferAttribute(ds, 4));
    dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N_DRIFT * 3), 3));
    this.driftU = { time: { value: 0 }, box: { value: 18 }, height: { value: 7.5 }, size: { value: 0.22 }, wind: { value: new THREE.Vector2() }, color: { value: new THREE.Color(0.92, 0.95, 1.0) }, alpha: { value: 0.0 } };
    this.drift = new THREE.Points(dg, new THREE.ShaderMaterial({ uniforms: this.driftU, vertexShader: driftVert, fragmentShader: driftFrag, transparent: true, depthWrite: false }));

    // Fast horizontal wind-shear streaks (makes gale & violent storm velocity unmistakable!)
    const ks = new Float32Array(N_STREAKS * 8);
    for (let i = 0; i < N_STREAKS; i++) {
      const x = Math.random() * 2 - 1, z = Math.random() * 2 - 1, y = Math.random();
      ks.set([x, z, y, 0, x, z, y, 1], i * 8);
    }
    const kg = new THREE.BufferGeometry();
    kg.setAttribute('seed', new THREE.BufferAttribute(ks, 4));
    kg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N_STREAKS * 6), 3));
    this.streakU = { time: { value: 0 }, box: { value: 20 }, height: { value: 10 }, streakLen: { value: 2.2 }, wind: { value: new THREE.Vector2() }, color: { value: new THREE.Color(0.88, 0.92, 0.98) }, alpha: { value: 0.0 } };
    this.streaks = new THREE.LineSegments(kg, new THREE.ShaderMaterial({ uniforms: this.streakU, vertexShader: streakVert, fragmentShader: rainFrag, transparent: true, depthWrite: false }));

    for (const o of [this.rain, this.snow, this.drift, this.streaks]) { o.frustumCulled = false; o.renderOrder = 30; o.visible = false; scene.add(o); }
    this.flash = 0; this.nextStrike = 3; this.pulses = []; this.audio = null;
    this.q = new THREE.Quaternion(); this.m = new THREE.Matrix4(); this._negN = new THREE.Vector3();
    // sound needs a click on the page first (browser rule)
    addEventListener('pointerdown', () => this.ensureAudio(), { once: false });
  }

  // rate: rain or snow in mm/h right here; snowF 0..1; wind east/north m/s;
  // U, N, E: the local up, north and east; light: daylight 0..1;
  // thunder 0..1; near: true if the camera is close to the ground;
  // driftOpts: optional { driftIntensity, streakIntensity, snowy, dusty }
  update(dt, realT, rate, snowF, windE, windN, U, N, E, light, thunder, near, driftOpts = null) {
    // Right-handed local basis: X = E, Y = U, Z = -N (since main.js defines E = N x U, so E x U = -N, det = +1!)
    this._negN.copy(N).negate();
    this.m.makeBasis(E, U, this._negN);
    this.q.setFromRotationMatrix(this.m);
    const show = near && rate > 0.03;
    const rainR = show ? rate * (1 - snowF) : 0, snowR = show ? rate * snowF : 0;
    this.rain.visible = rainR > 0.02; this.snow.visible = snowR > 0.02;
    const wx = windE, wz = -windN; // +X = East, +Z = South (-N), so +windN moves along -Z
    if (this.rain.visible) {
      this.rain.quaternion.copy(this.q);
      const n = Math.min(N_RAIN, Math.round(N_RAIN * Math.min(1, Math.sqrt(rainR / 30) + 0.04)));
      this.rain.geometry.setDrawRange(0, n * 2);
      this.rainU.time.value = realT % 10000; this.rainU.fall.value = 8.5 + Math.min(3.5, rainR / 5);
      // Near-surface boundary layer + raindrop inertia: gentle ~25 deg slant in a 36 km/h breeze, driving ~60 deg sheets in 110+ km/h storms
      this.rainU.wind.value.set(wx * 0.42, wz * 0.42);
      this.rainU.alpha.value = 0.12 + 0.3 * light + 0.5 * this.flash;
    }
    if (this.snow.visible) {
      this.snow.quaternion.copy(this.q);
      const n = Math.min(N_SNOW, Math.round(N_SNOW * Math.min(1, Math.sqrt(snowR / 6) + 0.05)));
      this.snow.geometry.setDrawRange(0, n);
      this.snowU.time.value = realT % 10000;
      this.snowU.wind.value.set(wx * 1.0, wz * 1.0);
      this.snowU.alpha.value = 0.35 + 0.6 * light;
    }
    // Blowing spindrift / dust / wind streaks in gale & storm winds (works even when dry!)
    const dInt = (near && driftOpts) ? (driftOpts.driftIntensity || 0) : 0;
    const sInt = (near && driftOpts) ? (driftOpts.streakIntensity || 0) : 0;
    this.drift.visible = dInt > 0.02;
    if (this.drift.visible) {
      this.drift.quaternion.copy(this.q);
      const n = Math.min(N_DRIFT, Math.max(120, Math.round(N_DRIFT * dInt)));
      this.drift.geometry.setDrawRange(0, n);
      this.driftU.time.value = realT % 10000;
      this.driftU.wind.value.set(wx, wz);
      if (driftOpts.snowy) {
        this.driftU.color.value.setRGB(0.94, 0.97, 1.0);
        this.driftU.size.value = 0.20 + 0.22 * dInt;
        this.driftU.alpha.value = (0.24 + 0.56 * dInt) * (0.28 + 0.72 * light);
      } else if (driftOpts.dusty) {
        this.driftU.color.value.setRGB(0.74, 0.65, 0.51);
        this.driftU.size.value = 0.24 + 0.22 * dInt;
        this.driftU.alpha.value = (0.18 + 0.44 * dInt) * (0.28 + 0.72 * light);
      } else {
        this.driftU.color.value.setRGB(0.68, 0.74, 0.66);
        this.driftU.size.value = 0.16 + 0.14 * dInt;
        this.driftU.alpha.value = (0.14 + 0.34 * dInt) * (0.28 + 0.72 * light);
      }
    }
    this.streaks.visible = sInt > 0.02;
    if (this.streaks.visible) {
      this.streaks.quaternion.copy(this.q);
      const n = Math.min(N_STREAKS, Math.max(80, Math.round(N_STREAKS * sInt)));
      this.streaks.geometry.setDrawRange(0, n * 2);
      this.streakU.time.value = realT % 10000;
      this.streakU.wind.value.set(wx, wz);
      if (driftOpts.snowy) this.streakU.color.value.setRGB(0.93, 0.96, 1.0);
      else if (driftOpts.dusty) this.streakU.color.value.setRGB(0.78, 0.70, 0.56);
      else this.streakU.color.value.setRGB(0.78, 0.84, 0.90);
      this.streakU.alpha.value = (0.10 + 0.34 * sInt) * (0.3 + 0.7 * light);
    }
    // lightning: strikes come more often the stronger the storm
    this.flash = 0;
    if (thunder > 0.05 && near) {
      this.nextStrike -= dt;
      if (this.nextStrike <= 0) {
        this.nextStrike = (3 + Math.random() * 12) / (0.3 + thunder);
        const t0 = realT, km = 0.4 + Math.random() * 7;
        this.pulses.push(t0, t0 + 0.09, t0 + 0.2 + Math.random() * 0.15);
        this.thunderAt(t0 + (km * 1000) / 343, km);
        this.lastKm = km;
      }
    }
    for (const t0 of this.pulses) { const a = realT - t0; if (a >= 0 && a < 0.12) this.flash = Math.max(this.flash, 1 - a / 0.12); }
    this.pulses = this.pulses.filter((t0) => realT - t0 < 0.3);
    return this.flash;
  }

  ensureAudio() {
    try {
      if (!this.audio) this.audio = new (window.AudioContext || window.webkitAudioContext)();
      if (this.audio.state === 'suspended') this.audio.resume();
    } catch (e) { this.audio = null; }
  }
  // a rumble made from noise: near strikes crack, far ones roll and grumble
  thunderAt(when, km) {
    const ctx = this.audio;
    if (!ctx || ctx.state !== 'running') return;
    const start = ctx.currentTime + Math.max(0, when - performance.now() / 1000);
    const dur = 2.5 + km * 0.6;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) {
      b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); // brown-ish noise
      const t = i / ctx.sampleRate;
      const env = Math.exp(-t / (0.5 + km * 0.25)) * (1 + 0.6 * Math.sin(t * 7 + Math.sin(t * 3) * 2));
      d[i] = b * env * (km < 1.5 && t < 0.15 ? 4 : 1);
    }
    const src = ctx.createBufferSource(); src.buffer = buf;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.max(120, 900 - km * 100);
    const g = ctx.createGain(); g.gain.value = Math.min(1.5, 2.5 / (0.5 + km));
    src.connect(lp).connect(g).connect(ctx.destination);
    src.start(start);
  }
}
