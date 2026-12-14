// Materials for the terrain and the water. The colours of grass, snow and ice
// are worked out on the graphics card from the climate, so changing the
// season or the temperature recolours the whole planet instantly.

import * as THREE from 'three';
import { T_POLE, T_SPAN, SWING_DRY, SWING_WET, SWING_SEA } from './environment.js';
import { photo } from './textures.js';
const f1 = (v) => v.toFixed(2);

export function createClimateUniforms(world) {
  return {
    uSeaR: { value: world.seaR + 0.5 },
    uDecl: { value: 0 },
    uTempOff: { value: 0 },
    uHumid: { value: 0 },
    uLapse: { value: world.lapsePerBlock },
    uWeather: { value: null },
    uOverlay: { value: 0 },
    uSun: { value: new THREE.Vector3(1, 0, 0) },
    uSunPower: { value: 1 }, // 0 during a total eclipse by the giant
    uSunLag: { value: new THREE.Vector3(1, 0, 0) },
    tSoil: { value: photo('soil') }, tSand: { value: photo('sand') }, tGravel: { value: photo('gravel') },
    tRock: { value: photo('rock') }, tGrass: { value: photo('grass') }, tSnow: { value: photo('snow') }, // where the sun was a few hours ago: the heat of the day lags
  };
}

// Soft light from the blue sky on the daytime side, so faces turned away
// from the sun are dim rather than black. Works on Lambert and Phong.
const SKY_DECL = 'uniform vec3 uSun;\nuniform float uSunPower;\nvarying vec3 vSkyPos;';
const SKY_BODY = /* glsl */ `
{
  float dayAmt = smoothstep(-0.12, 0.35, dot(normalize(vSkyPos), uSun)) * uSunPower;
  totalEmissiveRadiance += diffuseColor.rgb * (0.05 + 0.42 * dayAmt);
}
`;
export function addSkyLight(mat, uniforms) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, r) => {
    if (prev) prev(shader, r);
    shader.uniforms.uSun = uniforms.uSun;
    shader.uniforms.uSunPower = uniforms.uSunPower;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSkyPos;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        #ifdef USE_INSTANCING
          vSkyPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vSkyPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + SKY_DECL)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + SKY_BODY);
  };
  return mat;
}

// Mirror of climate.js: keep the numbers in step.
const COMMON = /* glsl */ `
uniform float uSeaR;
uniform float uDecl;
uniform float uTempOff;
uniform float uHumid;
uniform float uLapse;
uniform sampler2D uWeather;
uniform int uOverlay;
uniform vec3 uSunLag;
uniform sampler2D tSoil, tSand, tGravel, tRock, tGrass, tSnow;
varying vec4 vMat;
varying vec3 vNrmW;
varying vec4 vBio;
varying vec3 vPosW;
vec3 toLin(vec3 c) { return pow(c, vec3(2.2)); }
vec3 tri(sampler2D t, vec3 p, vec3 w) {
  return texture2D(t, p.zy).rgb * w.x + texture2D(t, p.xz).rgb * w.y + texture2D(t, p.xy).rgb * w.z;
}
vec3 tri2(sampler2D t, vec3 p, vec3 w) { return mix(tri(t, p * 0.45, w), tri(t, p * 0.061, w), 0.4); }
float climTemp(float lat, float elev, float m, float decl) {
  float c = max(cos(lat - decl), 0.0);
  return ${f1(T_POLE)} + ${f1(T_SPAN)} * pow(c, 1.5) - max(elev, 0.0) * uLapse + (m - 0.5) * 4.0 + uTempOff;
}
// day/night swing (see climate.js dailySwing)
float daySwing(vec3 n, bool land, float m) {
  float amp = land ? mix(${f1(SWING_DRY)}, ${f1(SWING_WET)}, clamp(m, 0.0, 1.0)) : ${f1(SWING_SEA)};
  return amp * dot(n, uSunLag);
}
vec2 weatherUV(vec3 n) {
  return vec2(atan(n.z, n.x) * 0.15915494 + 0.5, asin(clamp(n.y, -1.0, 1.0)) * 0.31830989 + 0.5);
}
vec3 biomeCol(float T, float M) {
  vec3 ice = vec3(0.93, 0.95, 0.98), tundra = vec3(0.56, 0.55, 0.44), taiga = vec3(0.25, 0.40, 0.27);
  vec3 grass = vec3(0.47, 0.63, 0.28), forest = vec3(0.25, 0.50, 0.20), desert = vec3(0.85, 0.75, 0.51);
  vec3 savanna = vec3(0.71, 0.66, 0.33), rain = vec3(0.13, 0.42, 0.15);
  vec3 c;
  if (T < -4.0) c = ice;
  else if (T < 2.0) c = tundra;
  else if (T < 9.0) c = M > 0.4 ? taiga : tundra;
  else if (T < 20.0) c = M > 0.58 ? forest : (M > 0.3 ? grass : desert);
  else c = M > 0.66 ? rain : (M > 0.36 ? savanna : desert);
  return toLin(c);
}
vec3 heatRamp(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c = mix(vec3(0.15, 0.25, 0.95), vec3(0.25, 0.85, 0.45), smoothstep(0.0, 0.5, t));
  c = mix(c, vec3(1.0, 0.25, 0.1), smoothstep(0.5, 1.0, t));
  return toLin(c);
}
`;

