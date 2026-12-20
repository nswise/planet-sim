// CAST FEEL: how the Cant looks (CANT.md "How casting feels now"). Every kind of
// effect has its own visual language in the Voices' palette (cantaim.js FX_TABLE),
// built from cheap pooled parts created once:
// - two particle pools (additive glow: embers, sparks, motes, streaks; normal blend:
//   dust, chips, mist, smoke), drawn as two THREE.Points (cantparticles.js steps them);
// - pooled shock rings, translucent domes (Wards, Veils), Founder seal glyphs and
//   ground cracks (decals), the Choir's violet tear (Vulgar Verses), lightning ribbons;
// - ONE PointLight, created at start and never removed (adding/removing lights makes
//   three.js recompile every material): it flashes at an impact, and otherwise lights
//   the newest witchlight orb;
// - the aim preview (a ground ring that follows the ground, a push cone, a line or the
//   BOLT's arc) and the hand/rune glow while a Verse is readied.
// Nothing here changes the world: cantfx.js does that; cantcast.js drives this.

import * as THREE from 'three';
import { ParticlePool } from './cantparticles.js';
import { GRAVITY } from '../environment.js';

const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 aCol;
attribute float aSize;
uniform float uScale;
varying vec4 vCol;
void main() {
  vCol = aCol;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uScale / max(0.3, -mv.z), 1.0, 256.0);
  #include <logdepthbuf_vertex>
}`;
const GLOW_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec4 vCol;
void main() {
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  float a = pow(max(0.0, 1.0 - r), 1.8);
  if (a <= 0.004) discard;
  gl_FragColor = vec4(vCol.rgb * (0.8 + 0.5 * a), vCol.a * a);
}`;
const DUST_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec4 vCol;
void main() {
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep(1.0, 0.2, length(c) * 2.0);
  if (a <= 0.004) discard;
  gl_FragColor = vec4(vCol.rgb, vCol.a * a);
}`;
// a dome that glows at its rim (fresnel), for Wards and Veils
const DOME_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying float vRim;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 n = normalize(normalMatrix * normal);
  vRim = 1.0 - abs(dot(n, normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const DOME_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uCol;
uniform float uA;
varying float vRim;
void main() {
  #include <logdepthbuf_fragment>
  float a = uA * (0.12 + 0.88 * pow(vRim, 2.5));
  gl_FragColor = vec4(uCol, a);
}`;

const Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion();
const rnd = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------- canvas textures (made once)
function canvasTex(size, draw) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const glowTex = () => canvasTex(64, (g, s) => {
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
});
const runeTex = () => canvasTex(128, (g, s) => {
  g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 3; g.translate(s / 2, s / 2);
  g.beginPath(); g.arc(0, 0, s * 0.40, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 1.6; g.beginPath(); g.arc(0, 0, s * 0.30, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 9; i++) {                       // nine short strokes between the rings: the Cant's marks
    g.rotate((Math.PI * 2) / 9);
    g.beginPath(); g.moveTo(0, -s * 0.31); g.lineTo(s * 0.03, -s * 0.36); g.lineTo(0, -s * 0.39); g.stroke();
  }
});
const sealTex = () => canvasTex(256, (g, s) => {
  g.translate(s / 2, s / 2); g.strokeStyle = 'rgba(255,255,255,1)';
  g.lineWidth = 6; g.beginPath(); g.arc(0, 0, s * 0.45, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 2.5; g.beginPath(); g.arc(0, 0, s * 0.38, 0, Math.PI * 2); g.stroke();
  // a nail through a ring: the Founders' seal
  g.lineWidth = 5; g.beginPath(); g.moveTo(0, -s * 0.33); g.lineTo(0, s * 0.30); g.stroke();
  g.beginPath(); g.moveTo(-s * 0.1, -s * 0.30); g.lineTo(s * 0.1, -s * 0.30); g.stroke();
  for (let i = 0; i < 12; i++) { g.rotate(Math.PI / 6); g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(-2, -s * 0.445, 4, s * 0.05); }
});
const crackTex = () => canvasTex(256, (g, s) => {
  g.translate(s / 2, s / 2); g.strokeStyle = 'rgba(20,14,10,0.95)'; g.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    let a = (i / 9) * Math.PI * 2 + Math.random() * 0.4, r = s * 0.05, x = 0, y = 0;
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(0, 0);
    while (r < s * 0.47) {
      r += s * (0.04 + Math.random() * 0.05); a += (Math.random() - 0.5) * 0.6;
      x = Math.cos(a) * r; y = Math.sin(a) * r; g.lineTo(x, y);
      g.lineWidth = Math.max(1, g.lineWidth * 0.82);
    }
    g.stroke();
  }
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, s * 0.16);
  gr.addColorStop(0, 'rgba(15,10,8,0.85)'); gr.addColorStop(1, 'rgba(15,10,8,0)');
  g.fillStyle = gr; g.fillRect(-s / 2, -s / 2, s, s);
});
const tearTex = () => canvasTex(128, (g, s) => {
  // a jagged vertical rip with a bright edge and a dark heart
  const pts = [];
  for (let i = 0; i <= 12; i++) pts.push([s / 2 + (Math.random() - 0.5) * s * (0.12 + 0.18 * Math.sin((i / 12) * Math.PI)), (i / 12) * s]);
  g.lineJoin = 'miter';
  g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = 10; g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 26; g.stroke();
});

