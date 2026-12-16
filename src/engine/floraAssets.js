// Plant models made in Blender, loaded as the game needs them.
//
// What exists is listed in assets/flora/registry.json (see ASSETS.md). The build
// (tools/pack-flora.mjs) wraps every entry's files into build/flora/<id>.js, a
// small script, so the page also works when opened as a plain file. A species'
// pack is fetched the first time a tree of that kind is on screen; until then,
// and for kinds with no entry, the trees grown in code are shown.
// Swapping a model is a registry edit and a rebuild: no code change.
//
// Two formats are read:
//   plants-v0  : first models, from the PLANTS session's own Blender scripts
//                (nodes '<forest|mid|open>_lod<0|1>_<bark|leaf>', no materials;
//                 shared foliage sheet and bark photos; foliage tinted per species).
//   blender-v1 : the BLENDER session's models (nodes '<sp>_<forest|open>_<v>_lod<0|1>',
//                two materials *_bark / *_leaf with embedded textures, COLOR_0 =
//                ambient occlusion, TEXCOORD_1 = (flex, phase) for wind) + <sp>.json.
import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/addons/loaders/GLTFLoader.js';
import { addWind } from '../vegetation.js';
import { foliageLight, addDistanceFade } from './foliage.js';

export const FORM_NAMES = ['forest', 'mid', 'open'];   // form -1, 0, +1

// ---------------------------------------------------------------- packs
const waiting = new Map();
const base = () => (globalThis.FLORA_BASE ?? 'build/flora/');
globalThis.__floraPack = (p) => { const w = waiting.get(p.id); if (w) { waiting.delete(p.id); w(p); } };
function loadPack(id) {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((ok) => {
    waiting.set(id, ok);
    const s = document.createElement('script');
    s.src = base() + id + '.js';
    s.onerror = () => { waiting.delete(id); ok(null); };
    document.head.appendChild(s);
  });
}

function texture(url, srgb, repeat) {
  return new Promise((ok) => {
    if (!url) { ok(null); return; }
    new THREE.TextureLoader().load(url, (t) => {
      t.flipY = false;                                   // glTF's texture convention
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = 4;
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.needsUpdate = true;
      ok(t);
    }, undefined, () => ok(null));
  });
}

function parseGlb(dataUrl) {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1), bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Promise((ok, no) => new GLTFLoader().parse(u.buffer, '', ok, no));
}

// Wind weights in the form vegetation.js's wind shader reads (aWind):
// x trunk bend (grows with height), y limb sway, z phase, w leaf flutter.
// flex/phase (blender-v1) say how bendy each vertex is; otherwise guessed from
// height and distance from the trunk.
function windWeights(g, H, leaf, sway = 0) {
  const p = g.attributes.position, n = p.count, w = new Float32Array(n * 4);
  const fx = g.attributes.uv1 || g.attributes.uv2 || null;
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = Math.max(0, y / H), r = Math.hypot(x, z);
    if (sway) {
      w[i * 4 + 1] = sway * Math.min(1, h);
      w[i * 4 + 3] = 0.02;
    } else {
      w[i * 4] = 0.4 * h * h;
      const flex = fx ? fx.getX(i) : Math.min(1, r / (0.25 * H + 1));
      w[i * 4 + 1] = flex * 0.3 * h;
      w[i * 4 + 3] = leaf ? 0.03 * (fx ? flex : 1) : 0;
    }
    w[i * 4 + 2] = fx ? fx.getY(i) * 6.283 : ((Math.sin(x * 12.9898 + z * 78.233 + Math.floor(y) * 3.7) * 43758.5453) % 1);
  }
  g.setAttribute('aWind', new THREE.BufferAttribute(w, 4));
}

function setColor(g, r, gg, b) {
  const c = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < c.length; i += 3) { c[i] = r; c[i + 1] = gg; c[i + 2] = b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
}

// The plants-v0 sheet keeps each photo's own hues. Tinted per species, a
// bluish needle against a brown twig comes out teal; so each tile is brought
// most of the way to its average hue, keeping the photo's light and shade.
function evenHue(tex, meta) {
  const img = tex.image, w = img.width, h = img.height;
  if (!w || typeof document === 'undefined') return;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0);
  const d = cx.getImageData(0, 0, w, h), px = d.data, N = meta.grid, tw = w / N, th = h / N;
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const srgb = (c) => Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
  const LUT = new Float32Array(256).map((_, i) => lin(i / 255));
  meta.tiles.forEach((name, t) => {
    const m = meta.mean[name], lm = 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2] || 1;
    const x0 = (t % N) * tw, y0 = Math.floor(t / N) * th;     // tile 0 is top-left
    for (let y = y0; y < y0 + th; y++) for (let x = x0; x < x0 + tw; x++) {
      const i = (y * w + x) * 4, r = LUT[px[i]], g = LUT[px[i + 1]], b = LUT[px[i + 2]];
      const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / lm;
      px[i] = srgb(Math.min(1, 0.25 * r + 0.75 * l * m[0]));
      px[i + 1] = srgb(Math.min(1, 0.25 * g + 0.75 * l * m[1]));
      px[i + 2] = srgb(Math.min(1, 0.25 * b + 0.75 * l * m[2]));
    }
  });
  cx.putImageData(d, 0, 0);
  tex.image = cv; tex.needsUpdate = true;
}