const TERRAIN_BODY = /* glsl */ `
{
  vec3 pn = normalize(vPosW);
  float lat = asin(clamp(pn.y, -1.0, 1.0));
  float elev = length(vPosW) - uSeaR;
  float Mb = vBio.y;
  float M = clamp(Mb + uHumid, 0.0, 1.0);
  float Tm = climTemp(lat, elev, Mb, 0.0);
  float sw = daySwing(pn, elev > 0.0, M);
  float Tn = climTemp(lat, elev, Mb, uDecl) + sw;
  vec4 wx = texture2D(uWeather, weatherUV(pn));
  // vBio: x grass amount, y moisture, z shade, w how much it faces the sky
  // photo textures projected from three sides (no stretching on cliffs),
  // at two scales so the repeat doesn't show; one block = 2 m
  vec3 wN = normalize(vNrmW);
  vec3 bw = pow(abs(wN), vec3(4.0)); bw /= dot(bw, vec3(1.0));
  vec3 P = vPosW;
  vec3 base = vec3(0.0);
  if (vMat.x > 0.01) base += tri2(tSoil, P, bw) * vMat.x;
  if (vMat.y > 0.01) base += tri2(tSand, P, bw) * vMat.y;
  if (vMat.z > 0.01) base += tri2(tGravel, P, bw) * vMat.z;
  if (vMat.w > 0.01) base += tri2(tRock, P, bw) * vMat.w;
  base /= max(vMat.x + vMat.y + vMat.z + vMat.w, 1e-3);
  diffuseColor.rgb = base * vBio.z;
  // grass: the photo's detail, coloured by the climate and season
  vec3 gt = tri2(tGrass, P, bw);
  float gl = dot(gt, vec3(0.3, 0.59, 0.11));
  diffuseColor.rgb = mix(diffuseColor.rgb, biomeCol(Tm, M) * gl * 3.2 * vBio.z, vBio.x);
  float sn = max(1.0 - smoothstep(-5.0, -1.0, Tn - 0.6 * sw), smoothstep(0.1, 0.35, wx.b));
  diffuseColor.rgb = mix(diffuseColor.rgb, tri2(tSnow, P, bw) * 1.05 * vBio.z, sn * vBio.w);
  if (uOverlay == 1) diffuseColor.rgb = heatRamp((Tn + 30.0) / 70.0) * (0.55 + 0.45 * vBio.z);
  else if (uOverlay == 2) diffuseColor.rgb = mix(toLin(vec3(0.62, 0.42, 0.2)), toLin(vec3(0.1, 0.35, 0.95)), M) * (0.55 + 0.45 * vBio.z);
  diffuseColor.rgb *= 1.0 - 0.3 * wx.r;
}
`;

const WATER_BODY = /* glsl */ `
{
  vec3 pn = normalize(vPosW);
  float lat = asin(clamp(pn.y, -1.0, 1.0));
  float Tn = climTemp(lat, 0.0, vBio.y, uDecl) + daySwing(pn, false, 0.0);
  vec4 wx = texture2D(uWeather, weatherUV(pn));
  float ice = 1.0 - smoothstep(-6.0, -2.0, Tn);
  diffuseColor.rgb = mix(diffuseColor.rgb, toLin(vec3(0.82, 0.9, 0.96)), ice);
  diffuseColor.a = mix(0.9, 0.97, ice);
  if (uOverlay == 1) diffuseColor.rgb = heatRamp((Tn + 30.0) / 70.0);
  else if (uOverlay == 2) diffuseColor.rgb = toLin(vec3(0.1, 0.35, 0.95));
  diffuseColor.rgb *= 1.0 - 0.3 * wx.r;
}
`;

function patch(mat, uniforms, body, key) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aBio;\nattribute vec4 aMat;\nvarying vec4 vBio;\nvarying vec4 vMat;\nvarying vec3 vPosW;\nvarying vec3 vNrmW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBio = aBio;\nvMat = aMat;\nvNrmW = normalize(mat3(modelMatrix) * objectNormal);\nvPosW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COMMON)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + body);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

export function createTerrainMaterial(uniforms) {
  return addSkyLight(patch(new THREE.MeshLambertMaterial({ vertexColors: true }), uniforms, TERRAIN_BODY, 'terrain'), uniforms);
}

export function createWaterMaterial(uniforms) {
  return addSkyLight(patch(new THREE.MeshPhongMaterial({
    vertexColors: true, transparent: true, specular: 0x666666, shininess: 70,
  }), uniforms, WATER_BODY, 'water'), uniforms);
}
