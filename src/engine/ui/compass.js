// FRONT END: the compass bar's maths (pure, tested in node) and its drawing
// (a canvas strip at the top of the screen, redrawn ~15 times a second only
// when the heading or the markers changed; see hud.js).
//
// Bearings are compass headings in radians: 0 = north, +pi/2 = east, from the
// local north and east vectors main.js keeps (N, E at the player). Markers:
// the Eye (the giant Ithrax, +X; on the Watched side it never sets), the
// waystation (firsthour.js), and the world map's pins (lat/lon, worldmap.js).

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

// signed smallest angle a - b in (-pi, pi]
export function wrapPi(a) { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; }

// bearing (0 = north, clockwise) from the player at unit up u (local north n,
// east e) towards world direction d (any length; a direction, not a point)
export function bearingOfDir(n, e, d) {
  return Math.atan2(d[0] * e[0] + d[1] * e[1] + d[2] * e[2], d[0] * n[0] + d[1] * n[1] + d[2] * n[2]);
}
// bearing and great-circle distance (m) from position p towards point q (both from the centre)
export function bearingToPoint(n, e, p, q, out = { b: 0, dist: 0 }) {
  const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2];
  out.b = Math.atan2(dx * e[0] + dy * e[1] + dz * e[2], dx * n[0] + dy * n[1] + dz * n[2]);
  const lp = Math.hypot(p[0], p[1], p[2]) || 1, lq = Math.hypot(q[0], q[1], q[2]) || 1;
  const c = (p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) / (lp * lq);
  out.dist = Math.acos(Math.max(-1, Math.min(1, c))) * lp;
  return out;
}
// unit vector of latitude / longitude in degrees (the engine's frame: +Y north, lon from +X towards +Z)
export function latLonDir(latD, lonD, out = [0, 0, 0]) {
  const la = latD * DEG, lo = lonD * DEG;
  out[0] = Math.cos(la) * Math.cos(lo); out[1] = Math.sin(la); out[2] = Math.cos(la) * Math.sin(lo);
  return out;
}

