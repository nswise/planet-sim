// Browser stand-ins so engine modules (three.js materials, textures, canvases)
// can be loaded and timed in node. Nothing here draws: it only lets the code
// run so its JavaScript cost can be measured (tools/perf/bench.mjs).

const anything = () => new Proxy(function () {}, {
  get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : k === 'length' ? 0 : anything()),
  apply: () => anything(),
  construct: () => anything(),
  set: () => true,
});

class FakeCtx {
  constructor(c) { this.canvas = c; }
  getImageData(x, y, w, h) { return { data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h }; }
  createImageData(w, h) { return { data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h }; }
  createLinearGradient() { return { addColorStop() {} }; }
  createRadialGradient() { return { addColorStop() {} }; }
  measureText(s) { return { width: String(s).length * 6 }; }
}
for (const k of ['fillRect', 'clearRect', 'strokeRect', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'fill', 'stroke',
  'save', 'restore', 'translate', 'rotate', 'scale', 'drawImage', 'putImageData', 'fillText', 'strokeText', 'ellipse',
  'quadraticCurveTo', 'bezierCurveTo', 'rect', 'clip', 'setTransform', 'resetTransform', 'setLineDash']) FakeCtx.prototype[k] = function () {};

class FakeCanvas {
  constructor() { this.width = 300; this.height = 150; this.style = {}; }
  getContext() { return this._c || (this._c = new FakeCtx(this)); }
  addEventListener() {} removeEventListener() {}
  toDataURL() { return 'data:,'; }
}
class FakeImage {
  constructor() { this.width = 4; this.height = 4; this.complete = true; this.naturalWidth = 4; this.naturalHeight = 4; }
  addEventListener(type, fn) { if (type === 'load') setTimeout(() => fn({ target: this }), 0); }
  removeEventListener() {}
  set src(v) { this._src = v; if (this.onload) setTimeout(() => this.onload({ target: this }), 0); }
  get src() { return this._src; }
}

const el = () => ({ style: {}, classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } }, appendChild() {}, addEventListener() {}, setAttribute() {}, textContent: '', innerHTML: '' });
globalThis.document = {
  createElement: (t) => (t === 'canvas' ? new FakeCanvas() : t === 'img' ? new FakeImage() : el()),
  createElementNS: (ns, t) => (t === 'canvas' ? new FakeCanvas() : t === 'img' ? new FakeImage() : el()),
  getElementById: () => null, addEventListener() {}, body: el(), head: el(), hidden: false,
};
globalThis.Image = FakeImage;
globalThis.HTMLCanvasElement = FakeCanvas;
globalThis.HTMLImageElement = FakeImage;
globalThis.ImageBitmap = class {};
globalThis.OffscreenCanvas = FakeCanvas;
globalThis.window = globalThis;
globalThis.self = globalThis;
globalThis.addEventListener = () => {};
globalThis.location = { hash: '', search: '', href: 'http://localhost/' };
try { Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 8, userAgent: 'node' }, configurable: true }); } catch {}
globalThis.indexedDB = { open() { const rq = {}; setTimeout(() => rq.onerror && rq.onerror(new Error('no db')), 0); return rq; } };
globalThis.localStorage = { _m: new Map(), getItem(k) { return this._m.has(k) ? this._m.get(k) : null; }, setItem(k, v) { this._m.set(k, String(v)); }, removeItem(k) { this._m.delete(k); } };
globalThis.requestAnimationFrame = () => 0;
globalThis.createImageBitmap = async () => new FakeImage();
globalThis.fetch = async () => ({ ok: false, arrayBuffer: async () => new ArrayBuffer(0), json: async () => ({}), text: async () => '' });
globalThis.AudioContext = function () { return anything(); };
globalThis.URL.createObjectURL = () => 'blob:x';
globalThis.Worker = class { postMessage() {} terminate() {} };
export { anything };
