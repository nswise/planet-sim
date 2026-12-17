// Ithrax, the ringed giant in the Watched sky: a dome round the camera, drawn
// just after the look specialist's sky dome (and the stars) and before the
// ground, which hides it wherever land or sea is in front. Everything is
// worked out per pixel from directions, so nothing large sits in float32.
// Lore: LORE.md sections 2, 3 and 5; the look and its cost: GIANT.md.
//
// What it shows:
// - the disc (18.9 degrees across) in dark, turbulent bands of bruised
//   charcoal, deep ochre and abyssal indigo, domain-warped into curls and
//   churning over minutes (two cross-faded flow layers, giantlook.js);
// - storm eyes and chains of small shadowed vortices along two belts;
// - the Eye of Ithrax: one large, perfectly round, black storm with a red-ochre
//   iris of churning cloud and a pupil that breathes and dilates; it keeps
//   coming back to face the moon, and in the Wink cloud lids slide over it;
// - deep lightning: clusters of flashes crawling along a band, lighting the
//   cloud from below (bright on the night side, faint by day), and the sickly
//   glow of the deep (Oumbra) on the night side;
// - now and then, huge dark shapes moving under the upper haze (a deeper,
//   slower layer, only hinted);
// - its phase, lit by the real sun direction, with the rings' shadow on it and
//   the moon's own small shadow when it falls there;
// - the rings (Ossuar's bones): bone and ash ringlets with sharp gaps, clumps,
//   dark spokes that come and go, a dusty glow of giantlight and of sunlight
//   scattered forward through them; in the giant's shadow where it falls;
// - in the Wink (blood-eclipse): the giant's air, lit from behind, as a thick
//   red-amber ring round its black disc.
// It also owns the stars (starfield.js) and ringfall meteors (ringfall.js).
// Quality: #giantq=0|1|2 in the address or window.__giantQuality(q).
// Its light on the ground is the look specialist's giantLight (main.js);
// winkGround() below deepens the Wink there.

import * as THREE from 'three';
import { atmosphere } from './materials.js';
import { GIANT_R, RING_IN, RING_OUT, giantPhaseLight } from './sky.js';
import { MOON_RADIUS_KM } from '../environment.js';
import {
  EYE_RADIUS, FLOW_MIN, CHURN, eyeCentre, winkLid, pupil, flowLayers, phaseAngle, deepShapeVisibility,
  winkPull, WINK_GIANT, WINK_HEMI, WINK_RED,
} from './giantlook.js';
import { Starfield } from './starfield.js';
import { Ringfall } from './ringfall.js';

const vert = /* glsl */`
varying vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.9999; }`;

