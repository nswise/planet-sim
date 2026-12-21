// POLISH (slice 4): zoom and pan for the world map (pure, tested in node:
// tests/polish.test.mjs).
//
// The map is an equirectangular picture W x H (longitude +180 at the left,
// -180 at the right, as worldmap.js draws it). A view is a zoom z (1 = the
// whole moon) and a centre (cx, cy) in map pixels. East-west wraps round
// (the moon is a ball); north-south stops at the poles. Every layer (the
// relief, the atlas, the roads, the quests, the pins, you) asks the view
// where a latitude and longitude land on the canvas: view.xy(lat, lon).

export const ZOOM_MIN = 1, ZOOM_MAX = 12;

export class MapView {
  constructor(W = 720, H = 360) { this.W = W; this.H = H; this.z = 1; this.cx = W / 2; this.cy = H / 2; this.out = [0, 0]; this.ll = { lat: 0, lon: 0 }; }
  reset() { this.z = 1; this.cx = this.W / 2; this.cy = this.H / 2; return this; }
  clamp() {
    this.z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, this.z));
    const halfH = this.H / (2 * this.z);
    this.cy = Math.max(halfH, Math.min(this.H - halfH, this.cy));
    this.cx = ((this.cx % this.W) + this.W) % this.W;
    if (this.z <= 1.0001) { this.cx = this.W / 2; this.cy = this.H / 2; }
    return this;
  }
  // map pixel (base) -> canvas pixel, east-west wrapped to the copy nearest the centre
  baseToView(bx, by, out = this.out) {
    let dx = bx - this.cx;
    if (this.z > 1.0001) { if (dx > this.W / 2) dx -= this.W; else if (dx < -this.W / 2) dx += this.W; }
    out[0] = this.W / 2 + dx * this.z;
    out[1] = this.H / 2 + (by - this.cy) * this.z;
    return out;
  }
  viewToBase(vx, vy, out = this.out) {
    out[0] = (((this.cx + (vx - this.W / 2) / this.z) % this.W) + this.W) % this.W;
    out[1] = this.cy + (vy - this.H / 2) / this.z;
    return out;
  }
  // latitude, longitude (degrees) -> canvas pixel (out is reused: copy it if you keep it)
  xy(latD, lonD, out = this.out) { return this.baseToView(((180 - lonD) / 360) * this.W, ((90 - latD) / 180) * this.H, out); }
  // a unit direction (x, y, z: y is north) -> canvas pixel
  dirXY(ux, uy, uz, out = this.out) {
    const l = Math.hypot(ux, uy, uz) || 1;
    const la = Math.asin(Math.max(-1, Math.min(1, uy / l))) * 180 / Math.PI, lo = Math.atan2(uz, ux) * 180 / Math.PI;
    return this.xy(la, lo, out);
  }
  latLon(vx, vy) {
    const b = this.viewToBase(vx, vy, [0, 0]);
    this.ll.lon = 180 - (b[0] / this.W) * 360; this.ll.lat = 90 - (Math.max(0, Math.min(this.H, b[1])) / this.H) * 180;
    return this.ll;
  }
  // zoom by factor f about the canvas point (vx, vy): that point stays put
  zoomAt(f, vx = this.W / 2, vy = this.H / 2) {
    const b = this.viewToBase(vx, vy, [0, 0]);
    const z0 = this.z;
    this.z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, this.z * f));
    if (this.z === z0) return this;
    this.cx = b[0] - (vx - this.W / 2) / this.z;
    this.cy = b[1] - (vy - this.H / 2) / this.z;
    return this.clamp();
  }
  // drag by (dx, dy) canvas pixels
  pan(dx, dy) { if (this.z <= 1.0001) return this; this.cx -= dx / this.z; this.cy -= dy / this.z; return this.clamp(); }
  centreOn(latD, lonD) { this.cx = ((180 - lonD) / 360) * this.W; this.cy = ((90 - latD) / 180) * this.H; return this.clamp(); }
  // is a canvas point on the canvas (with a margin)?
  onCanvas(x, y, m = 0) { return x >= -m && y >= -m && x <= this.W + m && y <= this.H + m; }
  // the source rectangle(s) of the base picture to draw this view: one, or two across the seam
  // [{ sx, sy, sw, sh, dx, dy, dw, dh }]
  sourceRects() {
    const sw = this.W / this.z, sh = this.H / this.z;
    const sx = this.cx - sw / 2, sy = this.cy - sh / 2;
    const out = [];
    const push = (a, b, dx) => { if (b - a > 1e-6) out.push({ sx: a, sy, sw: b - a, sh, dx, dy: 0, dw: (b - a) * this.z, dh: this.H }); };
    if (sx < 0) { push(sx + this.W, this.W, 0); push(0, sx + sw, (-sx) * this.z); }
    else if (sx + sw > this.W) { push(sx, this.W, 0); push(0, sx + sw - this.W, (this.W - sx) * this.z); }
    else push(sx, sx + sw, 0);
    return out;
  }
}

