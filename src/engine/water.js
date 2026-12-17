// VOXEL (voxel specialist): the hook that lets the tide and wave system move
// the water surface (VOXEL.md section 3.6).
//
// Water meshes are built by the mesher like the ground, then every vertex is
// put exactly on its level sphere (sea, lake or river level), and carries:
//   aWater = (kind: 0 sea, 1 lake, 2 river; depth to the bed, m (cap 500);
//             water level, m above sea level; river slope (m/m, 0 otherwise))
//   aTex   = world position mod 4096 m (a steady phase for waves)
// The water shader moves each vertex along its local up (its normal) by
//   waterDisplace(up, aTex, aWater)   metres
// which the tide/wave owner sets with setWaterDisplacement(). The default is 0.
//
//   import { setWaterDisplacement } from './water.js';
//   setWaterDisplacement({
//     glsl: 'float waterDisplace(vec3 up, vec3 wp, vec4 w) { return uTide * (w.x < 0.5 ? 1.0 : 0.0); }',
//     uniforms: { uTide: { value: 0 } },   // keep this object and change .value each frame
//   });
//
// The hook chains onto the material's own onBeforeCompile (the coordinator's
// distance-opacity block in materials.js stays as it is).

const DEFAULT = 'float waterDisplace(vec3 up, vec3 wp, vec4 w) { return 0.0; }';
let hook = { glsl: DEFAULT, uniforms: {} };
let version = 0;
const mats = new Set();

export function installWaterHook(mat) {
  if (mats.has(mat)) return mat;
  mats.add(mat);
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.onBeforeCompile = (sh, renderer) => {
    if (prev) prev.call(mat, sh, renderer);
    Object.assign(sh.uniforms, hook.uniforms);
    const decl = Object.keys(hook.uniforms).map((k) => {
      const v = hook.uniforms[k].value;
      const t = typeof v === 'number' ? 'float' : v && v.isVector2 ? 'vec2' : v && v.isVector3 ? 'vec3' : v && v.isVector4 ? 'vec4' : v && v.isColor ? 'vec3' : 'float';
      return `uniform ${t} ${k};`;
    }).join('\n');
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 aWater;\nattribute vec3 aTex;\nvarying vec3 vWaterUp;\nvarying vec4 vWaterInfo;\nvarying vec3 vWaterTex;\nfloat wCamDist;\n${decl}\n${hook.glsl}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vWaterUp = normalize(normal);\n  vWaterInfo = aWater;\n  vWaterTex = aTex;\n  wCamDist = length((modelViewMatrix * vec4(transformed, 1.0)).xyz);\n  transformed += vWaterUp * waterDisplace(vWaterUp, aTex, aWater);');
  };
  mat.customProgramCacheKey = () => prevKey() + '|wd' + version;
  return mat;
}

// Set the displacement: { glsl: 'float waterDisplace(vec3 up, vec3 wp, vec4 w) {...}', uniforms: {...} }.
export function setWaterDisplacement(h) {
  hook = { glsl: (h && h.glsl) || DEFAULT, uniforms: (h && h.uniforms) || {} };
  version++;
  for (const m of mats) m.needsUpdate = true;
}
export const waterDisplacement = () => hook;
