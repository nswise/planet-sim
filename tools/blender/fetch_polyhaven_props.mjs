// Download 18 real CC0 3D models (cosmic horror / dark medieval fantasy RPG props & structures)
// from Poly Haven (1k glTF + textures) into tools/blender/_sources/polyhaven_props/ (gitignored).
// All assets are CC0 and credited in CREDITS.md.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const outRoot = path.join(root, 'tools', 'blender', '_sources', 'polyhaven_props');
fs.mkdirSync(outRoot, { recursive: true });
const UA = { 'User-Agent': 'planet-sim-asset-fetch/1.0' };

export const PROPS = [
  { id: 'gothic_statue', name: 'Gothic Statue', category: 'Props', clearRadius: 1.5 },
  { id: 'large_castle_door', name: 'Castle Door', category: 'Buildings', clearRadius: 3.0 },
  { id: 'large_iron_gate', name: 'Iron Gate', category: 'Buildings', clearRadius: 3.0 },
  { id: 'modular_wooden_pier', name: 'Wooden Pier', category: 'Buildings', clearRadius: 3.5, walkable: true },
  { id: 'stone_fire_pit', name: 'Stone Fire Pit', category: 'Props', clearRadius: 1.8, light: { color: 0xff7b29, intensity: 10, dist: 16, y: 0.65 } },
  { id: 'street_lamp_01', name: 'Gothic Street Lamp', category: 'Props', clearRadius: 1.0, light: { color: 0xffb357, intensity: 11, dist: 22, y: 3.2 } },
  { id: 'Lantern_01', name: 'Brass Lantern', category: 'Props', clearRadius: 0.4, light: { color: 0xffa842, intensity: 6, dist: 12, y: 0.28 } },
  { id: 'vintage_oil_lamp', name: 'Oil Lamp', category: 'Props', clearRadius: 0.4, light: { color: 0xff9b38, intensity: 5, dist: 10, y: 0.24 } },
  { id: 'treasure_chest', name: 'Treasure Chest', category: 'Props', clearRadius: 1.0, walkable: true },
  { id: 'wine_barrel_01', name: 'Oak Barrel', category: 'Props', clearRadius: 0.7, walkable: true },
  { id: 'wooden_crate_01', name: 'PolyHaven Crate', category: 'Props', clearRadius: 0.9, walkable: true },
  { id: 'GothicCabinet_01', name: 'Gothic Cabinet', category: 'Props', clearRadius: 1.1 },
  { id: 'WoodenTable_01', name: 'Tavern Table', category: 'Props', clearRadius: 1.4, walkable: true },
  { id: 'WoodenChair_01', name: 'Tavern Chair', category: 'Props', clearRadius: 0.7, walkable: true },
  { id: 'wooden_bookshelf_worn', name: 'Worn Bookshelf', category: 'Props', clearRadius: 1.1 },
  { id: 'vintage_grandfather_clock_01', name: 'Grandfather Clock', category: 'Props', clearRadius: 0.9 },
  { id: 'brass_candleholders', name: 'Ritual Candles', category: 'Props', clearRadius: 0.4, light: { color: 0xffb85c, intensity: 4, dist: 9, y: 0.35 } },
  { id: 'dead_tree_trunk', name: 'Dead Tree Trunk', category: 'Props', clearRadius: 1.8, walkable: true },
  // Wave 2 — cosmic horror / dark medieval dungeon, tavern & village dressing
  { id: 'Chandelier_01', name: 'Iron Chandelier', category: 'Props', clearRadius: 1.0, light: { color: 0xffb252, intensity: 10, dist: 18, y: 0.65 } },
  { id: 'industrial_wall_sconce', name: 'Wall Sconce', category: 'Props', clearRadius: 0.4, light: { color: 0xffa644, intensity: 7, dist: 14, y: 0.35 } },
  { id: 'wooden_lantern_01', name: 'Wooden Lantern', category: 'Props', clearRadius: 0.45, light: { color: 0xffa94a, intensity: 7, dist: 14, y: 0.35 } },
  { id: 'caged_hanging_light', name: 'Caged Dungeon Lamp', category: 'Props', clearRadius: 0.5, light: { color: 0xffa042, intensity: 8, dist: 16, y: 0.4 } },
  { id: 'wooden_ladder', name: 'Wooden Ladder', category: 'Buildings', clearRadius: 0.8 },
  { id: 'painted_wooden_bench', name: 'Village Bench', category: 'Props', clearRadius: 1.1, walkable: true },
  { id: 'wooden_bucket_01', name: 'Wooden Bucket', category: 'Props', clearRadius: 0.5 },
  { id: 'wooden_axe', name: 'Woodcutter Axe', category: 'Props', clearRadius: 0.4 },
  { id: 'kite_shield', name: 'Heraldic Shield', category: 'Props', clearRadius: 0.5 },
  { id: 'book_encyclopedia_set_01', name: 'Occult Tomes', category: 'Props', clearRadius: 0.4 },
  { id: 'tree_stump_01', name: 'Tree Stump', category: 'Props', clearRadius: 1.0, walkable: true },
  { id: 'wicker_basket_01', name: 'Wicker Basket', category: 'Props', clearRadius: 0.6 },
  { id: 'ceramic_vase_01', name: 'Ruined Amphora', category: 'Props', clearRadius: 0.45 },
  { id: 'wooden_stool_01', name: 'Tavern Stool', category: 'Props', clearRadius: 0.55, walkable: true },
];

for (const item of PROPS) {
  const dir = path.join(outRoot, item.id);
  const gltfPath = path.join(dir, `${item.id}.gltf`);
  if (fs.existsSync(gltfPath)) { console.log(`skip (cached): ${item.id}`); continue; }
  fs.mkdirSync(dir, { recursive: true });
  try {
    const files = await (await fetch(`https://api.polyhaven.com/files/${item.id}`, { headers: UA })).json();
    const entry = files.gltf?.['1k']?.gltf || files.gltf?.['2k']?.gltf;
    if (!entry) { console.warn(`no gltf for ${item.id}`); continue; }
    for (const [rel, info] of Object.entries(entry.include || {})) {
      const dest = path.join(dir, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const res = await fetch(info.url, { headers: UA });
      if (!res.ok) throw new Error(`${res.status} ${info.url}`);
      fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
    }
    const gltfRes = await fetch(entry.url, { headers: UA });
    if (!gltfRes.ok) throw new Error(`${gltfRes.status} ${entry.url}`);
    fs.writeFileSync(gltfPath, Buffer.from(await gltfRes.arrayBuffer()));
    console.log(`downloaded Poly Haven 3D prop: ${item.id}`);
  } catch (e) {
    console.warn(`failed ${item.id}: ${e.message}`);
  }
}
fs.writeFileSync(path.join(outRoot, 'manifest.json'), JSON.stringify(PROPS, null, 2));
console.log('Done fetching Poly Haven 3D props.');
