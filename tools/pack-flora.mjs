// Wraps the plant models listed in assets/flora/registry.json into small scripts,
// build/flora/<id>.js, that the game loads when it needs them (src/engine/floraAssets.js).
// Scripts, not fetch(): the page also works when opened as a plain file.
// Run by `npm run build:world`; on its own: node tools/pack-flora.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'build', 'flora');
fs.mkdirSync(out, { recursive: true });
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.glb': 'model/gltf-binary' };
const reg = JSON.parse(fs.readFileSync(path.join(root, 'assets/flora/registry.json'), 'utf8'));
let bytes = 0, packs = 0;

function file(rel) {
  const p = path.join(root, rel), ext = path.extname(p).toLowerCase();
  if (!fs.existsSync(p)) { console.warn(`pack-flora: missing ${rel}`); return null; }
  if (ext === '.json') return JSON.parse(fs.readFileSync(p, 'utf8'));
  return `data:${MIME[ext] || 'application/octet-stream'};base64,` + fs.readFileSync(p).toString('base64');
}
function pack(id, files) {
  const s = `__floraPack(${JSON.stringify({ id, files })});\n`;
  fs.writeFileSync(path.join(out, id + '.js'), s);
  bytes += s.length; packs++;
}
const join = (e, f) => (e.dir ? `${e.dir}/${f}` : f);

pack('registry', { registry: reg });
const v0 = reg.shared && reg.shared['plants-v0'];
if (v0) {
  const f = { foliage: file(v0.foliage), foliage_c: file(v0.foliage_c), foliage_n: file(v0.foliage_n), foliage_s: file(v0.foliage_s) };
  for (const [b, [c, n]] of Object.entries(v0.bark || {})) { f[`bark:${b}_c`] = file(c); f[`bark:${b}_n`] = file(n); }
  pack('v0-shared', f);
}
for (const [kind, e] of Object.entries(reg.trees || {})) {
  const f = { glb: file(join(e, e.glb)) };
  if (e.meta) f.meta = file(join(e, e.meta));
  if (!f.glb) continue;
  // blender-v1 extras named in <sp>.json: the leaf shadow mask, glow masks
  const tex = (f.meta && f.meta.textures) || {};
  for (const k of ['leaf_s', 'leaf_e', 'bark_e']) if (tex[k] && fs.existsSync(path.join(root, join(e, tex[k])))) f[k] = file(join(e, tex[k]));
  pack('tree-' + kind, f);
}
if (reg.small && reg.small.glb) pack('small', { glb: file(join(reg.small, reg.small.glb)) });
console.log(`pack-flora: ${packs} packs, ${(bytes / 1e6).toFixed(1)} MB in build/flora/`);