// ---------------------------------------------------------------- materials
function barkMat(wind, map, normal) {
  const m = new THREE.MeshLambertMaterial({ map, normalMap: normal, vertexColors: true });
  if (normal) m.normalScale.set(1.2, 1.2);
  addWind(m, wind, 'glb-bark');
  foliageLight(m, 0.18);
  m.customProgramCacheKey = () => 'glb-bark-lit';
  addDistanceFade(m, 75, 105, false);
  return m;
}
function leafMat(wind, map, normal) {
  const m = new THREE.MeshLambertMaterial({ map, normalMap: normal, vertexColors: true, alphaTest: 0.4, side: THREE.DoubleSide });
  addWind(m, wind, 'glb-leaf');
  foliageLight(m);
  m.customProgramCacheKey = () => 'glb-leaf-lit';
  addDistanceFade(m, 75, 105, false);
  return m;
}
// shadows from each twig's filled outline where there is one, never from single needles
// grey: the mask's shape is in its grey level, not its alpha (blender-v1 <sp>_leaf_s.png)
function leafDepth(shadowMap, grey = false) {
  return new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: grey ? null : shadowMap, alphaMap: grey ? shadowMap : null, alphaTest: 0.5, side: THREE.DoubleSide });
}

// ---------------------------------------------------------------- the registry
export class Flora {
  // block: metres per block (models are in metres; the game's tree matrices in blocks).
  // onReady(what, name): called when a tree kind ('tree') or the small plants ('small') arrive.
  constructor(wind, block, onReady) {
    this.wind = wind; this.block = block; this.onReady = onReady;
    this.reg = null; this.trees = new Map(); this.small = null; this.v0 = null;
    this.ready = loadPack('registry').then((p) => {
      this.reg = p ? p.files.registry : null;
      if (this.reg && this.reg.small) this.loadSmall();
    });
  }

  // The loaded models of a tree kind, or null (and its loading is started).
  tree(kind) {
    const s = this.trees.get(kind);
    if (s) return s.data;
    if (!this.reg || !this.reg.trees || !this.reg.trees[kind]) return null;
    const st = { data: null };
    this.trees.set(kind, st);
    this.loadTree(kind).then((d) => { st.data = d; if (d) this.onReady('tree', kind); })
      .catch((e) => console.warn('flora: could not load', kind, e));
    return null;
  }

  has(kind) { return !!(this.reg && this.reg.trees && this.reg.trees[kind]); }

  // the shared files of plants-v0: foliage sheet, bark photos
  sharedV0() {
    if (!this.v0) {
      this.v0 = loadPack('v0-shared').then(async (p) => {
        if (!p) return null;
        const f = p.files;
        const [fc, fn, fs] = await Promise.all([texture(f.foliage_c, true), texture(f.foliage_n, false), texture(f.foliage_s, false)]);
        if (fc) evenHue(fc, f.foliage);
        const barks = {};
        for (const k of Object.keys(f)) {
          const m = /^bark:(.+)_c$/.exec(k);
          if (m) {
            const [c, n] = await Promise.all([texture(f[k], true, true), texture(f[`bark:${m[1]}_n`], false, true)]);
            barks[m[1]] = barkMat(this.wind, c, n);
          }
        }
        return { meta: f.foliage, leafMat: leafMat(this.wind, fc, fn), leafDepth: leafDepth(fs), leafMap: fc, barks };
      });
    }
    return this.v0;
  }

