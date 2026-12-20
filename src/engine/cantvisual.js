// SPELL LOOKS: how the Cant looks (CANT.md "How casting feels now"). spellcore.js decides
// what every cast draws (pure, tested in node); this module only puts its arrays on the
// GPU, with a few parts made ONCE at start and never again:
//   - one sprite atlas (spellatlas.js: 16 procedural shapes in one 1024 px canvas texture)
//   - glow particles: one instanced quad mesh, additive (sparks, embers, motes, streaks,
//     and the flares after them: the readied hand and its rune, orbs, flying heads)
//   - smoke particles: one instanced quad mesh, alpha-blended (dust, smoke, chips, mist)
//   - ground marks: two instanced quad meshes (glowing rings and glyphs; dark scorch,
//     crack and frost) that fade in their own time
//   - trails: one ribbon mesh (whatever flies, and lightning)
//   - three domes (Wards, Veils), the aim preview (ring, line, cone, dot)
//   - three point-light MARKERS (flash, newest orb, the hand) that the light pool
//     (lightpool.js) copies into its fixed lights: no light is ever added or removed
//   - a whole-view tint for the biggest impacts: a DOM layer, no draw call.
// Every shader is compiled at start (renderer.compile), so the first cast never stalls.
// Particles are billboards stretched along their motion where asked (sparks, streaks).
// Nothing here changes the world: cantfx.js does that; cantcast.js drives this.

import * as THREE from 'three';
import { GRAVITY } from '../environment.js';
import { SpellCore, CAPS } from './spellcore.js';
import { ATLAS, drawAtlas } from './spellatlas.js';

// ---------------------------------------------------------------- shaders
const PART_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 iPos;
attribute vec3 iVel;
attribute vec4 iCol;
attribute vec4 iMisc;     // size (m), atlas cell (+16: not faded near the eye), rotation, stretch (s)
varying vec2 vUv;
varying vec4 vCol;
void main() {
  float spr = floor(iMisc.y + 0.5), near = 1.0;
  if (spr > 15.5) { spr -= 16.0; near = 0.0; }
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  float h = 0.5 * iMisc.x, len = h;
  vec2 ax = vec2(cos(iMisc.z), sin(iMisc.z));
  if (iMisc.w > 0.0) {                       // stretch along the motion seen on screen
    vec3 vv = (modelViewMatrix * vec4(iVel, 0.0)).xyz;
    float sp = length(vv.xy);
    if (sp > 0.05) { ax = vv.xy / sp; len = h + sp * iMisc.w; h *= 0.7; }
  }
  vec2 ac = vec2(-ax.y, ax.x);
  mv.xy += ax * (position.x * len) + ac * (position.y * h);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
  float nf = mix(1.0, smoothstep(0.35, 1.3, -mv.z), near);   // nothing fills the screen when it flies past the eye
  vCol = vec4(iCol.rgb, iCol.a * nf);
  float col = mod(spr, 4.0), row = floor(spr / 4.0 + 0.01);
  vec2 c = position.xy * 0.49 + 0.5;
  vUv = vec2((col + c.x) / 4.0, (3.0 - row + c.y) / 4.0);
}`;
const GLOW_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uAtlas;
varying vec2 vUv;
varying vec4 vCol;
void main() {
  #include <logdepthbuf_fragment>
  float t = texture2D(uAtlas, vUv).a, a = t * vCol.a;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vCol.rgb + vec3(0.6 * t * t * t), a);  // the hot heart of a spark goes white
}`;
const SMOKE_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uAtlas;
varying vec2 vUv;
varying vec4 vCol;
void main() {
  #include <logdepthbuf_fragment>
  float a = texture2D(uAtlas, vUv).a * vCol.a;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vCol.rgb, a);
}`;
const DECAL_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 iPos;
attribute vec3 iA;
attribute vec3 iB;
attribute vec4 iCol;
attribute float iSpr;
varying vec2 vUv;
varying vec4 vCol;
void main() {
  vec3 w = iPos + iA * position.x + iB * position.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(w, 1.0);
  #include <logdepthbuf_vertex>
  vCol = iCol;
  float spr = floor(iSpr + 0.5), col = mod(spr, 4.0), row = floor(spr / 4.0 + 0.01);
  vec2 c = position.xy * 0.49 + 0.5;
  vUv = vec2((col + c.x) / 4.0, (3.0 - row + c.y) / 4.0);
}`;
const TRAIL_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 aCol;
attribute float aSide;
varying vec4 vCol;
varying float vSide;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
  vCol = aCol; vSide = aSide * 2.0 - 1.0;
}`;
const TRAIL_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec4 vCol;
varying float vSide;
void main() {
  #include <logdepthbuf_fragment>
  float x = 1.0 - vSide * vSide, a = vCol.a * x;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vCol.rgb + vec3(0.7 * x * x * x * x), a);
}`;
// a dome that glows at its rim (fresnel), with slow bands running up it
const DOME_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying float vRim;
varying float vH;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 n = normalize(normalMatrix * normal);
  vRim = 1.0 - abs(dot(n, normalize(-mv.xyz)));
  vH = position.z;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const DOME_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uCol;
