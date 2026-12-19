// PERF (PERF.md, fix 1): how the frame is drawn, and with which depth buffer.
//
// The moon needs depth from 0.2 m (the ground at your feet) to 50,000 km (the
// giant and its rings). Until now this was done with three.js's logarithmic
// depth buffer, which writes gl_FragDepth in every fragment shader. A shader
// that writes its own depth turns off the GPU's early depth test, so every
// hidden fragment (hills behind hills, ground under grass and trees) ran the
// full ground shader before being thrown away.
//
// "rev" mode (the default where the browser has EXT_clip_control): a reversed
// depth buffer (near = 1, far = 0) in 32-bit float. Float precision is
// relative, so reversed float depth keeps about 7 significant digits at every
// distance: better than the logarithmic buffer near the eye and as good far
// away, with early depth rejection back on. The canvas's own depth buffer is
// 24-bit fixed point (no gain from reversing it), so the scene is drawn into an
// off-screen target with a float depth buffer and 4x MSAA (as the canvas had),
// then copied to the screen in one cheap full-screen pass.
//   Colour: the target is tagged so three.js writes into it exactly what it
// writes into the canvas (sRGB-encoded colour, 8 bits, blended the same way),
// and the copy writes it unchanged, so the picture should be identical.
//
// "log" mode (#depth=log, or automatic when EXT_clip_control is missing): the
// old way, drawn straight into the canvas.

import * as THREE from 'three';

// What the page asked for: #depth=log forces the old buffer; anything else
// (default) uses the reversed float buffer when the browser supports it.
export function depthModeFrom(hash) {
  const m = /(?:^|[#&?])depth=([a-z]+)/.exec(hash || '');
  return m && m[1] === 'log' ? 'log' : 'rev';
}

// Does this browser's WebGL2 have EXT_clip_control? (probed on a throwaway
// canvas before the real renderer exists, so the canvas can skip its own MSAA)
export function probeClipControl() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return false;
    const ok = !!gl.getExtension('EXT_clip_control');
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return ok;
  } catch (e) { return false; }
}

// Where a "sky" shader that pins its vertices to the far plane should put z:
// z = 0.9999 w with a normal buffer, z = 0 with a reversed one (far = 0).
export const FAR_PLANE_GLSL = `
#ifdef USE_REVERSED_DEPTH_BUFFER
  gl_Position.z = 0.0;
#else
  gl_Position.z = gl_Position.w * 0.9999;
#endif`;

// Depth resolution (metres) at distance z for a depth buffer of the given kind,
// for the tests and PERF.md: how far apart two surfaces must be to sort.
//   'd24'    : standard 24-bit fixed point, near n, far f
//   'log'    : three.js logarithmic buffer (24-bit, log2(z + 1) / log2(f + 1))
//   'revf32' : reversed 32-bit float (depth ~ n / z, float spacing 2^-23 relative)
export function depthStep(kind, z, n, f) {
  if (kind === 'd24') {
    // d = (1/n - 1/z) / (1/n - 1/f); dd/dz = (1/z^2) / (1/n - 1/f)
    return (z * z * (1 / n - 1 / f)) / 16777216;
  }
  if (kind === 'log') {
    // d = log2(z + 1) / log2(f + 1); dd/dz = 1 / ((z + 1) ln2 log2(f + 1))
    return ((z + 1) * Math.LN2 * Math.log2(f + 1)) / 16777216;
  }
  if (kind === 'revf32') {
    // d = n (f - z) / (z (f - n)) ~ n / z; a float holds d to 2^-23 of itself,
    // so dz / z = 2^-23 (independent of z, until d meets the float's smallest normal)
    const d = (n * (f - z)) / (z * (f - n));
    return d > 1.2e-38 ? z / 8388608 : Infinity;
  }
  return NaN;
}

const COPY_VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.5, 1.0); }';
const COPY_FS = 'uniform sampler2D tMap; varying vec2 vUv; void main() { gl_FragColor = texture2D(tMap, vUv); }';

export class RenderPipe {
  // renderer: made with reversedDepthBuffer: true when mode is 'rev'
  constructor(renderer, mode = 'rev') {
    this.renderer = renderer;
    this.reversed = mode === 'rev' && !!(renderer.capabilities && renderer.capabilities.reversedDepthBuffer);
    this.mode = this.reversed ? 'rev' : 'log';
    renderer.info.autoReset = false;     // the copy pass must not wipe the frame's counts
    this.size = new THREE.Vector2();
    this.rt = null;
    if (!this.reversed) return;
    renderer.getDrawingBufferSize(this.size);
    const w = Math.max(1, this.size.x), h = Math.max(1, this.size.y);
    const depthTexture = new THREE.DepthTexture(w, h, THREE.FloatType);
    const maxS = renderer.capabilities.maxSamples || 4;
    this.rt = new THREE.WebGLRenderTarget(w, h, {
      samples: Math.min(4, maxS), type: THREE.UnsignedByteType, format: THREE.RGBAFormat,
      depthBuffer: true, stencilBuffer: false, depthTexture,
      generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    });
    this.rt.texture.internalFormat = 'RGBA8';            // plain 8-bit storage, like the canvas
    this.rt.texture.colorSpace = THREE.SRGBColorSpace;   // ...holding sRGB-encoded colour
    // three.js writes display-ready (sRGB) colour only into the canvas and into
    // XR targets; tagging this target as one makes every material write exactly
    // what it would write to the canvas. (Only colour space and tone mapping read
    // this flag in r187; see PERF.md.)
    this.rt.isXRRenderTarget = true;
    this.rt.resolveDepthBuffer = false;                  // depth is never read back
    this.copyMat = new THREE.ShaderMaterial({
      uniforms: { tMap: { value: this.rt.texture } }, vertexShader: COPY_VS, fragmentShader: COPY_FS,
      depthTest: false, depthWrite: false, toneMapped: false, fog: false,
    });
    const g = new THREE.BufferGeometry();          // one triangle that covers the screen
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.copyMesh = new THREE.Mesh(g, this.copyMat);
    this.copyMesh.frustumCulled = false;
    this.copyScene = new THREE.Scene();
    this.copyScene.add(this.copyMesh);
    this.copyCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  // first thing in the frame: the counters of renderer.info start from zero
  beginFrame() { this.renderer.info.reset(); }

  render(scene, camera) {
    const r = this.renderer;
    if (!this.rt) { r.render(scene, camera); return; }
    r.getDrawingBufferSize(this.size);
    const w = Math.max(1, this.size.x), h = Math.max(1, this.size.y);
    if (w !== this.rt.width || h !== this.rt.height) this.rt.setSize(w, h);
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.rt);
    r.render(scene, camera);
    r.setRenderTarget(prev);
    r.render(this.copyScene, this.copyCam);
  }
}