// ---------------------------------------------------------------- a dynamic ribbon (lines that have width)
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
  // pts: Float32/64 array of eye-relative xyz; side: per-point width direction
  // computed facing the eye (at the origin); width m. closed: join the ends.
  set(pts, n, width, closed = false, upHint = null) {
    const a = this.attr.array, cnt = Math.min(n, this.max - (closed ? 1 : 0));
    let m = 0;
    for (let i = 0; i < cnt + (closed ? 1 : 0); i++) {
      const j = i % cnt, jn = closed ? (j + 1) % cnt : Math.min(cnt - 1, j + 1), jp = closed ? (j - 1 + cnt) % cnt : Math.max(0, j - 1);
      const px = pts[j * 3], py = pts[j * 3 + 1], pz = pts[j * 3 + 2];
      let tx = pts[jn * 3] - pts[jp * 3], ty = pts[jn * 3 + 1] - pts[jp * 3 + 1], tz = pts[jn * 3 + 2] - pts[jp * 3 + 2];
      // width direction: on the ground (upHint) across the tangent, else facing the eye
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

export class CantVisuals {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.camera = opts.camera || null;
    this.root = new THREE.Group(); this.root.name = 'cant-feel';
    scene.add(this.root);
    this.g = GRAVITY;
    this.glowTex = glowTex(); this.runeTex = runeTex();
    this.uScale = { value: 600 };
    // particle pools
    this.glow = this._points(1536, GLOW_FRAG, THREE.AdditiveBlending, 28);
    this.dust = this._points(768, DUST_FRAG, THREE.NormalBlending, 27);
    // pooled parts
    const ringGeo = new THREE.RingGeometry(0.84, 1, 56);
    this.rings = this._pool(10, () => new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })));
    const domeGeo = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2);
    domeGeo.rotateX(Math.PI / 2);                          // its pole along +Z, so it stands on a plane whose normal is Z
    this.domes = this._pool(3, () => new THREE.Mesh(domeGeo, new THREE.ShaderMaterial({ uniforms: { uCol: { value: new THREE.Color() }, uA: { value: 0 } }, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })));
    const plane = new THREE.PlaneGeometry(2, 2);
    const sealT = sealTex(), crackT = crackTex(), tearT = tearTex();
    this.seals = this._pool(3, () => new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: sealT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })));
    this.cracks = this._pool(4, () => new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: crackT, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })));
    this.tears = this._pool(3, () => new THREE.Sprite(new THREE.SpriteMaterial({ map: tearT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
    this.blooms = this._pool(4, () => new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
    this.heads = this._pool(4, () => new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
    this.orbs = this._pool(6, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      core.scale.setScalar(0.35); s.add(core); return s;
    });
    this.bolts = this._pool(2, () => new Ribbon(14, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })).mesh);
    // the one light: flashes, else follows the newest orb. Made at the first cast that
    // needs it and then kept (intensity 0 when idle), so the light count, and with it
    // every material's shader, changes once, not at every cast.
    this.light = null;
    this.flashT = 0; this.flashDur = 0; this.flashI = 0; this.flashPos = new THREE.Vector3();
    // live effects: { obj, pool?, age, life, pos (world), upd(e, k, dt) }
    this.live = [];
    this.liveOrbs = [];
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
    this.pDot = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.pDot.visible = false;
    for (const r of [this.pRing, this.pRing2, this.pLine]) { r.mesh.renderOrder = 30; this.root.add(r.mesh); }
    this.pCone.renderOrder = 30; this.root.add(this.pCone, this.pDot);
    // the hand: a soft glow and the Cant's rune turning in it
    this.hand = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    this.rune = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.runeTex, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    this.hand.renderOrder = this.rune.renderOrder = 40;
    this.hand.visible = this.rune.visible = false;
    this.root.add(this.hand, this.rune);
    this.handOn = 0; this.handT = 0; this.handHex = 0xffffff; this.handBoost = 0;
    this.handRel = new THREE.Vector3();
    this.eye = new THREE.Vector3();
    this.ms = 0;
  }

  _points(n, frag, blending, order) {
    const pool = new ParticlePool(n);
    const g = new THREE.BufferGeometry();
    const aPos = new THREE.BufferAttribute(pool.pos, 3).setUsage(THREE.DynamicDrawUsage);
    const aCol = new THREE.BufferAttribute(pool.col, 4).setUsage(THREE.DynamicDrawUsage);
    const aSize = new THREE.BufferAttribute(pool.siz, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', aPos); g.setAttribute('aCol', aCol); g.setAttribute('aSize', aSize);
    g.setDrawRange(0, 0);
    const mesh = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { uScale: this.uScale }, vertexShader: VERT, fragmentShader: frag, transparent: true, depthWrite: false, blending }));
    mesh.frustumCulled = false; mesh.renderOrder = order;
    this.root.add(mesh);
    return { pool, mesh, aPos, aCol, aSize };
  }

  _pool(n, make) {
    const arr = [];
    for (let i = 0; i < n; i++) { const o = make(); o.visible = false; o.frustumCulled = false; o.userData.busy = false; o.renderOrder = 29; this.root.add(o); arr.push(o); }
    return arr;
  }
  // take a free part, or the oldest busy one (a new effect matters more than a fading one)
  _take(arr) {
    let o = arr.find((x) => !x.userData.busy);
    if (!o) { o = arr.reduce((a, b) => ((a.userData.t0 || 0) <= (b.userData.t0 || 0) ? a : b)); this.live = this.live.filter((e) => e.obj !== o); }
    o.userData.busy = true; o.userData.t0 = performance.now(); o.visible = true;
    return o;
  }
  _live(obj, pos, life, upd, delay = 0) {
    const e = { obj, pos: pos.clone(), age: -delay, life, upd };
    if (delay > 0) obj.visible = false;
    this.live.push(e);
    return e;
  }

  // ---------------------------------------------------------------- the hand and the preview
  setHand(on, hex) { this.handOn = on ? 1 : 0; if (hex !== undefined) this.handHex = hex; }
  pulseHand(k = 1) { this.handBoost = Math.max(this.handBoost, k); }

  // A ring on the ground. pts: world points (Float64Array, n*3, already on the ground).
  previewRing(pts, n, inner, hex, ok, width) {
    const e = this.eye, rel = this._rel || (this._rel = new Float32Array(64 * 3)), rel2 = this._rel2 || (this._rel2 = new Float32Array(64 * 3));
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < n; i++) { cx += pts[i * 3]; cy += pts[i * 3 + 1]; cz += pts[i * 3 + 2]; }
    cx /= n; cy /= n; cz /= n;
    const cl = Math.hypot(cx, cy, cz), up = _w.set(cx / cl, cy / cl, cz / cl);
    for (let i = 0; i < n; i++) {
      const x = pts[i * 3], y = pts[i * 3 + 1], z = pts[i * 3 + 2];
      rel[i * 3] = x - e.x + up.x * 0.06; rel[i * 3 + 1] = y - e.y + up.y * 0.06; rel[i * 3 + 2] = z - e.z + up.z * 0.06;
      rel2[i * 3] = cx + (x - cx) * inner - e.x + up.x * 0.05; rel2[i * 3 + 1] = cy + (y - cy) * inner - e.y + up.y * 0.05; rel2[i * 3 + 2] = cz + (z - cz) * inner - e.z + up.z * 0.05;
    }
    this.pRing.set(rel, n, width, true, up);
    this.pRing.mesh.material.color.setHex(ok ? hex : 0xff4d4d);
    this.pRing.mesh.material.opacity = ok ? 0.85 : 0.5;
    this.pRing2.set(rel2, n, width * 0.5, true, up);
    this.pRing2.mesh.material.color.setHex(ok ? hex : 0xff4d4d);
    this.pRing2.mesh.material.opacity = ok ? 0.28 : 0.15;
    this.pDot.visible = true;
    this.pDot.position.set(cx - e.x + up.x * 0.15, cy - e.y + up.y * 0.15, cz - e.z + up.z * 0.15);
    this.pDot.scale.setScalar(Math.max(0.25, width * 3));
    this.pDot.material.color.setHex(ok ? hex : 0xff4d4d);
    this.pDot.material.opacity = ok ? 0.9 : 0.5;
  }
  // A line through eye-relative points (hand -> target, or the BOLT's arc).
  previewLine(rel, n, hex, ok, width) {
    this.pLine.set(rel, n, width, false, null);
    this.pLine.mesh.material.color.setHex(ok ? hex : 0xff4d4d);
    this.pLine.mesh.material.opacity = ok ? 0.55 : 0.3;
  }
  // A flat cone from the hand: apex, unit axis dir, its own right and up, length, half angle (all eye-relative).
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

  // ---------------------------------------------------------------- the cast
  // The release burst at the hand (world position), along dir.
  releaseBurst(handW, dir, U, p) {
    const c = p.colors, n = Math.round(18 + p.count * 0.25);
    for (let i = 0; i < n; i++) {
      const sp = p.speed * rnd(0.3, 1.0);
      this.glow.pool.add(handW.x, handW.y, handW.z,
        dir.x * sp + rnd(-1.5, 1.5), dir.y * sp + rnd(-1.5, 1.5), dir.z * sp + rnd(-1.5, 1.5),
        rnd(0.25, 0.55), p.size * rnd(0.5, 1), c[i % c.length], p.opacity, 3.5, 0);
    }
    if (p.vulgar) for (let i = 0; i < 10; i++) this.glow.pool.add(handW.x, handW.y, handW.z, rnd(-2, 2), rnd(-2, 2), rnd(-2, 2), rnd(0.3, 0.6), p.size, p.choir, 0.9, 3, 0);
    this.pulseHand(1.6);
    if (p.light > 0) this.flash(handW, p.lightHex, p.light * 0.4, 0.12);
  }

  // Something flying from a to b (world) over dur seconds: a glowing head and its trail.
  // path: optional Float64Array of world points (a BOLT's arc), n points.
  travel(a, b, dur, p, path = null, n = 0) {
    const head = this._take(this.heads);
    head.material.color.setHex(p.colors[0]);
    head.material.opacity = p.opacity;
    head.scale.setScalar(0.45 + p.size * 2);
    const from = a.clone(), to = b.clone();
    const pts = path ? path.slice(0, n * 3) : null;
    let acc = 0;
    this._live(head, from, Math.max(0.05, dur), (e, k, dt) => {
      if (pts && n > 1) {
        const f = k * (n - 1), i = Math.min(n - 2, Math.floor(f)), t = f - i;
        e.pos.set(pts[i * 3] + (pts[i * 3 + 3] - pts[i * 3]) * t, pts[i * 3 + 1] + (pts[i * 3 + 4] - pts[i * 3 + 1]) * t, pts[i * 3 + 2] + (pts[i * 3 + 5] - pts[i * 3 + 2]) * t);
      } else e.pos.lerpVectors(from, to, k);
      // the trail: a few motes a frame behind the head
      acc += dt * (60 + p.count);
      while (acc >= 1) {
        acc -= 1;
        this.glow.pool.add(e.pos.x + rnd(-0.08, 0.08), e.pos.y + rnd(-0.08, 0.08), e.pos.z + rnd(-0.08, 0.08), rnd(-0.4, 0.4), rnd(-0.4, 0.4), rnd(-0.4, 0.4), rnd(0.2, 0.45), p.size * 0.8, p.colors[(Math.random() * p.colors.length) | 0], p.opacity * 0.8, 2, 0);
        if (p.vulgar && Math.random() < 0.2) this.glow.pool.add(e.pos.x, e.pos.y, e.pos.z, 0, 0, 0, 0.4, p.size, p.choir, 0.8, 2, 0);
      }
    });
  }

  // A star falling out of the rings onto b (Star-Call): from high above, fast.
  fallFrom(b, U, dur, p) {
    const a = b.clone().addScaledVector(U, 180).addScaledVector(_v.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize(), 40);
    this.travel(a, b, dur, { ...p, size: p.size * 2.5, count: p.count * 2 });
  }

  // ---------------------------------------------------------------- impacts: one visual language per kind
  // at: world point; U: local up there; dir: the cast's direction; p: fxParams; radius: m.
  impact(at, U, dir, p, radius, opts = {}) {
    const c = p.colors, r = Math.max(0.6, radius), G = this.glow.pool, D = this.dust.pool;
    const tA = _v.copy(dir).addScaledVector(U, -dir.dot(U)); if (tA.lengthSq() < 1e-6) tA.set(1, 0, 0).addScaledVector(U, -U.x); tA.normalize();
    const tB = _w.crossVectors(U, tA).normalize();
    const ta = tA.clone(), tb = tB.clone();
    const ringAt = (life, rr, hex, op, delay = 0) => this.ring(at, U, hex, rr, life, op, delay);
    const pick = () => c[(Math.random() * c.length) | 0];
    const disk = (rr) => { const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * rr; return [Math.cos(a) * d, Math.sin(a) * d, a]; };
    const P = (x, y) => [at.x + ta.x * x + tb.x * y, at.y + ta.y * x + tb.y * y, at.z + ta.z * x + tb.z * y];
    switch (p.motion) {
      case 'shock': {             // push, storm, star: a hard shock ring, sparks thrown out, dust kicked up
        ringAt(p.life * 0.6, r * p.ringScale, c[0], p.opacity);
        if (p.kind === 'star') { ringAt(p.life, r * p.ringScale * 2.2, c[1], p.opacity * 0.7, 0.08); this.crack(at, U, r * 1.4, 10); }
        for (let i = 0; i < p.count; i++) {
          const [x, y, a] = disk(r * 0.3), sp = p.speed * rnd(0.4, 1), q = P(x, y);
          const ox = Math.cos(a), oy = Math.sin(a);
          G.add(q[0], q[1], q[2], (ta.x * ox + tb.x * oy) * sp + dir.x * sp * 0.4 + U.x * sp * rnd(0.1, 0.5), (ta.y * ox + tb.y * oy) * sp + dir.y * sp * 0.4 + U.y * sp * rnd(0.1, 0.5), (ta.z * ox + tb.z * oy) * sp + dir.z * sp * 0.4 + U.z * sp * rnd(0.1, 0.5), p.life * rnd(0.4, 1), p.size * rnd(0.5, 1), pick(), p.opacity, 2.2, 0.6);
        }
        for (let i = 0; i < p.dustCount; i++) {
          const [x, y, a] = disk(r * 0.7), q = P(x, y), sp = p.speed * rnd(0.15, 0.45);
          D.add(q[0], q[1], q[2], (ta.x * Math.cos(a) + tb.x * Math.sin(a)) * sp + U.x * rnd(0.5, 2.5), (ta.y * Math.cos(a) + tb.y * Math.sin(a)) * sp + U.y * rnd(0.5, 2.5), (ta.z * Math.cos(a) + tb.z * Math.sin(a)) * sp + U.z * rnd(0.5, 2.5), rnd(1.2, 2.4), rnd(0.5, 1.1), p.dust, 0.45 * p.opacity, 2.6, 0.12);
        }
        if (opts.line) this._dustAlong(opts.line.from, at, U, p);
        break;
      }
      case 'converge': {          // pull: streaks drawn in from all round to the pull's centre
        const tgt = opts.toward || at;
        ringAt(p.life * 0.8, r * p.ringScale, c[0], p.opacity * 0.6);
        for (let i = 0; i < p.count; i++) {
          const [x, y] = disk(r), q = P(x * 1.4, y * 1.4);
          const h = rnd(0.2, 2.2);
          G.add(q[0] + U.x * h, q[1] + U.y * h, q[2] + U.z * h, 0, 0, 0, p.life * rnd(0.6, 1), p.size * rnd(0.6, 1.1), pick(), p.opacity, 0, 0, 1, tgt.x, tgt.y, tgt.z);
        }
        for (let i = 0; i < p.dustCount; i++) { const [x, y] = disk(r), q = P(x, y); D.add(q[0], q[1], q[2], 0, 0, 0, rnd(0.8, 1.4), rnd(0.3, 0.6), p.dust, 0.3 * p.opacity, 0, 0, 1, tgt.x, tgt.y, tgt.z); }
        break;
      }
      case 'rise': {              // fire: embers lifting, a little smoke, heat shimmer
        ringAt(0.5, r * 1.5, c[0], p.opacity * 0.5);
        for (let i = 0; i < p.count; i++) {
          const [x, y] = disk(r), q = P(x, y), sp = p.speed * rnd(0.4, 1);
          G.add(q[0], q[1], q[2], U.x * sp + rnd(-0.6, 0.6), U.y * sp + rnd(-0.6, 0.6), U.z * sp + rnd(-0.6, 0.6), p.life * rnd(0.5, 1), p.size * rnd(0.4, 1), pick(), p.opacity, 0.9, -0.12);
        }
        for (let i = 0; i < 14; i++) {     // shimmer: big pale, nearly clear, rising puffs
          const [x, y] = disk(r * 0.8), q = P(x, y);
          D.add(q[0], q[1], q[2], U.x * 1.5, U.y * 1.5, U.z * 1.5, rnd(1, 1.8), rnd(0.8, 1.4), 0xfff3e0, 0.06 * p.opacity, 0.6, -0.08);
        }
        for (let i = 0; i < p.dustCount; i++) { const [x, y] = disk(r * 0.6), q = P(x, y); D.add(q[0], q[1], q[2], U.x * 1.2, U.y * 1.2, U.z * 1.2, rnd(1.8, 3), rnd(0.6, 1.2), p.dust, 0.35, 0.7, -0.1); }
        break;
      }
      case 'mist': {              // quench: steam and a low cold mist that spreads
        ringAt(1.2, r * p.ringScale, c[1], p.opacity * 0.5);
        for (let i = 0; i < p.dustCount; i++) {
          const [x, y, a] = disk(r * 0.4), q = P(x, y), sp = rnd(0.5, 2.2);
          D.add(q[0], q[1], q[2], (ta.x * Math.cos(a) + tb.x * Math.sin(a)) * sp + U.x * 0.3, (ta.y * Math.cos(a) + tb.y * Math.sin(a)) * sp + U.y * 0.3, (ta.z * Math.cos(a) + tb.z * Math.sin(a)) * sp + U.z * 0.3, p.life * rnd(0.6, 1.2), rnd(0.9, 1.8), p.dust, 0.32 * p.opacity, 0.8, -0.02);
        }
        for (let i = 0; i < p.count; i++) { const [x, y] = disk(r), q = P(x, y); G.add(q[0], q[1], q[2], U.x * rnd(1, 3), U.y * rnd(1, 3), U.z * rnd(1, 3), rnd(0.8, 1.6), p.size, pick(), 0.25 * p.opacity, 1, -0.2); }
        break;
      }
      case 'motes': {             // light: a soft bloom and slow sparkles
        this.bloom(opts.orbAt || at, c[0], 2.5 + r, 0.7 * p.opacity);
        const o = opts.orbAt || at;
        for (let i = 0; i < p.count; i++) G.add(o.x + rnd(-0.6, 0.6), o.y + rnd(-0.6, 0.6), o.z + rnd(-0.6, 0.6), rnd(-1, 1) * p.speed, rnd(-1, 1) * p.speed, rnd(-1, 1) * p.speed, p.life * rnd(0.5, 1), p.size * rnd(0.5, 1), pick(), p.opacity, 1.5, -0.05);
        break;
      }
      case 'swirl': case 'spiral': { // veil (dark, inward), wind (pale, rising): orbiting the centre
        const dark = p.motion === 'swirl';
        for (let i = 0; i < p.count; i++) {
          const a = Math.random() * Math.PI * 2, d = r * rnd(0.4, 1), q = P(Math.cos(a) * d, Math.sin(a) * d), h = rnd(0, 1.5);
          const pool = dark && i % 2 ? D : G;
          pool.add(q[0] + U.x * h, q[1] + U.y * h, q[2] + U.z * h, U.x * p.speed * 0.4, U.y * p.speed * 0.4, U.z * p.speed * 0.4, p.life * rnd(0.6, 1), p.size * rnd(0.6, 1.2), dark && i % 2 ? 0x140c24 : pick(), dark && i % 2 ? 0.5 * p.opacity : p.opacity * 0.8, 0.4, dark ? 0 : -0.2, 2, at.x, at.y, at.z, (dark ? -1 : 1) * p.speed * 1.3);
        }
        ringAt(p.life * 0.7, r * p.ringScale, c[0], p.opacity * 0.5);
        break;
      }
      case 'chips': {             // stone: chips thrown, dust boiling up, a crack left behind
        ringAt(0.5, r * p.ringScale, c[0], p.opacity * 0.5);
        for (let i = 0; i < p.dustCount; i++) {
          const [x, y, a] = disk(r * 0.6), q = P(x, y), sp = p.speed * rnd(0.2, 1);
          const big = i % 3 === 0;
          D.add(q[0], q[1], q[2], (ta.x * Math.cos(a) + tb.x * Math.sin(a)) * sp * 0.6 + U.x * sp, (ta.y * Math.cos(a) + tb.y * Math.sin(a)) * sp * 0.6 + U.y * sp, (ta.z * Math.cos(a) + tb.z * Math.sin(a)) * sp * 0.6 + U.z * sp,
            big ? rnd(1.6, 2.8) : rnd(0.8, 1.6), big ? rnd(0.7, 1.3) : rnd(0.06, 0.14), big ? p.dust : 0x4a4038, big ? 0.4 : 0.95, big ? 2.4 : 0.3, big ? 0.1 : 1);
        }
        for (let i = 0; i < p.count; i++) { const [x, y] = disk(r * 0.4), q = P(x, y); G.add(q[0], q[1], q[2], rnd(-3, 3) + U.x * 3, rnd(-3, 3) + U.y * 3, rnd(-3, 3) + U.z * 3, rnd(0.2, 0.5), p.size, pick(), p.opacity, 1, 1); }
        break;
      }
      case 'shards': {            // water/ice: pale shards and a frost ring
        ringAt(0.8, r * p.ringScale, c[1], p.opacity);
        for (let i = 0; i < p.count; i++) { const [x, y, a] = disk(r * 0.5), q = P(x, y), sp = p.speed * rnd(0.3, 1); G.add(q[0], q[1], q[2], (ta.x * Math.cos(a) + tb.x * Math.sin(a)) * sp + U.x * sp, (ta.y * Math.cos(a) + tb.y * Math.sin(a)) * sp + U.y * sp, (ta.z * Math.cos(a) + tb.z * Math.sin(a)) * sp + U.z * sp, p.life * rnd(0.5, 1), p.size * rnd(0.5, 1), pick(), p.opacity, 0.6, 1); }
        for (let i = 0; i < p.dustCount; i++) { const [x, y] = disk(r), q = P(x, y); D.add(q[0], q[1], q[2], U.x * 0.4, U.y * 0.4, U.z * 0.4, rnd(1, 2), rnd(0.4, 0.8), p.dust, 0.3, 1, -0.02); }
        break;
      }
      case 'ripple': {            // bell: rings rolling out through the ground, dust jumping
        for (let k = 0; k < p.rings; k++) ringAt(1.0 + k * 0.2, r * p.ringScale * (0.6 + 0.3 * k), c[k % c.length], p.opacity * (1 - 0.2 * k), k * 0.22);
        for (let i = 0; i < p.dustCount; i++) { const [x, y] = disk(r), q = P(x, y); D.add(q[0], q[1], q[2], U.x * rnd(1, 3), U.y * rnd(1, 3), U.z * rnd(1, 3), rnd(0.8, 1.6), rnd(0.3, 0.7), p.dust, 0.4 * p.opacity, 2, 0.6); }
        for (let i = 0; i < p.count; i++) { const [x, y] = disk(r * 0.3), q = P(x, y); G.add(q[0], q[1], q[2], rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), rnd(0.5, 1), p.size, pick(), p.opacity * 0.7, 1, 0); }
        break;
      }
      case 'scan': {              // sight: one wide violet sweep, motes rising where it passes
        ringAt(p.life, r * p.ringScale, c[0], p.opacity * 0.8);
        ringAt(p.life * 1.2, r * p.ringScale * 0.6, c[1], p.opacity * 0.4, 0.15);
        for (let i = 0; i < p.count; i++) { const [x, y] = disk(r), q = P(x, y); G.add(q[0], q[1], q[2], U.x * p.speed, U.y * p.speed, U.z * p.speed, p.life * rnd(0.6, 1.2), p.size, pick(), p.opacity * 0.8, 0.5, -0.05); }
        break;
      }
      case 'sparks': {            // ward: red-gold Founder sparks, a seal and a dome
        for (let i = 0; i < p.count; i++) { const [x, y] = disk(r), q = P(x, y), sp = p.speed * rnd(0.3, 1); G.add(q[0], q[1], q[2], U.x * sp + rnd(-1, 1), U.y * sp + rnd(-1, 1), U.z * sp + rnd(-1, 1), p.life * rnd(0.5, 1), p.size * rnd(0.5, 1), pick(), p.opacity, 1.2, 0.5); }
        ringAt(0.9, r, c[0], p.opacity * 0.7);
        break;
      }
      case 'tendrils': {          // the Unnamed: smoke and magenta threads drawn into the centre, then out
        for (let i = 0; i < p.count; i++) {
          const [x, y] = disk(r), q = P(x, y), h = rnd(0, 1.8);
          G.add(q[0] + U.x * h, q[1] + U.y * h, q[2] + U.z * h, 0, 0, 0, p.life * rnd(0.6, 1), p.size * rnd(0.5, 1), pick(), p.opacity * 0.9, 0, 0, 1, at.x + U.x, at.y + U.y, at.z + U.z);
        }
        for (let i = 0; i < p.dustCount; i++) { const [x, y] = disk(r * 0.5), q = P(x, y); D.add(q[0], q[1], q[2], U.x * rnd(0.4, 1.4), U.y * rnd(0.4, 1.4), U.z * rnd(0.4, 1.4), rnd(1.4, 2.6), rnd(0.6, 1.2), p.dust, 0.5 * p.opacity, 0.8, -0.05); }
        ringAt(p.life * 0.6, r * p.ringScale, c[0], p.opacity * 0.6);
        break;
      }
      default: ringAt(0.8, r, c[0], p.opacity);
    }
    if (p.dome) this.dome(at, U, p.kind === 'veil' ? Math.max(2.2, r) : r, p.colors[0], opts.domeLife || 3, p.opacity);
    if (p.seal) this.seal(at, U, Math.max(1.2, r * 0.8), p.soft ? 0xfbbf24 : p.colors[0], 4, p.opacity);
    if (p.crack && p.kind !== 'star') this.crack(at, U, Math.max(1, r * 1.2), 8);
    if (p.bolt) this.lightning(at, U, p.colors[0]);
    if (p.tear) this.tear(at, U, p.choir || p.colors[0], p.vulgar ? 1 : 0.7);
    if (p.light > 0) this.flash(at.clone().addScaledVector(U, 1.2), p.lightHex, p.light, p.kind === 'storm' ? 0.35 : 0.25);
  }

  _dustAlong(from, to, U, p) {
    const n = Math.min(40, Math.round(p.dustCount * 0.5));
    for (let i = 0; i < n; i++) {
      const k = Math.random();
      const x = from.x + (to.x - from.x) * k, y = from.y + (to.y - from.y) * k, z = from.z + (to.z - from.z) * k;
      // down to roughly the ground under the line (the line runs from the eye)
      const drop = 1.6 * (1 - k);
      this.dust.pool.add(x - U.x * drop, y - U.y * drop, z - U.z * drop, U.x * rnd(0.5, 2), U.y * rnd(0.5, 2), U.z * rnd(0.5, 2), rnd(0.8, 1.6), rnd(0.4, 0.9), p.dust, 0.35 * p.opacity, 2.4, 0.1);
    }
  }

  // ---------------------------------------------------------------- pooled parts
  ring(at, U, hex, maxR, life, op = 1, delay = 0) {
    const m = this._take(this.rings);
    m.material.color.setHex(hex);
    m.quaternion.setFromUnitVectors(Z, U);
    const p0 = at.clone().addScaledVector(U, 0.08);
    this._live(m, p0, life, (e, k) => { const s = 0.3 + k * maxR; m.scale.set(s, s, s); m.material.opacity = op * (1 - k) * (1 - k) * 0.9; }, delay);
  }
  dome(at, U, r, hex, life, op = 1) {
    const m = this._take(this.domes);
    m.material.uniforms.uCol.value.setHex(hex);
    m.quaternion.setFromUnitVectors(Z, U);
    this._live(m, at, life, (e, k) => { const s = r * (0.7 + 0.3 * Math.min(1, k * 6)); m.scale.set(s, s, s); m.material.uniforms.uA.value = op * 0.55 * (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85); });
  }
  seal(at, U, r, hex, life, op = 1) {
    const m = this._take(this.seals);
    m.material.color.setHex(hex);
    const base = new THREE.Quaternion().setFromUnitVectors(Z, U), spin = new THREE.Quaternion();
    this._live(m, at.clone().addScaledVector(U, 0.07), life, (e, k, dt) => {
      spin.setFromAxisAngle(Z, k * 1.2); m.quaternion.copy(base).multiply(spin);
      m.scale.setScalar(r * (0.6 + 0.4 * Math.min(1, k * 5)));
      m.material.opacity = op * 0.9 * (k < 0.1 ? k / 0.1 : 1 - k);
    });
  }
  crack(at, U, r, life) {
    const m = this._take(this.cracks);
    m.quaternion.setFromUnitVectors(Z, U).multiply(_q.setFromAxisAngle(Z, Math.random() * 6.28));
    m.scale.setScalar(r);
    this._live(m, at.clone().addScaledVector(U, 0.04), life, (e, k) => { m.material.opacity = 0.85 * (k < 0.03 ? k / 0.03 : k > 0.7 ? (1 - k) / 0.3 : 1); });
  }
  tear(at, U, hex, op) {
    const s = this._take(this.tears);
    s.material.color.setHex(hex);
    this._live(s, at.clone().addScaledVector(U, 1.6), 1.4, (e, k) => {
      const flick = 0.75 + 0.25 * Math.sin(k * 60) * Math.sin(k * 23);
      s.scale.set(0.9 * (1 - 0.3 * k), 3.2 * (0.4 + 0.6 * Math.min(1, k * 8)), 1);
      s.material.opacity = op * flick * (k < 0.08 ? k / 0.08 : 1 - k);
    });
    // Choir sparks leaking from the rip
    for (let i = 0; i < 26; i++) this.glow.pool.add(at.x + U.x * rnd(0.4, 2.8), at.y + U.y * rnd(0.4, 2.8), at.z + U.z * rnd(0.4, 2.8), rnd(-1.2, 1.2), rnd(-1.2, 1.2), rnd(-1.2, 1.2), rnd(0.6, 1.3), 0.12, 0x9d4dff, 0.9, 1.6, -0.05);
  }
  bloom(at, hex, size, op) {
    const s = this._take(this.blooms);
    s.material.color.setHex(hex);
    this._live(s, at, 0.7, (e, k) => { s.scale.setScalar(size * (0.6 + 0.8 * k)); s.material.opacity = op * (1 - k) * (1 - k); });
  }
  lightning(at, U, hex) {
    const m = this._take(this.bolts);
    m.material.color.setHex(hex);
    const top = at.clone().addScaledVector(U, 70).addScaledVector(_v.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize(), 12);
    const pts = new Float64Array(14 * 3);
    for (let i = 0; i < 14; i++) {
      const k = i / 13, j = i === 0 || i === 13 ? 0 : 2.2;
      pts[i * 3] = top.x + (at.x - top.x) * k + rnd(-j, j); pts[i * 3 + 1] = top.y + (at.y - top.y) * k + rnd(-j, j); pts[i * 3 + 2] = top.z + (at.z - top.z) * k + rnd(-j, j);
    }
    const rel = new Float32Array(14 * 3), rib = m.userData.ribbon || (m.userData.ribbon = this._ribbonOf(m));
    this._live(m, at, 0.35, () => {
      for (let i = 0; i < 14; i++) { rel[i * 3] = pts[i * 3] - this.eye.x; rel[i * 3 + 1] = pts[i * 3 + 1] - this.eye.y; rel[i * 3 + 2] = pts[i * 3 + 2] - this.eye.z; }
      rib.set(rel, 14, 0.35, false, null);
      m.position.set(0, 0, 0);
      m.material.opacity = Math.random() < 0.3 ? 0.25 : 1;
    });
    m.userData.eyeFixed = true;
  }
  _ribbonOf(mesh) {
    // the pooled bolt meshes were made by Ribbon: rebuild a setter around their geometry
    const r = Object.create(Ribbon.prototype);
    r.max = 14; r.attr = mesh.geometry.getAttribute('position'); r.mesh = mesh;
    return r;
  }
  _light() {
    if (!this.light) { this.light = new THREE.PointLight(0xffffff, 0, 30, 1.6); this.root.add(this.light); }
    return this.light;
  }
  flash(at, hex, intensity, dur) {
    this._light();
    this.flashPos.copy(at); this.flashT = 0; this.flashDur = dur; this.flashI = intensity * 20;
    this.light.color.setHex(hex);
  }
  // A witchlight orb (replaces cantfx's light-per-orb; the one shared light follows the newest).
  orb(at, hex, life) {
    this._light();
    const o = this._take(this.orbs);
    o.material.color.setHex(hex);
    o.scale.setScalar(1.3);
    const e = this._live(o, at, life, (e, k) => {
      o.material.opacity = 0.85 * (k > 1 - 3 / life ? (1 - k) * life / 3 : Math.min(1, k * life * 2));
      o.children[0].material.opacity = o.material.opacity;
      e.bob = Math.sin(e.age * 2.6) * 0.14;
    });
    e.hex = hex; e.isOrb = true;
    this.liveOrbs.push(e);
    return e;
  }

  // ---------------------------------------------------------------- each frame
  // eye: the player's position (world); U, F, Rt: the view's frame (eye-relative = world dirs).
  update(dt, eye, U, F, Rt) {
    const t0 = performance.now();
    this.eye.copy(eye);
    if (this.camera) this.uScale.value = (typeof innerHeight !== 'undefined' ? innerHeight : 800) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    // live parts
    for (let i = this.live.length - 1; i >= 0; i--) {
      const e = this.live[i];
      e.age += dt;
      if (e.age < 0) continue;
      e.obj.visible = true;
      const k = e.age / e.life;
      if (k >= 1) { e.obj.visible = false; e.obj.userData.busy = false; this.live.splice(i, 1); continue; }
      e.upd(e, k, dt);
      if (!e.obj.userData.eyeFixed) {
        e.obj.position.set(e.pos.x - eye.x, e.pos.y - eye.y, e.pos.z - eye.z);
        if (e.bob) e.obj.position.addScaledVector(U, e.bob);
      }
    }
    this.liveOrbs = this.liveOrbs.filter((e) => this.live.includes(e));
    // particles
    const n1 = this.glow.pool.step(dt, this.g, eye), n2 = this.dust.pool.step(dt, this.g, eye);
    this._upload(this.glow, n1); this._upload(this.dust, n2);
    // the one light: a flash, else the newest orb
    if (!this.light) { /* no cast has needed it yet */ }
    else if (this.flashT < this.flashDur) {
      this.flashT += dt;
      const k = Math.min(1, this.flashT / this.flashDur);
      this.light.position.set(this.flashPos.x - eye.x, this.flashPos.y - eye.y, this.flashPos.z - eye.z);
      this.light.intensity = this.flashI * (1 - k) * (1 - k);
      this.light.distance = 40;
    } else if (this.liveOrbs.length) {
      const o = this.liveOrbs[this.liveOrbs.length - 1];
      this.light.color.setHex(o.hex);
      this.light.position.copy(o.obj.position);
      this.light.intensity = 13 * o.obj.material.opacity;
      this.light.distance = 34;
    } else this.light.intensity = 0;
    // the hand: rises in when readied, flares on release
    this.handT += dt;
    const target = this.handOn;
    this.handA = (this.handA || 0) + (target - (this.handA || 0)) * Math.min(1, dt * 10);
    this.handBoost = Math.max(0, this.handBoost - dt * 3);
    const a = this.handA;
    if (a > 0.01 || this.handBoost > 0.01) {
      this.handRel.copy(Rt).multiplyScalar(0.30).addScaledVector(F, 0.62).addScaledVector(U, -0.27 - 0.08 * (1 - a));
      this.hand.position.copy(this.handRel); this.rune.position.copy(this.handRel);
      const pulse = 0.9 + 0.1 * Math.sin(this.handT * 6);
      this.hand.scale.setScalar((0.16 + 0.1 * this.handBoost) * pulse);
      this.rune.scale.setScalar(0.13 + 0.03 * this.handBoost);
      this.rune.material.rotation = this.handT * 1.4;
      this.hand.material.color.setHex(this.handHex); this.rune.material.color.setHex(this.handHex);
      this.hand.material.opacity = Math.min(1, 0.85 * a + this.handBoost * 0.5);
      this.rune.material.opacity = Math.min(1, 0.9 * a + this.handBoost * 0.3);
      this.hand.visible = this.rune.visible = true;
      // a few motes curling off the fingers while the Verse waits
      if (a > 0.5 && Math.random() < dt * 30) {
        const w = _v.copy(this.handRel).add(eye);
        this.glow.pool.add(w.x, w.y, w.z, U.x * 0.4 + rnd(-0.1, 0.1), U.y * 0.4 + rnd(-0.1, 0.1), U.z * 0.4 + rnd(-0.1, 0.1), rnd(0.3, 0.6), 0.025, this.handHex, 0.8, 1, 0);
      }
    } else this.hand.visible = this.rune.visible = false;
    this.ms = performance.now() - t0;
  }

  _upload(P, n) {
    P.mesh.geometry.setDrawRange(0, n);
    if (n) {
      P.aPos.needsUpdate = true; P.aCol.needsUpdate = true; P.aSize.needsUpdate = true;
      // upload only the live part of each buffer
      if (P.aPos.addUpdateRange) {
        P.aPos.clearUpdateRanges(); P.aPos.addUpdateRange(0, n * 3);
        P.aCol.clearUpdateRanges(); P.aCol.addUpdateRange(0, n * 4);
        P.aSize.clearUpdateRanges(); P.aSize.addUpdateRange(0, n);
      }
    }
  }

  // The hand's world position now.
  handWorld(out) { return out.copy(this.handRel).add(this.eye); }
}
