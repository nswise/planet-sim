// Wraps the rock models listed in assets/rocks/registry.json (made by the BLENDER
// session, see ROCKS.md "Rock models") into one small script, build/rocks/rocks.js,
// that src/engine/rocks.js loads. A script, not fetch(): the page also works
// when opened as a plain file. With no registry, it writes nothing and the
// rocks made in code are drawn.
// Run on its own: node tools/pack-rocks.mjs   (or after npm run build:world)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const regPath = path.join(root, 'assets/rocks/registry.json');
const out = path.join(root, 'build', 'rocks');
if (!fs.existsSync(regPath)) {
  fs.rmSync(path.join(out, 'rocks.js'), { force: true });
  console.log('pack-rocks: no assets/rocks/registry.json yet, the rocks made in code are used');
  process.exit(0);
}
const registry = JSON.parse(fs.readFileSync(regPath, 'utf8'));
const files = {};
let bytes = 0;
for (const key in registry.shapes || {}) {
  const list = Array.isArray(registry.shapes[key]) ? registry.shapes[key] : [registry.shapes[key]];
  for (const f of list) {
    const p = path.join(root, 'assets/rocks', f);
    if (!fs.existsSync(p)) { console.warn(`pack-rocks: missing assets/rocks/${f}`); continue; }
    files[f] = 'data:model/gltf-binary;base64,' + fs.readFileSync(p).toString('base64');
    bytes += files[f].length;
  }
}
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'rocks.js'), `__rockPack(${JSON.stringify({ registry, files })});\n`);
console.log(`pack-rocks: ${Object.keys(files).length} models, ${(bytes / 1e6).toFixed(1)} MB in build/rocks/rocks.js`);
