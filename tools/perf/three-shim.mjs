// three.js for the node smoke run (smoke-main.mjs): the real library, with the
// WebGLRenderer and PMREMGenerator replaced by stand-ins that draw nothing but
// keep the parts of the interface the game uses. Lets main.js's frame loop run
// in node so a mistake in its hooks shows up as an error.
export * from '../../vendor/three.module.js';
import * as T from '../../vendor/three.module.js';

export class WebGLRenderer {
  constructor(params = {}) {
    this.params = params;
    this.domElement = globalThis.document.createElement('canvas');
    this.domElement.requestPointerLock = () => {};
    this.shadowMap = { enabled: false, type: 0, autoUpdate: true, needsUpdate: false };
    this.capabilities = { reversedDepthBuffer: !!params.reversedDepthBuffer, logarithmicDepthBuffer: !!params.logarithmicDepthBuffer, maxSamples: 4 };
    this.info = { autoReset: true, render: { calls: 0, triangles: 0, points: 0, lines: 0, frame: 0 }, memory: { geometries: 0, textures: 0 }, programs: [], reset() { this.render.calls = 0; this.render.triangles = 0; } };
    this.autoClear = true;
    this.toneMapping = T.NoToneMapping;
    this.outputColorSpace = T.SRGBColorSpace;
    this._rt = null; this._w = 1920; this._h = 1080;
    this.renders = 0; this.shadowRedraws = 0; this.targets = [];
  }
  getContext() { return null; }
  setPixelRatio() {} setSize(w, h) { this._w = w; this._h = h; }
  getDrawingBufferSize(v) { return v.set(this._w, this._h); }
  getSize(v) { return v.set(this._w, this._h); }
  getPixelRatio() { return 1; }
  getRenderTarget() { return this._rt; }
  setRenderTarget(rt) { this._rt = rt; if (rt && !this.targets.includes(rt)) this.targets.push(rt); }
  getClearColor(c) { return c.set(0, 0, 0); } getClearAlpha() { return 1; } setClearColor() {} clear() {}
  compile() {} dispose() {}
  render(scene, camera) {
    this.renders++;
    if (this.info.autoReset) this.info.reset();
    if (scene.matrixWorldAutoUpdate !== false) scene.updateMatrixWorld();
    if (camera.parent === null && camera.matrixWorldAutoUpdate !== false) camera.updateMatrixWorld();
    // the shadow pass's matrix, as three.js makes it, for every shadow-casting directional light
    if (this.shadowMap.enabled && (this.shadowMap.autoUpdate || this.shadowMap.needsUpdate)) {
      scene.traverseVisible((o) => { if (o.isDirectionalLight && o.castShadow) { o.shadow.updateMatrices(o); this.shadowRedraws++; } });
      this.shadowMap.needsUpdate = false;
    }
    let calls = 0;
    scene.traverseVisible((o) => { if (o.isMesh || o.isPoints || o.isLine) calls++; if (o.onBeforeRender && o.isMesh && o.onBeforeRender !== T.Object3D.prototype.onBeforeRender) o.onBeforeRender(this, scene, camera, o.geometry, o.material); });
    this.info.render.calls += calls;
  }
}

export class PMREMGenerator {
  constructor() {}
  fromScene() { return { texture: new T.Texture() }; }
  compileEquirectangularShader() {} dispose() {}
}
