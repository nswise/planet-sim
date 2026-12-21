// BODIES (slice 4): procedural models and textures for the first-person view and
// the things people carry: hands, forearms and sleeves, every weapon class of
// WEAPONS.md, the tools, the lantern, arrows, and the bosses' added parts.
// Pure (no three.js): every builder returns plain arrays { pos, nrm, uv, idx }
// (Float32Array / Uint32Array), the textures RGBA Uint8Arrays; fpview.js and
// figures.js wrap them in three.js geometry. Tested in node (tests/s4bodies.test.mjs).
//
// Shapes are made from lathes (turned profiles: hafts, grips, pommels, lantern),
// tubes along paths (bow limbs, cords, lashings, the bail), lofted blades (a
// lenticular or fullered cross-section tapering to the point; single-edged for
// the seax and knife), extruded and bevelled outlines (axe and pick heads,
// guards, the spade) and rounded boxes (the palm). Textures are tileable value
// noise: wood grain (rings stretched along the haft), worn iron (blotches, pits,
// scratches), leather (creased cells), skin (mottling and pores), flint and
// granite, cord; each with a roughness map and a normal map from its height.

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const TAU = Math.PI * 2;

// ---------- mesh helpers ----------
export function mesh(nv, ni) { return { pos: new Float32Array(nv * 3), nrm: new Float32Array(nv * 3), uv: new Float32Array(nv * 2), idx: new Uint32Array(ni), nv: 0, ni: 0 }; }
// Smooth normals from the triangles (area weighted).
export function computeNormals(m) {
  const p = m.pos, n = m.nrm, ix = m.idx;
  n.fill(0);
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { n[k] += nx; n[k + 1] += ny; n[k + 2] += nz; }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
  }
  return m;
}
// A grid of rows x cols vertices (rows along the length, cols round), indexed as quads.
function gridIndex(rows, cols, closed, base = 0) {
  const cc = closed ? cols : cols - 1;
  const out = new Uint32Array((rows - 1) * cc * 6);
  let k = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cc; c++) {
      const c2 = (c + 1) % cols;
      const a = base + r * cols + c, b = base + r * cols + c2, d = base + (r + 1) * cols + c, e = base + (r + 1) * cols + c2;
      out[k++] = a; out[k++] = d; out[k++] = b;
      out[k++] = b; out[k++] = d; out[k++] = e;
    }
  }
  return out;
}

