// Full-sphere circular compass minimap with live terrain relief, rivers, coasts,
// placed buildings/bridges, geothermal vents, and zoom levels (200 m / 800 m / 3.2 km).
// Uses local planet tangent basis (E, N, U) so it works seamlessly anywhere on the sphere.

import * as THREE from 'three';
import { R } from './planet.js';
import { findThermalVents } from './geysermath.js';

const RANGES = [180, 650, 2400]; // metres from centre to rim
const RES = 88;                  // offscreen terrain pixel grid (88x88)

export class Minimap {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.size = canvas ? canvas.width : 176;
    this.zoomIdx = 0; // default 180 m radius (ideal for walking, rivers, buildings)
    this.visible = true;

    this.off = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (this.off) { this.off.width = RES; this.off.height = RES; }
    this.offCtx = this.off ? this.off.getContext('2d') : null;
    this.img = this.offCtx ? this.offCtx.createImageData(RES, RES) : null;

    this.anchor = new THREE.Vector3(1e12, 0, 0);
    this.anchorN = new THREE.Vector3(0, 1, 0);
    this.anchorE = new THREE.Vector3(1, 0, 0);
    this.anchorU = new THREE.Vector3(0, 0, 1);
    this.lastRange = -1;
    this.lastSeed = null;
    this.vents = [];
    this.pins = [];
    this.onZoomChange = opts.onZoomChange || null;
  }

  get range() { return RANGES[this.zoomIdx]; }

  cycleZoom(dir = 1) {
    this.zoomIdx = (this.zoomIdx + dir + RANGES.length) % RANGES.length;
    this.lastRange = -1;
    if (this.onZoomChange) this.onZoomChange(this.range);
    return this.range;
  }

  setVisible(v) {
    this.visible = !!v;
    if (this.canvas && this.canvas.parentElement) {
      this.canvas.parentElement.classList.toggle('hidden', !this.visible);
    }
  }

  invalidate() { this.lastRange = -1; }

  // Bake terrain height, water (sea/rivers/lakes), snow & hillshade around `pos`.
  // PERF (PERF.md): the bake samples ~6,000 heights (about 30-60 ms), so it now
  // runs a few rows at a time in bakeStep(), called every frame within a small
  // budget; the old picture stays on screen until the new one is complete.
  // bakeTerrain() still bakes in one go.
  bakeTerrain(terrain, pos, U, N, E) {
    this.startBake(terrain, pos, U, N, E);
    this.bakeStep(Infinity);
  }

  startBake(terrain, pos, U, N, E) {
    if (!this.offCtx || !this.img || !terrain || !terrain.ready) return;
    const b = this.bake || (this.bake = {
      pos: new THREE.Vector3(), U: new THREE.Vector3(), N: new THREE.Vector3(), E: new THREE.Vector3(),
      hGrid: new Float32Array(RES * RES), wGrid: new Float32Array(RES * RES), row: 0, range: 0, terrain: null, active: false,
    });
    b.pos.copy(pos); b.U.copy(U); b.N.copy(N); b.E.copy(E);
    b.row = 0; b.range = this.range; b.terrain = terrain; b.active = true;
    this.lastRange = b.range;           // not asked again while this bake runs
    this.lastSeed = terrain.seed;
  }

  // Sample rows of the pending bake for up to budgetMs; finish it when all are done.
  bakeStep(budgetMs = 1.5) {
    const b = this.bake;
    if (!b || !b.active) return;
    const terrain = b.terrain, pos = b.pos, N = b.N, E = b.E, range = b.range;
    const hGrid = b.hGrid, wGrid = b.wGrid;
    const gw = this._gw || (this._gw = [0, 0]);
    const half = (RES - 1) * 0.5;
    const stepM = (range * 2) / RES;
    const t0 = performance.now();
    while (b.row < RES) {
      const py = b.row++;
      const dn = (half - py) * stepM; // north = top
      for (let px = 0; px < RES; px++) {
        const de = (px - half) * stepM; // east = right
        const idx = py * RES + px;
        if (de * de + dn * dn > (range * 1.06) ** 2) {
          hGrid[idx] = -1e9;
          continue;
        }
        const wx = pos.x + E.x * de + N.x * dn;
        const wy = pos.y + E.y * de + N.y * dn;
        const wz = pos.z + E.z * de + N.z * dn;
        const l = Math.hypot(wx, wy, wz) || 1;
        const ux = wx / l, uy = wy / l, uz = wz / l;
        terrain.groundWater(ux, uy, uz, gw);
        hGrid[idx] = gw[0];
        wGrid[idx] = gw[1];
      }
      if (performance.now() - t0 > budgetMs) return;
    }
    b.active = false;
    this.finishBake(terrain, pos, b.U, N, E, range, hGrid, wGrid);
  }

  finishBake(terrain, pos, U, N, E, range, hGrid, wGrid) {
    const data = this.img.data;
    const half = (RES - 1) * 0.5;
    const stepM = (range * 2) / RES;
    const shape = terrain.shape;
    for (let py = 0; py < RES; py++) {
      for (let px = 0; px < RES; px++) {
        const idx = py * RES + px;
        const p4 = idx * 4;
        const h = hGrid[idx];
        if (h < -1e8) { data[p4 + 3] = 0; continue; }
        const wl = wGrid[idx];

        let r, g, b;
        if (wl > h + 0.08) {
          // Water: bright turquoise-blue for rivers/lakes, deeper navy for open ocean
          const depth = Math.min(1, (wl - h) / 40);
          if (wl > 1.0) { r = 46; g = 132; b = 186; } // river or mountain lake
          else {
            r = Math.round(28 - depth * 14);
            g = Math.round(78 - depth * 32);
            b = Math.round(126 - depth * 38);
          }
        } else {
          // Land elevation + subtle NW hillshade
          const hL = px > 0 && hGrid[idx - 1] > -1e8 ? hGrid[idx - 1] : h;
          const hR = px < RES - 1 && hGrid[idx + 1] > -1e8 ? hGrid[idx + 1] : h;
          const hU = py > 0 && hGrid[idx - RES] > -1e8 ? hGrid[idx - RES] : h;
          const hD = py < RES - 1 && hGrid[idx + RES] > -1e8 ? hGrid[idx + RES] : h;
          const sx = (hR - hL) / (2 * stepM);
          const sy = (hD - hU) / (2 * stepM);
          const shade = Math.max(0.55, Math.min(1.38, 1.0 - sx * 0.45 - sy * 0.45));
          const slope = Math.hypot(sx, sy);

          // Sample temperature for snowline
          const uy = (pos.y + N.y * ((half - py) * stepM)) / (pos.length() || R);
          const tc = shape && shape.temperature ? shape.temperature(uy, h) : 12;
          if (tc < -2.5 && slope < 0.7) {
            r = 212; g = 222; b = 232; // snow
          } else if (h < 6) {
            r = 166; g = 148; b = 110; // coast sand
          } else if (slope > 0.55 || h > 1600) {
            r = 104; g = 100; b = 98;  // rock / ridge
          } else if (h > 800) {
            r = 92; g = 112; b = 78;   // highland heath
          } else {
            r = 68; g = 104; b = 64;   // woodland / meadow
          }
          r = Math.min(255, Math.round(r * shade));
          g = Math.min(255, Math.round(g * shade));
          b = Math.min(255, Math.round(b * shade));
        }
        data[p4] = r; data[p4 + 1] = g; data[p4 + 2] = b; data[p4 + 3] = 255;
      }
    }
    this.offCtx.putImageData(this.img, 0, 0);
    this.anchor.copy(pos);
    this.anchorU.copy(U);
    this.anchorN.copy(N);
    this.anchorE.copy(E);
    // (lastRange and lastSeed were set when the bake started: a zoom or dig since then still asks again)
    this.vents = terrain.map ? findThermalVents(terrain.map, terrain.seed, pos, range * 1.1) : [];
  }

  update({ terrain, pos, U, N, E, headingYaw, worldObjects, fallingTrees, livingWorld }) {
    if (!this.visible || !this.ctx || !terrain || !terrain.ready) return;
    const range = this.range;
    const moved = this.anchor.distanceTo(pos);
    // PERF: a new bake starts (and runs in bakeStep) unless one is already running
    if (this.lastRange !== range || this.lastSeed !== terrain.seed || (moved > range * 0.14 && !(this.bake && this.bake.active))) {
      this.startBake(terrain, pos, U, N, E);
    }

    const ctx = this.ctx, S = this.size, cx = S * 0.5, cy = S * 0.5, rad = S * 0.48;
    ctx.clearRect(0, 0, S, S);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.clip();

    // Draw cached terrain shifted smoothly by sub-anchor player motion
    const dPos = pos.clone().sub(this.anchor);
    const shiftE = dPos.dot(this.anchorE);
    const shiftN = dPos.dot(this.anchorN);
    const pxPerM = rad / range;
    ctx.fillStyle = '#121a24';
    ctx.fillRect(0, 0, S, S);
    if (this.off) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.off, -shiftE * pxPerM, shiftN * pxPerM, S, S);
    }

    // Subtle distance rings
    ctx.strokeStyle = 'rgba(232, 236, 242, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, rad * 0.5, 0, Math.PI * 2); ctx.stroke();

    // Geothermal vents (pulsing cyan/amber markers)
    for (let i = 0; i < this.vents.length; i++) {
      const v = this.vents[i];
      const dx = v.x - pos.x, dy = v.y - pos.y, dz = v.z - pos.z;
      const mx = cx + (dx * E.x + dy * E.y + dz * E.z) * pxPerM;
      const my = cy - (dx * N.x + dy * N.y + dz * N.z) * pxPerM;
      ctx.fillStyle = v.kind === 1 ? '#5eead4' : '#f59e0b';
      ctx.beginPath(); ctx.arc(mx, my, 3.2, 0, Math.PI * 2); ctx.fill();
    }

    // Placed modular buildings, bridges & props (warm gold squares)
    if (worldObjects && worldObjects.items.length) {
      for (let i = 0; i < worldObjects.items.length; i++) {
        const it = worldObjects.items[i];
        const dx = it.pos.x - pos.x, dy = it.pos.y - pos.y, dz = it.pos.z - pos.z;
        if (dx * dx + dy * dy + dz * dz > range * range * 1.1) continue;
        const mx = cx + (dx * E.x + dy * E.y + dz * E.z) * pxPerM;
        const my = cy - (dx * N.x + dy * N.y + dz * N.z) * pxPerM;
        const big = (it.def && it.def.clearRadius >= 2.2);
        ctx.fillStyle = big ? '#f5c26b' : '#cbd5e1';
        const sz = big ? 5.5 : 3.2;
        ctx.fillRect(mx - sz * 0.5, my - sz * 0.5, sz, sz);
      }
    }

    // Felled trees (small brown X / dots)
    if (fallingTrees && fallingTrees.active.length) {
      ctx.fillStyle = '#a16207';
      for (let i = 0; i < fallingTrees.active.length; i++) {
        const t = fallingTrees.active[i];
        const dx = t.basePos.x - pos.x, dy = t.basePos.y - pos.y, dz = t.basePos.z - pos.z;
        if (dx * dx + dy * dy + dz * dz > range * range) continue;
        const mx = cx + (dx * E.x + dy * E.y + dz * E.z) * pxPerM;
        const my = cy - (dx * N.x + dy * N.y + dz * N.z) * pxPerM;
        ctx.beginPath(); ctx.arc(mx, my, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Living wildlife, human pilgrims & Choir Stalkers
    if (livingWorld && livingWorld.agents.length) {
      for (let i = 0; i < livingWorld.agents.length; i++) {
        const ag = livingWorld.agents[i];
        if (ag.id === 'raven') continue; // keep airborne birds from cluttering ground radar
        const dx = ag.pos.x - pos.x, dy = ag.pos.y - pos.y, dz = ag.pos.z - pos.z;
        if (dx * dx + dy * dy + dz * dz > range * range) continue;
        const mx = cx + (dx * E.x + dy * E.y + dz * E.z) * pxPerM;
        const my = cy - (dx * N.x + dy * N.y + dz * N.z) * pxPerM;
        ctx.fillStyle = ag.id === 'choir_stalker' ? '#c084fc' : ag.id === 'wolf' ? '#fbbf24' : ag.id === 'pilgrim' ? '#f8fafc' : ag.id === 'trout' ? '#7dd3fc' : '#86efac';
        ctx.beginPath(); ctx.arc(mx, my, ag.id === 'choir_stalker' ? 3.2 : 2.3, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Custom saved Waypoint Pins (cyan diamonds inside range, or rim pointers when farther away!)
    if (this.pins && this.pins.length) {
      const D2R = Math.PI / 180;
      for (let i = 0; i < this.pins.length; i++) {
        const pn = this.pins[i];
        const la = pn.lat * D2R, lo = pn.lon * D2R;
        const ux = Math.cos(la) * Math.cos(lo), uy = Math.sin(la), uz = Math.cos(la) * Math.sin(lo);
        const dx = ux * R - pos.x, dy = uy * R - pos.y, dz = uz * R - pos.z;
        const pe = dx * E.x + dy * E.y + dz * E.z;
        const pno = dx * N.x + dy * N.y + dz * N.z;
        let mx = cx + pe * pxPerM, my = cy - pno * pxPerM;
        const rOff = Math.hypot(mx - cx, my - cy);
        if (rOff > rad - 6) {
          mx = cx + ((mx - cx) / rOff) * (rad - 6);
          my = cy + ((my - cy) / rOff) * (rad - 6);
        }
        ctx.fillStyle = '#5eead4';
        ctx.strokeStyle = '#0c0f15';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(mx, my - 4.5); ctx.lineTo(mx + 4, my); ctx.lineTo(mx, my + 4.5); ctx.lineTo(mx - 4, my);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    }

    // Player heading arrow at center (North-up compass)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(headingYaw || 0);
    // Soft view cone
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 26, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fill();
    // Crisp arrow
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0c0f15';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(5.5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5.5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // Outer compass rim & cardinal letters
    ctx.strokeStyle = 'rgba(214, 178, 114, 0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();

    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f5c26b'; ctx.fillText('N', cx, 11);
    ctx.fillStyle = '#97a0ad';
    ctx.fillText('S', cx, S - 10);
    ctx.fillText('E', S - 10, cy);
    ctx.fillText('W', 10, cy);
    // GLOAM hook (gloamfx.js): its needle on the rim, drifting towards the Eye where Gloam pools
    if (this.overlay) this.overlay(ctx, S, cx, cy, rad);
  }
}
