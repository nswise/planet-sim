// Ground and sea materials for the full-size moon, and the air between the
// eye and the ground (aerial perspective).
//
// The ground's own shader is in ground.js.

import * as THREE from 'three';
import { groundMaterial as makeGround } from './ground.js';
import { R } from './planet.js';
import { installWaterHook } from './water.js'; // VOXEL: tide & wave displacement hook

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
};

const AP_PARS = /* glsl */`
uniform vec4 apA;
uniform vec4 apB;
uniform vec4 apC;
uniform vec4 apD;
// The camera: the eye adapts to the light (exposure), and the picture is graded
// to Talveno's grandiose dark-fantasy filmic key: deep velvety forest & alpine
// shadows (zero milky lift!), rich natural colour, warm sunlit highlights, and
// a smooth highlight shoulder so snow peaks and golden-hour skies gleam cleanly.
vec3 apGrade(vec3 c) {
  c *= apD.x;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 0.94);
  c *= mix(vec3(0.92, 0.96, 1.05), vec3(1.04, 1.00, 0.95), smoothstep(0.02, 0.50, l));
  // Rich natural shadow contrast + smooth highlight rolloff (no shadow fogging!)
  c = max(c, 0.0);
  c = pow(c, vec3(1.04));
  vec3 k = max(c - 0.78, 0.0);
  return min(c, 0.78) + k / (1.0 + k * 1.45);
}
// Light scattered by the air between the eye and this point: clear air,
// which thins with height over 8 km and scatters blue most, and low dust
// and moisture haze, which thins over 1.2 km. Each one's thickness along the
// path is worked out for a straight line from the eye's height to the point's.
float apDepth(float d, float h0, float h1, float H) {
  float e0 = exp(-h0 / H), e1 = exp(-h1 / H), dh = h1 - h0;
  return abs(dh) < 20.0 ? d * 0.5 * (e0 + e1) : d * (e0 - e1) * H / dh;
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
  float duskL = (1.0 - smoothstep(0.0, 0.35, sl)) * dayL;
  // blue light is scattered most by clear air: far hills turn blue-grey first
  vec3 T = exp(-apB.w * (apDepth(d, h0, h1, 8000.0) * vec3(0.22, 0.34, 0.58) + apDepth(d, h0, h1, 1200.0)));
  float glow = pow(max(dot(dir, apB.xyz), 0.0), 6.0) * apC.w;
  vec3 hz = apC.rgb * dayL;
  hz = mix(hz, hz * vec3(1.5, 0.8, 0.5), duskL) + vec3(0.003, 0.004, 0.008);   // same as main.js
  hz += apD.y * vec3(0.016, 0.018, 0.024);              // air lit by the giant at night (main.js: giantSky)
  hz = mix(hz, vec3(0.06, 0.008, 0.004) * (0.3 + dayL), apD.z);   // blood eclipse: red air
  hz *= 1.0 + glow * dayL * vec3(1.0, 0.85, 0.6);
  return col * T + hz * (1.0 - T);
}
// the colour of mist here: haze lit by sun, giant or eclipse, as above, seen close
vec3 apMistColour() {
  float sl = apB.w > 0.0 ? dot(apA.xyz, apB.xyz) : 0.0;
  float dayL = smoothstep(-0.12, 0.15, sl);
  vec3 m = apC.rgb * 1.15 * dayL + vec3(0.004, 0.005, 0.008) + apD.y * vec3(0.03, 0.033, 0.042);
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
  const add = (u) => { if (u && 'fogColor' in u) { u.apA = { value: atmosphere.a }; u.apB = { value: atmosphere.b }; u.apC = { value: atmosphere.c }; u.apD = { value: atmosphere.d }; } };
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
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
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
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float wIceRidge = 0.5;
  float wIce = polarIceMask(normalize(vWaterUp), vWaterTex, vWaterInfo, wIceRidge);
  if (wIce > 0.001) {
    vec3 iceCol = mix(vec3(0.58, 0.74, 0.85), vec3(0.92, 0.95, 0.98), wIceRidge);
    diffuseColor.rgb = mix(diffuseColor.rgb, iceCol, wIce);
    diffuseColor.a = mix(diffuseColor.a, 1.0, wIce);
  }`)
      .replace('#include <specularmap_fragment>', `#include <specularmap_fragment>
  specularStrength *= (1.0 - 0.78 * wIce);`)
      .replace('#include <opaque_fragment>',
        '#include <opaque_fragment>\n  gl_FragColor.a = mix(gl_FragColor.a, 1.0, smoothstep(600.0, 2500.0, length(vViewPosition)));');
  };
  m.customProgramCacheKey = () => 'moon-water-2';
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
      void main() {
        vec3 d = normalize(vDir);
        float e = dot(d, uUp);
        vec3 c = mix(uHorizon, uZenith, pow(clamp(e, 0.0, 1.0), 0.45));
        if (e < 0.0) c = uHorizon * mix(1.0, 0.8, clamp(-e * 6.0, 0.0, 1.0));
        float s = max(dot(d, uSun), 0.0);
        float horizBand = pow(1.0 - clamp(abs(e), 0.0, 1.0), 4.5);
        c += uSunCol * (pow(s, 6.0) * 0.42 + pow(s, 48.0) * 0.72 + horizBand * pow(s, 2.5) * 0.22) * uGlow;
        c += uSunCol * smoothstep(0.99985, 0.99993, s) * 20.0;   // the sun's disc
        // the same filmic camera grade as everything else (see apGrade)
        c *= apD.x;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, 0.94) * mix(vec3(0.92, 0.96, 1.05), vec3(1.04, 1.00, 0.95), smoothstep(0.02, 0.50, l));
        c = pow(max(c, 0.0), vec3(1.04));
        vec3 k = max(c - 0.78, 0.0);
        c = min(c, 0.78) + k / (1.0 + k * 1.45);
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
