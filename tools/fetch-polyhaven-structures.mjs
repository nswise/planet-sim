// Fetch CC0 architectural PBR textures from Poly Haven for the modular world-building kit.
// All assets are CC0 (credited in CREDITS.md). Run once: node tools/fetch-polyhaven-structures.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'assets', 'textures', 'structures');
fs.mkdirSync(outDir, { recursive: true });

const UA = { 'User-Agent': 'planet-sim-asset-fetch/1.0' };

// Candidate Poly Haven CC0 texture IDs (with clean fallbacks)
const PACKS = [
  { out: 'medieval_stone', ids: ['medieval_blocks_03', 'castle_brick_02_red', 'stone_wall', 'stone_brick_wall_001'] },
  { out: 'dark_timber', ids: ['dark_wood', 'wood_planks_dirt', 'weathered_brown_planks', 'rough_wood'] },
  { out: 'slate_roof', ids: ['roof_slates_02', 'roof_slates_03', 'slate_driveway', 'gray_rocks'] },
  { out: 'aged_plaster', ids: ['plastered_wall_02', 'plastered_wall', 'painted_plaster_wall', 'medieval_red_brick'] },
];

async function fetchJson(url) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}
async function download(url, dest) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

const used = [];
for (const pack of PACKS) {
  const cPath = path.join(outDir, `${pack.out}_c.jpg`);
  const nPath = path.join(outDir, `${pack.out}_n.jpg`);
  if (fs.existsSync(cPath) && fs.existsSync(nPath)) {
    console.log(`skip (exists): ${pack.out}`);
    continue;
  }
  let ok = false;
  for (const id of pack.ids) {
    try {
      const files = await fetchJson(`https://api.polyhaven.com/files/${id}`);
      const diff = files.Diffuse?.['1k']?.jpg?.url;
      const nrm = files.nor_gl?.['1k']?.jpg?.url;
      if (!diff || !nrm) continue;
      await download(diff, cPath);
      await download(nrm, nPath);
      console.log(`downloaded Poly Haven "${id}" -> ${pack.out}_c.jpg & ${pack.out}_n.jpg`);
      used.push({ out: pack.out, id, url: `https://polyhaven.com/a/${id}` });
      ok = true;
      break;
    } catch (e) {
      console.warn(`  try ${id} failed: ${e.message}`);
    }
  }
  if (!ok) console.error(`FAILED all candidates for ${pack.out}`);
}
console.log('SUMMARY:', JSON.stringify(used));
