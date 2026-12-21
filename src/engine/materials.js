// Ground and sea materials for the full-size moon, and the air between the
// eye and the ground (aerial perspective).
//
// The ground's own shader is in ground.js.

import * as THREE from 'three';
import { groundMaterial as makeGround } from './ground.js';
import { R } from './planet.js';
import { installWaterHook } from './water.js'; // VOXEL: tide & wave displacement hook
// LOOK (slice 4, LOOK.md): the camera's tone curve, the air's scale heights and colours (lookmath.js, tested)
import { TONE_GAIN, TONE_MIX, H_RAYLEIGH, H_MIE, RAYLEIGH_EXT, RAYLEIGH_COL } from './lookmath.js';

// Values shared by every material that has fog (ground, sea, and anything
// other parts of the game add later). Typed arrays are shared by reference
// when three.js copies uniforms, so one update each frame reaches them all.
export const atmosphere = {
  a: new Float32Array(4),  // camera: local up (xyz), height above sea level (m)
  b: new Float32Array(4),  // sun direction (xyz), haze per metre at sea level
  c: new Float32Array(4),  // haze colour (rgb, linear), glow towards the sun
  cam: new Float32Array(4), // camera position from the moon's centre (xyz, m), clock (s)
  // the eye and the light (main.js): exposure (the eye's adaptation, 1 by day),
  // giant-lit air at night (0..1), blood-eclipse redness (0..1), valley mist (0..1)
  d: new Float32Array([1, 0, 0, 0]),
  // live surface weather (weatherhook.js): wetness (0..1), rain puddle fill (0..1),
  // fallen snow accumulation (0..1), active rainfall ripple strength (0..1)
  weather: new Float32Array([0, 0, 0, 0]),
  // LOOK (look.js): clock (s, wrapped at 3600: the water's waves), Gloam haze (0..1),
  // dust after a quake (0..1), the low fog's extra thickness (lookmath.js lowFog, 0..3)
  e: new Float32Array([0, 0, 0, 0]),
};
// LOOK: the water's own switches (look.js): ripples and glints (0 off on the Low preset), wind (0..1)
export const waterLook = { uLookWater: { value: 1 }, uLookWind: { value: 0.4 } };
const f6 = (x) => x.toFixed(6);
const v3f = (a) => `vec3(${a.map(f6).join(', ')})`;

// LOOK: the camera (lookmath.js tone): ACES filmic (Hill's fit of the RRT and ODT,
// as three.js's ACESFilmicToneMapping) mixed with the old linear-toe curve, after
// the eye's exposure and a light split-tone (cool shade, warm light). Shared by
// every material with fog (apGrade), the sky dome and the clouds.
export const AP_TONE = /* glsl */`
vec3 apRRT(vec3 v) { return (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081); }
vec3 apACES(vec3 c) {
  const mat3 AI = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 AO = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  return clamp(AO * apRRT(AI * (c * ${f6(TONE_GAIN)})), 0.0, 1.0);
}
vec3 apOldCurve(vec3 c) {
  c = pow(max(c, 0.0), vec3(1.04));
  vec3 k = max(c - 0.78, 0.0);
  return min(min(c, 0.78) + k / (1.0 + k * 1.45), 1.0);
}
vec3 apTone(vec3 c, float exposure) {
  c = max(c * exposure, 0.0);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 0.96);
  c *= mix(vec3(0.95, 0.975, 1.035), vec3(1.03, 1.0, 0.965), smoothstep(0.02, 0.50, l));
  return mix(apOldCurve(c), apACES(c), ${f6(TONE_MIX)});
}
`;