export const frag = /* glsl */`
uniform vec3 uG, uSun, uRingN, uMoonC, uUp, uEyeC;
uniform float uDg, uRin, uRout, uMoonR, uRot, uReal, uDay, uAir, uEcl, uView, uQ;
uniform float uFA, uFB, uSA, uSB, uFlowMin, uChurn;      // flow layers: ages (0..1), seeds
uniform float uEyeR, uLid, uPupil;                       // the Eye
uniform float uDeepP, uDeepVis, uSpokeP, uSpokeVis, uCorot, uGL;
uniform vec4 apD;
varying vec3 vDir;
int OCT;                                                // noise octaves: 3, 4 or 5 by quality
float h13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vn(vec3 p) {
  vec3 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1, 0, 0)), u.x), mix(h13(i + vec3(0, 1, 0)), h13(i + vec3(1, 1, 0)), u.x), u.y),
             mix(mix(h13(i + vec3(0, 0, 1)), h13(i + vec3(1, 0, 1)), u.x), mix(h13(i + vec3(0, 1, 1)), h13(i + vec3(1, 1, 1)), u.x), u.y), u.z);
}
// fractal noise, n octaves (at most 5), normalised to 0..1
float fbm(vec3 p, int n) {
  float s = 0.0, a = 0.5, w = 0.0;
  for (int k = 0; k < 5; k++) { if (k >= n) break; s += a * vn(p); w += a; p = p * 2.07 + 11.3; a *= 0.5; }
  return s / w;
}
vec3 rotAbout(vec3 v, vec3 k, float a) { return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a)); }
const float PI = 3.14159265;

// Storms wind the cloud round them. Positions move continuously with uRot;
// the spin inside each storm is bounded by the flow layer's age, so it never
// winds up into noise. Returns the wound direction; storm: how dark the
// storm cores and vortex chains are here.
vec3 swirl(vec3 n, float age, out float storm) {
  storm = 0.0;
  // five large storm eyes
  for (int k = 0; k < 5; k++) {
    float fk = float(k);
    float la = (fk - 2.0) * 0.38 + 0.11 * sin(fk * 3.7) + 0.05, lo = fk * 1.9 + uRot * (0.12 + 0.05 * fk);
    vec3 c = vec3(cos(la) * cos(lo), cos(la) * sin(lo), sin(la));
    float r = 0.07 + 0.04 * fract(fk * 0.618);
    float cd = dot(n, c);
    if (cd > cos(r)) {
      float d = acos(min(cd, 1.0)) / r, w = (1.0 - d) * (1.0 - d);
      n = rotAbout(n, c, sign(la + 0.001) * (4.0 + 0.08 * age) * w);
      storm = max(storm, smoothstep(0.55, 0.0, d));
    }
  }
  // two chains of small vortices (von Karman streets) along the dark belts:
  // 20 to a belt, alternately a little north and south, turning in turn
  float lon = atan(n.y, n.x), lat = asin(clamp(n.z, -1.0, 1.0));
  for (int j = 0; j < 2; j++) {
    float L = j == 0 ? 0.34 : -0.52, S = 2.0 * PI / 20.0;
    if (abs(lat - L) > 0.12) continue;
    float drift = uRot * (j == 0 ? 0.05 : -0.035);
    float i = floor((lon - drift) / S + 0.5);
    float par = mod(i, 2.0) * 2.0 - 1.0;
    float clo = i * S + drift, cla = L + 0.035 * par;
    vec3 c = vec3(cos(cla) * cos(clo), cos(cla) * sin(clo), sin(cla));
    float r = 0.045, cd = dot(n, c);
    if (cd > cos(r)) {
      float d = acos(min(cd, 1.0)) / r, w = (1.0 - d) * (1.0 - d);
      n = rotAbout(n, c, par * (3.0 + 0.1 * age) * w);
      storm = max(storm, 0.8 * smoothstep(0.7, 0.05, d));
    }
  }
  // the Eye winds the bands round it into a slow spiral
  float ce = dot(n, uEyeC), re = uEyeR * 1.6;
  if (ce > cos(re)) {
    float d = acos(min(ce, 1.0)) / re, w = (1.0 - d) * (1.0 - d);
    n = rotAbout(n, uEyeC, -(3.5 + 0.05 * age) * w);
  }
  return n;
}
// One flow layer: the cloud field advected along the jets for 'age' minutes.
// Returns the cloud's density; wv: the warp (for the bands), st: storm darkness.
float cloudLayer(vec3 n0, float age, float seed, out float wv, out float st) {
  vec3 n = swirl(n0, age, st);
  float lat = asin(clamp(n.z, -1.0, 1.0));
  float jet = sin(lat * 9.0) * 0.5 + sin(lat * 23.0) * 0.2 + 0.12 * sin(lat * 3.0);
  float a = jet * age * uChurn, ca = cos(a), sa = sin(a);
  vec3 m = vec3(n.x * ca - n.y * sa, n.x * sa + n.y * ca, n.z);
  vec3 q = vec3(m.xy * 3.0, lat * 14.0) + seed;
  // a first warp, then the field sampled through it: curls and folds
  wv = fbm(q * vec3(1.0, 1.0, 0.6), OCT - 1) - 0.5;
  vec3 q2 = q * vec3(2.3, 2.3, 1.2) + vec3(wv * 3.2, -wv * 2.4, wv * 1.7);
  return fbm(q2, OCT);
}
// the Eye's iris: churning cloud in rings, turning as a whole with the layer's age
float irisLayer(vec2 xy, float age, float seed) {
  float a = -age * 0.07, ca = cos(a), sa = sin(a);
  vec2 r = vec2(xy.x * ca - xy.y * sa, xy.x * sa + xy.y * ca);
  float rho = length(r);
  vec2 dir = r / max(rho, 1e-3);
  float fib = vn(vec3(dir * 9.0, rho * 2.5 + seed));                       // radial fibres
  float ch = fbm(vec3(r * 4.5, rho * 6.0 + seed * 0.7), OCT - 2);          // churning lumps
  return mix(ch, fib, 0.45);
}

// The cloud tops at a point n of the giant's unit sphere (giant frame):
// col (albedo), emit (light from inside: the Eye's ember), dens (cloud thickness).
void cloudTops(vec3 n, out vec3 col, out vec3 emit, out float dens) {
  float wvA, wvB, stA, stB;
  float fA = cloudLayer(n, uFA * uFlowMin, uSA, wvA, stA);
  float fB = cloudLayer(n, uFB * uFlowMin, uSB, wvB, stB);
  float wA = 1.0 - abs(2.0 * uFA - 1.0), wB = 1.0 - wA;
  float nrm = inversesqrt(wA * wA + wB * wB);           // keep the contrast through the fade
  float f = clamp(0.5 + ((fA - 0.5) * wA + (fB - 0.5) * wB) * nrm, 0.0, 1.0);
  float wv = (wvA * wA + wvB * wB) * nrm;
  float storm = stA * wA + stB * wB;
  float lat = asin(clamp(n.z, -1.0, 1.0));
  float b = lat * 7.0 + wv * 1.8 + 0.4 * sin(lat * 31.0 + wv * 5.0);
  float band = 0.5 + 0.5 * sin(b * PI), band2 = 0.5 + 0.5 * sin(b * 1.7 + 1.3);
  // palette: bruised charcoal, deep ochre, abyssal indigo (no calm beige)
  vec3 charcoal = vec3(0.055, 0.048, 0.058), bruise = vec3(0.085, 0.055, 0.095);
  vec3 ochre = vec3(0.36, 0.205, 0.065), ochreD = vec3(0.19, 0.10, 0.035), indigo = vec3(0.035, 0.045, 0.15);
  vec3 c = mix(charcoal, bruise, smoothstep(0.3, 0.7, band2) * 0.7);
  c = mix(c, mix(ochreD, ochre, smoothstep(0.45, 0.8, f)), smoothstep(0.4, 0.85, band) * smoothstep(0.2, 0.6, f));
  c = mix(c, indigo, smoothstep(0.6, 0.95, band2) * (0.5 + 0.5 * smoothstep(0.6, 0.3, f)));
  // turbulence: deep shadow in the troughs of the field, dull highlights on the crests
  c *= 0.45 + 1.1 * f;
  c = mix(c, ochre * 1.15, smoothstep(0.82, 0.97, f) * smoothstep(0.5, 0.9, band) * 0.25);
  // storm cores and vortex chains: shadowed, indigo-black
  c = mix(c, indigo * 0.35, storm * 0.8);
  dens = f * (0.6 + 0.4 * band);
  emit = vec3(0.0);
  // ---- the Eye of Ithrax ----
  vec3 e1 = normalize(cross(vec3(0.0, 0.0, 1.0), uEyeC)), e2 = cross(uEyeC, e1);   // east, north at the Eye
  vec2 xy = vec2(dot(n, e1), dot(n, e2)) / uEyeR;
  float de = length(xy);
  if (de < 1.6 && dot(n, uEyeC) > 0.0) {
    float iA = irisLayer(xy, uFA * uFlowMin, uSA), iB = irisLayer(xy, uFB * uFlowMin, uSB);
    float ir = clamp(0.5 + ((iA - 0.5) * wA + (iB - 0.5) * wB) * nrm, 0.0, 1.0);
    float p = uPupil * (1.0 + 0.12 * (ir - 0.5));                    // the pupil's edge is ragged cloud
    float pup = 1.0 - smoothstep(p * 0.8, p * 1.15, de);
    float iris = smoothstep(p * 0.85, p * 1.3, de) * (1.0 - smoothstep(0.78, 0.98, de + 0.06 * (ir - 0.5)));
    float collar = smoothstep(0.7, 0.92, de) * (1.0 - smoothstep(1.02, 1.5, de));
    vec3 rust = vec3(0.26, 0.055, 0.02), irisO = vec3(0.33, 0.15, 0.045);
    vec3 irisC = mix(rust, irisO, smoothstep(0.3, 0.75, ir)) * (0.45 + 0.9 * ir);
    irisC = mix(irisC, c, 0.25);                                     // still a storm: the bands show through
    vec3 eyeC = mix(c * 0.28, irisC, iris);                          // the shadowed collar round it
    eyeC = mix(eyeC, vec3(0.006, 0.005, 0.01), pup);                 // the pupil: black
    eyeC = mix(eyeC, c * 0.35, collar * (1.0 - iris) * 0.6);
    float m = 1.0 - smoothstep(1.0, 1.5, de);
    // the lids: the surrounding cloud closes over it from north and south
    float lid = 0.0;
    if (uLid > 0.001) {
      float h = (1.0 - uLid) * 1.15 * sqrt(max(1.0 - xy.x * xy.x / 1.4, 0.0));
      lid = smoothstep(h - 0.07, h + 0.07, abs(xy.y) + 0.08 * (f - 0.5));
    }
    float open = m * (1.0 - lid);
    c = mix(c, eyeC, open);
    // a dull ember deep in the iris, seen on the night side (blood-red only here and at the limb)
    emit = vec3(0.30, 0.035, 0.012) * iris * (0.4 + 0.8 * ir) * open * 0.05;
    // the lid's edge: a thin crease of brighter cloud while it closes
    c += ochre * 0.25 * lid * (1.0 - lid) * 4.0 * m * step(0.001, uLid);
  }
  col = c;
}
// ring density at radius r (giant radii): sharp gaps and ringlets (radial only:
// also used for the rings' shadow on the giant); bin: which ringlet
float ringRadial(float r, out float bin) {
  float x = (r - uRin) / (uRout - uRin);
  bin = 0.0;
  if (x < 0.0 || x > 1.0) return 0.0;
  float d = 0.3 + 0.62 * smoothstep(0.15, 0.25, x) - 0.32 * smoothstep(0.82, 1.0, x);
  // gaps with sharp edges: the great gap, and four narrow ones
  d *= 1.0 - 0.95 * (smoothstep(0.605, 0.611, x) - smoothstep(0.652, 0.658, x));
  d *= 1.0 - 0.85 * (smoothstep(0.118, 0.121, x) - smoothstep(0.128, 0.131, x));
  d *= 1.0 - 0.8 * (smoothstep(0.378, 0.38, x) - smoothstep(0.385, 0.387, x));
  d *= 1.0 - 0.9 * (smoothstep(0.866, 0.87, x) - smoothstep(0.884, 0.888, x));
  d *= 1.0 - 0.7 * (smoothstep(0.93, 0.932, x) - smoothstep(0.936, 0.938, x));
  // ringlets: some 120 bands, each of its own thickness
  bin = floor(x * 120.0);
  float rl = h13(vec3(bin, 3.0, 7.0)), fx = fract(x * 120.0);
  d *= 0.5 + 0.75 * rl * (0.8 + 0.2 * smoothstep(0.0, 0.15, fx) * smoothstep(1.0, 0.85, fx));
  d *= 0.85 + 0.15 * sin(r * 211.0) * sin(r * 37.0 + 1.0);
  d *= smoothstep(0.0, 0.02, x) * smoothstep(1.0, 0.985, x);
  return clamp(d, 0.0, 1.0);
}
void main() {
  OCT = 3 + int(clamp(uQ, 0.0, 2.0) + 0.5);
  vec3 d = normalize(vDir);
  float cosLim = cos(atan(uRout / uDg) + 0.02);
  float cg = dot(d, uG);
  float rg = asin(1.0 / uDg);
  // the eclipse's red ring of light reaches a little beyond the disc
  if (cg < min(cosLim, cos(rg * 1.35))) discard;
  vec3 Gc = uG * uDg;                          // the giant's centre, in giant radii, from the eye
  vec3 sum = vec3(0.0); float alpha = 0.0;
  // giant frame: z = spin axis (the rings' normal)
  vec3 ez = uRingN, ex = normalize(cross(ez, vec3(0.0, 1.0, 0.0) + vec3(0.3, 0.0, 0.0))), ey = cross(ez, ex);
  // ---- the disc ----
  float b = dot(d, Gc), c = dot(Gc, Gc) - 1.0, disc = b * b - c;
  float tG = 1e9;
  vec3 giantCol = vec3(0.0); float giantA = 0.0;
  if (disc > 0.0) {
    tG = b - sqrt(disc);
    vec3 P = d * tG - Gc, n = normalize(P);
    vec3 ng = vec3(dot(n, ex), dot(n, ey), dot(n, ez));
    vec3 alb, emit; float dens;
    cloudTops(ng, alb, emit, dens);
    float ndl = dot(n, uSun);
    float lit = smoothstep(-0.04, 0.12, ndl) * pow(max(ndl, 0.0) + 0.02, 0.85);
    float night = 1.0 - smoothstep(-0.1, 0.15, ndl);
    // shadows on the giant: the rings', the moon's
    float tt = -dot(P, uRingN) / dot(uSun, uRingN), bin;
    if (tt > 0.0) lit *= 1.0 - 0.8 * ringRadial(length(P + uSun * tt), bin);
    vec3 m = uMoonC - Gc - P; float along = dot(m, uSun);
    if (along > 0.0 && length(m - uSun * along) < uMoonR) lit *= 0.04;
    float mu = max(dot(n, -d), 0.0);
    // the deep: a lower level seen through the haze, with slower, larger shapes
    float deep = 0.0;
    if (uDeepVis > 0.01) {
      float cd = dot(Gc, Gc) - 0.975 * 0.975, dd = b * b - cd;
      vec3 nd = dd > 0.0 ? normalize(d * (b - sqrt(dd)) - Gc) : n;
      vec3 q = vec3(dot(nd, ex), dot(nd, ey), dot(nd, ez)) * 1.6 + vec3(2.5 * cos(uDeepP), 2.5 * sin(uDeepP), 11.0);
      float s = vn(q) * 0.7 + vn(q * 2.3 + 5.0) * 0.3;
      deep = smoothstep(0.6, 0.74, s) * uDeepVis;
    }
    float haze = 1.0 - smoothstep(0.35, 0.8, dens);              // where the upper cloud is thin
    alb *= 1.0 - 0.45 * deep * haze;
    vec3 col = alb * lit * (0.55 + 0.45 * mu) * 3.0;
    // the sickly glow of the deep on the night side, breathing slowly, and the Eye's ember
    float breathe = 0.75 + 0.25 * sin(uReal * 0.21 + dens * 6.0);
    col += vec3(0.075, 0.07, 0.022) * (0.25 + dens) * 0.035 * night * breathe * (1.0 - 0.85 * deep);
    col += emit * (0.15 + 0.85 * night);
    // ---- deep lightning: clusters of flashes crawling along a band ----
    float bolt = 0.0;
    int NB = uQ < 0.5 ? 2 : 3;
    for (int k = 0; k < 3; k++) {
      if (k >= NB) break;
      float fk = float(k), EP = 9.0;
      float tau = uReal + fk * 3.1, ep = floor(tau / EP), et = tau - ep * EP;
      if (h13(vec3(ep, fk, 1.0)) > 0.7) continue;                 // a quiet spell
      float la = (h13(vec3(ep, fk, 2.0)) - 0.5) * 1.3, lo = h13(vec3(ep, fk, 3.0)) * 6.2832;
      float dir = h13(vec3(ep, fk, 4.0)) < 0.5 ? -1.0 : 1.0;
      float j = floor(et * 7.0), on = step(0.5, h13(vec3(ep, fk, j + 10.0)));
      float pulse = on * exp(-fract(et * 7.0) * 4.0) * (0.5 + h13(vec3(ep, j, fk)));
      float flo = lo + dir * et * 0.011 + (h13(vec3(j, ep, fk + 5.0)) - 0.5) * 0.05;
      float fla = la + (h13(vec3(j, ep, fk + 9.0)) - 0.5) * 0.03;
      vec3 cF = vec3(cos(fla) * cos(flo), cos(fla) * sin(flo), sin(fla));
      float dd = 1.0 - dot(ng, cF);                               // about angle^2 / 2
      bolt += pulse * (exp(-dd / 0.004) + 0.6 * exp(-dd / 0.0002));  // a glow 5,000 km wide round a bright core
    }
    // light through the cloud's volume: brighter where the cloud is thick, dimmed by the shapes below
    vec3 boltC = mix(vec3(0.75, 0.72, 0.95), vec3(0.95, 0.75, 0.5), dens);
    col += boltC * bolt * (0.35 + 0.9 * dens) * (1.0 - 0.8 * deep) * mix(0.22, 0.04, smoothstep(0.0, 0.3, lit));
    // and the old faint flicker everywhere on the night side
    if (ndl < 0.05) {
      vec2 g = vec2(atan(ng.y, ng.x), asin(ng.z)) * vec2(14.0, 18.0);
      vec2 cell = floor(g), f = fract(g) - 0.5;
      float on = step(0.985, h13(vec3(cell, floor(uReal * 5.0 + h13(vec3(cell, 7.0)) * 9.0))));
      col += on * vec3(0.55, 0.65, 1.0) * exp(-dot(f, f) * 9.0) * 0.08 * (1.0 - smoothstep(0.85, 1.0, abs(ng.z)));
    }
    giantCol = col; giantA = 1.0;
  }
  // ---- the rings: Ossuar's bones ----
  vec3 ringCol = vec3(0.0); float ringA = 0.0; float tR = 1e9;
  float dn = dot(d, uRingN);
  if (abs(dn) > 1e-5) {
    tR = dot(Gc, uRingN) / dn;
    if (tR > 0.0) {
      vec3 Q = d * tR - Gc; float rq = length(Q), bin;
      float den = ringRadial(rq, bin);
      if (den > 0.0) {
        // clumps: each ringlet turns rigidly, inner ones faster (Kepler: rate ~ r^-1.5), so they
        // never smear; a whole number of turns per uCorot cycle, so its wrap is seamless
        float phi = atan(dot(Q, ey), dot(Q, ex));
        float turns = floor(4.2 / pow(rq, 1.5)) + 1.0;
        float ph = phi + 6.2832 * fract(uCorot * turns + h13(vec3(bin, 1.0, 2.0)));
        float clump = vn(vec3(cos(ph) * rq * 22.0, sin(ph) * rq * 22.0, bin * 0.37));
        den *= 0.6 + 0.65 * clump;
        // spokes: dark radial wedges in the middle rings, turning with the field, coming and going
        float x = (rq - uRin) / (uRout - uRin);
        float spk = 0.0;
        if (uSpokeVis > 0.01 && x > 0.2 && x < 0.62) {
          float ps = phi + 6.2832 * uCorot;
          vec3 sq = vec3(cos(ps) * 9.0, sin(ps) * 9.0, rq * 1.2) + vec3(1.5 * cos(uSpokeP), 1.5 * sin(uSpokeP), 0.0);
          spk = smoothstep(0.66, 0.8, vn(sq)) * smoothstep(0.2, 0.3, x) * smoothstep(0.62, 0.5, x) * uSpokeVis;
        }
        // in the giant's shadow?
        float bb = dot(Q, uSun), cc = dot(Q, Q) - 1.0;
        float shade = (bb < 0.0 && bb * bb - cc > 0.0) ? 0.03 : 1.0;
        float sunOn = pow(abs(dot(uSun, uRingN)), 0.4);
        float bone = h13(vec3(bin, 5.0, 1.0));
        vec3 tint = mix(vec3(0.36, 0.35, 0.34), vec3(0.62, 0.57, 0.47), smoothstep(0.25, 0.75, bone));   // ash .. bone
        float fwd = pow(max(dot(d, uSun), 0.0), 8.0);              // dust scatters sunlight forward
        ringCol = tint * (0.9 + 0.2 * sin(rq * 40.0)) * 1.65 * sunOn * shade * (1.0 - 0.55 * spk);
        ringCol += vec3(0.9, 0.62, 0.38) * fwd * 2.2 * (1.0 - den) * shade * (1.0 + 0.8 * spk);
        // a faint dusty glow of the giant's own light through them
        ringCol += vec3(0.30, 0.19, 0.09) * 0.12 * uGL * (1.0 - 0.6 * den) / (rq * rq);
        ringA = den * 0.9;
      } else tR = 1e9;
    }
  }
  // put them together, nearer one in front
  if (tR < tG) { sum = ringCol * ringA + giantCol * (1.0 - ringA); alpha = ringA + giantA * (1.0 - ringA); }
  else { sum = giantCol + ringCol * ringA * (1.0 - giantA); alpha = giantA + ringA * (1.0 - giantA); }
  // the Wink: sunlight bent through the giant's air, a thick red-amber ring at its edge,
  // amber at the limb and blood-red further out, broken by the clouds in the limb
  if (uEcl > 0.0) {
    float rho = acos(clamp(cg, -1.0, 1.0)) / rg;
    vec3 side = normalize(d - uG * cg + vec3(1e-6));
    float brk = 0.7 + 0.6 * vn(side * 18.0);
    float core = exp(-pow((rho - 1.0) / 0.045, 2.0));
    float tail = exp(-max(rho - 1.0, 0.0) / 0.1) * step(1.0, rho);
    vec3 hc = mix(vec3(1.0, 0.45, 0.09), vec3(0.75, 0.07, 0.03), smoothstep(0.995, 1.12, rho));
    float halo = (core * 1.1 + 0.55 * tail) * brk;
    sum += hc * halo * uEcl * 1.8;
    alpha = max(alpha, min(1.0, halo * uEcl));
  }
  // through our own air: dimmed and veiled by the daylit sky in front
  float el = dot(d, uUp);
  float T = mix(1.0, exp(-0.18 / max(el + 0.03, 0.02)), uAir);
  sum *= T;
  alpha *= 1.0 - 0.8 * uDay * uAir;
  // the camera: the eye adapts less to this bright, small thing than to the whole night
  sum *= pow(max(apD.x, 1e-3), 0.3) * uView;
  float l = dot(sum, vec3(0.2126, 0.7152, 0.0722));
  sum = mix(vec3(l), sum, 0.85);
  vec3 k = max(sum - 0.75, 0.0);
  sum = min(sum, 0.75) + k / (1.0 + k * 1.6);
  gl_FragColor = vec4(sum, alpha);
  #include <colorspace_fragment>
}`;