uniform float uA;
uniform float uT;
uniform float uBands;
varying float vRim;
varying float vH;
void main() {
  #include <logdepthbuf_fragment>
  float band = 0.75 + 0.25 * sin(vH * uBands - uT * 2.2);
  float a = uA * (0.1 + 0.9 * pow(vRim, 2.5)) * band;
  gl_FragColor = vec4(uCol, a);
}`;

// ---------------------------------------------------------------- the atlas texture (made once)
function atlasTexture() {
  if (typeof document !== 'undefined' && document.createElement) {
    const c = document.createElement('canvas');
    c.width = c.height = ATLAS.size;
    const g = c.getContext && c.getContext('2d');
    if (g && typeof g.createRadialGradient === 'function') {
      try {
        drawAtlas(g);
        const t = new THREE.CanvasTexture(c);
        t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
        t.anisotropy = 4;
        return t;
      } catch { /* fall through */ }
    }
  }
  // no canvas (node smoke run): a white texel keeps every shader valid
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

function quadGeo(attrs, count) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const out = [];
  for (const [name, arr, size] of attrs) {
    const a = new THREE.InstancedBufferAttribute(arr, size).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(name, a); out.push([a, size]);
  }
  g.instanceCount = 0;
  g.userData.dyn = out;
  g.userData.max = count;
  return g;
}

// upload only the live part of each instanced buffer
function upload(mesh, n) {
  const g = mesh.geometry;
  g.instanceCount = n;
  mesh.visible = n > 0;
  if (!n) return;
  for (const [a, size] of g.userData.dyn) {
    a.needsUpdate = true;
    if (a.addUpdateRange) { a.clearUpdateRanges(); a.addUpdateRange(0, n * size); }
  }
}

// ---------------------------------------------------------------- a dynamic ribbon (the aim preview's lines)
class Ribbon {
  constructor(maxPts, mat) {
    this.max = maxPts;
    const g = new THREE.BufferGeometry();
    this.attr = new THREE.BufferAttribute(new Float32Array(maxPts * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.attr);
    const idx = [];
    for (let i = 0; i < maxPts - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.visible = false;
  }
  // pts: eye-relative xyz; width across the line, on the ground (upHint) or facing the eye.
  set(pts, n, width, closed = false, upHint = null) {
    const a = this.attr.array, cnt = Math.min(n, this.max - (closed ? 1 : 0));
    let m = 0;
    for (let i = 0; i < cnt + (closed ? 1 : 0); i++) {
      const j = i % cnt, jn = closed ? (j + 1) % cnt : Math.min(cnt - 1, j + 1), jp = closed ? (j - 1 + cnt) % cnt : Math.max(0, j - 1);
      const px = pts[j * 3], py = pts[j * 3 + 1], pz = pts[j * 3 + 2];
      const tx = pts[jn * 3] - pts[jp * 3], ty = pts[jn * 3 + 1] - pts[jp * 3 + 1], tz = pts[jn * 3 + 2] - pts[jp * 3 + 2];
      let sx, sy, sz;
      if (upHint) { sx = ty * upHint.z - tz * upHint.y; sy = tz * upHint.x - tx * upHint.z; sz = tx * upHint.y - ty * upHint.x; }
      else { sx = ty * pz - tz * py; sy = tz * px - tx * pz; sz = tx * py - ty * px; }
      const sl = Math.hypot(sx, sy, sz) || 1, w = width * 0.5 / sl;
      a[m++] = px + sx * w; a[m++] = py + sy * w; a[m++] = pz + sz * w;
      a[m++] = px - sx * w; a[m++] = py - sy * w; a[m++] = pz - sz * w;
    }
    const segs = cnt + (closed ? 1 : 0) - 1;
    this.mesh.geometry.setDrawRange(0, Math.max(0, segs) * 6);
    this.attr.needsUpdate = true;
    this.mesh.visible = segs > 0;
  }
}

const Z = new THREE.Vector3(0, 0, 1);
const _u = new THREE.Vector3();
const LIGHT_KEYS = ['flash', 'orb', 'hand'];
const DOME_BANDS = [18, 9, 6, 26, 14];   // per Voice (spellstyle VOICE_IDS order): Ithrax fine, Saal slow, Unnamed busy

export class CantVisuals {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.camera = opts.camera || null;
    this.renderer = opts.renderer || null;
    this.root = new THREE.Group(); this.root.name = 'cant-looks';
    scene.add(this.root);
    this.core = new SpellCore(GRAVITY);
    this.atlas = atlasTexture();
    const uAtlas = { value: this.atlas };
    const C = this.core;
    // particles
    const partGeo = (P, cap) => quadGeo([['iPos', P.pos, 3], ['iVel', P.vel, 3], ['iCol', P.col, 4], ['iMisc', P.misc, 4]], cap);
    const mat = (vert, frag, blending, extra = {}) => new THREE.ShaderMaterial({ uniforms: { uAtlas }, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, blending, ...extra });
    this.glowMesh = new THREE.Mesh(partGeo(C.glow, CAPS.glow + CAPS.flares), mat(PART_VERT, GLOW_FRAG, THREE.AdditiveBlending));
    this.smokeMesh = new THREE.Mesh(partGeo(C.smoke, CAPS.smoke), mat(PART_VERT, SMOKE_FRAG, THREE.NormalBlending));
    // ground marks
    const decalGeo = (D, cap) => quadGeo([['iPos', D.pos, 3], ['iA', D.ax, 3], ['iB', D.bx, 3], ['iCol', D.col, 4], ['iSpr', D.spr, 1]], cap);
    const decalOpts = { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    this.markGlowMesh = new THREE.Mesh(decalGeo(C.marksGlow, CAPS.marksGlow), mat(DECAL_VERT, GLOW_FRAG, THREE.AdditiveBlending, decalOpts));
    this.markDarkMesh = new THREE.Mesh(decalGeo(C.marksDark, CAPS.marksDark), mat(DECAL_VERT, SMOKE_FRAG, THREE.NormalBlending, decalOpts));
    // trails
    const T = C.trails, tg = new THREE.BufferGeometry();
    this.trailPos = new THREE.BufferAttribute(T.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.trailCol = new THREE.BufferAttribute(T.col, 4).setUsage(THREE.DynamicDrawUsage);
    const side = new Float32Array(T.pos.length / 3);
    for (let i = 0; i < side.length; i++) side[i] = i & 1;
    tg.setAttribute('position', this.trailPos); tg.setAttribute('aCol', this.trailCol); tg.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    tg.setIndex(new THREE.BufferAttribute(T.index, 1));
    tg.setDrawRange(0, 0);
    this.trailMesh = new THREE.Mesh(tg, new THREE.ShaderMaterial({ vertexShader: TRAIL_VERT, fragmentShader: TRAIL_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    // draw order: dark marks, glowing marks, smoke, trails, glow on top
    const parts = [[this.markDarkMesh, 26], [this.markGlowMesh, 27], [this.smokeMesh, 28], [this.trailMesh, 29], [this.glowMesh, 31]];
    for (const [m, o] of parts) { m.frustumCulled = false; m.renderOrder = o; m.visible = false; this.root.add(m); }
    // domes: one shared half sphere, pole along +Z
    const domeGeo = new THREE.SphereGeometry(1, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2);
    domeGeo.rotateX(Math.PI / 2);
    this.domes = [];
    for (let i = 0; i < CAPS.domes; i++) {
      const m = new THREE.Mesh(domeGeo, new THREE.ShaderMaterial({ uniforms: { uCol: { value: new THREE.Color() }, uA: { value: 0 }, uT: { value: 0 }, uBands: { value: 12 } }, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      m.visible = false; m.frustumCulled = false; m.renderOrder = 30;
      this.root.add(m); this.domes.push(m);
    }
    // light markers: made now, kept for good (the light pool lights the nearest of them)
    this.lightM = {};
    for (const k of LIGHT_KEYS) {
      const l = new THREE.PointLight(0xffffff, 0, C.lights[k].range, 1.6);
      this.root.add(l); this.lightM[k] = l;
    }
    // the aim preview
    const prevMat = () => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    this.pRing = new Ribbon(49, prevMat());
    this.pRing2 = new Ribbon(49, prevMat());               // a faint inner ring: where the effect fades
    this.pLine = new Ribbon(72, prevMat());
    this.pCone = new THREE.Mesh(new THREE.BufferGeometry(), prevMat());
    this.pConeAttr = new THREE.BufferAttribute(new Float32Array(26 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.pCone.geometry.setAttribute('position', this.pConeAttr);
    { const idx = []; for (let i = 1; i < 25; i++) idx.push(0, i, i + 1); this.pCone.geometry.setIndex(idx); }
    this.pCone.frustumCulled = false; this.pCone.visible = false;
    let dotTex = this.atlas;
    if (this.atlas.isCanvasTexture) {                        // the atlas's glow cell (bottom right)
      dotTex = this.atlas.clone(); dotTex.repeat.set(0.25, 0.25); dotTex.offset.set(0.75, 0); dotTex.needsUpdate = true;
    }
    this.pDot = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.pDot.visible = false;
    for (const r of [this.pRing, this.pRing2, this.pLine]) { r.mesh.renderOrder = 32; this.root.add(r.mesh); }
    this.pCone.renderOrder = 32; this.root.add(this.pCone, this.pDot);
    // the whole-view tint
    this.tint = null; this.tintOn = false; this.tintKey = 0;
    if (typeof document !== 'undefined' && document.body && document.createElement) {
      const d = document.createElement('div');
      d.id = 'cantTint';
      if (d.style) d.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:29;opacity:0;display:none;background:#fff';
      document.body.appendChild(d);
      this.tint = d;
    }
    this.eye = new THREE.Vector3();
    this.handRel = new THREE.Vector3(0.3, -0.27, -0.62);
    this.ms = 0;
    this.prewarmed = false;
    this.prewarm();
  }

  // Compile every spell shader and upload the atlas now, so the first cast does not stall.
  prewarm() {
    const r = this.renderer;
    if (!r || this.prewarmed) return false;
    try {
      if (typeof r.compile === 'function' && this.camera) r.compile(this.root, this.camera, this.scene);
      if (typeof r.initTexture === 'function') r.initTexture(this.atlas);
      this.prewarmed = true;
    } catch (e) { console.warn('spell looks: prewarm', e); }
    return this.prewarmed;
  }

  // live counts, for the F3 line and the tests
  get live() { return this.core.live(); }

  // ---------------------------------------------------------------- the hand
  setHand(on, hex, voice) { this.core.setHand(on, hex, voice); }
  pulseHand(k = 1) { this.core.pulseHand(k); }
  handWorld(out) { return out.copy(this.handRel).add(this.eye); }

  // ---------------------------------------------------------------- the aim preview
  // A ring on the ground. pts: world points (Float64Array, n*3, already on the ground).
  previewRing(pts, n, inner, hex, ok, width) {
    const e = this.eye, rel = this._rel || (this._rel = new Float32Array(64 * 3)), rel2 = this._rel2 || (this._rel2 = new Float32Array(64 * 3));
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < n; i++) { cx += pts[i * 3]; cy += pts[i * 3 + 1]; cz += pts[i * 3 + 2]; }
    cx /= n; cy /= n; cz /= n;
    const cl = Math.hypot(cx, cy, cz), up = _u.set(cx / cl, cy / cl, cz / cl);
    for (let i = 0; i < n; i++) {
      const x = pts[i * 3], y = pts[i * 3 + 1], z = pts[i * 3 + 2];
      rel[i * 3] = x - e.x + up.x * 0.06; rel[i * 3 + 1] = y - e.y + up.y * 0.06; rel[i * 3 + 2] = z - e.z + up.z * 0.06;
      rel2[i * 3] = cx + (x - cx) * inner - e.x + up.x * 0.05; rel2[i * 3 + 1] = cy + (y - cy) * inner - e.y + up.y * 0.05; rel2[i * 3 + 2] = cz + (z - cz) * inner - e.z + up.z * 0.05;
    }
    const col = ok ? hex : 0xff4d4d;
    this.pRing.set(rel, n, width, true, up);
    this.pRing.mesh.material.color.setHex(col);
    this.pRing.mesh.material.opacity = ok ? 0.85 : 0.5;
    this.pRing2.set(rel2, n, width * 0.5, true, up);
    this.pRing2.mesh.material.color.setHex(col);
    this.pRing2.mesh.material.opacity = ok ? 0.28 : 0.15;
    this.pDot.visible = true;
    this.pDot.position.set(cx - e.x + up.x * 0.15, cy - e.y + up.y * 0.15, cz - e.z + up.z * 0.15);
    this.pDot.scale.setScalar(Math.max(0.25, width * 3));
    this.pDot.material.color.setHex(col);
    this.pDot.material.opacity = ok ? 0.9 : 0.5;
  }
  // A line through eye-relative points (hand -> target, or the BOLT's arc).
  previewLine(rel, n, hex, ok, width) {
    this.pLine.set(rel, n, width, false, null);
    this.pLine.mesh.material.color.setHex(ok ? hex : 0xff4d4d);
    this.pLine.mesh.material.opacity = ok ? 0.55 : 0.3;
  }
  // A flat cone from the hand: apex, unit axis dir, its own right, length, half angle (eye-relative).
  previewCone(apex, dir, right, len, halfRad, hex, ok) {
    const a = this.pConeAttr.array;
    a[0] = apex.x; a[1] = apex.y; a[2] = apex.z;
    for (let i = 0; i <= 24; i++) {
      const ang = -halfRad + (2 * halfRad * i) / 24, c = Math.cos(ang), s = Math.sin(ang);
      a[(i + 1) * 3] = apex.x + (dir.x * c + right.x * s) * len;
      a[(i + 1) * 3 + 1] = apex.y + (dir.y * c + right.y * s) * len;
      a[(i + 1) * 3 + 2] = apex.z + (dir.z * c + right.z * s) * len;
    }
    this.pConeAttr.needsUpdate = true;
    this.pCone.geometry.setDrawRange(0, 24 * 3);
    this.pCone.material.color.setHex(ok ? hex : 0xff4d4d);
    this.pCone.material.opacity = 0.16;
    this.pCone.visible = true;
  }
  hidePreview(which = null) {
    if (!which || which.ring) { this.pRing.mesh.visible = false; this.pRing2.mesh.visible = false; this.pDot.visible = false; }
    if (!which || which.line) this.pLine.mesh.visible = false;
    if (!which || which.cone) this.pCone.visible = false;
  }

  // ---------------------------------------------------------------- the cast (look: spellstyle.js lookFor)
  releaseBurst(handW, dir, U, look) { this.core.releaseBurst(handW, dir, U, look); }
  // Something flying from a to b (world) over dur s; path: a BOLT's arc (world points, n). Returns its slot.
  travel(a, b, dur, look, path = null, n = 0) { return this.core.travel(a, b, dur, look, path, n); }
  fallFrom(b, U, dur, look) { return this.core.fallFrom(b, U, dur, look); }
  travelPos(slot, out) { return this.core.travelPos(slot, out); }
  impact(at, U, dir, look, radius, opts = {}) { this.core.impact(at, U, dir, look, radius, opts); }
  // A witchlight orb (cantfx.js's orbHook): the light pool lights the newest.
  orb(at, hex, life) { return this.core.orb(at, hex, life); }

  // ---------------------------------------------------------------- each frame
  // eye: the player's position (world); U, F, Rt: the view's frame (eye-relative = world dirs).
  update(dt, eye, U, F, Rt) {
    const t0 = performance.now();
    this.eye.copy(eye);
    const C = this.core;
    C.step(dt, eye, U, F, Rt);
    this.handRel.set(C.handRel.x, C.handRel.y, C.handRel.z);
    upload(this.glowMesh, C.glow.n + C.flareN);
    upload(this.smokeMesh, C.smoke.n);
    upload(this.markGlowMesh, C.marksGlow.n);
    upload(this.markDarkMesh, C.marksDark.n);
    const tc = C.trails.drawCount;
    this.trailMesh.geometry.setDrawRange(0, tc);
    this.trailMesh.visible = tc > 0;
    if (tc) {
      const nv = (tc / ((C.trails.M - 1) * 6)) * C.trails.M * 2;     // vertices up to the last trail in use
      this.trailPos.needsUpdate = this.trailCol.needsUpdate = true;
      if (this.trailPos.addUpdateRange) {
        this.trailPos.clearUpdateRanges(); this.trailPos.addUpdateRange(0, nv * 3);
        this.trailCol.clearUpdateRanges(); this.trailCol.addUpdateRange(0, nv * 4);
      }
    }
    // domes
    for (let s = 0; s < CAPS.domes; s++) {
      const m = this.domes[s];
      if (!C.dOn[s]) { m.visible = false; continue; }
      const i3 = s * 3, k = C.dAge[s] / C.dLife[s], r = C.dR[s] * (0.7 + 0.3 * Math.min(1, k * 6));
      m.visible = true;
      m.position.set(C.dP[i3] - eye.x, C.dP[i3 + 1] - eye.y, C.dP[i3 + 2] - eye.z);
      m.quaternion.setFromUnitVectors(Z, _u.set(C.dU[i3], C.dU[i3 + 1], C.dU[i3 + 2]));
      m.scale.setScalar(r);
      const u = m.material.uniforms;
      u.uCol.value.setHex(C.dHex[s]); u.uA.value = C.dA[s]; u.uT.value = C.dAge[s]; u.uBands.value = DOME_BANDS[C.dVoice[s]] || 12;
    }
    // light markers
    for (let i = 0; i < 3; i++) {
      const k = LIGHT_KEYS[i], src = C.lights[k], l = this.lightM[k];
      l.intensity = src.i;
      if (src.i > 0) { l.position.set(src.x, src.y, src.z); l.color.setHex(src.hex); }
    }
    // the whole-view tint
    const sc = C.screen;
    if (this.tint && this.tint.style) {
      if (sc.k > 0.01) {
        const st = this.tint.style;
        const key = sc.invert ? -1 : sc.hex;
        if (!this.tintOn || key !== this.tintKey) {
          this.tintOn = true; this.tintKey = key; st.display = 'block';
          st.mixBlendMode = sc.invert ? 'difference' : 'screen';
          st.background = sc.invert ? '#fff' : '#' + sc.hex.toString(16).padStart(6, '0');
        }
        st.opacity = String(Math.round((sc.invert ? Math.min(1, sc.k * 1.6) : sc.k) * 1000) / 1000);
      } else if (this.tintOn) { this.tintOn = false; this.tint.style.display = 'none'; this.tint.style.opacity = '0'; }
    }
    this.ms = performance.now() - t0;
  }
}
