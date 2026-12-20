// COMBAT (slice 1): measure each creature model's bind-pose bounds, in the frame
// creatures.js draws it in (x left, y up, z forward, metres at scale 1), so the
// hit capsules in src/engine/combatmath.js BODIES can be checked against the art.
// Reads assets/creatures/*.glb. Skinned meshes (most of them: their mesh nodes
// carry odd scales that only the skeleton undoes) are skinned in their rest pose
// vertex by vertex (joint world x inverse bind x position, weighted), as the
// renderer does; plain meshes use their accessor box under the node transforms.
// Prints the whole model and, separately, the body without the weapon meshes.
// Usage: node tools/combat/measure-creatures.mjs [dir]
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || 'assets/creatures';
const mul = (a, b) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
function local(n) {
  if (n.matrix) return n.matrix.slice();
  const [tx, ty, tz] = n.translation || [0, 0, 0];
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1];
  const [sx, sy, sz] = n.scale || [1, 1, 1];
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * sx, 2 * (xy + wz) * sx, 2 * (xz - wy) * sx, 0,
    2 * (xy - wz) * sy, (1 - 2 * (xx + zz)) * sy, 2 * (yz + wx) * sy, 0,
    2 * (xz + wy) * sz, 2 * (yz - wx) * sz, (1 - 2 * (xx + yy)) * sz, 0,
    tx, ty, tz, 1,
  ];
}
const xf = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];

const COMP = { 5120: [Int8Array, 1], 5121: [Uint8Array, 1], 5122: [Int16Array, 2], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] };
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function readAcc(j, bin, ai) {
  const acc = j.accessors[ai], bv = j.bufferViews[acc.bufferView];
  const [T, size] = COMP[acc.componentType], n = NCOMP[acc.type];
  const stride = bv.byteStride || size * n, base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const out = new Float64Array(acc.count * n);
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[acc.componentType];
  for (let i = 0; i < acc.count; i++) for (let k = 0; k < n; k++) {
    let v = dv[get](base + i * stride + k * size, true);
    if (acc.normalized) v = T === Uint8Array ? v / 255 : T === Uint16Array ? v / 65535 : v;
    out[i * n + k] = v;
  }
  void T;
  return out;
}

for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.glb')).sort()) {
  const buf = fs.readFileSync(path.join(dir, f));
  const len = buf.readUInt32LE(12);
  const j = JSON.parse(buf.slice(20, 20 + len).toString('utf8'));
  const bin = buf.slice(20 + len + 8);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  const bmn = [Infinity, Infinity, Infinity], bmx = [-Infinity, -Infinity, -Infinity];
  const world = [];
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const fill = (ni, parent) => { const m = mul(parent, local(j.nodes[ni])); world[ni] = m; for (const c of j.nodes[ni].children || []) fill(c, m); };
  for (const r of j.scenes[j.scene || 0].nodes) fill(r, I);
  const add = (p, weapon) => {
    for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]); }
    if (!weapon) for (let k = 0; k < 3; k++) { bmn[k] = Math.min(bmn[k], p[k]); bmx[k] = Math.max(bmx[k], p[k]); }
  };
  const walk = (ni, parent) => {
    const n = j.nodes[ni], m = mul(parent, local(n));
    const weapon = /hammer|sword|axe|spear|bow|staff|club|shield|knife|dagger/i.test(n.name || '');
    if (n.mesh !== undefined && n.skin !== undefined) {
      const sk = j.skins[n.skin];
      const ibm = readAcc(j, bin, sk.inverseBindMatrices);
      const J = sk.joints.map((jn, i) => mul(world[jn], Array.from(ibm.slice(i * 16, i * 16 + 16))));
      for (const pr of j.meshes[n.mesh].primitives) {
        const P = readAcc(j, bin, pr.attributes.POSITION), Jt = readAcc(j, bin, pr.attributes.JOINTS_0), W = readAcc(j, bin, pr.attributes.WEIGHTS_0);
        for (let v = 0; v < P.length / 3; v++) {
          const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], o = [0, 0, 0];
          for (let k = 0; k < 4; k++) { const w = W[v * 4 + k]; if (!w) continue; const q = xf(J[Jt[v * 4 + k]], p); o[0] += w * q[0]; o[1] += w * q[1]; o[2] += w * q[2]; }
          add(o, weapon);
        }
      }
    } else if (n.mesh !== undefined) {
      for (const pr of j.meshes[n.mesh].primitives) {
        const acc = j.accessors[pr.attributes.POSITION];
        if (!acc || !acc.min) continue;
        for (let c = 0; c < 8; c++) {
          const p = xf(m, [c & 1 ? acc.max[0] : acc.min[0], c & 2 ? acc.max[1] : acc.min[1], c & 4 ? acc.max[2] : acc.min[2]]);
          add(p, weapon);
        }
      }
    }
    for (const c of n.children || []) walk(c, m);
  };
  for (const r of j.scenes[j.scene || 0].nodes) walk(r, I);
  const r2 = (v) => v.toFixed(2);
  const line = (a, b) => `x ${r2(a[0])}..${r2(b[0])}  y ${r2(a[1])}..${r2(b[1])}  z ${r2(a[2])}..${r2(b[2])}   h ${r2(b[1] - a[1])} w ${r2(b[0] - a[0])} l ${r2(b[2] - a[2])}`;
  console.log(`${f.padEnd(18)} all  ${line(mn, mx)}`);
  if (bmn[0] !== mn[0] || bmx[0] !== mx[0] || bmn[2] !== mn[2] || bmx[2] !== mx[2]) console.log(`${''.padEnd(18)} body ${line(bmn, bmx)}`);
}
