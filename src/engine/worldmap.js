// Expandable full-planet world map modal (Tab or click minimap) with biome/relief/river shading,
// Watched vs Far Side hemisphere lines, placed structures, saved custom waypoint pins (per planet),
// and Shift+Click / button Fast Travel.
//
// POLISH (slice 4): zoom (wheel, buttons) and pan (drag) through a MapView
// (ui/mapview.js); every layer (atlas.js, roads.js, quests.js and this file)
// asks this.xy(lat, lon) / this.dirXY(x, y, z) where a place lands, and hands
// its names to this.label(...): the labels of one picture are laid out
// together after every layer has drawn (ui/labels.js), so none overlap. When
// zoomed in, the relief is baked again for the view (bakeDetail) a moment
// after the view stops moving. Filters (this.show('places') ...) and the
// colour-blind palette (this.cbSafe) are set by ui/polish.js.

import { sampleMap } from './tectonics.js';
import { MapView, defaultFilters, drawShape, kindColour } from './ui/mapview.js';
import { placeLabels } from './ui/labels.js';

const W = 720, H = 360;
const D2R = Math.PI / 180;

export class WorldMap {
  constructor({ modalEl, canvasEl, listEl, coordsEl, onTeleport, onPinsChange }) {
    this.modal = modalEl;
    this.canvas = canvasEl;
    this.ctx = canvasEl ? canvasEl.getContext('2d') : null;
    this.listEl = listEl;
    this.coordsEl = coordsEl;
    this.onTeleport = onTeleport;
    this.onPinsChange = onPinsChange;

    this.open = false;
    this.fp = null;
    this.pins = []; // { id, name, lat, lon, color }
    this.bakedSeed = null;
    this.off = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (this.off) { this.off.width = W; this.off.height = H; }
    this.offCtx = this.off ? this.off.getContext('2d') : null;
    // POLISH: the view, the labels, the filters, the detail picture
    this.view = new MapView(W, H);
    this.filters = defaultFilters();
    this.cbSafe = false;
    this.labels = null;            // collecting while a picture is drawn
    this.labelMs = 0;
    this.det = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (this.det) { this.det.width = W; this.det.height = H; }
    this.detKey = ''; this.detWant = 0; this.drag = null; this.onView = null;

    if (this.canvas) {
      this.canvas.addEventListener('mousemove', (e) => this._onMove(e));
      this.canvas.addEventListener('click', (e) => this._onClick(e));
      this.canvas.addEventListener('wheel', (e) => { if (e.preventDefault) e.preventDefault(); const p = this._canvasXY(e); this.zoomBy(e.deltaY > 0 ? 1 / 1.35 : 1.35, p[0], p[1]); }, { passive: false });
      this.canvas.addEventListener('mousedown', (e) => { if (e.button === 0) this.drag = { x: e.clientX, y: e.clientY, moved: false }; });
      if (typeof addEventListener === 'function') {
        addEventListener('mousemove', (e) => {
          const g = this.drag;
          if (!g || !this.open) return;
          const dx = e.clientX - g.x, dy = e.clientY - g.y;
          if (!g.moved && Math.hypot(dx, dy) < 4) return;
          g.moved = true; g.x = e.clientX; g.y = e.clientY;
          const k = this._cssScale();
          this.view.pan(dx * k, dy * k);
          this.redraw();
        });
        addEventListener('mouseup', () => { if (this.drag && !this.drag.moved) this.drag = null; else if (this.drag) setTimeout(() => { this.drag = null; }, 0); });
      }
    }
  }

