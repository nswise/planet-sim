// SPELL LOOKS: the one sprite atlas every spell part draws from (particles, flares,
// ground marks, the hand's rune). Sixteen shapes, drawn procedurally into one canvas
// at start (no image files, nothing downloaded), white on transparent so each use
// tints it: a 4 x 4 grid of 256 px cells in a 1024 px texture (4 MB on the GPU, one
// texture bind for every spell draw).
//
// ATLAS / cellOf / cellUV are pure (tests/spellfx.test.mjs); drawAtlas(ctx) needs a
// 2D canvas context. Shapes are drawn with a seeded random, so they are the same every
// run. All shapes are original.

export const ATLAS = {
  size: 1024,
  grid: 4,
  // order = cell index (row-major from the top left)
  names: [
    'spark',   // 0  a thin bright streak (stretched along the velocity)
    'ember',   // 1  a hot dot with a soft halo
    'mote',    // 2  a tiny four-point star
    'smoke',   // 3  a lumpy soft puff
    'ring',    // 4  a thin circle: shock waves, ripples, scans
    'rune',    // 5  the Cant's mark: nine strokes between two rings (the readied hand)
    'shard',   // 6  a sharp splinter: stone chips, ice, the Unnamed's sparks
    'eye',     // 7  Ithrax: an almond eye in a ring
    'branch',  // 8  Oumbra: lightning-like branching from the centre
    'ripple',  // 9  Saal: three rings, the bell's waves in the ground
    'seal',    // 10 Founder: a nail through a ring, twelve ticks, a square set in it
    'tear',    // 11 the Unnamed / the Choir: a jagged vertical rip
    'scorch',  // 12 a burnt patch (ground mark, dark)
    'crack',   // 13 cracks radiating from a pit (ground mark, dark)
    'frost',   // 14 rime crystals (ground mark, pale)
    'glow',    // 15 a soft round glow: blooms, orbs, the hand
  ],
};
ATLAS.cell = ATLAS.size / ATLAS.grid;
const INDEX = Object.fromEntries(ATLAS.names.map((n, i) => [n, i]));

// Cell index of a shape name (glow for an unknown name).
export function cellOf(name) { return name in INDEX ? INDEX[name] : INDEX.glow; }

// The UV rectangle of a cell: [u0, v0, u1, v1], v up (three.js flips canvas textures,
// so row 0 of the canvas is at the top, v near 1).
export function cellUV(i) {
  const g = ATLAS.grid, col = i % g, row = Math.floor(i / g);
  return [col / g, 1 - (row + 1) / g, (col + 1) / g, 1 - row / g];
}

// ---------------------------------------------------------------- drawing
function rng(seed) {             // mulberry32: a small seeded random
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const W = (a) => `rgba(255,255,255,${a})`;

function radial(g, s, stops) {
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, s / 2);
  for (const [k, a] of stops) gr.addColorStop(k, W(a));
  g.fillStyle = gr; g.fillRect(-s / 2, -s / 2, s, s);
}

