// Expandable full-planet world map modal (Tab or click minimap) with biome/relief/river shading,
// Watched vs Far Side hemisphere lines, placed structures, saved custom waypoint pins (per planet),
// and Shift+Click / button Fast Travel.

import { sampleMap } from './tectonics.js';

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

    if (this.canvas) {
      this.canvas.addEventListener('mousemove', (e) => this._onMove(e));
      this.canvas.addEventListener('click', (e) => this._onClick(e));
    }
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
    const r = this.canvas.getBoundingClientRect();
    const u = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const v = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    return { lon: 180 - u * 360, lat: 90 - v * 180 };
  }

  _onMove(e) {
    if (!this.coordsEl) return;
    const { lat, lon } = this._eventLatLon(e);
    const hemi = Math.abs(lon) < 90 ? 'Watched Hemisphere' : 'Far Side';
    this.coordsEl.textContent = `${Math.abs(lat).toFixed(1)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(1)}° ${lon >= 0 ? 'E' : 'W'} · ${hemi} · Click to pin · Shift+Click to fast travel`;
  }

  _onClick(e) {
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
    const map = terrain.map, shape = terrain.shape;
    const img = this.offCtx.createImageData(W, H);
    const d = img.data;
    const hBuf = new Float32Array(W * H);

    for (let py = 0; py < H; py++) {
      const lat = (0.5 - (py + 0.5) / H) * Math.PI;
      const cl = Math.cos(lat), sl = Math.sin(lat);
      for (let px = 0; px < W; px++) {
        const lon = (0.5 - (px + 0.5) / W) * Math.PI * 2;
        const ux = cl * Math.cos(lon), uy = sl, uz = cl * Math.sin(lon);
        hBuf[py * W + px] = sampleMap(map, map.height, ux, uy, uz);
      }
    }

    for (let py = 0; py < H; py++) {
      const lat = (0.5 - (py + 0.5) / H) * Math.PI;
      const cl = Math.cos(lat), sl = Math.sin(lat);
      const absLat = Math.abs(lat) / D2R;
      for (let px = 0; px < W; px++) {
        const idx = py * W + px, p4 = idx * 4;
        const lon = (0.5 - (px + 0.5) / W) * Math.PI * 2;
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
          const shade = Math.max(0.58, Math.min(1.38, 1.0 - (hR - hL) * 0.00028 - (hD - hU) * 0.00028));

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
    this.offCtx.putImageData(img, 0, 0);
    this.bakedSeed = terrain.seed;
  }

  draw(ctxObj) {
    if (!this.open || !this.ctx || !ctxObj || !ctxObj.terrain || !ctxObj.terrain.ready) return;
    this.lastCtx = ctxObj;
    const { terrain, pos, headingYaw, worldObjects } = ctxObj;
    if (this.bakedSeed !== terrain.seed) this.bakeGlobal(terrain);

    const c = this.ctx;
    c.clearRect(0, 0, W, H);
    if (this.off) c.drawImage(this.off, 0, 0);

    // Subtle graticule + Watched / Far Side hemisphere boundaries (+-90 deg lon)
    c.strokeStyle = 'rgba(232, 236, 242, 0.14)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, H * 0.5); c.lineTo(W, H * 0.5);
    c.moveTo(W * 0.5, 0); c.lineTo(W * 0.5, H);
    c.stroke();

    c.save();
    c.setLineDash([5, 5]);
    c.strokeStyle = 'rgba(180, 140, 255, 0.5)';
    c.beginPath();
    c.moveTo(W * 0.25, 0); c.lineTo(W * 0.25, H);
    c.moveTo(W * 0.75, 0); c.lineTo(W * 0.75, H);
    c.stroke();
    c.restore();

    // Hemisphere & Eye of Ithrax labels (subtle dark shadow for crisp contrast over polar ice)
    c.font = 'bold 11px system-ui, sans-serif';
    c.textAlign = 'center';
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(10, 14, 22, 0.85)';
    c.fillStyle = '#e5d9ff';
    for (const [txt, tx] of [['Watched Hemisphere (Eye Zenith)', W * 0.5], ['Far Side', W * 0.125], ['Far Side', W * 0.875]]) {
      c.strokeText(txt, tx, 16);
      c.fillText(txt, tx, 16);
    }

    // Subtle Eye zenith ring at (0 N, 0 E)
    c.strokeStyle = 'rgba(218, 170, 96, 0.55)';
    c.beginPath(); c.arc(W * 0.5, H * 0.5, 7, 0, Math.PI * 2); c.stroke();

    const toXY = (latD, lonD) => [((180 - lonD) / 360) * W, ((90 - latD) / 180) * H];

    // Placed structures / villages (warm gold dots)
    if (worldObjects && worldObjects.items.length) {
      c.fillStyle = '#f5c26b';
      for (const it of worldObjects.items) {
        const l = it.pos.length() || 1;
        const la = Math.asin(Math.max(-1, Math.min(1, it.pos.y / l))) / D2R;
        const lo = Math.atan2(it.pos.z, it.pos.x) / D2R;
        const [x, y] = toXY(la, lo);
        c.fillRect(x - 2, y - 2, 4, 4);
      }
    }

    // Custom saved Waypoint Pins (bright cyan-gold diamonds + labels)
    for (const p of this.pins) {
      const [x, y] = toXY(p.lat, p.lon);
      c.fillStyle = '#5eead4';
      c.strokeStyle = '#0c0f15';
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(x, y - 6); c.lineTo(x + 5, y); c.lineTo(x, y + 6); c.lineTo(x - 5, y);
      c.closePath(); c.fill(); c.stroke();
      c.font = 'bold 10px system-ui, sans-serif';
      c.fillStyle = '#e6fffa';
      c.textAlign = 'left';
      c.fillText(p.name, x + 7, y + 3);
    }

    // Live player beacon & heading arrow
    const pl = pos.length() || 1;
    const pLat = Math.asin(Math.max(-1, Math.min(1, pos.y / pl))) / D2R;
    const pLon = Math.atan2(pos.z, pos.x) / D2R;
    const [px, py] = toXY(pLat, pLon);
    c.save();
    c.translate(px, py);
    c.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    c.lineWidth = 1.5;
    c.beginPath(); c.arc(0, 0, 9, 0, Math.PI * 2); c.stroke();
    c.rotate(headingYaw || 0);
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#0c0f15';
    c.beginPath();
    c.moveTo(0, -7); c.lineTo(5, 5); c.lineTo(0, 2.5); c.lineTo(-5, 5);
    c.closePath(); c.fill(); c.stroke();
    c.restore();
  }
}
