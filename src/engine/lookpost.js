// LOOK (slice 4, LOOK.md): the camera's last stage, over the whole picture.
//
// renderpipe.js draws the scene into its off-screen target as before (each
// material already did the eye's exposure and the tone curve, materials.js
// AP_TONE); on the Medium and High presets this module then draws it to the
// screen through a short chain of full-screen passes instead of the plain copy:
//
//   1. ambient occlusion (High only): at half resolution, from the depth buffer
//      (reversed float depth, renderpipe.js), 8 samples in a spiral round each
//      pixel within half a metre (the Alchemy estimator), faded out by 90 m and
//      softened by the bilinear upsample. Contact shade where stones meet the
//      ground, under eaves, in the corners of dungeon halls;
//   2. bloom (Medium: 4 halvings, High: 6): what is brighter than the grade's
//      threshold (spells, embers, the Eye, the sun's disc; on High the scene is
//      a float target, so those can be far brighter than white) is blurred by a
//      dual-filter pyramid (Kawase down, tent up, each level added back);
//   3. the composite: occlusion, bloom, a soft roll-off of what is brighter than
//      white, then the grade on the screen's colour (lift, gamma, gain,
//      saturation, contrast: lookmath.js GRADES, blended per situation by
//      look.js), the vignette, film grain and a dither (no banding in the dark).
//
// Cost on the GPU: about 0.25 ms (Medium) to 0.6 ms (High) at 2560 x 1440 on
// an RTX 4060 Ti class card (a dozen cheap full-screen passes, most at half
// resolution or less). On the CPU: a dozen draw calls, no allocation per frame.

import * as THREE from 'three';

