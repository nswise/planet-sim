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
};

const AP_PARS = /* glsl */`
uniform vec4 apA;
uniform vec4 apB;
uniform vec4 apC;
uniform vec4 apD;
// The camera: the eye adapts to the light (exposure), and the picture is graded
// to the world's sombre, cold key: a little less colour, cool shadows, and a soft
// shoulder so bright snow and sky don't burn out. Works in linear light.
vec3 apGrade(vec3 c) {
  c *= apD.x;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 0.8);
  c *= mix(vec3(0.93, 0.97, 1.06), vec3(1.02, 1.0, 0.97), smoothstep(0.02, 0.5, l));
  vec3 k = max(c - 0.75, 0.0);
  return min(c, 0.75) + k / (1.0 + k * 1.6);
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
  // Soft shadow edges without the hatching: three.js samples 5 points turned by a
  // per-pixel noise, which shows as diagonal stripes; this takes a steady 4 x 4
  // grid of filtered samples instead (shadow.radius sets the spacing in texels).
  const vogel = /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0[\s\S]*?\) \* 0\.2;/;
  if (vogel.test(C.shadowmap_pars_fragment)) {
    C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace(vogel, `shadow = 0.0;
        for ( int sy = 0; sy < 4; sy ++ ) for ( int sx = 0; sx < 4; sx ++ ) {
          vec2 o = ( vec2( float( sx ), float( sy ) ) - 1.5 ) * max( shadowRadius, 0.5 ) * texelSize;
          shadow += texture( shadowMap, vec3( shadowCoord.xy + o, shadowCoord.z ) );
        }
        shadow *= 0.0625;`);
  } else console.warn('materials.js: three.js shadow filter not found; shadows keep their default look');
  const add = (u) => { if (u && 'fogColor' in u) { u.apA = { value: atmosphere.a }; u.apB = { value: atmosphere.b }; u.apC = { value: atmosphere.c }; u.apD = { value: atmosphere.d }; } };
  add(THREE.UniformsLib.fog);
  for (const k in THREE.ShaderLib) add(THREE.ShaderLib[k].uniforms);
}

// The ground itself lives in ground.js (photo layers, relief, roughness).
export function groundMaterial() {
  installAtmosphere();
  return makeGround(atmosphere.cam);
}

export function waterMaterial() {
  installAtmosphere();
  const m = new THREE.MeshPhongMaterial({
    color: 0x1d4f73, specular: 0x556677, shininess: 120, transparent: true, opacity: 0.82, depthWrite: true,
  });
  // (coordinator) see-through only nearby: from 2.5 km on the sea is opaque, as
  // real water looks from afar, which also hides the skirts under far water
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>',
      '#include <opaque_fragment>\n  gl_FragColor.a = mix(gl_FragColor.a, 1.0, smoothstep(600.0, 2500.0, length(vViewPosition)));');
  };
  m.customProgramCacheKey = () => 'moon-water-1';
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
        c += uSunCol * (pow(s, 8.0) * 0.35 + pow(s, 64.0) * 0.6) * uGlow;
        c += uSunCol * smoothstep(0.99985, 0.99993, s) * 20.0;   // the sun's disc
        // the same camera as everything else (exposure and grade, see apGrade)
        c *= apD.x;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, 0.8) * mix(vec3(0.93, 0.97, 1.06), vec3(1.02, 1.0, 0.97), smoothstep(0.02, 0.5, l));
        vec3 k = max(c - 0.75, 0.0);
        c = min(c, 0.75) + k / (1.0 + k * 1.6);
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
