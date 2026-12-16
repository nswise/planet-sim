// Streams the ground around the camera. The planet is cut into an octree of
// chunks: near the camera small chunks of 1 m voxels, farther away bigger
// and bigger chunks (each always 32 voxels across). Chunks are built by
// background workers and shown as soon as they're ready; a coarser chunk
// stays on screen until all its finer children are there.
//
// VOXEL: restricted 2:1 octree (splitAt >= sqrt(3)) with crack-free transition
// cells via each chunk's 26-bit finer-neighbour mask, plus digging (edits.js).

import * as THREE from 'three';
import { R, MAX_UP, MAX_DOWN, PlanetShape } from './planet.js';
import { CH, buildChunk } from './chunkgen.js';
import { NO_FINER } from './mesher.js';
import { buildWorldMap } from './tectonics.js';
import { loadMap, saveMap, MAP_VERSION } from './mapcache.js';
import { placePlants } from './placement.js';
import { Plants } from './plants.js';
import { placeRocks } from './rockplace.js'; // ROCKS hook (rocks specialist): rocks.js, rockplace.js
import { Rocks } from './rocks.js';          // ROCKS hook
import { OpList, WORKER_OPS, OP, SHAPE, MODE, fingerprint, loadOps, saveOp, heightUnderOps,
  setActiveTerrain, opBound, opSize, MINERAL_NAMES, measureOp, applyOps } from './edits.js';
import { Lattice } from './field.js';

export const LEVELS = 20;                       // level 0: 1 m voxels
const ROOT = CH * 2 ** (LEVELS - 1);            // 16,777 km: the whole moon
const SPLIT = 1.75;                             // >= sqrt(3): guarantees 2:1 restricted octree (VOXEL.md 3.1)
// (coordinator) big chunks split from farther away, so the moon seen from orbit
// is drawn from pieces of about 30 km instead of 130 km squares
const splitAt = (l) => (l <= 12 ? SPLIT : Math.min(10, SPLIT * 1.8 ** (l - 12)));
const MAX_NODES = 5000;

const sizeOf = (level) => CH * 2 ** level;
const keyOf = (l, x, y, z) => `${l}:${x}:${y}:${z}`;