export function fmtDist(m) {
  if (!Number.isFinite(m)) return '';
  if (m < 1000) return `${Math.round(m / 5) * 5} m`;
  if (m < 100000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m / 1000).toLocaleString('en-US')} km`;
}

// Where things sit on a bar `width` px wide that shows `span` radians around
// `heading`. Returns x (px) or null when outside the bar.
export function barX(bearing, heading, width, span) {
  const d = wrapPi(bearing - heading);
  if (Math.abs(d) > span / 2) return null;
  return width / 2 + (d / span) * width;
}

// The ticks of the bar: every 15 degrees, cardinal letters at 0/90/180/270,
// half-winds at 45s, the bearing in degrees elsewhere at 30s.
export const CARDINALS = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
export function ticks(heading, width, span, out = []) {
  out.length = 0;
  for (let dgr = 0; dgr < 360; dgr += 15) {
    const x = barX(dgr * DEG, heading, width, span);
    if (x === null) continue;
    const label = CARDINALS[dgr] || (dgr % 30 === 0 ? String(dgr) : '');
    out.push({ x, deg: dgr, label, major: dgr % 90 === 0, mid: dgr % 45 === 0 && dgr % 90 !== 0 });
  }
  return out;
}

// ---------- drawing (browser) ----------
// Colours come from the theme (world.html, FRONT END hook: --gold, --parch, --founder, --gloam).
export class CompassBar {
  constructor(canvas, opts = {}) {
    this.cv = canvas;
    this.ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
    this.span = opts.span || 180 * DEG;
    this.w = 0; this.h = 0; this.dpr = 1;
    this.key = '';
    this.tk = [];
    this.colors = { text: '#e8dcc0', dim: 'rgba(232,220,192,0.45)', gold: '#c9a45c', founder: '#e0603c', gloam: '#a57cf2', pin: '#8fd0c8' };
  }
  resize(w, h, dpr) {
    if (!this.cv) return;
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w; this.h = h; this.dpr = dpr;
    this.cv.width = Math.round(w * dpr); this.cv.height = Math.round(h * dpr);
    this.key = '';
  }
  // markers: [{ b, kind: 'eye'|'way'|'pin', label, dist, dim }]
  draw(heading, markers) {
    const c = this.ctx;
    if (!c || !this.w) return false;
    // skip identical frames (heading to a tenth of a degree, markers by bearing and label)
    let k = (heading / DEG).toFixed(1);
    for (const m of markers) k += `|${m.kind}${(m.b / DEG).toFixed(1)}${m.label || ''}${m.dist ? fmtDist(m.dist) : ''}${m.dim ? 'd' : ''}`;
    if (k === this.key) return false;
    this.key = k;
    const { w, h } = this, C = this.colors, mid = h * 0.5;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    // the rule: a thin gold line that fades out at both ends
    const g = c.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(201,164,92,0)'); g.addColorStop(0.18, 'rgba(201,164,92,0.55)'); g.addColorStop(0.82, 'rgba(201,164,92,0.55)'); g.addColorStop(1, 'rgba(201,164,92,0)');
    c.fillStyle = g; c.fillRect(0, mid + 7, w, 1);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const t of ticks(heading, w, this.span, this.tk)) {
      const fade = 1 - Math.abs(t.x - w / 2) / (w / 2);
      c.globalAlpha = 0.25 + 0.75 * fade;
      if (t.label) {
        c.fillStyle = t.major ? C.text : C.dim;
        c.font = t.major ? '600 13px "Segoe UI", system-ui, sans-serif' : '11px "Segoe UI", system-ui, sans-serif';
        c.fillText(t.label, t.x, mid - 3);
        if (t.deg === 0) { c.fillStyle = C.founder; c.fillRect(t.x - 4, mid + 5, 8, 2); }
      } else {
        c.fillStyle = C.dim; c.fillRect(t.x - 0.5, mid + 2, 1, 5);
      }
    }
    c.globalAlpha = 1;
    for (const m of markers) {
      const x = barX(m.b, heading, w, this.span);
      const edge = x === null;
      const px = edge ? (wrapPi(m.b - heading) < 0 ? 8 : w - 8) : x;
      c.globalAlpha = (m.dim ? 0.45 : 1) * (edge ? 0.6 : 1);
      if (m.kind === 'eye') this._eye(px, mid + 8);
      else if (m.kind === 'way') this._diamond(px, mid + 8, C.founder);
      else if (m.kind === 'quest') { this._diamond(px, mid + 8, C.gold, 5); this._diamond(px, mid + 8, '#1b1814', 2); }   // QUESTS hook: a task's place, gold
      else if (m.kind === 'place') { this._diamond(px, mid + 8, C.text, 3.5); this._diamond(px, mid + 8, '#1b1814', 1.4); }   // ATLAS hook: a known place, parchment
      else this._diamond(px, mid + 8, C.pin, 3.5);
      if (!edge && (m.label || m.dist)) {
        c.font = '10px "Segoe UI", system-ui, sans-serif';
        c.fillStyle = m.kind === 'eye' ? C.gloam : m.kind === 'way' ? C.founder : m.kind === 'quest' ? C.gold : m.kind === 'place' ? C.text : C.pin;   // QUESTS hook: gold label; ATLAS hook: parchment
        c.fillText(m.dist ? `${m.label ? m.label + ' ' : ''}${fmtDist(m.dist)}` : m.label, px, mid + 20);
      }
    }
    c.globalAlpha = 1;
    // the heading pointer: a small gold notch at the centre
    c.fillStyle = C.gold;
    c.beginPath(); c.moveTo(w / 2 - 5, 0); c.lineTo(w / 2 + 5, 0); c.lineTo(w / 2, 6); c.closePath(); c.fill();
    return true;
  }
  _diamond(x, y, col, r = 4.5) {
    const c = this.ctx;
    c.fillStyle = col;
    c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); c.fill();
  }
  _eye(x, y) {
    const c = this.ctx;
    c.strokeStyle = this.colors.gloam; c.fillStyle = this.colors.gloam; c.lineWidth = 1.2;
    c.beginPath(); c.ellipse(x, y, 7, 3.6, 0, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.arc(x, y, 1.8, 0, Math.PI * 2); c.fill();
  }
}
