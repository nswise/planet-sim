// Streams the ground around the camera. The planet is cut into an octree of
// chunks: near the camera small chunks of 1 m voxels, farther away bigger
// and bigger chunks (each always 32 voxels across). Chunks are built by
// background workers and shown as soon as they're ready; a coarser chunk
// stays on screen until all its finer children are there.

import * as THREE from 'three';
import { R, MAX_UP, MAX_DOWN, PlanetShape } from './planet.js';
import { CH, buildChunk } from './chunkgen.js';
import { buildWorldMap } from './tectonics.js';
import { loadMap, saveMap } from './mapcache.js';
import { placePlants } from './placement.js';
import { Plants } from './plants.js';
import { placeRocks } from './rockplace.js'; // ROCKS hook (rocks specialist): rocks.js, rockplace.js
import { Rocks } from './rocks.js';          // ROCKS hook

export const LEVELS = 20;                       // level 0: 1 m voxels
const ROOT = CH * 2 ** (LEVELS - 1);            // 16,777 km: the whole moon
const SPLIT = 1.5;                              // split when nearer than this many chunk sizes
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
        w.onerror = (e) => { console.warn('Chunk worker failed; building on the page instead.', e.message); this.workers = []; this.idle = []; for (const n of this.nodes.values()) if (n.state === 2) n.state = 1; if (!this.ready) this.makeMapHere(); };
        this.workers.push(w); this.idle.push(w);
      }
    } catch (err) {
      console.warn('No background workers; building chunks on the page instead.', err);
    }
    this.setSeed(seed);
  }

  setSeed(seed) {
    this.seed = seed;
    this.shape = new PlanetShape(seed);
    this.gen++;
    for (const n of this.nodes.values()) this.dispose(n);
    this.nodes.clear();
    this.ready = false;
    this.progress = 'Shaping the planet: plates, erosion, rivers...';
    const gen = this.gen;
    this.idle = []; this.want = [];
    // a map saved from an earlier visit, or else one worker shapes the planet
    // while the others wait for its map
    loadMap(seed).then((saved) => {
      if (gen !== this.gen) return;
      if (saved) {
        for (const w of this.workers) w.postMessage({ type: 'seed', seed, gen });
        this.idle = this.workers.slice();
        this.mapReady(saved, null, false);
        return;
      }
      this.workers.forEach((w, i) => w.postMessage({ type: 'seed', seed, gen, makeMap: i === 0 }));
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
    if (from) this.idle.push(from);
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
        state: 0, empty: false, group: null, used: 0 };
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

  request(n, want) {
    if (n.state === 0) { n.state = 1; }
    if (n.state === 1) want.push(n);
  }

  // Call every frame with the camera's position (metres from the planet's centre).
  update(cam, frame) {
    const show = [], want = [];
    if (!this.ready) { this.stats = { shown: 0, building: 0, queued: 0, nodes: 0, tris: 0 }; return; }
    // anything farther than the horizon (plus the tallest mountains behind it) can't be seen
    const d = Math.hypot(cam.x, cam.y, cam.z), occ = R - 300;
    const horizon = Math.sqrt(Math.max(0, d * d - occ * occ)) + Math.sqrt((R + MAX_UP) ** 2 - occ * occ);
    const visit = (n) => {
      n.used = frame;
      if (n.l < LEVELS - 3 && this.dist(n, cam) > horizon) return;
      if (n.state === 3 && n.empty) return;
      const split = n.l > 0 && this.dist(n, cam) < splitAt(n.l) * n.size;
      if (split) {
        const kids = [];
        let ready = true;
        const l = n.l - 1;
        for (let k = 0; k < 8; k++) {
          const c = this.node(l, n.x * 2 + (k & 1), n.y * 2 + ((k >> 1) & 1), n.z * 2 + ((k >> 2) & 1));
          if (!this.inShell(c)) continue;
          c.used = frame;
          kids.push(c);
          if (c.state !== 3) { ready = false; this.request(c, want); }
        }
        if (ready) { for (const c of kids) visit(c); return; }
      }
      if (n.state === 3) show.push(n); else this.request(n, want);
    };
    visit(this.node(LEVELS - 1, 0, 0, 0));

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

    // build the most needed chunks first: coarse ones, then the nearest
    want.sort((a, b) => b.l - a.l || this.dist(a, cam) - this.dist(b, cam));
    if (this.workers.length) {
      this.want = want;
      while (this.idle.length && this.dispatch(this.idle.pop()));
    } else {
      const t0 = performance.now();
      while (want.length && performance.now() - t0 < 12) {
        const n = want.shift();
        const res = buildChunk(this.shape, n.ox, n.oy, n.oz, n.size / CH);
        if (res) res.plants = placePlants(this.shape, res, n.ox, n.oy, n.oz, n.size / CH);
        if (res) res.rocks = placeRocks(this.shape, res, n.ox, n.oy, n.oz, n.size / CH); // ROCKS hook
        this.finish(n, res);
      }
    }

    // forget chunks not used for a while
    if (this.nodes.size > MAX_NODES) {
      const old = [...this.nodes.values()].filter((n) => n.used < frame - 30 && n.state !== 2).sort((a, b) => a.used - b.used);
      for (let i = 0; i < old.length && this.nodes.size > MAX_NODES * 0.8; i++) { this.dispose(old[i]); this.nodes.delete(old[i].key); }
    }
    let building = 0;
    for (const n of this.nodes.values()) if (n.state === 2) building++;
    this.stats = { shown: show.length, building, queued: want.length, nodes: this.nodes.size, tris };
  }

  onDone(m, w) {
    if (m.type === 'progress') { if (m.gen === this.gen) this.progress = 'Shaping the planet: ' + m.msg; return; }
    if (m.type === 'map') { if (m.gen === this.gen) this.mapReady(m.map, w); else this.idle.push(w); return; }
    if (m.gen === this.gen) { const n = this.nodes.get(m.key); if (n) this.finish(n, m.res); }
    // straight on to the next job, without waiting for the next frame
    if (!this.dispatch(w)) this.idle.push(w);
  }

  // Give worker w the most needed chunk still waiting; false if there is none.
  dispatch(w) {
    const want = this.want || [];
    while (want.length) {
      const n = want.shift();
      if (n.state !== 1 || !this.nodes.has(n.key)) continue;
      n.state = 2;
      w.postMessage({ type: 'build', key: n.key, gen: this.gen, ox: n.ox, oy: n.oy, oz: n.oz, s: n.size / CH });
      return true;
    }
    return false;
  }

  finish(n, res) {
    n.state = 3;
    if (!res) { n.empty = true; return; }
    if (res.plants) this.plants.add(n, res.plants);
    if (res.rocks) this.rocks.add(n, res.rocks);   // ROCKS hook
    n.group = new THREE.Group();
    n.group.visible = false;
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
      n.group.add(new THREE.Mesh(g, this.groundMat));
      n.tris += res.ground.idx.length / 3;
    }
    if (res.water) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(res.water.pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(res.water.nrm, 3));
      g.setIndex(new THREE.BufferAttribute(res.water.idx, 1));
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, this.waterMat);
      m.renderOrder = 2;
      n.group.add(m);
      n.tris += res.water.idx.length / 3;
    }
    this.root.add(n.group);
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

  // Ground height above sea level under a direction, at walking detail.
  groundHeight(x, y, z) { return this.shape.height(x, y, z, 2); }
  // Ground height and water surface (sea, river or lake) together: out[0], out[1].
  groundWater(x, y, z, out) { return this.shape.heightWater(x, y, z, 2, out); }
}