// Lathe about +Y: profile [[radius, y], ...] from bottom to top; seg round. The ends
// close themselves where the radius is 0. uv: u round, v along the profile's length.
export function lathe(profile, seg = 12) {
  const rows = profile.length, cols = seg + 1;
  const m = mesh(rows * cols, 0);
  let len = 0;
  const vAt = [0];
  for (let i = 1; i < rows; i++) { len += Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]); vAt.push(len); }
  for (let r = 0; r < rows; r++) {
    const [rad, y] = profile[r];
    for (let c = 0; c < cols; c++) {
      const a = (c / seg) * TAU, i = r * cols + c;
      m.pos[i * 3] = Math.cos(a) * rad; m.pos[i * 3 + 1] = y; m.pos[i * 3 + 2] = -Math.sin(a) * rad;
      m.uv[i * 2] = c / seg; m.uv[i * 2 + 1] = len > 0 ? vAt[r] / len : 0;
    }
  }
  m.idx = gridIndex(rows, cols, false);
  return computeNormals(m);
}
// A tube along a path [[x,y,z], ...] with radius r(i) (number or function of 0..1).
export function tube(path, radius, seg = 8) {
  const rows = path.length, cols = seg + 1;
  const m = mesh(rows * cols, 0);
  // parallel-transported frame
  let nx = 0, ny = 1, nz = 0;
  for (let r = 0; r < rows; r++) {
    const p = path[r], q = path[Math.min(rows - 1, r + 1)], o = path[Math.max(0, r - 1)];
    let tx = q[0] - o[0], ty = q[1] - o[1], tz = q[2] - o[2];
    const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    // n = n - (n.t) t, normalised; if degenerate pick another
    let d = nx * tx + ny * ty + nz * tz;
    nx -= d * tx; ny -= d * ty; nz -= d * tz;
    let nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-4) { nx = 1; ny = 0; nz = 0; d = tx; nx -= d * tx; ny -= d * ty; nz -= d * tz; nl = Math.hypot(nx, ny, nz) || 1; }
    nx /= nl; ny /= nl; nz /= nl;
    const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
    const rad = typeof radius === 'function' ? radius(r / Math.max(1, rows - 1)) : radius;
    for (let c = 0; c < cols; c++) {
      const a = (c / seg) * TAU, ca = Math.cos(a), sa = Math.sin(a), i = r * cols + c;
      m.pos[i * 3] = p[0] + (nx * ca + bx * sa) * rad;
      m.pos[i * 3 + 1] = p[1] + (ny * ca + by * sa) * rad;
      m.pos[i * 3 + 2] = p[2] + (nz * ca + bz * sa) * rad;
      m.uv[i * 2] = c / seg; m.uv[i * 2 + 1] = r / Math.max(1, rows - 1);
    }
  }
  m.idx = gridIndex(rows, cols, false);
  return computeNormals(m);
}
// A blade along +Y from y = 0 (the shoulder) to y = len (the point): half-width w,
// half-thickness th; edge: 2 (double-edged, lenticular), 1 (single edge on +X, a thick
// back on -X: seax, knife); fuller: depth of a groove down the middle (share of th);
// tip: the share of the length over which it narrows to the point; curve: the edge's
// belly (m). Flat-shaded edges come from the sharp cross-section corners.
export function blade(len, w, th, o = {}) {
  const edge = o.edge === 1 ? 1 : 2, fuller = o.fuller || 0, tip = o.tip || 0.22, curve = o.curve || 0, rows = o.rows || 18;
  // the cross-section, x in -1..1 (times the width), z in -1..1 (times the thickness)
  const sec = edge === 2
    ? [[1, 0], [0.55, 0.7], [0.18, 1 - fuller], [0, 1 - fuller * 1.2], [-0.18, 1 - fuller], [-0.55, 0.7], [-1, 0], [-0.55, -0.7], [-0.18, -1 + fuller], [0, -1 + fuller * 1.2], [0.18, -1 + fuller], [0.55, -0.7]]
    : [[1, 0], [0.6, 0.55], [0, 0.9], [-0.8, 1], [-1, 0.95], [-1, -0.95], [-0.8, -1], [0, -0.9], [0.6, -0.55]];
  const cols = sec.length;
  const m = mesh(rows * cols + 1, 0);
  for (let r = 0; r < rows; r++) {
    const v = r / (rows - 1) * (1 - 0.02);
    const y = v * len;
    const tv = clamp((v - (1 - tip)) / tip, 0, 1);
    const k = edge === 2 ? Math.cos(tv * Math.PI * 0.5) : 1 - tv * tv;   // narrowing to the point
    const belly = curve * Math.sin(v * Math.PI);
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c, s = sec[c];
      let x = s[0] * w * k;
      if (edge === 1) x = s[0] > 0 ? s[0] * w * (k * 1.0) + belly : s[0] * w * Math.max(0.25, k) ;
      if (edge === 1 && tv > 0 && s[0] < 0) x += (w * 0.8) * tv * tv;   // the clipped back runs down to the point
      m.pos[i * 3] = x; m.pos[i * 3 + 1] = y; m.pos[i * 3 + 2] = s[1] * th * (0.35 + 0.65 * k);
      m.uv[i * 2] = (s[0] + 1) / 2; m.uv[i * 2 + 1] = v;
    }
  }
  const tipI = rows * cols;
  m.pos[tipI * 3] = edge === 1 ? w * 0.15 : 0; m.pos[tipI * 3 + 1] = len; m.pos[tipI * 3 + 2] = 0;
  m.uv[tipI * 2] = 0.5; m.uv[tipI * 2 + 1] = 1;
  const body = gridIndex(rows, cols, true);
  const idx = new Uint32Array(body.length + cols * 3);
  idx.set(body);
  for (let c = 0; c < cols; c++) { const o2 = body.length + c * 3; idx[o2] = (rows - 1) * cols + c; idx[o2 + 1] = tipI; idx[o2 + 2] = (rows - 1) * cols + (c + 1) % cols; }
  m.idx = idx;
  return computeNormals(m);
}
// An outline [[x, y], ...] (counter-clockwise, star-shaped about its mean) extruded
// along Z by depth d with a bevel b (the faces inset by b, the sides chamfered).
export function extrude(shape, d, b = 0.003) {
  const n = shape.length;
  let cx = 0, cy = 0;
  for (const s of shape) { cx += s[0]; cy += s[1]; }
  cx /= n; cy /= n;
  const inset = (s) => { const dx = s[0] - cx, dy = s[1] - cy, l = Math.hypot(dx, dy) || 1; return [s[0] - (dx / l) * b, s[1] - (dy / l) * b]; };
  const ring = [];
  for (const s of shape) ring.push([...inset(s), d / 2]);
  for (const s of shape) ring.push([s[0], s[1], d / 2 - b]);
  for (const s of shape) ring.push([s[0], s[1], -d / 2 + b]);
  for (const s of shape) ring.push([...inset(s), -d / 2]);
  // side rings + two cap centres; caps flat (duplicated so their normals stay flat)
  const nv = ring.length + n * 2 + 2;
  const m = mesh(nv, 0);
  let k = 0;
  const put = (x, y, z, u, v) => { m.pos[k * 3] = x; m.pos[k * 3 + 1] = y; m.pos[k * 3 + 2] = z; m.uv[k * 2] = u; m.uv[k * 2 + 1] = v; return k++; };
  let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
  for (const s of shape) { minx = Math.min(minx, s[0]); maxx = Math.max(maxx, s[0]); miny = Math.min(miny, s[1]); maxy = Math.max(maxy, s[1]); }
  const U = (x) => (x - minx) / (maxx - minx || 1), V = (y) => (y - miny) / (maxy - miny || 1);
  for (let r = 0; r < 4; r++) for (let c = 0; c < n; c++) { const p = ring[r * n + c]; put(p[0], p[1], p[2], c / n, r / 3); }
  const side = gridIndex(4, n, true);
  const f0 = k;
  for (let c = 0; c < n; c++) { const p = ring[c]; put(p[0], p[1], p[2], U(p[0]), V(p[1])); }
  const fc = put(cx, cy, d / 2, U(cx), V(cy));
  const b0 = k;
  for (let c = 0; c < n; c++) { const p = ring[3 * n + c]; put(p[0], p[1], p[2], U(p[0]), V(p[1])); }
  const bc = put(cx, cy, -d / 2, U(cx), V(cy));
  const idx = new Uint32Array(side.length + n * 6);
  idx.set(side);
  let o = side.length;
  for (let c = 0; c < n; c++) {
    const c2 = (c + 1) % n;
    idx[o++] = fc; idx[o++] = f0 + c; idx[o++] = f0 + c2;
    idx[o++] = bc; idx[o++] = b0 + c2; idx[o++] = b0 + c;
  }
  m.idx = idx;
  // flat caps: their own normals
  computeNormals(m);
  for (let c = 0; c <= n; c++) { m.nrm[(f0 + c) * 3] = 0; m.nrm[(f0 + c) * 3 + 1] = 0; m.nrm[(f0 + c) * 3 + 2] = 1; m.nrm[(b0 + c) * 3] = 0; m.nrm[(b0 + c) * 3 + 1] = 0; m.nrm[(b0 + c) * 3 + 2] = -1; }
  return m;
}
// A rounded box (superellipsoid) of half-sizes a, b, c; e < 1 squares it off.
export function roundBox(a, b, c, e = 0.35, seg = 10) {
  const rows = seg + 1, cols = seg * 2 + 1;
  const m = mesh(rows * cols, 0);
  const sp = (x, p) => Math.sign(x) * Math.abs(x) ** p;
  for (let r = 0; r < rows; r++) {
    const v = (r / seg) * Math.PI - Math.PI / 2;
    for (let col = 0; col < cols; col++) {
      const u = (col / (cols - 1)) * TAU - Math.PI, i = r * cols + col;
      m.pos[i * 3] = a * sp(Math.cos(v), e) * sp(Math.cos(u), e);
      m.pos[i * 3 + 1] = b * sp(Math.sin(v), e);
      m.pos[i * 3 + 2] = c * sp(Math.cos(v), e) * sp(Math.sin(u), e);
      m.uv[i * 2] = col / (cols - 1); m.uv[i * 2 + 1] = r / seg;
    }
  }
  m.idx = gridIndex(rows, cols, false);
  // the seam's normals are computed per side; good enough at this size
  return computeNormals(m);
}