  // ---------- POLISH: the view ----------
  xy(latD, lonD, out) { return this.view.xy(latD, lonD, out); }
  dirXY(x, y, z, out) { return this.view.dirXY(x, y, z, out); }
  show(f) { return !this.filters || this.filters[f] !== false; }
  colour(kind) { return kindColour(kind, this.cbSafe); }
  shape(c, shape, x, y, s) { drawShape(c, shape, x, y, s); }
  zoomBy(f, x, y) { this.view.zoomAt(f, x, y); this.redraw(); }
  centreOn(latD, lonD) { this.view.centreOn(latD, lonD); this.redraw(); }
  resetView() { this.view.reset(); this.redraw(); }
  redraw() { if (this.open && this.lastCtx) this.draw(this.lastCtx); if (this.onView) this.onView(this.view); }
  _cssScale() { const r = this.canvas.getBoundingClientRect(); return r.width > 0 ? W / r.width : 1; }
  _canvasXY(e) {
    const r = this.canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / (r.width || W)) * W, ((e.clientY - r.top) / (r.height || H)) * H];
  }
  // A name for this picture: laid out with the others once every layer has drawn.
  // o: { priority, color, font, kind, r (marker radius), keep }
  label(text, x, y, o = {}) {
    if (!text) return;
    const c = this.ctx;
    if (!c) return;
    const font = o.font || 'bold 10px system-ui, sans-serif';
    if (!this.labels) {          // not collecting (an outside call): draw it now, to the right
      c.save(); c.font = font; c.textAlign = 'left'; c.textBaseline = 'middle'; c.lineWidth = 3; c.strokeStyle = 'rgba(10,12,16,0.85)'; c.fillStyle = o.color || '#f4e6c4';
      c.strokeText(text, x + 7, y); c.fillText(text, x + 7, y); c.restore();
      return;
    }
    if (!this.view.onCanvas(x, y, 40)) return;
    c.font = font;
    const w = Math.ceil((c.measureText(text).width || text.length * 6) + 2);
    const h = /(\d+)px/.exec(font) ? +/(\d+)px/.exec(font)[1] + 3 : 13;
    this.labels.push({ id: this.labels.length, text, x, y, w, h, priority: o.priority || 0, r: o.r != null ? o.r : 4, font, color: o.color || '#f4e6c4', alpha: o.alpha != null ? o.alpha : 1, keep: !!o.keep });
  }
  _flushLabels() {
    const L = this.labels;
    this.labels = null;
    if (!L || !L.length || !this.ctx) return;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const c = this.ctx;
    const placed = placeLabels(L, { w: W, h: H });
    c.save();
    c.textAlign = 'left'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    for (let i = 0; i < L.length; i++) {
      const l = L[i], p = placed[i];
      if (!l.text || (!p.placed && !p.faded)) continue;
      c.globalAlpha = l.alpha * (p.placed ? 1 : 0.35);
      c.font = l.font; c.lineWidth = 3; c.strokeStyle = 'rgba(10,12,16,0.85)'; c.fillStyle = l.color;
      c.strokeText(l.text, p.x + 1, p.y + p.h / 2); c.fillText(l.text, p.x + 1, p.y + p.h / 2);
    }
    c.restore();
    this.labelMs = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
  }
  // an equirectangular picture of the whole moon (any size), drawn for the view
  drawEquirect(img, alpha = 1, smooth = true) {
    const c = this.ctx;
    if (!c || !img) return;
    const kx = (img.width || W) / W, ky = (img.height || H) / H;
    c.save(); c.globalAlpha = alpha; c.imageSmoothingEnabled = smooth;
    for (const r of this.view.sourceRects()) c.drawImage(img, r.sx * kx, r.sy * ky, r.sw * kx, r.sh * ky, r.dx, r.dy, r.dw, r.dh);
    c.restore();
  }

  loadForPlanet(fp) {
    this.fp = fp;
    this.pins = [];
    if (typeof localStorage !== 'undefined' && fp) {
      try {
        const raw = JSON.parse(localStorage.getItem('planet-sim-pins-' + fp) || '[]');
        if (Array.isArray(raw)) this.pins = raw.filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon));
      } catch {}
    }
    this.renderPinList();
    if (this.onPinsChange) this.onPinsChange(this.pins);
  }

  savePins() {
    if (typeof localStorage !== 'undefined' && this.fp) {
      try { localStorage.setItem('planet-sim-pins-' + this.fp, JSON.stringify(this.pins)); } catch {}
    }
    this.renderPinList();
    if (this.onPinsChange) this.onPinsChange(this.pins);
  }

  addPin(lat, lon, name = null) {
    const idx = this.pins.length + 1;
    const pin = {
      id: 'pin_' + Date.now().toString(36) + '_' + idx,
      name: name || `Waypoint #${idx}`,
      lat: +lat.toFixed(3),
      lon: +lon.toFixed(3),
    };
    this.pins.push(pin);
    this.savePins();
    return pin;
  }

  removePin(id) {
    this.pins = this.pins.filter((p) => p.id !== id);
    this.savePins();
  }

  setOpen(v, ctx) {
    this.open = !!v;
    if (this.modal) this.modal.classList.toggle('open', this.open);
    if (this.open && ctx) {
      this.lastCtx = ctx;
      this.draw(ctx);
      this.renderPinList();
    }
  }

  toggle(ctx) {
    this.setOpen(!this.open, ctx);
    return this.open;
  }

  _eventLatLon(e) {
    const p = this._canvasXY(e);
    const ll = this.view.latLon(Math.max(0, Math.min(W, p[0])), Math.max(0, Math.min(H, p[1])));
    return { lon: ll.lon > 180 ? ll.lon - 360 : ll.lon, lat: ll.lat };
  }

  _onMove(e) {
    if (!this.coordsEl) return;
    const { lat, lon } = this._eventLatLon(e);
    const hemi = Math.abs(lon) < 90 ? 'Watched Hemisphere' : 'Far Side';
    this.coordsEl.textContent = `${Math.abs(lat).toFixed(1)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(1)}° ${lon >= 0 ? 'E' : 'W'} · ${hemi}${this.view.z > 1.01 ? ` · ×${this.view.z.toFixed(1)}` : ''}${this.helpLine ? ' · ' + this.helpLine : ' · Click to pin · Shift+Click to fast travel'}`;
  }

  _onClick(e) {
    if (this.drag && this.drag.moved) { this.drag = null; return; }   // POLISH: the end of a drag is not a click
    this.drag = null;
    const { lat, lon } = this._eventLatLon(e);
    if (e.shiftKey) {
      if (this.onTeleport) this.onTeleport(lat, lon);
      this.setOpen(false);
      return;
    }
    this.addPin(lat, lon);
    if (this.lastCtx) this.draw(this.lastCtx);
  }

  renderPinList() {
    if (!this.listEl) return;
    if (!this.pins.length) {
      this.listEl.innerHTML = '<div class="dim">No waypoints yet. Click anywhere on the map or press "Pin Here".</div>';
      return;
    }
    this.listEl.innerHTML = '';
    for (const p of this.pins) {
      const row = document.createElement('div');
      row.className = 'pinRow';
      const lbl = document.createElement('span');
      lbl.textContent = `${p.name} (${Math.abs(p.lat).toFixed(1)}°${p.lat >= 0 ? 'N' : 'S'}, ${Math.abs(p.lon).toFixed(1)}°${p.lon >= 0 ? 'E' : 'W'})`;
      const go = document.createElement('button');
      go.textContent = 'Go';
      go.onclick = () => { if (this.onTeleport) this.onTeleport(p.lat, p.lon); this.setOpen(false); };
      const del = document.createElement('button');
      del.textContent = '×';
      del.onclick = () => { this.removePin(p.id); if (this.lastCtx) this.draw(this.lastCtx); };
      row.append(lbl, go, del);
      this.listEl.appendChild(row);
    }
  }

  // Bake full equirectangular planetary map once per seed (~18 ms)
  bakeGlobal(terrain) {
    if (!this.offCtx || !terrain || !terrain.map) return;
    this._bake(this.offCtx, terrain, (px, py, o) => { o[0] = (0.5 - (py + 0.5) / H) * Math.PI; o[1] = (0.5 - (px + 0.5) / W) * Math.PI * 2; });
    this.bakedSeed = terrain.seed;
  }
  // POLISH: the relief again for the view when zoomed in (same colours, W x H samples of the view)
  bakeDetail(terrain) {
    if (!this.det || !terrain || !terrain.map) return false;
    const v = this.view, ll = [0, 0];
    const dctx = this.det.getContext('2d');
    if (!dctx) return false;
    this._bake(dctx, terrain, (px, py, o) => { v.viewToBase(px + 0.5, py + 0.5, ll); o[0] = (0.5 - ll[1] / H) * Math.PI; o[1] = (0.5 - ll[0] / W) * Math.PI * 2; }, 0.00028 * Math.min(6, v.z));
    this.detKey = this._viewKey(terrain);
    return true;
  }
  _viewKey(terrain) { const v = this.view; return `${terrain && terrain.seed}|${v.z.toFixed(3)}|${v.cx.toFixed(2)}|${v.cy.toFixed(2)}`; }
  // kShade: the hillshade's strength (stronger when zoomed in: the same height step over fewer km)
  _bake(ctx2d, terrain, at, kShade = 0.00028) {
    const map = terrain.map, shape = terrain.shape;
    const img = ctx2d.createImageData(W, H);
    const d = img.data;
    const hBuf = new Float32Array(W * H);
    const LAT = new Float32Array(W * H), LON = new Float32Array(W * H);
    const o = [0, 0];
    for (let py = 0; py < H; py++) {
      for (let px = 0; px < W; px++) {
        at(px, py, o);
        const i = py * W + px, lat = o[0], lon = o[1];
        LAT[i] = lat; LON[i] = lon;
        const cl = Math.cos(lat);
        hBuf[i] = sampleMap(map, map.height, cl * Math.cos(lon), Math.sin(lat), cl * Math.sin(lon));
      }
    }
    for (let py = 0; py < H; py++) {
      for (let px = 0; px < W; px++) {
        const idx = py * W + px, p4 = idx * 4;
        const lat = LAT[idx], lon = LON[idx];
        const cl = Math.cos(lat), sl = Math.sin(lat);
        const absLat = Math.abs(lat) / D2R;
        const ux = cl * Math.cos(lon), uy = sl, uz = cl * Math.sin(lon);
        const h = hBuf[idx];
        const volc = map.volc ? sampleMap(map, map.volc, ux, uy, uz) : 0;
        const river = map.flux ? sampleMap(map, map.flux, ux, uy, uz) : 0;
        const tc = shape && shape.temperature ? shape.temperature(uy, Math.max(0, h)) : 12;
        const mo = shape && shape.moisture ? shape.moisture(ux, uy, uz) : 0.5;

        let r, g, b;
        if (h < 0) {
          // Ocean + polar sea ice
          if (absLat > 71) {
            r = 188; g = 206; b = 218;
          } else {
            const dep = Math.min(1, -h / 4500);
            r = Math.round(28 - dep * 18);
            g = Math.round(72 - dep * 42);
            b = Math.round(122 - dep * 56);
          }
        } else {
          // Hillshade from neighbours
          const hL = hBuf[py * W + ((px - 1 + W) % W)];
          const hR = hBuf[py * W + ((px + 1) % W)];
          const hU = hBuf[Math.max(0, py - 1) * W + px];
          const hD = hBuf[Math.min(H - 1, py + 1) * W + px];
          const shade = Math.max(0.58, Math.min(1.38, 1.0 - (hR - hL) * kShade - (hD - hU) * kShade));

          if (tc < -2.5) { r = 216; g = 224; b = 234; }                 // snow / ice cap
          else if (volc > 0.55) { r = 74; g = 62; b = 60; }            // volcanic basalt
          else if (h > 2200) { r = 114; g = 108; b = 104; }            // high mountain peaks
          else if (mo < 0.28) { r = 176; g = 148; b = 102; }           // desert / dry steppe
          else if (mo > 0.55) { r = 52; g = 96; b = 54; }              // lush forest
          else { r = 92; g = 116; b = 72; }                            // temperate hills

          // Major rivers highlighted in soft cyan-blue
          if (river > 0.35 && tc > -4) {
            const rk = Math.min(0.8, (river - 0.35) * 1.4);
            r = r * (1 - rk) + 54 * rk;
            g = g * (1 - rk) + 148 * rk;
            b = b * (1 - rk) + 196 * rk;
          }
          r = Math.min(255, Math.round(r * shade));
          g = Math.min(255, Math.round(g * shade));
          b = Math.min(255, Math.round(b * shade));
        }
        d[p4] = r; d[p4 + 1] = g; d[p4 + 2] = b; d[p4 + 3] = 255;
      }
    }
    ctx2d.putImageData(img, 0, 0);
  }

  draw(ctxObj) {
    if (!this.open || !this.ctx || !ctxObj || !ctxObj.terrain || !ctxObj.terrain.ready) return;
    this.lastCtx = ctxObj;
    const { terrain, pos, worldObjects } = ctxObj;
    const headingYaw = this.headingNow ? this.headingNow() : ctxObj.headingYaw;
    if (this.bakedSeed !== terrain.seed) this.bakeGlobal(terrain);
    // POLISH: the names of this picture are laid out together once every layer has drawn
    // (the layers wrap this method and draw after it; a microtask runs when they are all done)
    if (!this.labels) { this.labels = []; const fl = () => this._flushLabels(); if (typeof queueMicrotask === 'function') queueMicrotask(fl); else Promise.resolve().then(fl); }

    const c = this.ctx, v = this.view;
    c.clearRect(0, 0, W, H);
    c.fillStyle = '#0b0d12'; c.fillRect(0, 0, W, H);
    if (this.off) this.drawEquirect(this.off, 1, v.z < 3);
    // zoomed in: the relief baked for this view, once the view has stopped moving
    if (v.z > 1.5 && this.det) {
      const key = this._viewKey(terrain);
      if (this.detKey === key) c.drawImage(this.det, 0, 0);
      else {
        const now = typeof performance !== 'undefined' ? performance.now() : 0;
        if (!this.detWant || this.detKey !== key) {
          clearTimeout(this.detTimer);
          this.detTimer = setTimeout(() => { if (this.open && this._viewKey(terrain) === key && this.bakeDetail(terrain)) this.draw(this.lastCtx); }, 180);
          this.detWant = now;
        }
      }
    }

    // Subtle graticule + Watched / Far Side hemisphere boundaries (+-90 deg lon)
    const pt = [0, 0], pt2 = [0, 0];
    c.strokeStyle = 'rgba(232, 236, 242, 0.14)';
    c.lineWidth = 1;
    c.beginPath();
    this.xy(0, 0, pt); c.moveTo(0, pt[1]); c.lineTo(W, pt[1]);
    for (const lo of [0, 180]) { this.xy(0, lo, pt); if (pt[0] >= 0 && pt[0] <= W) { c.moveTo(pt[0], 0); c.lineTo(pt[0], H); } }
    c.stroke();

    c.save();
    c.setLineDash([5, 5]);
    c.strokeStyle = 'rgba(180, 140, 255, 0.5)';
    c.beginPath();
    for (const lo of [90, -90]) { this.xy(0, lo, pt); if (pt[0] >= 0 && pt[0] <= W) { c.moveTo(pt[0], 0); c.lineTo(pt[0], H); } }
    c.stroke();
    c.restore();

    // Hemisphere & Eye of Ithrax names (laid out with the rest)
    if (this.show('names')) {
      for (const [txt, lo] of [[this.hemiNames ? this.hemiNames[0] : 'Watched Hemisphere (Eye Zenith)', 0], [this.hemiNames ? this.hemiNames[1] : 'Far Side', 135], [this.hemiNames ? this.hemiNames[1] : 'Far Side', -135]]) {
        this.xy(80 - 2 / v.z, lo, pt);
        this.label(txt, pt[0], Math.max(10, pt[1]), { priority: -5, color: '#e5d9ff', font: 'bold 11px system-ui, sans-serif', r: 0, alpha: 0.85 });
      }
    }

    // Subtle Eye zenith ring at (0 N, 0 E)
    this.xy(0, 0, pt);
    c.strokeStyle = 'rgba(218, 170, 96, 0.55)';
    c.beginPath(); c.arc(pt[0], pt[1], 7, 0, Math.PI * 2); c.stroke();

    // Placed structures / villages (warm gold dots)
    if (worldObjects && worldObjects.items.length && this.show('pins')) {
      c.fillStyle = this.colour('built');
      for (const it of worldObjects.items) {
        this.dirXY(it.pos.x, it.pos.y, it.pos.z, pt);
        if (v.onCanvas(pt[0], pt[1], 4)) c.fillRect(pt[0] - 2, pt[1] - 2, 4, 4);
      }
    }

    // Custom saved Waypoint Pins (bright cyan-gold diamonds + labels)
    if (this.show('pins')) {
      for (const p of this.pins) {
        this.xy(p.lat, p.lon, pt);
        if (!v.onCanvas(pt[0], pt[1], 30)) continue;
        c.fillStyle = this.colour('pin');
        c.strokeStyle = '#0c0f15';
        c.lineWidth = 1.5;
        this.shape(c, 'pin', pt[0], pt[1] - 4, 5);
        c.fill(); c.stroke();
        this.label(p.name, pt[0], pt[1] - 4, { priority: 40, color: '#e6fffa', r: 6 });
      }
    }

    // Live player beacon & heading arrow
    this.dirXY(pos.x, pos.y, pos.z, pt2);
    const px = pt2[0], py = pt2[1];
    c.save();
    c.translate(px, py);
    c.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    c.lineWidth = 1.5;
    c.beginPath(); c.arc(0, 0, 9, 0, Math.PI * 2); c.stroke();
    // a cone of view ahead of the arrow
    c.rotate(headingYaw || 0);
    c.fillStyle = 'rgba(255, 255, 255, 0.16)';
    c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 26, -Math.PI / 2 - 0.42, -Math.PI / 2 + 0.42); c.closePath(); c.fill();
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#0c0f15';
    c.beginPath();
    c.moveTo(0, -7); c.lineTo(5, 5); c.lineTo(0, 2.5); c.lineTo(-5, 5);
    c.closePath(); c.fill(); c.stroke();
    c.restore();
    // the player's own mark is an obstacle for the names around it
    if (this.labels) this.labels.push({ id: 'you', text: '', x: px, y: py, w: 0, h: 0, priority: 1000, r: 10, font: '', color: '', alpha: 0, keep: false, obstacle: true });
  }
}