// ---------- what the map shows ----------
// The filters (each a kind of mark the player can hide) and the legend:
// shape + colour per kind. The shapes alone tell the kinds apart (colour-blind
// safe); with access.cbSafe the colours switch to a palette that does not lean
// on red against green (Okabe and Ito's).
export const MAP_KINDS = {
  you:        { shape: 'arrow',    col: '#ffffff', cb: '#ffffff', en: 'You', fr: 'Vous', filter: null },
  quest:      { shape: 'diamond',  col: '#ead096', cb: '#f0e442', en: 'Quest', fr: 'Quête', filter: 'quests' },
  waystation: { shape: 'diamondS', col: '#d4633a', cb: '#e69f00', en: 'Waystation', fr: 'Relais', filter: 'places' },
  village:    { shape: 'circle',   col: '#c9a45c', cb: '#56b4e9', en: 'Village', fr: 'Village', filter: 'places' },
  archive:    { shape: 'square',   col: '#e9dec4', cb: '#ffffff', en: 'Archive', fr: 'Archive', filter: 'places' },
  shrine:     { shape: 'triangle', col: '#a57cf2', cb: '#cc79a7', en: 'Shrine', fr: 'Sanctuaire', filter: 'places' },
  camp:       { shape: 'circleO',  col: '#9fb46a', cb: '#009e73', en: 'Camp', fr: 'Camp', filter: 'places' },
  landmark:   { shape: 'triangle', col: '#ead096', cb: '#f0e442', en: 'Landmark', fr: 'Repère', filter: 'places' },
  dungeon:    { shape: 'square',   col: '#877c67', cb: '#d55e00', en: 'Dungeon', fr: 'Donjon', filter: 'places' },
  road:       { shape: 'line',     col: '#ead096', cb: '#e69f00', en: 'Founder Road (lit)', fr: 'Route des Fondateurs (allumée)', filter: 'roads' },
  crater:     { shape: 'star',     col: '#f0935c', cb: '#d55e00', en: 'Starfall crater', fr: 'Cratère d\u2019étoile', filter: 'roads' },
  pin:        { shape: 'pin',      col: '#5eead4', cb: '#56b4e9', en: 'Your pin', fr: 'Votre repère', filter: 'pins' },
  built:      { shape: 'dot',      col: '#f5c26b', cb: '#e69f00', en: 'Something you built', fr: 'Une construction', filter: 'pins' },
};
export const MAP_FILTERS = {
  quests: { en: 'Quests', fr: 'Quêtes' },
  places: { en: 'Places', fr: 'Lieux' },
  roads:  { en: 'Roads', fr: 'Routes' },
  names:  { en: 'Province names', fr: 'Provinces' },
  pins:   { en: 'Pins and builds', fr: 'Repères et constructions' },
};
export function defaultFilters() { return { quests: true, places: true, roads: true, names: true, pins: true }; }
export function kindColour(kind, cbSafe = false) { const k = MAP_KINDS[kind]; return k ? (cbSafe ? k.cb : k.col) : '#c9a45c'; }
export function legend(lang = 'en', cbSafe = false, filters = null) {
  return Object.entries(MAP_KINDS).map(([k, v]) => ({ kind: k, shape: v.shape, col: cbSafe ? v.cb : v.col, label: v[lang] || v.en, filter: v.filter, on: !v.filter || !filters || filters[v.filter] !== false }));
}
// Draw a mark's shape on a 2D context at (x, y), size s (px).
export function drawShape(c, shape, x, y, s = 4) {
  c.beginPath();
  switch (shape) {
    case 'diamond': c.moveTo(x, y - s * 1.4); c.lineTo(x + s * 1.1, y); c.lineTo(x, y + s * 1.4); c.lineTo(x - s * 1.1, y); break;
    case 'diamondS': c.moveTo(x, y - s); c.lineTo(x + s, y); c.lineTo(x, y + s); c.lineTo(x - s, y); break;
    case 'square': c.rect(x - s * 0.8, y - s * 0.8, s * 1.6, s * 1.6); break;
    case 'triangle': c.moveTo(x, y - s); c.lineTo(x + s * 0.95, y + s * 0.75); c.lineTo(x - s * 0.95, y + s * 0.75); break;
    case 'star': for (let k = 0; k < 10; k++) { const rr = k % 2 ? s * 0.45 : s * 1.2, a = (k / 10) * Math.PI * 2 - Math.PI / 2; c[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rr, y + Math.sin(a) * rr); } break;
    case 'pin': c.moveTo(x, y + s * 1.2); c.lineTo(x - s * 0.8, y - s * 0.2); c.arc(x, y - s * 0.4, s * 0.8, Math.PI, 0); c.lineTo(x, y + s * 1.2); break;
    case 'dot': c.rect(x - s * 0.45, y - s * 0.45, s * 0.9, s * 0.9); break;
    case 'line': c.moveTo(x - s * 1.6, y); c.lineTo(x + s * 1.6, y); break;
    case 'arrow': c.moveTo(x, y - s * 1.6); c.lineTo(x + s, y + s); c.lineTo(x, y + s * 0.4); c.lineTo(x - s, y + s); break;
    case 'circleO': case 'circle': default: c.arc(x, y, s * 0.85, 0, Math.PI * 2); break;
  }
  if (shape !== 'line') c.closePath();
}