// Place a mesh: rotate (Euler XYZ, radians), scale s (number or [x,y,z]), move by t.
export function place(m, t = [0, 0, 0], r = [0, 0, 0], s = 1) {
  const [x, y, z] = r, c1 = Math.cos(x), s1 = Math.sin(x), c2 = Math.cos(y), s2 = Math.sin(y), c3 = Math.cos(z), s3 = Math.sin(z);
  // rotation matrix of Euler XYZ (three.js order: R = Rx * Ry * Rz)
  const R = [c2 * c3, -c2 * s3, s2, c1 * s3 + s1 * s2 * c3, c1 * c3 - s1 * s2 * s3, -s1 * c2, s1 * s3 - c1 * s2 * c3, s1 * c3 + c1 * s2 * s3, c1 * c2];
  const S = Array.isArray(s) ? s : [s, s, s];
  const out = { pos: new Float32Array(m.pos.length), nrm: new Float32Array(m.nrm.length), uv: m.uv, idx: m.idx };
  for (let i = 0; i < m.pos.length; i += 3) {
    const px = m.pos[i] * S[0], py = m.pos[i + 1] * S[1], pz = m.pos[i + 2] * S[2];
    out.pos[i] = R[0] * px + R[1] * py + R[2] * pz + t[0];
    out.pos[i + 1] = R[3] * px + R[4] * py + R[5] * pz + t[1];
    out.pos[i + 2] = R[6] * px + R[7] * py + R[8] * pz + t[2];
    const nx = m.nrm[i] / S[0], ny = m.nrm[i + 1] / S[1], nz = m.nrm[i + 2] / S[2];
    let ox = R[0] * nx + R[1] * ny + R[2] * nz, oy = R[3] * nx + R[4] * ny + R[5] * nz, oz = R[6] * nx + R[7] * ny + R[8] * nz;
    const l = Math.hypot(ox, oy, oz) || 1;
    out.nrm[i] = ox / l; out.nrm[i + 1] = oy / l; out.nrm[i + 2] = oz / l;
  }
  return out;
}
// Merge meshes into one.
export function merge(list) {
  let nv = 0, ni = 0;
  for (const m of list) { nv += m.pos.length / 3; ni += m.idx.length; }
  const out = { pos: new Float32Array(nv * 3), nrm: new Float32Array(nv * 3), uv: new Float32Array(nv * 2), idx: new Uint32Array(ni) };
  let vo = 0, io = 0;
  for (const m of list) {
    out.pos.set(m.pos, vo * 3); out.nrm.set(m.nrm, vo * 3); out.uv.set(m.uv, vo * 2);
    for (let i = 0; i < m.idx.length; i++) out.idx[io + i] = m.idx[i] + vo;
    vo += m.pos.length / 3; io += m.idx.length;
  }
  return out;
}
// Push vertices out along their normals by f(x, y, z) (knots on a club, a rough stone).
export function displace(m, f) {
  for (let i = 0; i < m.pos.length; i += 3) {
    const k = f(m.pos[i], m.pos[i + 1], m.pos[i + 2]);
    m.pos[i] += m.nrm[i] * k; m.pos[i + 1] += m.nrm[i + 1] * k; m.pos[i + 2] += m.nrm[i + 2] * k;
  }
  return computeNormals(m);
}
const capsule = (r, len, seg = 8, r2 = r) => {
  const p = [[0, -r]];
  for (let i = 1; i <= 3; i++) { const a = -Math.PI / 2 + (i / 4) * (Math.PI / 2); p.push([Math.cos(a) * r, Math.sin(a) * r]); }
  p.push([r, 0], [r2, len]);
  for (let i = 1; i <= 3; i++) { const a = (i / 4) * (Math.PI / 2); p.push([Math.cos(a) * r2, len + Math.sin(a) * r2]); }
  p.push([0, len + r2]);
  return lathe(p, seg);
};
// A cord wound round a cylinder of radius r from y0 to y1 (n turns): a lashing or a grip wrap.
export function wrap(r, y0, y1, turns, cr = 0.0022) {
  const n = Math.max(8, Math.round(turns * 14)), path = [];
  for (let i = 0; i <= n; i++) { const a = (i / n) * turns * TAU, y = y0 + (y1 - y0) * (i / n); path.push([Math.cos(a) * (r + cr * 0.6), y, -Math.sin(a) * (r + cr * 0.6)]); }
  return tube(path, cr, 5);
}