const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.5, 1.0); }';
const COMMON = /* glsl */`
varying vec2 vUv;
vec3 lkDec(vec3 c) { c = max(c, 0.0); return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
vec3 lkEnc(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
float lkLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float lkIGN(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

// bright pass: the scene (screen colour, sRGB-encoded) to half resolution, linear,
// with the soft threshold (lookmath.js bloomShare) and Karis's weighting (a lone
// very bright pixel does not flicker the whole glow)
const PRE_FS = COMMON + /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uTexel;     // the source's texel
uniform vec2 uThr;       // threshold, knee (linear)
vec3 lkPick(vec2 uv) {
  vec3 c = lkDec(texture2D(tSrc, uv).rgb);
  float l = lkLum(c), k = max(uThr.y, 1e-4);
  float soft = clamp(l - uThr.x + k, 0.0, 2.0 * k);
  soft = soft * soft / (4.0 * k + 1e-5);
  float share = max(soft, l - uThr.x) / max(l, 1e-5);
  return c * share;
}
void main() {
  vec2 o = uTexel;
  vec3 a = lkPick(vUv + vec2(-o.x, -o.y)), b = lkPick(vUv + vec2(o.x, -o.y));
  vec3 c = lkPick(vUv + vec2(-o.x, o.y)), d = lkPick(vUv + vec2(o.x, o.y));
  float wa = 1.0 / (1.0 + lkLum(a)), wb = 1.0 / (1.0 + lkLum(b)), wc = 1.0 / (1.0 + lkLum(c)), wd = 1.0 / (1.0 + lkLum(d));
  gl_FragColor = vec4((a * wa + b * wb + c * wc + d * wd) / (wa + wb + wc + wd), 1.0);
}`;
// one halving (Kawase's dual filter, down)
const DOWN_FS = COMMON + /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uTexel;
void main() {
  vec2 o = uTexel;
  vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
  s += texture2D(tSrc, vUv - o).rgb + texture2D(tSrc, vUv + o).rgb;
  s += texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb + texture2D(tSrc, vUv - vec2(o.x, -o.y)).rgb;
  gl_FragColor = vec4(s * 0.125, 1.0);
}`;
// one doubling (tent), added onto the level above it, times the spread
const UP_FS = COMMON + /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uSpread;
void main() {
  vec2 o = uTexel;
  vec3 s = texture2D(tSrc, vUv + vec2(-2.0 * o.x, 0.0)).rgb + texture2D(tSrc, vUv + vec2(2.0 * o.x, 0.0)).rgb;
  s += texture2D(tSrc, vUv + vec2(0.0, 2.0 * o.y)).rgb + texture2D(tSrc, vUv + vec2(0.0, -2.0 * o.y)).rgb;
  s += (texture2D(tSrc, vUv + vec2(-o.x, o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, o.y)).rgb
      + texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb + texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb) * 2.0;
  gl_FragColor = vec4(s * (uSpread / 12.0), 1.0);
}`;
// ambient occlusion from the reversed float depth (renderpipe.js: near = 1, far = 0)
const AO_FS = COMMON + /* glsl */`
uniform sampler2D tDepth;
uniform vec4 uCam;   // near, far, tan(half vertical fov), aspect
uniform vec4 uAO;    // radius (m), strength, fade-out distance (m), source texel height
float lkZ(vec2 uv) { float d = texture2D(tDepth, uv).r; return uCam.x * uCam.y / ((uCam.y - uCam.x) * d + uCam.x); }
vec3 lkP(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0) * vec2(uCam.z * uCam.w, uCam.z) * z, -z); }
void main() {
  float d0 = texture2D(tDepth, vUv).r;
  if (d0 <= 1e-7) { gl_FragColor = vec4(1.0); return; }    // the sky
  float z = lkZ(vUv);
  if (z > uAO.z) { gl_FragColor = vec4(1.0); return; }
  vec3 P = lkP(vUv, z);
  vec2 t = vec2(uAO.w / uCam.w, uAO.w);
  vec3 pr = lkP(vUv + vec2(t.x, 0.0), lkZ(vUv + vec2(t.x, 0.0))), pl = lkP(vUv - vec2(t.x, 0.0), lkZ(vUv - vec2(t.x, 0.0)));
  vec3 pu = lkP(vUv + vec2(0.0, t.y), lkZ(vUv + vec2(0.0, t.y))), pd = lkP(vUv - vec2(0.0, t.y), lkZ(vUv - vec2(0.0, t.y)));
  vec3 dx = abs(pr.z - P.z) < abs(P.z - pl.z) ? pr - P : P - pl;
  vec3 dy = abs(pu.z - P.z) < abs(P.z - pd.z) ? pu - P : P - pd;
  vec3 N = normalize(cross(dx, dy));
  if (dot(N, P) > 0.0) N = -N;                               // facing the eye
  float r = uAO.x, rUv = r / (2.0 * z * uCam.z);             // the radius on screen (uv height)
  if (rUv < 1.5 * uAO.w) { gl_FragColor = vec4(1.0); return; }   // smaller than a pixel: nothing to find
  float ang = lkIGN(gl_FragCoord.xy) * 6.2831853, sum = 0.0;
  for (int i = 0; i < 8; i++) {
    float fi = (float(i) + 0.5) / 8.0, a = ang + float(i) * 2.3999632;
    vec2 suv = vUv + vec2(cos(a) / uCam.w, sin(a)) * rUv * sqrt(fi);
    vec3 v = lkP(suv, lkZ(suv)) - P;
    float vv = dot(v, v);
    sum += max(0.0, dot(v, N) - 0.004 * z) / (vv + 0.02) * (1.0 - smoothstep(r * r, 4.0 * r * r, vv));
  }
  float ao = clamp(1.0 - uAO.y * sum * r / 8.0, 0.0, 1.0);
  ao = mix(ao, 1.0, smoothstep(uAO.z * 0.6, uAO.z, z));
  gl_FragColor = vec4(ao, ao, ao, 1.0);
}`;
// everything together, to the screen
const COMP_FS = COMMON + /* glsl */`
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform sampler2D tAO;
uniform vec4 uG[4];      // the grade (lookmath.js GRADE layout)
uniform vec4 uOn;        // bloom, occlusion, grain, vignette: on (1) or off (0)
uniform vec4 uScr;       // width, height, time (s), aspect
uniform vec2 uAOTexel;
void main() {
  vec3 c = lkDec(texture2D(tScene, vUv).rgb);
  if (uOn.y > 0.5) {
    vec2 o = uAOTexel * 0.75;
    float ao = 0.25 * (texture2D(tAO, vUv + vec2(o.x, o.y)).r + texture2D(tAO, vUv + vec2(-o.x, o.y)).r
                     + texture2D(tAO, vUv + vec2(o.x, -o.y)).r + texture2D(tAO, vUv + vec2(-o.x, -o.y)).r);
    c *= ao;
  }
  if (uOn.x > 0.5) c += texture2D(tBloom, vUv).rgb * uG[3].y;
  // brighter than white rolls off smoothly (lookmath.js softClip), keeping its hue,
  // and whitens a little when it is very bright (a fire's core, the sun)
  float m = max(max(c.r, c.g), c.b);
  if (m > 0.8) {
    float sm = 0.8 + 0.2 * (1.0 - exp(-(m - 0.8) / 0.2));
    c = mix(c * (sm / m), vec3(sm), 0.5 * smoothstep(1.0, 6.0, m));
  }
  vec3 d = lkEnc(c);
  // the grade, on the screen's colour
  vec3 lift = uG[0].xyz, gam = vec3(uG[0].w, uG[1].x, uG[1].y), gain = vec3(uG[1].z, uG[1].w, uG[2].x);
  d = d * gain + lift * (1.0 - d);
  d = pow(max(d, 0.0), 1.0 / max(gam, vec3(0.2)));
  float L = lkLum(d);
  d = mix(vec3(L), d, uG[2].y);
  d = (d - 0.42) * uG[2].z + 0.42;
  // vignette: the corners darken, more in dark and close places (the grade says how much)
  if (uOn.w > 0.5) {
    vec2 q = (vUv - 0.5) * vec2(uScr.w, 1.0);
    float r = length(q) / (0.5 * length(vec2(uScr.w, 1.0)));
    d *= 1.0 - uG[2].w * smoothstep(0.35, 1.1, r);
  }
  // film grain: strongest in the mid-tones, moving each frame
  if (uOn.z > 0.5) {
    float g = lkIGN(gl_FragCoord.xy + vec2(fract(uScr.z * 7.13) * 113.0, fract(uScr.z * 3.71) * 71.0));
    d += (g - 0.5) * uG[3].x * (0.35 + 1.3 * L * (1.0 - L));
  }
  d += (lkIGN(gl_FragCoord.xy * 1.37) - 0.5) / 255.0;   // dither
  gl_FragColor = vec4(clamp(d, 0.0, 1.0), 1.0);
}`;