// The quality knob: 2 high (5 octaves), 1 medium (4), 0 low (3, two lightning clusters).
const hp = typeof location !== 'undefined' ? new URLSearchParams(location.hash.slice(1)) : null;
let QUALITY = hp && hp.has('giantq') ? Math.max(0, Math.min(2, Math.round(+hp.get('giantq')) || 0)) : 2;

export class Giant {
  constructor(scene, seed = 'Talveno') {
    this.seed = seed;
    this.u = {
      uG: { value: new THREE.Vector3(1, 0, 0) }, uSun: { value: new THREE.Vector3(1, 0, 0) }, uRingN: { value: new THREE.Vector3(0, 1, 0) },
      uMoonC: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uEyeC: { value: new THREE.Vector3(1, 0, 0) },
      uDg: { value: 6.1 }, uRin: { value: RING_IN / GIANT_R }, uRout: { value: RING_OUT / GIANT_R }, uMoonR: { value: (MOON_RADIUS_KM * 1000) / GIANT_R },
      uRot: { value: 0 }, uReal: { value: 0 }, uDay: { value: 0 }, uAir: { value: 1 }, uEcl: { value: 0 }, uView: { value: 1 }, uQ: { value: QUALITY },
      uFA: { value: 0 }, uFB: { value: 0.5 }, uSA: { value: 0 }, uSB: { value: 3 }, uFlowMin: { value: FLOW_MIN }, uChurn: { value: CHURN },
      uEyeR: { value: EYE_RADIUS }, uLid: { value: 0 }, uPupil: { value: 0.3 },
      uDeepP: { value: 0 }, uDeepVis: { value: 0 }, uSpokeP: { value: 0 }, uSpokeVis: { value: 0 }, uCorot: { value: 0 }, uGL: { value: 0 },
      apD: { value: atmosphere.d || new Float32Array([1, 0, 0, 0]) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: vert, fragmentShader: frag, side: THREE.BackSide,
      transparent: false, depthWrite: false, depthTest: false, fog: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1e5, 64, 32), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -999;
    scene.add(this.mesh);
    this.stars = new Starfield(scene, seed);
    this.ringfall = new Ringfall(scene, seed);
    this.cost = 0;     // ms of main-thread time in the last update (window.__giantCost())
    if (typeof window !== 'undefined') {
      window.__giantQuality = (q) => { QUALITY = Math.max(0, Math.min(2, Math.round(q) || 0)); this.u.uQ.value = QUALITY; return QUALITY; };
      window.__giantCost = () => this.cost;
    }
  }
  // s: the sky state from the hook (directions in the moon frame, which is the scene's frame)
  update(s) {
    const t0 = performance.now();
    const u = this.u;
    u.uG.value.fromArray(s.giant); u.uSun.value.fromArray(s.sun); u.uRingN.value.fromArray(s.ring.n);
    u.uDg.value = s.giantDist / GIANT_R;
    u.uMoonC.value.set(-s.pos.x, -s.pos.y, -s.pos.z).multiplyScalar(1 / GIANT_R);
    u.uUp.value.copy(s.up);
    u.uRot.value = (s.t * 0.6) % 62831.85;  // the storms drift (wrapped at 2pi x 10^4: no float32 trouble)
    u.uReal.value = s.realT % 990;          // 990 s = 110 lightning episodes of 9 s: no jump at the wrap
    u.uDay.value = s.day; u.uAir.value = s.air; u.uEcl.value = s.eclipse * s.watched;
    // the churn: two cross-faded flow layers
    const f = flowLayers(s.t);
    u.uFA.value = f.a; u.uFB.value = f.b; u.uSA.value = f.seedA; u.uSB.value = f.seedB;
    // the Eye: where it stands, the Wink's lids, the pupil
    const e = eyeCentre(s.t, s.giant, s.ring.n, this.seed);
    u.uEyeC.value.set(e[0], e[1], e[2]);
    u.uLid.value = winkLid(s.t, s.next);
    u.uPupil.value = pupil(s.realT, s.t, s.next);
    // the deep shapes (a 6 h circle in noise space), the ring spokes (a 40 min circle; they come
    // and go over 3.3 h) and the giant's field turning the spokes (10.5 h, like Saturn's 10.6 h)
    u.uDeepP.value = phaseAngle(s.t, 6); u.uDeepVis.value = deepShapeVisibility(s.t, this.seed);
    u.uSpokeP.value = phaseAngle(s.t, 40 / 60);
    u.uSpokeVis.value = Math.max(0, Math.sin(phaseAngle(s.t, 3.3))) ** 2;
    u.uCorot.value = (s.t / 10.5) % 1;
    u.uGL.value = giantPhaseLight(s.t, s.sun);
    u.uQ.value = QUALITY;
    this.mesh.visible = s.giantVisible;
    // the stars, and ringfall from the rings
    this.stars.update(s);
    this.ringfall.update(s, this.stars.vis);
    this.cost = performance.now() - t0;
  }
}

// The Wink on the ground: pull the giant's light and the sky light down to a
// deep red dimness (giantlook.js: WINK_GIANT, WINK_HEMI). main.js calls this
// once a frame right after it sets giantLight and hemi (GIANT hook).
const _red = new THREE.Color(...WINK_RED);
export function winkGround(giantLight, hemi, eclRed) {
  const k = winkPull(eclRed);
  if (k <= 0) return;
  giantLight.intensity += (WINK_GIANT - giantLight.intensity) * k;
  giantLight.color.lerp(_red, k);
  hemi.intensity += (WINK_HEMI - hemi.intensity) * k;
  hemi.color.lerp(_red, k * 0.9);
}
