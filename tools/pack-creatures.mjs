// Pack assets/creatures/*.glb into lazy-loaded build/creatures/<id>.js scripts
// (works directly over file:// with zero startup cost, identical to pack-props.mjs).

import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');
const SRC = path.join(ROOT, 'assets', 'creatures');
const DST = path.join(ROOT, 'build', 'creatures');

fs.mkdirSync(DST, { recursive: true });
const manifestPath = path.join(SRC, 'manifest.json');
if (!fs.existsSync(manifestPath)) {
  console.log('pack-creatures: no assets/creatures/manifest.json found, skipping.');
  process.exit(0);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
let total = 0;
let count = 0;

for (const entry of manifest) {
  const glbPath = path.join(SRC, entry.id + '.glb');
  if (!fs.existsSync(glbPath)) continue;
  const b64 = fs.readFileSync(glbPath).toString('base64');
  const js = `window.__creaturePack=window.__creaturePack||{};window.__creaturePack[${JSON.stringify(entry.id)}]=${JSON.stringify(b64)};\n`;
  fs.writeFileSync(path.join(DST, entry.id + '.js'), js);
  total += js.length;
  count++;
}

console.log(`pack-creatures: ${count} rigged creatures, ${(total / 1024).toFixed(0)} KB in build/creatures/`);
