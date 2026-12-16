// Download real CC0 photogrammetry 3D rock meshes (.gltf + .bin only, geometry only)
// from Poly Haven into tools/blender/_sources/polyhaven_rocks/ (gitignored).
// Credited in CREDITS.md.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const outRoot = path.join(root, 'tools', 'blender', '_sources', 'polyhaven_rocks');
fs.mkdirSync(outRoot, { recursive: true });
const UA = { 'User-Agent': 'planet-sim-asset-fetch/1.0' };

// Map each rocks-v1 shape -> Poly Haven CC0 photogrammetry 3D scan ID
const MAP = {
  block: 'boulder_01',
  block_long: 'namaqualand_boulder_04',
  wedge: 'namaqualand_boulder_05',
  corestone: 'rock_09',
  cobble: 'moon_rock_03',
  round: 'namaqualand_boulder_02',
  lumpy: 'namaqualand_boulder_03',
  slab: 'moon_rock_05',
  slab_thick: 'moon_rock_06',
  split: 'moon_rock_07',
  split_tall: 'stone_01',
  shard: 'moon_rock_02',
  scoria: 'moon_rock_01',
  bomb: 'moon_rock_04',
  stack: 'rock_07',
  table: 'namaqualand_boulder_06',
};

const uniqueIds = [...new Set(Object.values(MAP))];
for (const id of uniqueIds) {
  const dir = path.join(outRoot, id);
  const gltfPath = path.join(dir, `${id}.gltf`);
  if (fs.existsSync(gltfPath)) { console.log(`skip (cached): ${id}`); continue; }
  fs.mkdirSync(dir, { recursive: true });
  try {
    const files = await (await fetch(`https://api.polyhaven.com/files/${id}`, { headers: UA })).json();
    const entry = files.gltf?.['1k']?.gltf || files.gltf?.['2k']?.gltf;
    if (!entry) { console.warn(`no gltf for ${id}`); continue; }
    // Download only the .bin buffer(s) (skip heavy textures since rocks.js uses triplanar PBR)
    for (const [rel, info] of Object.entries(entry.include || {})) {
      if (!rel.endsWith('.bin')) continue;
      const dest = path.join(dir, path.basename(rel));
      const res = await fetch(info.url, { headers: UA });
      if (!res.ok) throw new Error(`${res.status} ${info.url}`);
      fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
    }
    const gltfRes = await fetch(entry.url, { headers: UA });
    if (!gltfRes.ok) throw new Error(`${gltfRes.status} ${entry.url}`);
    const gltf = await gltfRes.json();
    // Strip external texture/material references so Blender imports geometry instantaneously
    delete gltf.images; delete gltf.textures; delete gltf.samplers; delete gltf.materials;
    for (const m of gltf.meshes || []) for (const pr of m.primitives || []) delete pr.material;
    for (const b of gltf.buffers || []) if (b.uri) b.uri = path.basename(b.uri);
    fs.writeFileSync(gltfPath, JSON.stringify(gltf));
    console.log(`downloaded Poly Haven 3D scan: ${id}`);
  } catch (e) {
    console.warn(`failed ${id}: ${e.message}`);
  }
}
fs.writeFileSync(path.join(outRoot, 'map.json'), JSON.stringify(MAP, null, 2));
console.log('Done fetching Poly Haven 3D rock scans.');
