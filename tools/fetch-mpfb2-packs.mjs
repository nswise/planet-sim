// Downloads official CC0 MakeHuman / MPFB2 realistic adult human asset packs
// into tools/cache/mpfb2_packs/ and extracts them into tools/cache/mpfb2_data/
// for Blender 5.3 realistic character generation (tools/blender/build_realistic_humans.py).
// All packs are 100% CC0 1.0 Public Domain (see CREDITS.md).

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');
const ZIP_DIR = path.join(ROOT, 'tools', 'cache', 'mpfb2_packs');
const DATA_DIR = path.join(ROOT, 'tools', 'cache', 'mpfb2_data');
fs.mkdirSync(ZIP_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

const PACKS = [
  'makehuman_system_assets',
  'suits02',
  'hats02',
  'masks01',
  'gloves01',
  'shoes01',
  'dress01',
  'shirts01',
  'pants01',
  'equipment01',
];

async function downloadPack(name) {
  const zipPath = path.join(ZIP_DIR, `${name}_cc0.zip`);
  const doneMark = path.join(DATA_DIR, `.extracted_${name}`);
  if (fs.existsSync(doneMark)) {
    console.log(`[cached] ${name}`);
    return;
  }
  if (!fs.existsSync(zipPath) || fs.statSync(zipPath).size < 10000) {
    const url = `https://files.makehumancommunity.org/asset_packs/${name}/${name}_cc0.zip`;
    console.log(`[downloading] ${name} ...`);
    const res = await fetch(url, { headers: { 'User-Agent': 'planet-sim-mpfb2' } });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const out = fs.createWriteStream(zipPath);
    const reader = res.body.getReader();
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      out.write(Buffer.from(value));
      bytes += value.length;
    }
    await new Promise((resolve, reject) => { out.on('finish', resolve); out.on('error', reject); out.end(); });
    console.log(`[downloaded] ${name} (${(bytes / 1e6).toFixed(1)} MB)`);
  }
  console.log(`[extracting] ${name} ...`);
  // Use Windows built-in tar.exe (fast, native zip extraction on Win11!)
  execFileSync('tar', ['-xf', zipPath, '-C', DATA_DIR], { stdio: 'inherit' });
  fs.writeFileSync(doneMark, 'ok\n');
  console.log(`[ready] ${name}`);
}

async function main() {
  // Download 4 packs concurrently for speed
  const queue = [...PACKS];
  const workers = Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const name = queue.shift();
      await downloadPack(name);
    }
  });
  await Promise.all(workers);
  console.log('fetch-mpfb2-packs: ALL 10 CC0 MakeHuman packs ready in tools/cache/mpfb2_data/');
}

main().catch((e) => { console.error(e); process.exit(1); });
