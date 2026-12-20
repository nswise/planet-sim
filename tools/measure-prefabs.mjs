// SURVIVAL: measures the built-in World Builder pieces (worldobjects.js) and
// writes src/engine/buildcost.table.js: for each piece that is built from
// boxes and cylinders, the solid volume (m3) of each look it uses (stone,
// timber, slate, iron, glass...). buildcost.js turns those volumes into the
// materials a piece costs in Survival mode.
//
// Run after changing a piece's geometry:  node tools/measure-prefabs.mjs
// (tests/survival.test.mjs runs it in --check mode and fails if the table is stale.)
//
// How: esbuild bundles worldobjects.js for node (three.js from vendor/, the
// textures stubbed out), each piece is built once and every mesh is measured:
//   BoxGeometry       w x h x d
//   CylinderGeometry  a frustum of a regular n-gon (the segment count used),
//                     V = h/3 (A1 + A2 + sqrt(A1 A2)), A = n/2 r^2 sin(2 pi / n)
//   closed prisms     (modularpieces.js, userData.solid) their enclosed volume
//   other geometry    (the roof's gable triangles) its area x 5 cm of boarding
// times the mesh's world scale. Looks are told apart by their base colour.
import { build } from 'esbuild';
import { writeFileSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, 'src', 'engine', 'buildcost.table.js');
const check = process.argv.includes('--check');

const dir = mkdtempSync(join(tmpdir(), 'measure-prefabs-'));
const entry = join(dir, 'entry.mjs');
writeFileSync(entry, `
globalThis.document = globalThis.document || { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {}, setAttribute() {} }), createElement: () => ({ getContext: () => null, style: {} }) };
export * as THREE from 'three';
export { PREFABS } from ${JSON.stringify(join(root, 'src', 'engine', 'worldobjects.js'))};
`);
const outFile = join(dir, 'bundle.mjs');
await build({
  entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: outFile, logLevel: 'warning',
  alias: { three: join(root, 'vendor', 'three.module.js') }, loader: { '.jpg': 'empty', '.png': 'empty' },
});
const { THREE, PREFABS } = await import(pathToFileURL(outFile).href);
rmSync(dir, { recursive: true, force: true });

// the looks (worldobjects.js getMats), by base colour
const LOOK = {
  0xbcb8b0: 'stone', 0x74767c: 'darkStone', 0x252830: 'obsidian', 0x62d6b4: 'runeGlow',
  0x9b8268: 'timber', 0xbfa07e: 'plank', 0xd6cab8: 'plaster', 0x8d95a0: 'slate',
  0x24262b: 'iron', 0xffd28a: 'lanternGlass', 0xffe0a0: 'windowGlass',
};
const ngon = (r, n) => (n / 2) * r * r * Math.sin((2 * Math.PI) / n);
function volume(geo) {
  const p = geo.parameters || {};
  if (geo.type === 'BoxGeometry') return p.width * p.height * p.depth;
  if (geo.type === 'CylinderGeometry') {
    const a1 = ngon(p.radiusTop, p.radialSegments), a2 = ngon(p.radiusBottom, p.radialSegments);
    return (p.height / 3) * (a1 + a2 + Math.sqrt(a1 * a2));
  }
  const pos = geo.attributes.position, idx = geo.index;
  // MODULAR BUILDING: closed prisms (modularpieces.js prismGeometry, userData.solid):
  // the enclosed volume by the divergence theorem, sum of v0 . (v1 x v2) / 6
  if (geo.userData && geo.userData.solid) {
    const n = idx ? idx.count : pos.count;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let v = 0;
    for (let i = 0; i < n; i += 3) {
      const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
      a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
      v += a.dot(b.cross(c)) / 6;
    }
    return Math.abs(v);
  }
  // flat triangles: area x 5 cm
  const n = idx ? idx.count : pos.count;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let area = 0;
  for (let i = 0; i < n; i += 3) {
    const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
    a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
    area += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  // the gables are drawn as two triangles back to back: count one face
  return (area / 2) * 0.05;
}

const table = {};
const unknown = new Set();
for (const def of Object.values(PREFABS)) {
  if (def.parts || def.packId || def.glbUrl || !def.build) continue;
  const g = def.build(true);
  g.updateMatrixWorld(true);
  const vol = {};
  const s = new THREE.Vector3();
  g.traverse((o) => {
    if (!o.isMesh) return;
    const hex = o.material && o.material.color ? o.material.color.getHex() : -1;
    const look = LOOK[hex];
    if (!look) { unknown.add(hex.toString(16)); return; }
    o.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
    vol[look] = (vol[look] || 0) + volume(o.geometry) * Math.abs(s.x * s.y * s.z);
  });
  for (const k of Object.keys(vol)) vol[k] = +vol[k].toFixed(4);
  table[def.id] = vol;
}
if (unknown.size) console.warn('measure-prefabs: unknown looks', [...unknown].join(', '));

const text = `// SURVIVAL: solid volume (m3) of each look in the built-in World Builder pieces.
// GENERATED by tools/measure-prefabs.mjs from worldobjects.js; do not edit by hand.
// buildcost.js turns these into material costs.
export const PIECE_VOLUMES = ${JSON.stringify(table, null, 2).replace(/"(\w+)":/g, '$1:')};
`;
if (check) {
  const cur = (() => { try { return readFileSync(OUT, 'utf8'); } catch { return ''; } })();
  if (cur !== text) { console.error('measure-prefabs: src/engine/buildcost.table.js is stale; run node tools/measure-prefabs.mjs'); process.exit(1); }
  console.log('measure-prefabs: table up to date');
} else {
  writeFileSync(OUT, text);
  console.log(`measure-prefabs: ${Object.keys(table).length} pieces written to src/engine/buildcost.table.js`);
}