const AP_PARS = /* glsl */`
uniform vec4 apA;
uniform vec4 apB;
uniform vec4 apC;
uniform vec4 apD;
uniform vec4 apE;
` + AP_TONE + /* glsl */`
// The camera: the eye adapts to the light (exposure, apD.x), then the tone curve
// (AP_TONE). LOOK: the grade per situation, bloom, vignette and grain are drawn
// afterwards over the whole picture (lookpost.js) on the Medium and High presets.
vec3 apGrade(vec3 c) { return apTone(c, apD.x); }
// Light scattered by the air between the eye and this point. LOOK: two layers,
// with Talveno's scale heights (g 7.8, lookmath.js): clear air (Rayleigh), which
// thins over ${H_RAYLEIGH} m and scatters blue and violet most, so far ranges go
// blue-violet; and the low dust and moisture layer (Mie), over ${H_MIE} m, which
// takes the sky's own pale colour and thickens with the low fog (apE.w), the Gloam
// (apE.y, violet) and quake dust (apE.z, brown). Each one's thickness along the
// path is worked out for a straight line from the eye's height to the point's.
float apDepth(float d, float h0, float h1, float H) {
  float e0 = exp(-h0 / H), e1 = exp(-h1 / H), dh = h1 - h0;
  return abs(dh) < 20.0 ? d * 0.5 * (e0 + e1) : d * (e0 - e1) * H / dh;
}
// the air's own light, for the sun's height sl over that air: sunlit haze (reddened
// at dusk), the night floor, air lit by the giant, the Wink's red (same as main.js)
vec3 apSkyLight(float sl) {
  float dayL = smoothstep(-0.12, 0.15, sl);
  float duskL = (1.0 - smoothstep(0.0, 0.35, sl)) * dayL;
  vec3 hz = apC.rgb * dayL;
  hz = mix(hz, hz * vec3(1.5, 0.8, 0.5), duskL) + vec3(0.003, 0.004, 0.008);
  hz += apD.y * vec3(0.016, 0.018, 0.024);
  return mix(hz, vec3(0.06, 0.008, 0.004) * (0.3 + dayL), apD.z);
}
vec3 apHaze(vec3 col, vec3 rel) {
  if (apB.w <= 0.0) return col;
  float d = length(rel);
  vec3 dir = rel / max(d, 1e-3);
  float h0 = max(apA.w, 0.0);
  vec3 pAbs = apA.xyz * (${R.toFixed(1)} + apA.w) + rel;
  float h1 = max(length(pAbs) - ${R.toFixed(1)}, 0.0);
  // the air over this point is lit by its own sun (night side stays dark), reddened at dusk
  float sl = dot(normalize(pAbs), apB.xyz);
  float dayL = smoothstep(-0.12, 0.15, sl);
  vec3 hz = apSkyLight(sl);
  float glow = pow(max(dot(dir, apB.xyz), 0.0), 6.0) * apC.w;
  hz *= 1.0 + glow * dayL * vec3(1.0, 0.85, 0.6);
  // clear air: blue-violet in daylight (the rest of the time it takes the air's own light)
  float hzL = dot(hz, vec3(0.2126, 0.7152, 0.0722));
  const vec3 RC = ${v3f(RAYLEIGH_COL)};
  vec3 hzR = mix(hz, RC * (hzL / dot(RC, vec3(0.2126, 0.7152, 0.0722))), 0.55 * dayL * (1.0 - apD.z));
  vec3 TR = exp(-apB.w * apDepth(d, h0, h1, ${H_RAYLEIGH.toFixed(1)}) * ${v3f(RAYLEIGH_EXT)});
  // the low layer: haze, low fog, the Gloam, quake dust
  float mieK = 1.0 + apE.w + 2.0 * apE.y + 6.0 * apE.z;
  float TM = exp(-apB.w * apDepth(d, h0, h1, ${H_MIE.toFixed(1)}) * mieK);
  vec3 hzM = mix(hz, vec3(0.10, 0.04, 0.16) * (0.35 + dayL), apE.y * 0.6);
  hzM = mix(hzM, vec3(0.30, 0.24, 0.17) * (0.12 + dayL), apE.z);
  return (col * TR + hzR * (1.0 - TR)) * TM + hzM * (1.0 - TM);
}
// the colour of mist here: haze lit by sun, giant or eclipse, as above, seen close
vec3 apMistColour() {
  float sl = apB.w > 0.0 ? dot(apA.xyz, apB.xyz) : 0.0;
  float dayL = smoothstep(-0.12, 0.15, sl);
  vec3 m = apC.rgb * 1.15 * dayL + vec3(0.004, 0.005, 0.008) + apD.y * vec3(0.03, 0.033, 0.042);
  m = mix(m, vec3(0.09, 0.04, 0.14) * (0.35 + dayL), apE.y * 0.5);   // LOOK: the Gloam's violet
  return mix(m, vec3(0.08, 0.012, 0.006) * (0.3 + dayL), apD.z);
}
`;

