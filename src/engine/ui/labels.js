// POLISH (slice 4): map labels that do not overlap (pure, tested in node:
// tests/polish.test.mjs). Used by the world map (Tab) and the waystation's
// road map.
//
// Each label belongs to a point (x, y: its marker) and has a size (w, h) and a
// priority (higher first: you, the followed quest, quests, places you know,
// provinces). For each label, in priority order, the first free spot among
// eight around the point is taken (right, left, above, below, then the
// corners); a label with no free spot is left out (or, with keep, drawn
// faded at its first spot). Markers themselves are obstacles too, so a label
// covers another marker only when there is no other room. Greedy and O(n^2), fine for the ~200 labels a
// map has.

// offsets of the label's top-left corner from the point, for a label w x h,
// a marker of radius r and a gap g
function spot(i, x, y, w, h, r, g, out) {
  switch (i) {
    case 0: out.x = x + r + g; out.y = y - h / 2; break;            // right
    case 1: out.x = x - r - g - w; out.y = y - h / 2; break;        // left
    case 2: out.x = x - w / 2; out.y = y - r - g - h; break;        // above
    case 3: out.x = x - w / 2; out.y = y + r + g; break;            // below
    case 4: out.x = x + r; out.y = y - r - h; break;                // above right
    case 5: out.x = x - r - w; out.y = y - r - h; break;            // above left
    case 6: out.x = x + r; out.y = y + r; break;                    // below right
    default: out.x = x - r - w; out.y = y + r; break;               // below left
  }
  return out;
}
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// labels: [{ id, x, y, w, h, priority, r? (marker radius), keep? }]
// bounds: { w, h } (labels stay inside), opts: { gap, markers: [{ x, y, r }] }
// Returns [{ id, x, y, w, h, placed, side }] in the order given.
export function placeLabels(labels, bounds = null, opts = {}) {
  const gap = opts.gap != null ? opts.gap : 3;
  const boxes = [];
  for (const m of opts.markers || []) { const r = m.r || 3; boxes.push({ x: m.x - r, y: m.y - r, w: r * 2, h: r * 2, mark: true }); }
  for (const l of labels) { const r = l.r != null ? l.r : 3; boxes.push({ x: l.x - r, y: l.y - r, w: r * 2, h: r * 2, own: l, mark: true }); }
  const order = labels.map((l, i) => i).sort((a, b) => (labels[b].priority || 0) - (labels[a].priority || 0) || a - b);
  const res = new Array(labels.length);
  const tmp = { x: 0, y: 0 };
  for (const i of order) {
    const l = labels[i], r = l.r != null ? l.r : 3;
    let best = null;
    // first pass: clear of labels and markers; second: markers may be covered (a crowd of marks), labels never
    for (let pass = 0; pass < 2 && !best; pass++) {
      for (let s = 0; s < 8 && !best; s++) {
        spot(s, l.x, l.y, l.w, l.h, r, gap, tmp);
        const box = { x: tmp.x, y: tmp.y, w: l.w, h: l.h };
        if (bounds && (box.x < 0 || box.y < 0 || box.x + box.w > bounds.w || box.y + box.h > bounds.h)) continue;
        let free = true;
        for (const b of boxes) { if (b.own === l || (pass && b.mark)) continue; if (hit(box, b)) { free = false; break; } }
        if (free) best = { ...box, side: s };
      }
    }
    if (best) { boxes.push(best); res[i] = { id: l.id, ...best, placed: true }; }
    else { spot(0, l.x, l.y, l.w, l.h, r, gap, tmp); res[i] = { id: l.id, x: tmp.x, y: tmp.y, w: l.w, h: l.h, side: 0, placed: false, faded: !!l.keep }; }
  }
  return res;
}

// How many of the placed labels overlap one another (0 for a good layout; the tests use it).
export function overlaps(placed) {
  let n = 0;
  const p = placed.filter((l) => l.placed);
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (hit(p[i], p[j])) n++;
  return n;
}
