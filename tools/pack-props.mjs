// Packs assets/props/registry.json + each GLB into lazy-loaded build/props/<id>.js
// scripts so Poly Haven 3D RPG props work straight from file:// (Play World.bat)
// with zero startup overhead.
// Run: node tools/pack-props.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const regPath = path.join(root, 'assets', 'props', 'registry.json');
const out = path.join(root, 'build', 'props');

if (!fs.existsSync(regPath)) {
  console.log('pack-props: no assets/props/registry.json yet');
  process.exit(0);
}
fs.mkdirSync(out, { recursive: true });
const registry = JSON.parse(fs.readFileSync(regPath, 'utf8'));
fs.writeFileSync(path.join(out, 'registry.js'), `__propPack(${JSON.stringify({ id: 'registry', registry })});\n`);

let count = 0, bytes = 0;
for (const p of registry.props || []) {
  const glbPath = path.join(root, 'assets', 'props', p.file);
  if (!fs.existsSync(glbPath)) { console.warn(`pack-props: missing ${p.file}`); continue; }
  const dataUrl = 'data:model/gltf-binary;base64,' + fs.readFileSync(glbPath).toString('base64');
  const js = `__propPack(${JSON.stringify({ id: p.id, glb: dataUrl })});\n`;
  fs.writeFileSync(path.join(out, `${p.id}.js`), js);
  count++;
  bytes += js.length;
}
console.log(`pack-props: ${count} Poly Haven 3D props, ${(bytes / 1e6).toFixed(1)} MB in build/props/`);