let installed = false;
// Replace three.js's fog with aerial perspective for every material that
// uses fog. Call once before the first frame is drawn.
export function installAtmosphere() {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth;\n varying vec3 vFogRel;\n#endif';
  // the camera sits at the scene's centre, so the view matrix is a pure turn
  C.fog_vertex = '#ifdef USE_FOG\n vFogDepth = - mvPosition.z;\n vFogRel = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;\n#endif';
  C.fog_pars_fragment = '#ifdef USE_FOG\n uniform vec3 fogColor;\n varying float vFogDepth;\n varying vec3 vFogRel;\n' +
    ' #ifdef FOG_EXP2\n  uniform float fogDensity;\n #else\n  uniform float fogNear;\n  uniform float fogFar;\n #endif\n' + AP_PARS + '#endif';
  // the haze is worked out in linear light; the screen colour is sRGB by now
  C.fog_fragment = `#ifdef USE_FOG
  {
    vec3 lin = apHaze( sRGBTransferEOTF( vec4( gl_FragColor.rgb, 1.0 ) ).rgb, vFogRel );
    #ifdef GROUND_MIST
      lin = mix( lin, apMistColour(), gMist );   // mist lying in hollows and over wet ground (ground.js)
    #endif
    gl_FragColor.rgb = sRGBTransferOETF( vec4( apGrade( lin ), 1.0 ) ).rgb;
  }
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`;
  // Soft shadow edges without hatching: steady 3 x 3 PCF grid (44% fewer texture taps
  // than 4 x 4 while keeping smooth dappled tree shadows at 60 fps).
  const vogel = /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0[\s\S]*?\) \* 0\.2;/;
  if (vogel.test(C.shadowmap_pars_fragment)) {
    C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace(vogel, `shadow = 0.0;
        for ( int sy = -1; sy <= 1; sy ++ ) for ( int sx = -1; sx <= 1; sx ++ ) {
          vec2 o = vec2( float( sx ), float( sy ) ) * max( shadowRadius, 0.65 ) * texelSize;
          shadow += texture( shadowMap, vec3( shadowCoord.xy + o, shadowCoord.z ) );
        }
        shadow *= 0.1111111;`);
  } else console.warn('materials.js: three.js shadow filter not found; shadows keep their default look');
  const add = (u) => { if (u && 'fogColor' in u) { u.apA = { value: atmosphere.a }; u.apB = { value: atmosphere.b }; u.apC = { value: atmosphere.c }; u.apD = { value: atmosphere.d }; u.apE = { value: atmosphere.e }; } };
  add(THREE.UniformsLib.fog);
  for (const k in THREE.ShaderLib) add(THREE.ShaderLib[k].uniforms);
}

// The ground itself lives in ground.js (photo layers, relief, roughness).
export function groundMaterial() {
  installAtmosphere();
  return makeGround(atmosphere.cam, atmosphere.weather);
}