export class Terrain {
  constructor(scene, seed, groundMat, waterMat, workerSrc, useWorkers = true) {
    this.scene = scene; this.groundMat = groundMat; this.waterMat = waterMat;
    this.root = new THREE.Group(); scene.add(this.root);
    this.plants = new Plants(scene);   // trees, grass and water plants on the shown chunks
    this.rocks = new Rocks(scene);     // ROCKS hook: pebbles, stones, boulders on the shown chunks
    this.edits = new OpList();         // VOXEL: digging ops saved per planet fingerprint
    this.pendingMeasure = new Map();
    this.measureId = 0;
    this.nodes = new Map();
    this.gen = 0;
    this.shown = [];
    this.stats = { shown: 0, building: 0, queued: 0, nodes: 0, tris: 0 };
    this.workers = [];
    this.idle = [];
    const n = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));
    if (useWorkers) try {
      const url = URL.createObjectURL(new Blob([workerSrc], { type: 'text/javascript' }));
      for (let i = 0; i < n; i++) {
        const w = new Worker(url);
        w.onmessage = (e) => this.onDone(e.data, w);
        w.onerror = (e) => { console.warn('Chunk worker failed; building on the page instead.', e.message); this.workers = []; this.idle = []; for (const nd of this.nodes.values()) if (nd.state === 2) nd.state = 1; if (!this.ready) this.makeMapHere(); };
        this.workers.push(w); this.idle.push(w);
      }
    } catch (err) {
      console.warn('No background workers; building chunks on the page instead.', err);
    }
    setActiveTerrain(this);
    this.setSeed(seed);
  }

  setSeed(seed) {
    this.seed = seed;
    this.shape = new PlanetShape(seed);
    this.gen++;
    for (const n of this.nodes.values()) this.dispose(n);
    this.nodes.clear();
    this.edits.clear();
    WORKER_OPS.clear();
    this.ready = false;
    this.progress = 'Shaping the planet: plates, erosion, rivers...';
    const gen = this.gen;
    this.idle = []; this.want = [];
    const fp = fingerprint(seed, MAP_VERSION);
    this.fp = fp;
    // load saved world map and any saved digging edits in parallel
    Promise.all([loadMap(seed), loadOps(fp)]).then(([saved, ops]) => {
      if (gen !== this.gen) return;
      if (ops && ops.length) { this.edits.setAll(ops); WORKER_OPS.setAll(ops); }
      if (saved) {
        for (const w of this.workers) {
          w.postMessage({ type: 'seed', seed, gen });
          if (ops && ops.length) w.postMessage({ type: 'edits', gen, ops });
        }
        this.idle = this.workers.slice();
        this.mapReady(saved, null, false);
        return;
      }
      this.workers.forEach((w, i) => {
        w.postMessage({ type: 'seed', seed, gen, makeMap: i === 0 });
        if (ops && ops.length) w.postMessage({ type: 'edits', gen, ops });
      });
      this.idle = this.workers.slice(1);
      if (!this.workers.length) this.makeMapHere();
    });
  }

  makeMapHere() {
    const map = buildWorldMap(this.seed, R, (x, y, z) => this.shape.moisture(x, y, z), 256, (m) => console.log(m));
    this.mapReady(map, null);
  }

  mapReady(map, from, save = true) {
    if (save) saveMap(this.seed, map);
    this.shape.setMap(map);
    for (const w of this.workers) if (w !== from) w.postMessage({ type: 'map', map });
    if (from && !this.idle.includes(from)) this.idle.push(from);
    this.map = map;
    this.ready = true;
    this.progress = '';
    if (this.onReady) this.onReady();
  }

  node(l, x, y, z) {
    const k = keyOf(l, x, y, z);
    let n = this.nodes.get(k);
    if (!n) {
      const size = sizeOf(l);
      n = { key: k, l, x, y, z, size, ox: -ROOT / 2 + x * size, oy: -ROOT / 2 + y * size, oz: -ROOT / 2 + z * size,
        state: 0, empty: false, group: null, used: 0, mask: NO_FINER, wantMask: NO_FINER, remesh: false, urgent: false, forceSplit: -10 };
      this.nodes.set(k, n);
    }
    return n;
  }

  inShell(n) {
    const s = n.size;
    const cx = Math.min(Math.max(0, n.ox), n.ox + s), cy = Math.min(Math.max(0, n.oy), n.oy + s), cz = Math.min(Math.max(0, n.oz), n.oz + s);
    const rNear = Math.hypot(cx, cy, cz);
    const fx = Math.max(Math.abs(n.ox), Math.abs(n.ox + s)), fy = Math.max(Math.abs(n.oy), Math.abs(n.oy + s)), fz = Math.max(Math.abs(n.oz), Math.abs(n.oz + s));
    const rFar = Math.hypot(fx, fy, fz);
    return rNear < R + MAX_UP + 2 * n.size / CH && rFar > R - MAX_DOWN - 2 * n.size / CH;
  }

  dist(n, p) {
    const s = n.size;
    const dx = Math.max(n.ox - p.x, 0, p.x - (n.ox + s));
    const dy = Math.max(n.oy - p.y, 0, p.y - (n.oy + s));
    const dz = Math.max(n.oz - p.z, 0, p.z - (n.oz + s));
    return Math.hypot(dx, dy, dz);
  }

  request(n, want, frame) {
    if (n.state === 0) { n.state = 1; }
    if (n.state === 1 && n.wantFrame !== frame) { n.wantFrame = frame; want.push(n); }
  }

  // 26-character finer-neighbour mask (dz, dy, dx from -1..1, centre skipped).
  maskFor(n, splitSet) {
    if (n.l === 0) return NO_FINER;
    let m = '';
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy && !dz) continue;
      m += splitSet.has(keyOf(n.l, n.x + dx, n.y + dy, n.z + dz)) ? '1' : '0';
    }
    return m;
  }

  // Call every frame with the camera's position (metres from the planet's centre).
  update(cam, frame) {
    const show = [], want = [];
    if (!this.ready) { this.stats = { shown: 0, building: 0, queued: 0, nodes: 0, tris: 0 }; return; }
    // anything farther than the horizon (plus the tallest mountains behind it) can't be seen
    const d = Math.hypot(cam.x, cam.y, cam.z), occ = R - 300;
    const horizon = Math.sqrt(Math.max(0, d * d - occ * occ)) + Math.sqrt((R + MAX_UP) ** 2 - occ * occ);
    // Breadth-first traversal from coarsest level down to finest: enforces strict
    // 2:1 balance on EVERY frame (even while streaming and in orbit) so no 4:1
    // seam cracks can ever appear between visible chunks.
    const splitSet = new Set();
    const shownSet = new Set();
    const byLevel = Array.from({ length: LEVELS }, () => []);
    const root = this.node(LEVELS - 1, 0, 0, 0);
    byLevel[LEVELS - 1].push(root);
    const parentBlocked = (n) => {
      if (n.l >= LEVELS - 1) return false;
      const pl = n.l + 1, px0 = n.x >> 1, py0 = n.y >> 1, pz0 = n.z >> 1;
      let blocked = false;
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy && !dz) continue;
        const px = (n.x + dx) >> 1, py = (n.y + dy) >> 1, pz = (n.z + dz) >> 1;
        if (px === px0 && py === py0 && pz === pz0) continue;
        const pk = keyOf(pl, px, py, pz);
        if (!shownSet.has(pk)) continue; // only block against visible unsplit L+1 leaves!
        const p = this.nodes.get(pk);
        if (!p) continue;
        p.forceSplit = frame;
        for (let k = 0; k < 8; k++) {
          const c = this.node(n.l, p.x * 2 + (k & 1), p.y * 2 + ((k >> 1) & 1), p.z * 2 + ((k >> 2) & 1));
          if (this.inShell(c)) { c.used = frame; if (c.state !== 3) this.request(c, want, frame); }
        }
        blocked = true;
      }
      return blocked;
    };
    for (let L = LEVELS - 1; L >= 0; L--) {
      for (const n of byLevel[L]) {
        n.used = frame;
        if (n.l < LEVELS - 3 && this.dist(n, cam) > horizon) continue;
        if (n.state === 3 && n.empty && !n.remesh) continue;
        const wantsSplit = n.l > 0 && (this.dist(n, cam) < splitAt(n.l) * n.size || n.forceSplit >= frame - 1);
        if (wantsSplit) {
          const kids = [];
          let ready = true;
          const l = n.l - 1;
          for (let k = 0; k < 8; k++) {
            const c = this.node(l, n.x * 2 + (k & 1), n.y * 2 + ((k >> 1) & 1), n.z * 2 + ((k >> 2) & 1));
            if (!this.inShell(c)) continue;
            c.used = frame;
            kids.push(c);
            if (c.state !== 3) { ready = false; this.request(c, want, frame); }
          }
          if (ready && !parentBlocked(n)) {
            splitSet.add(n.key);
            for (const c of kids) byLevel[l].push(c);
            continue;
          }
        }
        if (n.state === 3) { show.push(n); shownSet.add(n.key); } else this.request(n, want, frame);
      }
    }

    // VOXEL: pre-set wantMask on waiting initial chunks AND rebuild any shown
    // chunk whose finer-neighbour mask changed (keeps old mesh until ready)
    for (const n of want) {
      if (n.state === 1) n.wantMask = this.maskFor(n, splitSet);
    }
    for (const n of show) {
      if (n.empty && !n.remesh) continue;
      const desired = this.maskFor(n, splitSet);
      if (desired !== n.mask && desired !== n.wantMask) {
        n.wantMask = desired;
        if (n.remesh !== 'building') n.remesh = true;
      }
      if (n.remesh === true && n.state === 3) want.push(n);
    }

    // what's on screen
    for (const n of this.shown) if (n.group) n.group.visible = false;
    let tris = 0;
    for (const n of show) {
      if (!n.group) continue;
      n.group.visible = true;
      n.group.position.set(n.ox - cam.x, n.oy - cam.y, n.oz - cam.z);
      tris += n.tris;
    }
    this.shown = show;
    this.plants.update(show, cam);
    this.rocks.update(show, cam);      // ROCKS hook

    // build the most needed chunks first: urgent edits, then smallest angular
    // distance (so nearby ground refines to 1 m AND nearby visible seam remeshes
    // stitch immediately instead of waiting behind 500 horizon chunks!)
    want.sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0)
      || (this.dist(a, cam) / a.size) - (this.dist(b, cam) / b.size)
      || (a.remesh ? 0 : 1) - (b.remesh ? 0 : 1)
      || b.l - a.l);
    if (this.workers.length) {
      this.want = want;
      while (this.idle.length && want.length) {
        const w = this.idle.pop();
        if (!this.dispatch(w)) { this.idle.push(w); break; }
      }
    } else {
      const t0 = performance.now();
      while (want.length && performance.now() - t0 < 12) {
        const n = want.shift();
        const mask = n.wantMask || NO_FINER;
        const doPlace = !n.remesh || n.urgent;
        const res = buildChunk(this.shape, n.ox, n.oy, n.oz, n.size / CH, { mask });
        if (res && doPlace) res.plants = placePlants(this.shape, res, n.ox, n.oy, n.oz, n.size / CH);
        if (res && doPlace) res.rocks = placeRocks(this.shape, res, n.ox, n.oy, n.oz, n.size / CH); // ROCKS hook
        this.finish(n, res, mask, doPlace);
      }
    }

    // forget chunks not used for a while
    if (this.nodes.size > MAX_NODES) {
      const old = [...this.nodes.values()].filter((n) => n.used < frame - 30 && n.state !== 2 && !n.remesh).sort((a, b) => a.used - b.used);
      for (let i = 0; i < old.length && this.nodes.size > MAX_NODES * 0.8; i++) { this.dispose(old[i]); this.nodes.delete(old[i].key); }
    }
    let building = 0;
    for (const n of this.nodes.values()) if (n.state === 2 || n.remesh === 'building') building++;
    this.stats = { shown: show.length, building, queued: want.length, nodes: this.nodes.size, tris };
  }

  onDone(m, w) {
    if (m.type === 'progress') { if (m.gen === this.gen) this.progress = 'Shaping the planet: ' + m.msg; return; }
    if (m.type === 'map') { if (m.gen === this.gen) this.mapReady(m.map, w); else if (!this.idle.includes(w)) this.idle.push(w); return; }
    if (m.type === 'measured') {
      const cb = this.pendingMeasure.get(m.id);
      if (cb) { this.pendingMeasure.delete(m.id); cb(m); }
      return;
    }
    if (m.gen === this.gen) { const n = this.nodes.get(m.key); if (n) this.finish(n, m.res, m.mask, m.place); }
    // straight on to the next job, without waiting for the next frame
    if (!this.dispatch(w) && !this.idle.includes(w)) this.idle.push(w);
  }

  // Give worker w the most needed chunk still waiting; false if there is none.
  dispatch(w) {
    const want = this.want || [];
    while (want.length) {
      const n = want.shift();
      if (!this.nodes.has(n.key)) continue;
      const isInitial = n.state === 1;
      const isRemesh = n.state === 3 && n.remesh === true;
      if (!isInitial && !isRemesh) continue;
      const doPlace = isInitial || n.urgent;
      const mask = n.wantMask || NO_FINER;
      if (isInitial) n.state = 2;
      else n.remesh = 'building';
      n.urgent = false;
      w.postMessage({ type: 'build', key: n.key, gen: this.gen, ox: n.ox, oy: n.oy, oz: n.oz, s: n.size / CH, mask, place: doPlace });
      return true;
    }
    return false;
  }

  finish(n, res, mask = NO_FINER, doPlace = true) {
    n.state = 3;
    n.mask = mask;
    if (n.remesh === 'building') n.remesh = n.wantMask !== mask;
    else if (n.remesh === true && n.wantMask === mask) n.remesh = false;
    const oldGroup = n.group;
    const wasVisible = oldGroup ? oldGroup.visible : false;
    const oldPos = oldGroup ? oldGroup.position.clone() : null;
    if (!res || res.none) {
      if (oldGroup) { for (const c of oldGroup.children) c.geometry.dispose(); this.root.remove(oldGroup); n.group = null; }
      if (doPlace) { this.plants.drop(n); this.rocks.drop(n); }
      n.empty = true; n.tris = 0;
      return;
    }
    n.empty = false;
    if (doPlace) {
      this.plants.drop(n); this.rocks.drop(n);
      if (res.plants) this.plants.add(n, res.plants);
      if (res.rocks) this.rocks.add(n, res.rocks);   // ROCKS hook
    }
    const group = new THREE.Group();
    group.visible = wasVisible;
    if (oldPos) group.position.copy(oldPos);
    n.tris = 0;
    if (res.ground) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(res.ground.pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(res.ground.nrm, 3));
      g.setAttribute('color', new THREE.BufferAttribute(res.ground.col, 3));
      g.setAttribute('aMat', new THREE.BufferAttribute(res.ground.mat, 4));
      g.setAttribute('aBio', new THREE.BufferAttribute(res.ground.bio, 4));
      g.setAttribute('aTex', new THREE.BufferAttribute(res.ground.tex, 3));
      if (res.ground.geo) g.setAttribute('aGeo', new THREE.BufferAttribute(res.ground.geo, 4)); // LOOK: rock kind, wetness, hollows (materials.js)
      g.setIndex(new THREE.BufferAttribute(res.ground.idx, 1));
      g.computeBoundingSphere();
      group.add(new THREE.Mesh(g, this.groundMat));
      n.tris += res.ground.idx.length / 3;
    }
    if (res.water) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(res.water.pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(res.water.nrm, 3));
      if (res.water.wat) g.setAttribute('aWater', new THREE.BufferAttribute(res.water.wat, 4)); // VOXEL: water kind, depth, level, slope
      if (res.water.tex) g.setAttribute('aTex', new THREE.BufferAttribute(res.water.tex, 3));   // VOXEL: wave phase
      g.setIndex(new THREE.BufferAttribute(res.water.idx, 1));
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, this.waterMat);
      m.renderOrder = 2;
      group.add(m);
      n.tris += res.water.idx.length / 3;
    }
    if (oldGroup) {
      for (const c of oldGroup.children) c.geometry.dispose();
      this.root.remove(oldGroup);
    }
    n.group = group;
    this.root.add(group);
  }

  dispose(n) {
    this.plants.drop(n);
    this.rocks.drop(n);                // ROCKS hook
    if (n.group) {
      for (const c of n.group.children) c.geometry.dispose();
      this.root.remove(n.group);
      n.group = null;
    }
  }

  // VOXEL: dig (subtract) or build (add) a sphere or box, persisted per planet fingerprint (VOXEL.md 4.3).
  async modifyTerrain(center, radius, op = 'subtract', fill = 0, shape) {
    const isBox = shape === 'box' || (typeof radius === 'object' && radius !== null);
    const id = this.edits.maxId + 1;
    const rec = new Float64Array(OP);
    rec[0] = id; rec[1] = Date.now();
    rec[2] = isBox ? SHAPE.BOX : SHAPE.SPHERE;
    rec[3] = op === 'add' ? MODE.ADD : MODE.SUBTRACT;
    rec[4] = center.x; rec[5] = center.y; rec[6] = center.z;
    if (isBox) { rec[7] = radius.x; rec[8] = radius.y; rec[9] = radius.z; }
    else { rec[7] = radius; rec[8] = 0; rec[9] = 0; }
    rec[10] = fill || 0; rec[11] = 0;

    // measure volume before adding the op so occupancy reflects pre-edit ground
    let meas;
    if (this.workers.length) {
      const mid = ++this.measureId;
      meas = await new Promise((res) => {
        this.pendingMeasure.set(mid, res);
        this.workers[0].postMessage({ type: 'measure', id: mid, op: rec });
      });
    } else {
      const b = opBound(rec) + 4, lat = new Lattice(this.shape), HW = [0, 0];
      lat.begin(rec[4] - b, rec[5] - b, rec[6] - b, rec[4] + b, rec[5] + b, rec[6] + b);
      const ops = this.edits.n ? this.edits.near(rec[4] - b, rec[5] - b, rec[6] - b, rec[4] + b, rec[5] + b, rec[6] + b, 4) : null;
      const nOps = ops ? ops.length / OP : 0;
      meas = measureOp(this.shape, (px, py, pz, d) => {
        lat.heightWater(px, py, pz, d, HW);
        let v = R + HW[0] - Math.hypot(px, py, pz);
        if (nOps) v = applyOps(ops, nOps, v, px, py, pz, d);
        return v;
      }, rec);
    }

    this.edits.push(rec);
    WORKER_OPS.push(rec);
    for (const w of this.workers) w.postMessage({ type: 'edit', gen: this.gen, op: rec });
    saveOp(this.fp, rec);

    // mark affected cached chunks for immediate rebuild
    const bound = opBound(rec), sz = opSize(rec);
    for (const n of this.nodes.values()) {
      const d = n.size / CH;
      if (sz < d / 2) continue;
      const m = bound + 8 * d + 2 * d;
      if (rec[4] + m < n.ox || rec[4] - m > n.ox + n.size ||
          rec[5] + m < n.oy || rec[5] - m > n.oy + n.size ||
          rec[6] + m < n.oz || rec[6] - m > n.oz + n.size) continue;
      n.urgent = true; n.remesh = true; n.empty = false;
    }

    const removed = {}, removedByName = {};
    for (let i = 0; i < meas.removed.length; i++) {
      if (meas.removed[i] > 1e-4) {
        removed[i] = meas.removed[i];
        removedByName[MINERAL_NAMES[i] || `mineral_${i}`] = meas.removed[i];
      }
    }
    return { id, removed, removedByName, added: meas.added };
  }

  // Ground height above sea level under a direction, at walking detail (digging included).
  groundHeight(x, y, z) {
    let h = this.shape.height(x, y, z, 2);
    if (this.edits.n) h = heightUnderOps(this.edits.a, this.edits.n, x, y, z, h);
    return h;
  }
  // Ground height and water surface (sea, river or lake) together: out[0], out[1].
  groundWater(x, y, z, out) {
    this.shape.heightWater(x, y, z, 2, out);
    if (this.edits.n) out[0] = heightUnderOps(this.edits.a, this.edits.n, x, y, z, out[0]);
    return out;
  }
}
