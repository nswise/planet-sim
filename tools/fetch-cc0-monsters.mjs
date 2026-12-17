// Fetches Mesh2Motion CC0 articulated Spider model & animations into tools/cache/creatures_raw/
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');
const OUT = path.join(ROOT, 'tools', 'cache', 'creatures_raw');
fs.mkdirSync(OUT, { recursive: true });

const M2M = 'https://raw.githubusercontent.com/Mesh2Motion/mesh2motion-app/main/static/assets';
const FILES = [
  ['monster_spider.glb',      `${M2M}/spider/model.glb`],
  ['monster_spider_idle.glb', `${M2M}/spider/animations/idle.glb`],
  ['monster_spider_walk.glb', `${M2M}/spider/animations/walk.glb`],
  ['monster_spider_run.glb',  `${M2M}/spider/animations/attack.glb`],
];

async function main() {
  for (const [name, url] of FILES) {
    const dest = path.join(OUT, name);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 1000) continue;
    const r = await fetch(url, { headers: { 'User-Agent': 'planet-sim' } });
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
    fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
    console.log('fetched', name);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