// ---------- the hand: palm, fingers in three bones each, the thumb ----------
// Built for the right hand (the left is mirrored by fpview.js). Hand frame: palm
// facing -X (inward), fingers along -Z (forward), back of the hand +X... in practice:
// origin at the wrist, the fingers point along -Z, the palm faces -Y.
// Returns { palm, phalanx: [[len, r], ...] per finger, bases: [[x, y, z], ...] }.
export const HAND = {
  palm: { a: 0.042, b: 0.014, c: 0.048 },      // half-sizes: across, thickness, length (m)
  fingers: [                                   // base (wrist frame) and segment lengths / radii
    { base: [0.034, -0.006, -0.03], seg: [[0.032, 0.0095], [0.026, 0.0088], [0.022, 0.0082]], yaw: 0.6 },    // thumb
    { base: [0.026, 0, -0.092], seg: [[0.036, 0.0088], [0.024, 0.0082], [0.019, 0.0076]], yaw: 0.06 },      // index
    { base: [0.008, 0.001, -0.096], seg: [[0.04, 0.009], [0.027, 0.0084], [0.02, 0.0078]], yaw: 0 },        // middle
    { base: [-0.01, 0, -0.092], seg: [[0.037, 0.0085], [0.025, 0.008], [0.019, 0.0074]], yaw: -0.05 },     // ring
    { base: [-0.027, -0.002, -0.084], seg: [[0.029, 0.0078], [0.019, 0.0072], [0.016, 0.0068]], yaw: -0.12 }, // little
  ],
};
export function palmMesh() {
  const m = roundBox(HAND.palm.a, HAND.palm.b, HAND.palm.c, 0.42, 10);
  // the palm a little wider at the knuckles than at the wrist, and dished
  for (let i = 0; i < m.pos.length; i += 3) {
    const z = m.pos[i + 2];
    m.pos[i] *= 1 + 0.15 * clamp(-z / HAND.palm.c, -1, 1);
    if (m.pos[i + 1] < 0) m.pos[i + 1] += 0.004 * (1 - (m.pos[i] / HAND.palm.a) ** 2);
  }
  return place(computeNormals(m), [0, 0, -HAND.palm.c]);
}
// One finger bone along -Z from its joint: length l, radius r (a capsule).
export function phalanxMesh(l, r) {
  const m = capsule(r, Math.max(0.001, l - r * 1.4), 8, r * 0.92);
  return place(m, [0, 0, 0], [-Math.PI / 2, 0, 0]);   // +Y -> -Z
}
// The forearm from the wrist (y = 0) back to the elbow (y = len): tapered, the wrist
// flattened; a leather bracer on the near half and a wool sleeve at the elbow.
export function forearmMesh(len) {
  const skin = lathe([[0, -0.012], [0.022, -0.008], [0.026, 0.02], [0.031, len * 0.45], [0.037, len * 0.85], [0.036, len]], 12);
  for (let i = 0; i < skin.pos.length; i += 3) skin.pos[i + 2] *= 0.82;   // oval
  const bracer = lathe([[0.03, len * 0.08], [0.0315, len * 0.1], [0.034, len * 0.4], [0.0365, len * 0.55], [0.035, len * 0.57]], 14);
  for (let i = 0; i < bracer.pos.length; i += 3) bracer.pos[i + 2] *= 0.85;
  const sleeve = lathe([[0.038, len * 0.62], [0.046, len * 0.66], [0.05, len * 0.8], [0.052, len]], 14);
  const laces = [];
  for (let k = 0; k < 4; k++) { const y = len * (0.14 + k * 0.1); laces.push(tube([[-0.006, y, -0.031], [0, y + 0.01, -0.0325], [0.006, y, -0.031]], 0.0016, 4)); }
  return { skin: computeNormals(skin), bracer: computeNormals(bracer), sleeve, laces: merge(laces) };
}

