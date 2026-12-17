// Fetches CC0 1.0 Public Domain rigged 3D characters, wildlife, props, and bird
// animations from Quaternius (via trebeljahr/quaternius-showcase) and Mesh2Motion
// into tools/cache/creatures_raw/ for Blender processing (tools/blender/build_humans_and_fauna.py).
//
// All downloaded assets are CC0 1.0 Universal (Public Domain) — see CREDITS.md.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');
const OUT = path.join(ROOT, 'tools', 'cache', 'creatures_raw');
fs.mkdirSync(OUT, { recursive: true });

const Q_BASE = 'https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb';
const M2M_BASE = 'https://raw.githubusercontent.com/Mesh2Motion/mesh2motion-app/main/static/assets';

const ASSETS = [
  // 6 Quaternius CC0 Modular Human NPCs
  ['human_pilgrim.glb',    `${Q_BASE}/modular_women/Medieval.glb`],
  ['human_warden.glb',     `${Q_BASE}/modular_men/King.glb`],
  ['human_traveller.glb',  `${Q_BASE}/modular_men/Adventurer.glb`],
  ['human_villager.glb',   `${Q_BASE}/modular_men/Farmer.glb`],
  ['human_scribe.glb',     `${Q_BASE}/modular_women/Witch.glb`],
  ['human_scout.glb',      `${Q_BASE}/modular_women/Adventurer.glb`],

  // 2 Quaternius CC0 Animated Wildlife Models
  ['fauna_stag.glb',       `${Q_BASE}/animals_pack/Stag.glb`],
  ['fauna_wolf.glb',       `${Q_BASE}/animals_pack/Wolf.glb`],

  // Mesh2Motion CC0 Articulated Bird + Wing Animations (for Raven)
  ['fauna_bird.glb',       `${M2M_BASE}/bird/variations/eagle.glb`],
  ['fauna_bird_flap.glb',  `${M2M_BASE}/bird/animations/flap.glb`],
  ['fauna_bird_glide.glb', `${M2M_BASE}/bird/animations/glide.glb`],

  // CC0 Medieval Fantasy Held Gear (Mesh2Motion props)
  ['prop_sword.glb',       `${M2M_BASE}/props/sword_A.glb`],
  ['prop_staff.glb',       `${M2M_BASE}/props/staff_A.glb`],
  ['prop_axe.glb',         `${M2M_BASE}/props/axe_A.glb`],
  ['prop_bow.glb',         `${M2M_BASE}/props/bow_A_withString.glb`],
];

async function main() {
  let fetched = 0, cached = 0;
  for (const [name, url] of ASSETS) {
    const dest = path.join(OUT, name);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 1000) {
      cached++;
      continue;
    }
    process.stdout.write(`Fetching ${name}... `);
    const res = await fetch(url, { headers: { 'User-Agent': 'planet-sim-asset-fetcher' } });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(dest, buf);
    console.log(`${(buf.length / 1024).toFixed(0)} KB`);
    fetched++;
  }
  console.log(`fetch-cc0-creatures: ready (${fetched} downloaded, ${cached} cached) in tools/cache/creatures_raw/`);
}

main().catch((err) => { console.error(err); process.exit(1); });