const DRAW = {
  spark(g, s) {
    // long along x (the shader stretches the quad along the motion, x = along)
    const gr = g.createLinearGradient(-s / 2, 0, s / 2, 0);
    gr.addColorStop(0, W(0)); gr.addColorStop(0.55, W(0.55)); gr.addColorStop(0.85, W(1)); gr.addColorStop(1, W(0));
    g.fillStyle = gr; g.beginPath(); g.ellipse(0, 0, s * 0.48, s * 0.07, 0, 0, Math.PI * 2); g.fill();
    radial(g, s * 0.35, [[0, 0.9], [1, 0]]);
  },
  ember(g, s) { radial(g, s, [[0, 1], [0.12, 0.95], [0.3, 0.4], [1, 0]]); },
  mote(g, s) {
    radial(g, s * 0.5, [[0, 1], [1, 0]]);
    g.fillStyle = W(0.9);
    for (let i = 0; i < 2; i++) { g.save(); g.rotate(i * Math.PI / 2); g.beginPath(); g.moveTo(-s * 0.46, 0); g.lineTo(0, -s * 0.03); g.lineTo(s * 0.46, 0); g.lineTo(0, s * 0.03); g.closePath(); g.fill(); g.restore(); }
  },
  smoke(g, s, r) {
    for (let i = 0; i < 9; i++) {
      const a = r() * Math.PI * 2, d = r() * s * 0.16, rr = s * (0.18 + r() * 0.16);
      g.save(); g.translate(Math.cos(a) * d, Math.sin(a) * d); radial(g, rr * 2, [[0, 0.35], [0.6, 0.18], [1, 0]]); g.restore();
    }
  },
  ring(g, s) {
    g.strokeStyle = W(1); g.lineWidth = s * 0.035; g.beginPath(); g.arc(0, 0, s * 0.45, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = W(0.35); g.lineWidth = s * 0.09; g.beginPath(); g.arc(0, 0, s * 0.43, 0, Math.PI * 2); g.stroke();
  },
  rune(g, s) {
    g.strokeStyle = W(0.95); g.lineWidth = s * 0.022; g.beginPath(); g.arc(0, 0, s * 0.42, 0, Math.PI * 2); g.stroke();
    g.lineWidth = s * 0.012; g.beginPath(); g.arc(0, 0, s * 0.31, 0, Math.PI * 2); g.stroke();
    g.lineWidth = s * 0.02;
    for (let i = 0; i < 9; i++) { g.rotate((Math.PI * 2) / 9); g.beginPath(); g.moveTo(0, -s * 0.32); g.lineTo(s * 0.04, -s * 0.37); g.lineTo(0, -s * 0.41); g.stroke(); }
  },
  shard(g, s) {
    g.fillStyle = W(1); g.beginPath(); g.moveTo(-s * 0.46, 0); g.lineTo(-s * 0.05, -s * 0.09); g.lineTo(s * 0.46, -s * 0.01); g.lineTo(s * 0.02, s * 0.1); g.closePath(); g.fill();
  },
  eye(g, s) {
    g.strokeStyle = W(1); g.lineWidth = s * 0.02;
    g.beginPath(); g.arc(0, 0, s * 0.46, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(-s * 0.36, 0); g.quadraticCurveTo(0, -s * 0.3, s * 0.36, 0); g.quadraticCurveTo(0, s * 0.3, -s * 0.36, 0); g.stroke();
    g.lineWidth = s * 0.015; g.beginPath(); g.arc(0, 0, s * 0.1, 0, Math.PI * 2); g.stroke();
    g.fillStyle = W(1); g.beginPath(); g.arc(0, 0, s * 0.045, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 24; i++) { g.rotate(Math.PI / 12); g.fillRect(-1, -s * 0.46, 2, s * 0.03); }
  },
  branch(g, s, r) {
    g.strokeStyle = W(1); g.lineCap = 'round';
    const limb = (x, y, a, len, w, depth) => {
      if (depth > 4 || len < s * 0.03) return;
      let px = x, py = y;
      const steps = 4;
      g.lineWidth = w; g.beginPath(); g.moveTo(px, py);
      for (let k = 0; k < steps; k++) { a += (r() - 0.5) * 0.7; px += Math.cos(a) * len / steps; py += Math.sin(a) * len / steps; g.lineTo(px, py); }
      g.stroke();
      const kids = depth < 2 ? 2 : r() < 0.6 ? 1 : 0;
      for (let k = 0; k < kids; k++) limb(px, py, a + (r() < 0.5 ? -1 : 1) * (0.4 + r() * 0.6), len * 0.62, w * 0.65, depth + 1);
    };
    for (let i = 0; i < 6; i++) limb(0, 0, (i / 6) * Math.PI * 2 + r() * 0.5, s * 0.22, s * 0.025, 0);
    radial(g, s * 0.3, [[0, 0.8], [1, 0]]);
  },
  ripple(g, s) {
    for (let i = 0; i < 3; i++) {
      const rr = s * (0.18 + 0.135 * i);
      g.strokeStyle = W(1 - i * 0.22); g.lineWidth = s * (0.03 - 0.006 * i); g.beginPath(); g.arc(0, 0, rr, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = W(0.18); g.lineWidth = s * 0.07; g.beginPath(); g.arc(0, 0, rr, 0, Math.PI * 2); g.stroke();
    }
  },
  seal(g, s) {
    g.strokeStyle = W(1);
    g.lineWidth = s * 0.024; g.beginPath(); g.arc(0, 0, s * 0.45, 0, Math.PI * 2); g.stroke();
    g.lineWidth = s * 0.01; g.beginPath(); g.arc(0, 0, s * 0.385, 0, Math.PI * 2); g.stroke();
    g.lineWidth = s * 0.014; g.strokeRect(-s * 0.24, -s * 0.24, s * 0.48, s * 0.48);
    g.save(); g.rotate(Math.PI / 4); g.strokeRect(-s * 0.24, -s * 0.24, s * 0.48, s * 0.48); g.restore();
    // the nail
    g.lineWidth = s * 0.03; g.beginPath(); g.moveTo(0, -s * 0.33); g.lineTo(0, s * 0.3); g.stroke();
    g.beginPath(); g.moveTo(-s * 0.09, -s * 0.31); g.lineTo(s * 0.09, -s * 0.31); g.stroke();
    g.fillStyle = W(0.95);
    for (let i = 0; i < 12; i++) { g.rotate(Math.PI / 6); g.fillRect(-s * 0.008, -s * 0.445, s * 0.016, s * 0.05); }
  },
  tear(g, s, r) {
    const pts = [];
    for (let i = 0; i <= 14; i++) pts.push([(r() - 0.5) * s * (0.06 + 0.16 * Math.sin((i / 14) * Math.PI)), -s * 0.47 + (i / 14) * s * 0.94]);
    g.lineJoin = 'miter';
    const path = () => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); };
    g.strokeStyle = W(0.3); g.lineWidth = s * 0.12; path(); g.stroke();
    g.strokeStyle = W(1); g.lineWidth = s * 0.035; path(); g.stroke();
  },
  scorch(g, s, r) {
    radial(g, s, [[0, 0.85], [0.45, 0.6], [0.8, 0.15], [1, 0]]);
    for (let i = 0; i < 26; i++) {
      const a = r() * Math.PI * 2, d = s * (0.2 + r() * 0.25);
      g.save(); g.translate(Math.cos(a) * d, Math.sin(a) * d); radial(g, s * (0.05 + r() * 0.08), [[0, 0.5], [1, 0]]); g.restore();
    }
  },
  crack(g, s, r) {
    g.strokeStyle = W(0.95); g.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      let a = (i / 9) * Math.PI * 2 + r() * 0.4, rr = s * 0.05, w = s * 0.022;
      g.beginPath(); g.moveTo(0, 0);
      while (rr < s * 0.47) {
        rr += s * (0.04 + r() * 0.05); a += (r() - 0.5) * 0.6;
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      g.lineWidth = w; g.stroke();
    }
    radial(g, s * 0.34, [[0, 0.9], [1, 0]]);
  },
  frost(g, s, r) {
    radial(g, s, [[0, 0.35], [0.7, 0.18], [1, 0]]);
    g.strokeStyle = W(0.85); g.lineWidth = s * 0.008;
    for (let i = 0; i < 18; i++) {
      const a = r() * Math.PI * 2, d = r() * s * 0.36, len = s * (0.03 + r() * 0.06);
      g.save(); g.translate(Math.cos(a) * d, Math.sin(a) * d); g.rotate(r() * Math.PI);
      for (let k = 0; k < 3; k++) { g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(-len, 0); g.lineTo(len, 0); g.stroke(); }
      g.restore();
    }
  },
  glow(g, s) { radial(g, s, [[0, 1], [0.22, 0.6], [0.5, 0.18], [1, 0]]); },
};

// Draw all sixteen shapes into a 2D context of ATLAS.size square.
export function drawAtlas(ctx) {
  const c = ATLAS.cell;
  ctx.clearRect(0, 0, ATLAS.size, ATLAS.size);
  ATLAS.names.forEach((name, i) => {
    const col = i % ATLAS.grid, row = Math.floor(i / ATLAS.grid);
    ctx.save();
    ctx.beginPath(); ctx.rect(col * c, row * c, c, c); ctx.clip();
    ctx.translate(col * c + c / 2, row * c + c / 2);
    DRAW[name](ctx, c * 0.96, rng(1000 + i * 77));
    ctx.restore();
  });
  return ATLAS.names.length;
}