// ---------- weapons and tools: parts by material, along +Y from the hand ----------
// The right hand grips at the origin; +Y runs up the haft toward the head (a sword's
// point, an axe's head); the cutting edge faces -Z (forward) where there is one.
// Each returns { parts: { wood, metal, leather, stone, cord, glow }, two: second grip (m
// along +Y, two-handed things), tip: [x, y, z] the business end, len }.
const W_HAFT = (L, r0 = 0.0155, r1 = 0.0165, knob = true) => lathe([[0, -0.09], [r0 * 1.15, -0.088], [r0 * 1.2, -0.07], [r0, -0.05], [r0, L * 0.4], [r1, L * 0.85], [r1 * 0.95, L], [0, L + 0.004]].filter((p, i) => knob || i > 2 || i === 0), 10);
export function buildWeapon(cls, mat, opts = {}) {
  const P = { wood: [], metal: [], leather: [], stone: [], cord: [], glow: [] };
  const head = mat === 'wood' ? 'wood' : mat === 'stone' || mat === 'flesh' ? 'stone' : 'metal';
  let two = 0, tip = [0, 0.5, 0], len = 0.5;
  switch (cls) {
    case 'knife': {   // a knapped flint blade lashed into a split stick
      P.wood.push(lathe([[0, -0.07], [0.011, -0.068], [0.013, -0.04], [0.012, 0.02], [0.011, 0.03], [0, 0.031]], 8));
      P.cord.push(wrap(0.0125, -0.02, 0.028, 4));
      P[head === 'metal' ? 'metal' : 'stone'].push(place(displace(blade(0.12, 0.016, 0.0045, { edge: 1, tip: 0.4 }), (x, y) => 0.0008 * Math.sin(x * 900 + y * 400)), [0, 0.02, 0]));
      tip = [0, 0.15, 0]; len = 0.15; break;
    }
    case 'seax': {
      P.wood.push(lathe([[0, -0.1], [0.012, -0.098], [0.0145, -0.06], [0.0135, 0.0], [0.0125, 0.012], [0, 0.013]], 10));
      P.metal.push(lathe([[0.0128, -0.104], [0.0138, -0.1], [0.0138, -0.088], [0.0128, -0.085]], 10));   // the pommel ferrule
      P.metal.push(lathe([[0.0135, 0.0], [0.0155, 0.004], [0.0155, 0.014], [0.0135, 0.018]], 10));       // the collar
      P.metal.push(place(blade(0.4, 0.019, 0.0042, { edge: 1, tip: 0.3, curve: 0.002 }), [0, 0.016, 0], [0, -Math.PI / 2, 0]));
      tip = [0, 0.42, 0]; len = 0.42; break;
    }
    case 'sword': {
      P.leather.push(lathe([[0.0145, -0.1], [0.0155, -0.08], [0.0158, -0.05], [0.0152, -0.01], [0.0145, 0.0]], 12));
      P.cord.push(wrap(0.0156, -0.095, -0.005, 9, 0.0016));
      P.metal.push(lathe([[0, -0.142], [0.014, -0.14], [0.022, -0.128], [0.02, -0.112], [0.012, -0.103], [0.0, -0.1]], 12));   // pommel
      P.metal.push(extrude([[-0.085, -0.006], [0.085, -0.006], [0.092, 0.0], [0.085, 0.009], [0.012, 0.012], [-0.012, 0.012], [-0.085, 0.009], [-0.092, 0]], 0.016, 0.002));   // crossguard
      P.metal.push(place(blade(0.78, 0.023, 0.0045, { edge: 2, fuller: 0.45, tip: 0.18 }), [0, 0.01, 0], [0, Math.PI / 2, 0]));
      tip = [0, 0.8, 0]; len = 0.8; break;
    }
    case 'axe': {
      const L = 0.72;
      P.wood.push(W_HAFT(L));
      if (head === 'stone') {
        const h = displace(place(roundBox(0.03, 0.038, 0.075, 0.6, 8), [0, L - 0.06, -0.06]), (x, y, z) => 0.0025 * Math.sin(x * 300) * Math.sin(z * 260 + y * 100));
        P.stone.push(h);
        P.cord.push(wrap(0.0175, L - 0.12, L - 0.02, 5));
      } else {
        // a bearded axe: the head outline in the haft's plane (y up, the edge toward -Z)
        const sh = [[0.022, -0.03], [0.022, 0.03], [-0.04, 0.036], [-0.1, 0.07], [-0.135, 0.06], [-0.14, 0.0], [-0.13, -0.075], [-0.095, -0.085], [-0.07, -0.035], [-0.03, -0.028]];
        const hd = place(extrude(sh.map(([z, y]) => [z, y]), 0.022, 0.004), [0, L - 0.07, 0], [0, -Math.PI / 2, 0]);
        // thin the blade toward the edge
        for (let i = 0; i < hd.pos.length; i += 3) { const z = hd.pos[i + 2]; const k = clamp((-z - 0.03) / 0.11, 0, 1); hd.pos[i] *= 1 - 0.8 * k; }
        P.metal.push(computeNormals({ ...hd, nrm: new Float32Array(hd.nrm.length) }));
        if (mat === 'orichalcum') P.glow.push(place(extrude([[-0.12, -0.07], [-0.14, 0], [-0.135, 0.06], [-0.128, 0.0]], 0.024, 0.001), [0, L - 0.07, 0], [0, -Math.PI / 2, 0]));
        P.metal.push(lathe([[0.019, L - 0.13], [0.021, L - 0.12], [0.021, L - 0.1], [0.019, L - 0.09]], 10));
      }
      two = opts.two || 0.32; tip = [0, L - 0.07, -0.13]; len = L; break;
    }
    case 'club': {
      const L = 0.62;
      const c = lathe([[0, -0.08], [0.017, -0.078], [0.019, -0.05], [0.018, 0.1], [0.026, L * 0.5], [0.042, L * 0.8], [0.048, L * 0.93], [0.03, L], [0, L + 0.01]], 12);
      P.wood.push(displace(c, (x, y, z) => (y > L * 0.45 ? 0.006 * Math.max(0, Math.sin(y * 70 + Math.atan2(z, x) * 3)) ** 3 : 0)));
      P.leather.push(lathe([[0.0185, -0.06], [0.02, -0.055], [0.02, 0.06], [0.0185, 0.065]], 12));
      two = 0.28; tip = [0, L, 0]; len = L; break;
    }
    case 'pick': {
      const L = 0.74;
      P.wood.push(W_HAFT(L));
      const H = head === 'stone' ? 'stone' : 'metal';
      // a pick head through the haft's top, a point each way (forward the longer)
      const spike = (dir) => place(lathe([[0.017, 0], [0.016, 0.06], [0.011, 0.14], [0.004, 0.2], [0, 0.215]], 8), [0, L - 0.05, 0], [dir * Math.PI / 2 + (dir > 0 ? -0.12 : 0.12), 0, 0], [1, dir > 0 ? 1 : 0.7, 0.75]);
      P[H].push(spike(-1 * -1), spike(-1));
      P[H].push(lathe([[0.022, L - 0.085], [0.024, L - 0.07], [0.024, L - 0.03], [0.022, L - 0.015]], 10));
      if (H === 'stone') P.cord.push(wrap(0.018, L - 0.13, L - 0.09, 3));
      if (mat === 'orichalcum' || mat === 'stariron') P.glow.push(place(lathe([[0.006, 0.17], [0.003, 0.2], [0, 0.215]], 6), [0, L - 0.05, 0], [Math.PI / 2 - 0.12, 0, 0], [1, 1, 0.75]));
      two = 0.34; tip = [0, L - 0.05, -0.2]; len = L; break;
    }
    case 'shovel': {
      const L = 0.82;
      P.wood.push(W_HAFT(L, 0.016, 0.016, false));
      P.wood.push(place(lathe([[0, -0.06], [0.012, -0.058], [0.013, 0.06], [0, 0.062]], 8), [0, -0.1, 0], [0, 0, Math.PI / 2]));   // the T grip
      const H = head === 'wood' ? 'wood' : 'metal';
      const sp = place(extrude([[-0.1, 0], [0.1, 0], [0.105, 0.2], [0.07, 0.27], [0, 0.29], [-0.07, 0.27], [-0.105, 0.2]], 0.006, 0.0015), [0, L, 0]);
      // dish the spade
      for (let i = 0; i < sp.pos.length; i += 3) sp.pos[i + 2] += 0.03 * (sp.pos[i] / 0.1) ** 2;
      P[H].push(computeNormals({ ...sp, nrm: new Float32Array(sp.nrm.length) }));
      P[H].push(lathe([[0.017, L - 0.08], [0.02, L - 0.06], [0.03, L], [0.028, L + 0.02]], 10));
      two = 0.42; tip = [0, L + 0.25, 0]; len = L + 0.29; break;
    }
    case 'spear': {
      const L = opts.len || 2.2;
      const back = 0.55;   // the hand grips this far from the butt end... the shaft runs back past the hand
      P.wood.push(lathe([[0, -back - 0.005], [0.0135, -back], [0.0145, -back + 0.1], [0.0155, 0.0], [0.0155, L * 0.6], [0.0145, L - back - 0.05], [0.013, L - back]], 10));
      if (mat === 'wood') {
        P.wood.push(lathe([[0.013, L - back], [0.011, L - back + 0.08], [0.004, L - back + 0.16], [0, L - back + 0.18]], 10));   // fire-hardened point
        P.stone.push(lathe([[0.0132, L - back - 0.02], [0.0112, L - back + 0.08], [0.004, L - back + 0.16], [0, L - back + 0.181]], 10));   // charred (drawn dark)
      } else {
        P.metal.push(lathe([[0.0145, L - back - 0.08], [0.0165, L - back - 0.06], [0.0155, L - back], [0.011, L - back + 0.03]], 10));   // socket
        P.metal.push(place(blade(0.22, 0.026, 0.006, { edge: 2, tip: 0.6, fuller: 0.1, rows: 12 }), [0, L - back + 0.02, 0]));
        P.cord.push(wrap(0.0158, -0.06, 0.06, 4, 0.0018));
      }
      two = 0.5; tip = [0, L - back + 0.24, 0]; len = L; break;
    }
    case 'bow': {   // limbs drawn as two tubes from the grip; fpview.js bends them by turning each
      const limb = (s) => { const path = []; for (let i = 0; i <= 14; i++) { const v = i / 14; path.push([0.06 * v * v, s * (0.06 + 0.7 * v), 0]); } return tube(path, (v) => 0.013 * (1 - 0.6 * v) + 0.003, 7); };
      P.wood.push(limb(1), limb(-1));
      P.leather.push(lathe([[0.016, -0.065], [0.0175, -0.055], [0.0175, 0.055], [0.016, 0.065]], 10));
      tip = [0, 0, -0.7]; len = 1.5; break;
    }
    case 'sling': {
      P.leather.push(place(roundBox(0.03, 0.006, 0.022, 0.6, 8), [0, -0.45, 0]));
      tip = [0, -0.45, 0]; len = 0.5; break;
    }
    default: break;
  }
  return { parts: P, two, tip, len };
}
// A flint arrow (along +Y, the nock at 0).
export function arrowMesh(iron = false) {
  const shaft = lathe([[0, -0.004], [0.0042, 0], [0.0042, 0.66], [0, 0.664]], 6);
  const head = iron ? place(blade(0.055, 0.009, 0.0025, { edge: 2, tip: 0.7, rows: 8 }), [0, 0.66, 0]) : place(displace(blade(0.05, 0.011, 0.003, { edge: 2, tip: 0.8, rows: 8 }), (x, y) => 0.0007 * Math.sin(y * 900 + x * 500)), [0, 0.66, 0]);
  const fl = [];
  for (let k = 0; k < 3; k++) fl.push(place(extrude([[0, 0], [0.012, 0.02], [0.013, 0.09], [0, 0.1]], 0.0008, 0.0002), [0, 0.02, 0], [0, (k / 3) * TAU, 0]));
  return { shaft, head, fletch: merge(fl) };
}
// The lantern held by its bail (origin at the bail's top, hanging along -Y).
export function lanternMesh() {
  const H = 0.17;
  const cap = lathe([[0, -0.02], [0.02, -0.022], [0.05, -0.04], [0.055, -0.048], [0.05, -0.05]], 12);
  const base = lathe([[0.05, -0.04 - H], [0.056, -0.042 - H], [0.056, -0.06 - H], [0.045, -0.065 - H], [0, -0.066 - H]], 12);
  const bars = [];
  for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU + 0.4; bars.push(tube([[Math.cos(a) * 0.05, -0.048, Math.sin(a) * 0.05], [Math.cos(a) * 0.052, -0.04 - H, Math.sin(a) * 0.052]], 0.0028, 4)); }
  const bail = tube(Array.from({ length: 13 }, (_, i) => { const a = Math.PI * (i / 12); return [Math.cos(a) * 0.035, Math.sin(a) * 0.03 - 0.02, 0]; }), 0.0022, 5);
  const ring = tube(Array.from({ length: 13 }, (_, i) => { const a = TAU * (i / 12); return [Math.cos(a) * 0.012, Math.sin(a) * 0.012 + 0.012, 0]; }), 0.0018, 4);
  const glass = lathe([[0.046, -0.046], [0.049, -0.06], [0.05, -0.04 - H * 0.5], [0.049, -0.03 - H], [0.046, -0.04 - H]], 14);
  const flame = lathe([[0, -0.03 - H], [0.008, -0.02 - H * 0.9], [0.006, -0.02 - H * 0.72], [0, -0.03 - H * 0.55]], 8);
  const wick = lathe([[0.012, -0.04 - H], [0.012, -0.02 - H * 0.95], [0, -0.02 - H * 0.95]], 8);
  return { iron: merge([cap, base, ...bars, bail, ring]), glass, flame, wick };
}