  async loadTree(kind) {
    const e = this.reg.trees[kind];
    const p = await loadPack('tree-' + kind);
    if (!p) return null;
    const gltf = await parseGlb(p.files.glb);
    gltf.scene.updateMatrixWorld(true);
    const B = this.block;
    const prep = (g, H, leaf) => {
      g = g.clone();
      g.applyMatrix4(prep.m);
      g.scale(1 / B, 1 / B, 1 / B);
      windWeights(g, H, leaf);
      g.computeBoundingBox(); g.computeBoundingSphere();
      return g;
    };
    if (e.format === 'plants-v0') {
      const sh = await this.sharedV0();
      if (!sh) return null;
      const H = e.H / B, mean = sh.meta.mean[e.tile];
      const forms = { forest: [{}], mid: [{}], open: [{}] };
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        const [form, lod, part] = o.name.split('_');
        if (!forms[form]) return;
        prep.m = o.matrixWorld;
        const g = prep(o.geometry, H, part === 'leaf');
        // the sheet keeps the photos' own colours: divided by the tile's average
        // colour, the species' colour given per tree comes out right
        if (part === 'leaf') setColor(g, 1 / mean[0], 1 / mean[1], 1 / mean[2]); else setColor(g, 1, 1, 1);
        (forms[form][0][lod] ||= {})[part] = g;
      });
      return { kind, H, tinted: true, forms, barkMat: sh.barks[e.bark] || Object.values(sh.barks)[0], leafMat: sh.leafMat, leafDepth: sh.leafDepth, leafMap: sh.leafMap };
    }
    if (e.format === 'blender-v1') {
      const meta = p.files.meta || {};
      // the Blender agent's shadow mask: the leaf cards' filled outline, so
      // shadows are dappled patches, never single needles
      const shadowMask = p.files.leaf_s ? await texture(p.files.leaf_s, false) : null;
      const forms = { forest: [], open: [] };
      let barkM = null, leafM = null, depthM = null, leafMap = null, H = 0;
      const nodes = new Map();
      gltf.scene.traverse((o) => { const m = /_(forest|open)_(\d+)_lod(\d)$/.exec(o.name); if (m) nodes.set(o, m); });
      for (const [node, m] of nodes) {
        const [, form, v, lod] = m;
        node.traverse((o) => {
          if (!o.isMesh) return;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          const leaf = /_leaf/.test(mats[0].name), mat = mats[0];
          const box = new THREE.Box3().setFromObject(node);
          H = Math.max(H, box.max.y / B);
          prep.m = o.matrixWorld;
          const g = prep(o.geometry, box.max.y / B, leaf);
          if (!g.attributes.color) setColor(g, 1, 1, 1);
          if (leaf && !leafM) { leafMap = mat.map; leafM = leafMat(this.wind, mat.map, mat.normalMap); depthM = shadowMask ? leafDepth(shadowMask, true) : leafDepth(mat.map); }
          if (!leaf && !barkM) {
            if (mat.map) mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping;
            if (mat.normalMap) mat.normalMap.wrapS = mat.normalMap.wrapT = THREE.RepeatWrapping;
            barkM = barkMat(this.wind, mat.map, mat.normalMap);
          }
          const slot = ((forms[form][+v - 1] ||= {})['lod' + lod] ||= {});
          slot[leaf ? 'leaf' : 'bark'] = g;
        });
      }
      for (const f of Object.keys(forms)) forms[f] = forms[f].filter(Boolean);
      forms.mid = forms.forest.length ? forms.forest : forms.open;
      if (!forms.forest.length) forms.forest = forms.open;
      if (!forms.open.length) forms.open = forms.forest;
      if (!forms.open.length) return null;
      return { kind, H, tinted: false, forms, barkMat: barkM, leafMat: leafM, leafDepth: depthM, leafMap, meta };
    }
    console.warn('flora: unknown format', e.format, kind);
    return null;
  }

  async loadSmall() {
    const e = this.reg.small;
    const p = await loadPack('small');
    if (!p) return;
    if (e.format === 'plants-v0') {
      const sh = await this.sharedV0();
      if (!sh) return;
      const gl = await parseGlb(p.files.glb);
      gl.scene.updateMatrixWorld(true);
      const small = {};
      gl.scene.traverse((o) => {
        if (!o.isMesh) return;
        const name = o.name.split('_')[0], tile = e.tiles && e.tiles[name];
        if (!tile) return;
        const g = o.geometry.clone();
        g.applyMatrix4(o.matrixWorld);
        g.computeBoundingBox();
        const mean = sh.meta.mean[tile];
        setColor(g, 1 / mean[0], 1 / mean[1], 1 / mean[2]);
        small[name] = g;
      });
      this.small = { geos: small, mat: sh.leafMat };
      this.onReady('small');
    }
  }

  // A small plant from Blender, fitted to the size of the one grown in code (ref),
  // so the placement's sizes still hold. null if there is none.
  smallGeometry(name, ref, water, byHeight) {
    const src = this.small && this.small.geos[name];
    if (!src) return null;
    const g = src.clone();
    ref.computeBoundingBox();
    const a = g.boundingBox, b = ref.boundingBox;
    const wa = Math.max(a.max.x - a.min.x, a.max.z - a.min.z), wb = Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
    const ha = a.max.y - a.min.y, hb = b.max.y - b.min.y;
    // one scale, so the plant keeps its shape: by height for blades and stems, by width for the rest
    const s = byHeight && ha > 0.05 && hb > 0.05 ? hb / ha : wa > 1e-3 && wb > 1e-3 ? wb / wa : 1;
    g.scale(s, s, s);
    g.translate(0, b.min.y - a.min.y * s, 0);
    g.computeBoundingBox();
    windWeights(g, Math.max(0.05, g.boundingBox.max.y), true, water ? 0.05 : 0.3);
    g.computeBoundingSphere();
    return g;
  }
}
