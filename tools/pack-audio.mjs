// Pack assets/audio/*.mp3 into lazy-loaded build/audio/<id>.js scripts
// so world.html plays real CC0 field recordings over file:// with zero startup cost.

import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');
const SRC = path.join(ROOT, 'assets', 'audio');
const DST = path.join(ROOT, 'build', 'audio');

fs.mkdirSync(DST, { recursive: true });
const mfPath = path.join(SRC, 'manifest.json');
if (!fs.existsSync(mfPath)) {
  console.log('pack-audio: no assets/audio/manifest.json found, skipping.');
  process.exit(0);
}

const manifest = JSON.parse(fs.readFileSync(mfPath, 'utf8'));
let total = 0, count = 0;

for (const entry of manifest) {
  const mp3Path = path.join(SRC, entry.id + '.mp3');
  if (!fs.existsSync(mp3Path)) continue;
  const b64 = fs.readFileSync(mp3Path).toString('base64');
  const js = `window.__audioPack=window.__audioPack||{};window.__audioPack[${JSON.stringify(entry.id)}]=${JSON.stringify(b64)};\n`;
  fs.writeFileSync(path.join(DST, entry.id + '.js'), js);
  total += js.length;
  count++;
}

console.log(`pack-audio: ${count} CC0 recordings, ${(total / 1024).toFixed(0)} KB in build/audio/`);