// ---------- bosses' parts (figures.js) ----------
// Each along the bone it hangs from (+Y up out of the head or along the back), in metres
// at a body's scale 1; parts: { dark, glow, bone, metal }.
export function bossPart(kind, seed = 1) {
  const P = { dark: [], glow: [], bone: [], metal: [] };
  const rnd = (k) => { const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  switch (kind) {
    case 'crown': {
      const n = 9;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * TAU, h = 0.12 + 0.1 * rnd(k);
        P.metal.push(place(lathe([[0.012, 0], [0.008, h * 0.6], [0, h]], 6), [Math.cos(a) * 0.11, 0.08, Math.sin(a) * 0.11], [Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25]));
      }
      P.metal.push(tube(Array.from({ length: 21 }, (_, i) => { const a = (i / 20) * TAU; return [Math.cos(a) * 0.11, 0.08, Math.sin(a) * 0.11]; }), 0.008, 6));
      P.glow.push(place(lathe([[0, -0.012], [0.012, 0], [0, 0.012]], 8), [0, 0.1, 0.11]));
      break;
    }
    case 'halo': {
      P.glow.push(tube(Array.from({ length: 33 }, (_, i) => { const a = (i / 32) * TAU; return [Math.cos(a) * 0.28, 0.12 + Math.sin(a) * 0.28, -0.14]; }), 0.012, 6));
      for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; P.metal.push(place(lathe([[0.006, 0], [0, 0.07]], 5), [Math.cos(a) * 0.3, 0.12 + Math.sin(a) * 0.3, -0.14], [0, 0, a - Math.PI / 2])); }
      break;
    }
    case 'horns': {
      for (const s of [-1, 1]) {
        const path = [];
        for (let i = 0; i <= 12; i++) { const v = i / 12; path.push([s * (0.06 + 0.22 * v), 0.06 + 0.16 * Math.sin(v * 2.2), -0.04 - 0.12 * v * v]); }
        P.bone.push(tube(path, (v) => 0.035 * (1 - v) + 0.004, 8));
      }
      break;
    }
    case 'mantle': {
      const m = lathe([[0.19, -0.04], [0.22, 0.02], [0.2, 0.12], [0.16, 0.2]], 16);
      for (let i = 0; i < m.pos.length; i += 3) if (m.pos[i + 2] > 0.05) m.pos[i + 1] -= (m.pos[i + 2] - 0.05) * 0.9;   // open at the front
      P.dark.push(computeNormals(m));
      P.metal.push(tube(Array.from({ length: 21 }, (_, i) => { const a = (i / 20) * TAU; return [Math.cos(a) * 0.205, 0.0, Math.sin(a) * 0.205]; }), 0.006, 5));
      break;
    }
    case 'spines': {
      for (let k = 0; k < 7; k++) {
        const h = 0.12 + 0.18 * Math.sin((k / 6) * Math.PI) + 0.04 * rnd(k);
        P.bone.push(place(lathe([[0.025, 0], [0.012, h * 0.6], [0, h]], 6), [0, 0.02 + k * 0.08 - 0.24, -0.12], [-0.6, 0, 0]));
      }
      break;
    }
    case 'shards': {
      for (let k = 0; k < 6; k++) {
        const h = 0.18 + 0.2 * rnd(k), a = rnd(k + 9) * TAU;
        P.glow.push(place(lathe([[0, -0.01], [0.035, 0.02], [0.03, h * 0.7], [0, h]], 5), [Math.cos(a) * 0.12, 0.05 + rnd(k + 3) * 0.1, -0.1 + Math.sin(a) * 0.08], [-0.5 + rnd(k + 5) * 0.4, a, 0.4 * (rnd(k + 7) - 0.5)]));
      }
      break;
    }
    case 'eyes': {
      for (let k = 0; k < 7; k++) {
        const a = rnd(k) * TAU, r = 0.04 + 0.05 * rnd(k + 2);
        P.glow.push(place(roundBox(0.018 + 0.01 * rnd(k + 4), 0.018 + 0.01 * rnd(k + 4), 0.01, 0.9, 6), [Math.cos(a) * r, 0.05 + Math.sin(a) * r, 0.11]));
      }
      break;
    }
    case 'bell': {
      P.metal.push(lathe([[0, 0.22], [0.04, 0.215], [0.07, 0.17], [0.085, 0.07], [0.12, 0.0], [0.118, -0.008], [0.0, -0.005]], 16));
      P.glow.push(place(lathe([[0, -0.03], [0.02, -0.02], [0.02, 0.02], [0, 0.03]], 8), [0, 0.0, 0]));
      break;
    }
    case 'veil': {
      const m = lathe([[0.12, 0.1], [0.2, -0.1], [0.26, -0.45], [0.3, -0.8]], 18);
      displace(m, (x, y, z) => 0.012 * Math.sin(Math.atan2(z, x) * 9) * (-y));
      P.dark.push(m);
      break;
    }
    default: break;
  }
  return P;
}
// Things third-person folk carry in the right hand (along +Y from the fist).
export function heldMesh(kind) {
  const P = { wood: [], metal: [], leather: [], glow: [], stone: [], cord: [] };
  switch (kind) {
    case 'staff': P.wood.push(displace(lathe([[0, -0.9], [0.016, -0.88], [0.016, 0.5], [0.024, 0.62], [0.02, 0.7], [0, 0.71]], 8), (x, y) => 0.002 * Math.sin(y * 30))); break;
    case 'spear': return buildWeapon('spear', 'iron', { len: 2.1 }).parts;
    case 'sword': return buildWeapon('sword', 'steel').parts;
    case 'hammer': P.wood.push(lathe([[0, -0.1], [0.015, -0.098], [0.016, 0.38], [0, 0.39]], 8)); P.metal.push(place(roundBox(0.03, 0.035, 0.07, 0.4, 6), [0, 0.37, 0])); break;
    case 'sickle': {
      P.wood.push(lathe([[0, -0.1], [0.013, -0.098], [0.014, 0.02], [0, 0.022]], 8));
      const path = []; for (let i = 0; i <= 14; i++) { const a = (i / 14) * Math.PI * 1.1; path.push([0, 0.02 + Math.sin(a) * 0.14, -0.14 + Math.cos(a) * 0.14]); }
      P.metal.push(tube(path, (v) => 0.008 * (1 - v) + 0.002, 5));
      P.glow.push(place(roundBox(0.01, 0.01, 0.01, 1, 5), [0, 0.15, -0.02]));
      break;
    }
    case 'book': P.leather.push(place(roundBox(0.075, 0.1, 0.022, 0.25, 6), [0, 0.06, -0.03])); P.metal.push(place(roundBox(0.076, 0.012, 0.023, 0.4, 4), [0, 0.13, -0.03])); break;
    case 'lamp': { const L = lanternMesh(); P.metal.push(place(L.iron, [0, 0.02, 0])); P.glow.push(place(L.flame, [0, 0.02, 0]), place(L.glass, [0, 0.02, 0])); break; }
    case 'bow': return buildWeapon('bow', 'wood').parts;
    case 'knife': return buildWeapon('knife', 'iron').parts;
    default: break;
  }
  return P;
}

