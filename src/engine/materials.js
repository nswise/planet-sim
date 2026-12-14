// Ground and sea materials for the full-size moon.
// The ground blends photo textures (soil, sand, gravel, rock, grass, snow),
// each projected from three sides so steep slopes don't stretch them, and
// mixed at two scales so the repeat doesn't show.

import * as THREE from 'three';
import { photo } from '../textures.js';

const HEAD = /* glsl */`
uniform sampler2D tSoil, tSand, tGravel, tRock, tGrass, tSnow;
varying vec4 vMat;
varying vec4 vBio;
varying vec3 vTex;
varying vec3 vNrmW;
varying float vDist;
vec3 tri(sampler2D t, vec3 p, vec3 w) {
  return texture2D(t, p.zy).rgb * w.x + texture2D(t, p.xz).rgb * w.y + texture2D(t, p.xy).rgb * w.z;
}
vec3 tri2(sampler2D t, vec3 p, vec3 w) {
  // fine (4 m) and broad (32 m) tiling; far away only the broad one, so it doesn't shimmer
  float far = smoothstep(60.0, 400.0, vDist);
  return mix(mix(tri(t, p * 0.25, w), tri(t, p * 0.03125, w), 0.45), tri(t, p * 0.03125, w), far);
}
`;

const BODY = /* glsl */`
  vec3 bw = pow(abs(normalize(vNrmW)), vec3(4.0)); bw /= dot(bw, vec3(1.0));
  vec3 P = vTex;
  vec3 base = vec3(0.0);
  float ws = vMat.x + vMat.y + vMat.z + vMat.w;
  if (vMat.x > 0.01) base += tri2(tSoil, P, bw) * vMat.x;
  if (vMat.y > 0.01) base += tri2(tSand, P, bw) * vMat.y;
  if (vMat.z > 0.01) base += tri2(tGravel, P, bw) * vMat.z;
  if (vMat.w > 0.01) base += tri2(tRock, P, bw) * vMat.w;
  base /= max(ws, 1e-3);
  // grass takes the photo's detail and the climate's colour
  if (vBio.x > 0.01) {
    vec3 gt = tri2(tGrass, P, bw);
    float gl = dot(gt, vec3(0.3, 0.59, 0.11));
    base = mix(base, vColor.rgb * gl * 3.3, vBio.x);
  }
  if (vBio.y > 0.01) base = mix(base, tri2(tSnow, P, bw) * 1.08, vBio.y);
  diffuseColor.rgb = base;
`;

export function groundMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  const uniforms = {
    tSoil: { value: photo('soil') }, tSand: { value: photo('sand') }, tGravel: { value: photo('gravel') },
    tRock: { value: photo('rock') }, tGrass: { value: photo('grass') }, tSnow: { value: photo('snow') },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMat;\nattribute vec4 aBio;\nattribute vec3 aTex;\nvarying vec4 vMat;\nvarying vec4 vBio;\nvarying vec3 vTex;\nvarying vec3 vNrmW;\nvarying float vDist;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = aMat; vBio = aBio; vTex = aTex;\nvNrmW = normal;\nvDist = length((modelMatrix * vec4(transformed, 1.0)).xyz);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + BODY);
  };
  m.customProgramCacheKey = () => 'moon-ground';
  return m;
}

export function waterMaterial() {
  return new THREE.MeshPhongMaterial({
    color: 0x1d4f73, specular: 0x556677, shininess: 120, transparent: true, opacity: 0.82, depthWrite: true,
  });
}