function fsMat(fs, uniforms, extra = {}) {
  return new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: fs, depthTest: false, depthWrite: false, toneMapped: false, fog: false, ...extra });
}
function target(w, h, type = THREE.HalfFloatType) {
  const t = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
    type, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  t.texture.colorSpace = THREE.NoColorSpace;
  return t;
}

export class LookPost {
  constructor(renderer) {
    this.r = renderer;
    this.on = { bloom: 0, ao: false, grain: true, vignette: true };
    this.grade = new Float32Array(16);           // look.js keeps it current (lookmath.js GRADE layout)
    this.grade.set([0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0.16, 0.016, 0.1, 0.92, 0]);
    this.time = 0;
    this.levels = [];        // bloom pyramid
    this.ao = null;
    this.w = 0; this.h = 0;
    this.u = {
      pre: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThr: { value: new THREE.Vector2(0.92, 0.3) } },
      down: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } },
      up: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uSpread: { value: 0.75 } },
      ao: { tDepth: { value: null }, uCam: { value: new THREE.Vector4(0.2, 5e7, 0.6, 1.78) }, uAO: { value: new THREE.Vector4(0.5, 1.1, 90, 0.001) } },
      comp: { tScene: { value: null }, tBloom: { value: null }, tAO: { value: null }, uG: { value: this.grade },
        uOn: { value: new THREE.Vector4() }, uScr: { value: new THREE.Vector4(1, 1, 0, 1) }, uAOTexel: { value: new THREE.Vector2() } },
    };
    this.m = {
      pre: fsMat(PRE_FS, this.u.pre), down: fsMat(DOWN_FS, this.u.down),
      up: fsMat(UP_FS, this.u.up, { blending: THREE.AdditiveBlending, transparent: true }),
      ao: fsMat(AO_FS, this.u.ao), comp: fsMat(COMP_FS, this.u.comp),
    };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.mesh = new THREE.Mesh(g, this.m.comp);
    this.mesh.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.mesh);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.passes = 0;   // full-screen passes in the last frame (F3)
  }

  // { bloom: levels (0 = off), ao, grain, vignette }
  setSwitches(sw) {
    this.on.bloom = Math.max(0, Math.min(7, sw.bloom | 0));
    this.on.ao = !!sw.ao; this.on.grain = !!sw.grain; this.on.vignette = !!sw.vignette;
    this.w = 0;   // targets remade at the next frame's size
  }

  resize(w, h) {
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    for (const t of this.levels) t.dispose();
    this.levels.length = 0;
    let lw = w, lh = h;
    for (let i = 0; i < this.on.bloom; i++) {
      lw = Math.max(1, lw >> 1); lh = Math.max(1, lh >> 1);
      this.levels.push(target(lw, lh));
      if (lw <= 2 || lh <= 2) break;
    }
    if (this.ao) { this.ao.dispose(); this.ao = null; }
    if (this.on.ao) this.ao = target(Math.max(1, w >> 1), Math.max(1, h >> 1), THREE.UnsignedByteType);
  }

  pass(mat, out) {
    this.mesh.material = mat;
    this.r.setRenderTarget(out);
    this.r.render(this.scene, this.cam);
    this.passes++;
  }

  // src: the scene's colour (renderpipe.js's target, resolved); depth: its depth
  // texture or null; camera: the scene's camera; dt: seconds since the last frame.
  // Draws to the screen (or to out).
  render(src, depth, camera, dt = 1 / 60, out = null) {
    const r = this.r, w = src.image.width, h = src.image.height;
    this.resize(w, h);
    this.passes = 0;
    this.time = (this.time + dt) % 1000;
    const prevClear = r.autoClear;
    const U = this.u, G = this.grade;
    // 1. occlusion
    const doAO = this.on.ao && depth && this.ao;
    if (doAO) {
      U.ao.tDepth.value = depth;
      U.ao.uCam.value.set(camera.near, camera.far, Math.tan(camera.fov * Math.PI / 360) / (camera.zoom || 1), camera.aspect);
      U.ao.uAO.value.w = 1 / h;
      this.pass(this.m.ao, this.ao);
    }
    // 2. bloom
    const L = this.levels, doBloom = this.on.bloom > 0 && L.length > 0 && G[13] > 0.001;
    if (doBloom) {
      U.pre.tSrc.value = src; U.pre.uTexel.value.set(0.5 / w, 0.5 / h); U.pre.uThr.value.set(G[14], 0.35);
      this.pass(this.m.pre, L[0]);
      for (let i = 1; i < L.length; i++) {
        U.down.tSrc.value = L[i - 1].texture; U.down.uTexel.value.set(1 / L[i - 1].width, 1 / L[i - 1].height);
        this.pass(this.m.down, L[i]);
      }
      r.autoClear = false;
      for (let i = L.length - 2; i >= 0; i--) {
        U.up.tSrc.value = L[i + 1].texture; U.up.uTexel.value.set(0.5 / L[i + 1].width, 0.5 / L[i + 1].height);
        this.pass(this.m.up, L[i]);
      }
      r.autoClear = prevClear;
    }
    // 3. the composite
    const C = U.comp;
    C.tScene.value = src;
    C.tBloom.value = doBloom ? L[0].texture : null;
    C.tAO.value = doAO ? this.ao.texture : null;
    C.uOn.value.set(doBloom ? 1 : 0, doAO ? 1 : 0, this.on.grain ? 1 : 0, this.on.vignette ? 1 : 0);
    C.uScr.value.set(w, h, this.time, w / Math.max(1, h));
    if (doAO) C.uAOTexel.value.set(1 / this.ao.width, 1 / this.ao.height);
    this.pass(this.m.comp, out);
  }

  dispose() {
    for (const t of this.levels) t.dispose();
    if (this.ao) this.ao.dispose();
    for (const k in this.m) this.m[k].dispose();
    this.mesh.geometry.dispose();
  }
}