export function waterMaterial() {
  installAtmosphere();
  const m = new THREE.MeshPhongMaterial({
    color: 0x1d4f73, specular: 0x556677, shininess: 120, transparent: true, opacity: 0.82, depthWrite: true,
  });
  // (coordinator) see-through only nearby: from 2.5 km on the sea is opaque, as
  // real water looks from afar, which also hides the skirts under far water.
  // Polar sea ice: freezing high-latitude oceans transition smoothly into fractured
  // pale-blue/white ice floes and solid pack ice with dark open-water leads.
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, waterLook);   // LOOK
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uLookWater;   // LOOK: ripples and glints on (1) or off (0)
uniform float uLookWind;    // LOOK: the wind here, 0..1
varying vec3 vWaterUp;
varying vec4 vWaterInfo;
varying vec3 vWaterTex;
float iceHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float iceNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(iceHash(i), iceHash(i + vec3(1,0,0)), f.x), mix(iceHash(i + vec3(0,1,0)), iceHash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(iceHash(i + vec3(0,0,1)), iceHash(i + vec3(1,0,1)), f.x), mix(iceHash(i + vec3(0,1,1)), iceHash(i + vec3(1,1,1)), f.x), f.y),
    f.z);
}
float polarIceMask(vec3 up, vec3 wp, vec4 w, out float ridgeOut) {
  ridgeOut = 0.5;
  float ay = abs(up.y);
  // Ocean sea starts forming fractured floes around 65 deg (sin=0.906), pack ice by 76 deg (sin=0.97);
  // high-polar lakes freeze above 71 deg (sin=0.945); rivers stay flowing.
  if (w.x > 1.5) return 0.0;
  float base = w.x < 0.5 ? smoothstep(0.902, 0.972, ay) : smoothstep(0.945, 0.980, ay);
  if (base <= 0.001) return 0.0;
  // Organic 3-octave warped 3D noise on sphere direction (seamless at every scale, zero sine moire!)
  vec3 q = up * 3200.0;
  float w0 = iceNoise(q * 0.35);
  float n1 = iceNoise(q + vec3(w0 * 1.4, -w0 * 1.1, w0 * 0.9));
  float n2 = iceNoise(q * 3.1 + vec3(13.7, 7.3, 19.1));
  float n3 = iceNoise(q * 9.5 - vec3(5.2, 11.4, 3.8));
  float floe = n1 * 0.56 + n2 * 0.29 + n3 * 0.15;
  // Narrow dark-blue fracture leads snaking even through dense pack ice
  float lead = abs(iceNoise(q * 1.45 + vec3(n1 * 1.8)) - 0.5);
  float crack = smoothstep(0.015, 0.055, lead);
  float thresh = mix(0.76, 0.26, clamp(base, 0.0, 1.0));
  float mask = smoothstep(thresh - 0.06, thresh + 0.06, floe) * mix(crack, 1.0, smoothstep(0.82, 0.99, base) * 0.55);
  ridgeOut = clamp(0.35 + 0.65 * n3 + 0.25 * (1.0 - crack), 0.0, 1.0);
  return mask * smoothstep(0.0, 0.14, base);
}
// LOOK: the slope of small wind waves at p (m, along the surface) at time t (s):
// two octaves of noise drifting with the wind, by central differences
vec2 waveSlope(vec2 p, float t) {
  vec2 g = vec2(0.0);
  const float e = 0.12;
  vec3 q = vec3(p * 0.7 + vec2(t * 0.31, t * 0.17), t * 0.11);
  g.x += (iceNoise(q + vec3(e, 0.0, 0.0)) - iceNoise(q - vec3(e, 0.0, 0.0))) * 0.7;
  g.y += (iceNoise(q + vec3(0.0, e, 0.0)) - iceNoise(q - vec3(0.0, e, 0.0))) * 0.7;
  q = vec3(p * 2.1 - vec2(t * 0.47, -t * 0.36), t * 0.27 + 7.0);
  g.x += (iceNoise(q + vec3(e, 0.0, 0.0)) - iceNoise(q - vec3(e, 0.0, 0.0))) * 2.1 * 0.45;
  g.y += (iceNoise(q + vec3(0.0, e, 0.0)) - iceNoise(q - vec3(0.0, e, 0.0))) * 2.1 * 0.45;
  return g / (2.0 * e);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float wIceRidge = 0.5;
  float wIce = polarIceMask(normalize(vWaterUp), vWaterTex, vWaterInfo, wIceRidge);
  if (wIce > 0.001) {
    vec3 iceCol = mix(vec3(0.58, 0.74, 0.85), vec3(0.92, 0.95, 0.98), wIceRidge);
    diffuseColor.rgb = mix(diffuseColor.rgb, iceCol, wIce);
    diffuseColor.a = mix(diffuseColor.a, 1.0, wIce);
  }
  // LOOK: the water's colour by depth: shallow water shows its bed (the sea teal,
  // lakes peat-green, rivers silty), deep water goes to ink; deep water is less clear
  float wFres = 0.0;
  {
    float wd = max(vWaterInfo.y, 0.0);
    float deepK = 1.0 - exp(-wd / (vWaterInfo.x > 1.5 ? 2.5 : vWaterInfo.x > 0.5 ? 5.0 : 9.0));
    vec3 shallowC = vWaterInfo.x > 1.5 ? vec3(0.085, 0.095, 0.06) : vWaterInfo.x > 0.5 ? vec3(0.04, 0.085, 0.065) : vec3(0.035, 0.13, 0.12);
    vec3 deepC = vWaterInfo.x > 0.5 ? vec3(0.008, 0.026, 0.03) : vec3(0.005, 0.022, 0.05);
    float wIn = 1.0 - wIce;
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(shallowC, deepC, deepK), wIn);
    diffuseColor.a = mix(diffuseColor.a, mix(0.5, 0.9, deepK), wIn);
  }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  // LOOK: wind ripples tilt the surface near the eye (sun glints, a broken reflection)
  {
    float rK = uLookWater * (1.0 - smoothstep(35.0, 240.0, length(vViewPosition))) * (1.0 - wIce);
    if (rK > 0.001) {
      vec3 upW = normalize(vWaterUp);
      vec3 tX = normalize(abs(upW.y) < 0.9 ? cross(vec3(0.0, 1.0, 0.0), upW) : cross(vec3(1.0, 0.0, 0.0), upW));
      vec3 tZ = cross(upW, tX);
      vec2 gr = waveSlope(vec2(dot(vWaterTex, tX), dot(vWaterTex, tZ)), apE.x);
      vec3 nW = normalize(upW - (tX * gr.x + tZ * gr.y) * (0.05 + 0.13 * uLookWind) * rK);
      normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
    }
  }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  // LOOK: the sky in the water: Schlick's fresnel (water, F0 = 0.02) with the air's own
  // light (materials.js apSkyLight): dark when you look down into it, sky-bright at a slant
  {
    float cosV = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
    wFres = (0.02 + 0.98 * pow(1.0 - cosV, 5.0)) * (1.0 - wIce);
    float slW = dot(normalize(vWaterUp), apB.xyz);
    totalEmissiveRadiance += apSkyLight(slW) * 1.25 * wFres;
  }`)
      .replace('#include <specularmap_fragment>', `#include <specularmap_fragment>
  specularStrength *= (1.0 - 0.78 * wIce);`)
      .replace('#include <opaque_fragment>',
        '#include <opaque_fragment>\n  gl_FragColor.a = mix(max(gl_FragColor.a, wFres), 1.0, smoothstep(600.0, 2500.0, length(vViewPosition)));');
  };
  m.customProgramCacheKey = () => 'moon-water-3';   // LOOK: 3
  return installWaterHook(m);
}

// The sky: deep blue overhead, pale at the horizon, a glow round the sun,
// fading to black space as the air thins below the eye.
export function skyDome() {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uUp: { value: new THREE.Vector3(0, 1, 0) }, uSun: { value: new THREE.Vector3(1, 0, 0) },
      uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() },
      uGlow: { value: 1 }, apD: { value: atmosphere.d },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.9999; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uUp, uSun, uZenith, uHorizon, uSunCol; uniform float uGlow;
      uniform vec4 apD;
      varying vec3 vDir;
      ${AP_TONE}
      void main() {
        vec3 d = normalize(vDir);
        float e = dot(d, uUp);
        vec3 c = mix(uHorizon, uZenith, pow(clamp(e, 0.0, 1.0), 0.45));
        if (e < 0.0) c = uHorizon * mix(1.0, 0.8, clamp(-e * 6.0, 0.0, 1.0));
        float s = max(dot(d, uSun), 0.0);
        float horizBand = pow(1.0 - clamp(abs(e), 0.0, 1.0), 4.5);
        c += uSunCol * (pow(s, 6.0) * 0.42 + pow(s, 48.0) * 0.72 + horizBand * pow(s, 2.5) * 0.22) * uGlow;
        // the same camera as everything else (AP_TONE); LOOK: the sun's disc is added after
        // it, brighter than white, so on the High preset (float target) it blooms; on the
        // others it is simply white, as before
        c = apTone(c, apD.x);
        c += uSunCol * smoothstep(0.99985, 0.99993, s) * 3.0 * min(apD.x, 2.0);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1e5, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}