// ---------- textures (tileable, size n x n, RGBA) ----------
function hashI(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
// value noise with period p (tiles every p cells)
export function vnoise(x, y, p, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const w = (i) => ((i % p) + p) % p;
  const a = hashI(w(xi), w(yi), s), b = hashI(w(xi + 1), w(yi), s), c = hashI(w(xi), w(yi + 1), s), d = hashI(w(xi + 1), w(yi + 1), s);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
export function fbm(x, y, p, oct = 4, s = 0) {
  let v = 0, amp = 0.5, f = 1, tot = 0;
  for (let o = 0; o < oct; o++) { v += vnoise(x * f, y * f, p * f, s + o * 17) * amp; tot += amp; amp *= 0.5; f *= 2; }
  return v / tot;
}
// Height -> tangent-space normal map (RGBA), strength k.
export function normalFromHeight(h, n, k = 2) {
  const out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const L = h[y * n + ((x - 1 + n) % n)], Rr = h[y * n + ((x + 1) % n)], D = h[((y - 1 + n) % n) * n + x], U = h[((y + 1) % n) * n + x];
    let nx = (L - Rr) * k, ny = (D - U) * k, nz = 1;
    const l = Math.hypot(nx, ny, nz);
    const i = (y * n + x) * 4;
    out[i] = Math.round((nx / l * 0.5 + 0.5) * 255); out[i + 1] = Math.round((ny / l * 0.5 + 0.5) * 255); out[i + 2] = Math.round((nz / l * 0.5 + 0.5) * 255); out[i + 3] = 255;
  }
  return out;
}
const mix = (a, b, t) => a + (b - a) * t;
// kind: wood | darkwood | iron | steel | bronze | leather | skin | cord | flint | granite | wool | char
export const TEX_KINDS = ['wood', 'darkwood', 'iron', 'steel', 'bronze', 'leather', 'skin', 'cord', 'flint', 'granite', 'wool', 'char'];
export function makeTexture(kind, n = 128, seed = 1) {
  const col = new Uint8Array(n * n * 4), rough = new Uint8Array(n * n * 4), h = new Float32Array(n * n);
  const P = 8;   // noise period in cells over the tile
  let nk = 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x / n) * P, v = (y / n) * P, i = y * n + x;
    let r = 0.5, g = 0.5, b = 0.5, ro = 0.6, ht = 0, me = 0;
    switch (kind) {
      case 'wood': case 'darkwood': {
        // grain runs along v (the haft): rings stretched 12x along it
        const warp = fbm(u * 0.5, v * 0.12, P * 0.5, 3, seed) * 6;
        const ring = (Math.sin((u * 2.2 + warp) * Math.PI) + 1) / 2;
        const fine = fbm(u * 4, v * 0.4, P * 4, 2, seed + 3);
        const dark = kind === 'darkwood' ? 0.55 : 1;
        const t = ring ** 2 * 0.6 + fine * 0.4;
        r = mix(0.46, 0.27, t) * dark; g = mix(0.32, 0.17, t) * dark; b = mix(0.19, 0.09, t) * dark;
        ro = 0.62 + 0.2 * t; ht = ring * 0.5 + fine * 0.5; nk = 1.6; break;
      }
      case 'iron': case 'steel': case 'bronze': {
        const bl = fbm(u, v, P, 4, seed), pit = vnoise(u * 6, v * 6, P * 6, seed + 5);
        const sc = Math.abs(Math.sin((u * 7 + v * 0.8 + fbm(u, v, P, 2, seed + 9) * 3) * 6)) < 0.04 ? 1 : 0;   // scratches
        const base = kind === 'steel' ? [0.62, 0.64, 0.66] : kind === 'bronze' ? [0.62, 0.42, 0.22] : [0.42, 0.42, 0.43];
        const k = 0.75 + 0.35 * bl - (pit > 0.88 ? 0.25 : 0) + sc * 0.15;
        r = base[0] * k; g = base[1] * k; b = base[2] * k;
        if (kind === 'iron') { const rust = clamp((fbm(u * 0.7, v * 0.7, P * 0.7, 3, seed + 2) - 0.62) * 4, 0, 1); r = mix(r, 0.32, rust); g = mix(g, 0.16, rust); b = mix(b, 0.08, rust); ro = 0.4 + 0.35 * rust; }
        else ro = kind === 'steel' ? 0.22 + 0.18 * bl : 0.35 + 0.2 * bl;
        ro += sc * -0.08 + (pit > 0.88 ? 0.2 : 0);
        me = 1; ht = bl * 0.5 - (pit > 0.88 ? 0.4 : 0) - sc * 0.2; nk = 1.2; break;
      }
      case 'leather': {
        const c1 = fbm(u * 2, v * 2, P * 2, 4, seed), cr = Math.abs(vnoise(u * 3, v * 3, P * 3, seed + 1) - 0.5) < 0.04 ? 1 : 0;
        r = 0.3 * (0.8 + 0.4 * c1) - cr * 0.06; g = 0.19 * (0.8 + 0.4 * c1) - cr * 0.04; b = 0.11 * (0.8 + 0.4 * c1) - cr * 0.03;
        ro = 0.55 + 0.2 * c1 + cr * 0.15; ht = c1 - cr * 0.6; nk = 2.5; break;
      }
      case 'skin': {
        const m1 = fbm(u, v, P, 4, seed), pore = vnoise(u * 16, v * 16, P * 16, seed + 4) > 0.86 ? 1 : 0;
        r = 0.72 * (0.9 + 0.15 * m1); g = 0.5 * (0.88 + 0.15 * m1); b = 0.38 * (0.88 + 0.14 * m1);
        r -= pore * 0.03; ro = 0.48 + 0.12 * m1 + pore * 0.1; ht = m1 * 0.3 - pore * 0.3; nk = 1.5; break;
      }
      case 'cord': {
        const tw = (Math.sin((u * 3 + v * 9) * Math.PI) + 1) / 2, f = fbm(u * 3, v * 3, P * 3, 2, seed);
        r = 0.52 * (0.7 + 0.4 * tw * f); g = 0.42 * (0.7 + 0.4 * tw * f); b = 0.28 * (0.7 + 0.4 * tw * f);
        ro = 0.85; ht = tw; nk = 3; break;
      }
      case 'wool': {
        const f = fbm(u * 3, v * 3, P * 3, 4, seed), wv = (Math.sin(u * 40) * Math.sin(v * 40) + 1) / 2;
        r = 0.22 * (0.8 + 0.4 * f); g = 0.2 * (0.8 + 0.4 * f); b = 0.17 * (0.8 + 0.4 * f);
        ro = 0.92; ht = wv * 0.4 + f * 0.6; nk = 2; break;
      }
      case 'flint': {
        const f = fbm(u, v, P, 4, seed), cc = (Math.sin((u + f * 3) * 5) + 1) / 2;
        r = mix(0.18, 0.34, cc * f); g = mix(0.17, 0.31, cc * f); b = mix(0.16, 0.29, cc * f);
        ro = 0.35 + 0.25 * f; ht = cc * 0.6 + f * 0.4; nk = 2.4; break;
      }
      case 'granite': {
        const f = fbm(u * 2, v * 2, P * 2, 4, seed), sp = vnoise(u * 12, v * 12, P * 12, seed + 2);
        const k = 0.45 + 0.25 * f + (sp > 0.8 ? 0.2 : sp < 0.15 ? -0.2 : 0);
        r = k * 0.62; g = k * 0.6; b = k * 0.57; ro = 0.75; ht = f + (sp > 0.8 ? 0.2 : 0); nk = 2; break;
      }
      case 'char': {
        const f = fbm(u * 2, v * 2, P * 2, 4, seed), cr = Math.abs(vnoise(u * 4, v * 4, P * 4, seed + 1) - 0.5) < 0.05 ? 1 : 0;
        r = 0.07 + 0.05 * f + cr * 0.25; g = 0.06 + 0.04 * f + cr * 0.08; b = 0.05 + 0.03 * f; ro = 0.9; ht = f - cr; nk = 3; break;
      }
      default: break;
    }
    const o = i * 4;
    col[o] = Math.round(clamp(r, 0, 1) * 255); col[o + 1] = Math.round(clamp(g, 0, 1) * 255); col[o + 2] = Math.round(clamp(b, 0, 1) * 255); col[o + 3] = 255;
    rough[o] = 255; rough[o + 1] = Math.round(clamp(ro, 0.04, 1) * 255); rough[o + 2] = Math.round(me * 255); rough[o + 3] = 255;
    h[i] = ht;
  }
  return { n, color: col, rough, normal: normalFromHeight(h, n, nk), metal: kind === 'iron' || kind === 'steel' || kind === 'bronze' };
}
