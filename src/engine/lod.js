// Streams the ground around the camera. The planet is cut into an octree of
// chunks: near the camera small chunks of 0.5 m voxels (1 m with #voxel=1), farther away bigger
// and bigger chunks (each always 32 voxels across). Chunks are built by
// background workers and shown as soon as they're ready; a coarser chunk
// stays on screen until all its finer children are there.
//
// VOXEL: restricted 2:1 octree (splitAt >= sqrt(3)) with crack-free transition
// cells via each chunk's 26-bit finer-neighbour mask, plus digging (edits.js).
//
// STREAM (fast flight, stream.js): the camera's velocity is estimated here from
// its successive positions; chunks are chosen and queued by their distance to
// the camera's path over the next 1.5 s; at speed the finest levels are not
// built (and a shown finer chunk only gives way to a parent that is built, so
// no holes open); a worker gets chunks next to the ones it built lately.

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
import { RiverRibbons } from './riverribbonmesh.js'; // RIVERS hook: far-field river ribbons
import { OpList, WORKER_OPS, OP, SHAPE, MODE, fingerprint, loadOpsGuarded, saveOp, heightUnderOps,
  setActiveTerrain, opBound, MINERAL_NAMES, measureOp, applyOps,
  octree, finestVoxelFrom, finerMask, opAffectsChunk, boxDist, chunkKey } from './edits.js';
import { Lattice } from './field.js';
// STREAM (fast flight, VOXEL.md "Fast flight"): speed estimate, look-ahead,
// finest level by speed, queue order, worker affinity, worker count
import { Motion, minSplitLevel, lookAhead, effDist, priority, pickForWorker, workerCount } from './stream.js';

// VOXEL (0.5 m level, VOXEL.md 1.3): the finest voxel is 0.5 m; #voxel=1 (or
// ?voxel=1) in the page's address falls back to 1 m. Level 0 is the finest.
export const FINEST_VOXEL_M = finestVoxelFrom(typeof location !== 'undefined' ? `${location.hash}&${location.search}` : '');
const TREE = octree(FINEST_VOXEL_M);
export const LEVELS = TREE.LEVELS;              // 21 at 0.5 m (level 0: 0.5 m, level 1: 1 m), 20 at 1 m
const ROOT = TREE.ROOT;                         // 16,777 km: the whole moon
// splitAt: >= sqrt(3), never shrinking with level: guarantees the 2:1 restricted
// octree (VOXEL.md 3.1). (coordinator) big chunks split from farther away, so the
// moon seen from orbit is drawn from pieces of about 30 km instead of 130 km squares.
// The 1 m chunks split into 0.5 m ones within 1.75 x 32 = 56 m of the camera.
const splitAt = TREE.splitAt;
const HALF = FINEST_VOXEL_M < 1;                // the extra 0.5 m level is on
// the finest level that still means chunks of 4 m voxels or less (1, 2, 4 m chunks
// at 1 m finest; 0.5 to 4 m at 0.5 m), for walking raycasts and collisions
export const NEAR_LEVEL = HALF ? 3 : 2;
// VOXEL: the 0.5 m level adds about 500 nodes (a ball of ~80 m round the camera;
// most are air or deep rock and hold no mesh), so the cache gets that much more room
const MAX_NODES = HALF ? 5600 : 5000;
const FINEST_PER_FRAME = 6;                     // 0.5 m chunk builds started per frame (edits excepted)
const MAX_FINEST = 768;                         // 0.5 m chunks kept in the cache at most

const sizeOf = TREE.sizeOf;
const keyOf = chunkKey;
const PICK_I = new Int32Array(16), PICK_N = new Array(16); // STREAM: dispatch's candidates

export class Terrain {
  constructor(scene, seed, groundMat, waterMat, workerSrc, useWorkers = true) {
    this.scene = scene; this.groundMat = groundMat; this.waterMat = waterMat;
    this.root = new THREE.Group(); scene.add(this.root);
    // PERF hook (PERF.md, fix 9): three.js recomputes every object's matrix each frame, hidden
    // ones too; ~40% of the chunk groups here are cached but hidden. Their matrices are
    // skipped until they are shown again (when lod.js sets their place and three.js
    // updates them). Nothing reads a hidden chunk's matrix (the raycasts take shown ones).
    this.root.updateMatrixWorld = function (force) {
      if (this.matrixAutoUpdate) this.updateMatrix();
      if (this.matrixWorldNeedsUpdate || force) {
        if (this.matrixWorldAutoUpdate === true) {
          if (this.parent === null) this.matrixWorld.copy(this.matrix);
          else this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
        }
        this.matrixWorldNeedsUpdate = false;
        force = true;
      }
      const ch = this.children;
      for (let i = 0, l = ch.length; i < l; i++) if (ch[i].visible) ch[i].updateMatrixWorld(force);
    };
    this.plants = new Plants(scene);   // trees, grass and water plants on the shown chunks
    this.rocks = new Rocks(scene);     // ROCKS hook: pebbles, stones, boulders on the shown chunks
    this.ribbons = new RiverRibbons(scene); // RIVERS hook: rivers drawn as ribbons where chunks are too coarse
    this.edits = new OpList();         // VOXEL: digging ops saved per planet fingerprint (edits.mismatch(): F10 guard)
    this.finest = FINEST_VOXEL_M;      // VOXEL: finest voxel, m
    this.finestLeft = FINEST_PER_FRAME;
    this.pendingMeasure = new Map();
    this.measureId = 0;
    this.nodes = new Map();
    this.gen = 0;
    this.shown = [];
    this.stats = { shown: 0, building: 0, queued: 0, nodes: 0, tris: 0, finest: 0 };
    this.workers = [];
    this.idle = [];
    const n = workerCount(navigator.hardwareConcurrency); // STREAM: up to 8, keeping 1-2 cores free
    this.motion = new Motion();        // STREAM: the camera's velocity
    this.minSplit = 1;                 // STREAM: finest level that may split at this speed
    this.ahead = { x: 0, y: 0, z: 0 }; this.mid = { x: 0, y: 0, z: 0 }; this.hasAhead = false;
    if (useWorkers) try {
      const url = URL.createObjectURL(new Blob([workerSrc], { type: 'text/javascript' }));
      for (let i = 0; i < n; i++) {
        const w = new Worker(url);
        w.onmessage = (e) => this.onDone(e.data, w);
        w.onerror = (e) => { console.warn('Chunk worker failed; building on the page instead.', e.message); this.workers = []; this.idle = []; for (const nd of this.nodes.values()) if (nd.state === 2) nd.state = 1; if (!this.ready) this.makeMapHere(); };
        w.recent = [];                 // STREAM: the chunks it built last (pickForWorker)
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
    for (const n of this.nodes.values()) { this.dispose(n); n.dead = true; }
    this.nodes.clear();
    this.edits.clear();
    if (this.ribbons) this.ribbons.clear(); // RIVERS hook
    this.edits.setMismatch(null);
    WORKER_OPS.clear();
    this.ready = false;
    this.progress = 'Shaping the planet: plates, erosion, rivers...';
    const gen = this.gen;
    this.idle = []; this.want = [];
    this.prevSplit = null; // STREAM: no mask kept across seeds
    const fp = fingerprint(seed, MAP_VERSION);
    this.fp = fp;
    // load saved world map and any saved digging edits in parallel. VOXEL (F10):
    // only this fingerprint's ops are applied; digs saved for another map version
    // or radius of this seed stay on disk and are reported through edits.mismatch().
    Promise.all([loadMap(seed), loadOpsGuarded(fp)]).then(([saved, got]) => {
      if (gen !== this.gen) return;
      const ops = got.ops;
      if (got.mismatch) { console.warn(got.mismatch.message); this.edits.setMismatch(got.mismatch); }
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
    this.ribbons.setMap(this.shape, map); // RIVERS hook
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

  // STREAM: child k (0..7) of node n, kept on n so the walk needs no key string
  // each frame; a child dropped from the cache (dead) is made again.
  kid(n, k) {
    const ks = n.kids || (n.kids = [null, null, null, null, null, null, null, null]);
    let c = ks[k];
    if (c === null || c.dead) {
      c = ks[k] = this.node(n.l - 1, n.x * 2 + (k & 1), n.y * 2 + ((k >> 1) & 1), n.z * 2 + ((k >> 2) & 1));
      if (c.shell === undefined) c.shell = this.inShell(c);
    }
    return c;
  }

  inShell(n) {
    const s = n.size;
    const cx = Math.min(Math.max(0, n.ox), n.ox + s), cy = Math.min(Math.max(0, n.oy), n.oy + s), cz = Math.min(Math.max(0, n.oz), n.oz + s);
    const rNear = Math.hypot(cx, cy, cz);
    const fx = Math.max(Math.abs(n.ox), Math.abs(n.ox + s)), fy = Math.max(Math.abs(n.oy), Math.abs(n.oy + s)), fz = Math.max(Math.abs(n.oz), Math.abs(n.oz + s));
    const rFar = Math.hypot(fx, fy, fz);
    return rNear < R + MAX_UP + 2 * n.size / CH && rFar > R - MAX_DOWN - 2 * n.size / CH;
  }

  dist(n, p) { return boxDist(n.ox, n.oy, n.oz, n.size, p); }
  // STREAM: distance to the camera's path over the next 1.5 s (just the camera when standing still)
  pathDist(n, cam) { return effDist(n.ox, n.oy, n.oz, n.size, cam, this.mid, this.hasAhead ? this.ahead : null); }

  request(n, want, frame) {
    if (n.state === 0) { n.state = 1; }
    if (n.state === 1 && n.wantFrame !== frame) { n.wantFrame = frame; want.push(n); }
  }

  // 26-character finer-neighbour mask (dz, dy, dx from -1..1, centre skipped; edits.js finerMask).
  // STREAM: kept from the last update unless a same-level neighbour's split
  // changed since (dirty: maskDirty's set; null = work every mask out again).
  maskFor(n, splitSet, dirty = null) {
    if (n.l === 0) return NO_FINER;
    const c = this.updCalls;
    if (n.maskCall === c || (dirty && n.maskCall === c - 1 && !dirty.has(n.key))) { n.maskCall = c; return n.maskC; }
    n.maskC = finerMask(n.l, n.x, n.y, n.z, (k) => splitSet.has(k));
    n.maskCall = c;
    return n.maskC;
  }

  // STREAM: the keys of every chunk next to (or at) a chunk that was split last
  // update and is not now, or the other way round: only their masks can have
  // changed. null when there was no last update or too much changed to be worth it.
  maskDirty(splitSet) {
    const prev = this.prevSplit;
    this.prevSplit = splitSet;
    if (!prev) return null;
    const changed = [];
    for (const k of splitSet) if (!prev.has(k)) { changed.push(k); if (changed.length > 300) return null; }
    for (const k of prev) if (!splitSet.has(k)) { changed.push(k); if (changed.length > 300) return null; }
    const dirty = new Set();
    for (const k of changed) {
      const a = k.split(':'), l = +a[0], x = +a[1], y = +a[2], z = +a[3];
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) dirty.add(keyOf(l, x + dx, y + dy, z + dz));
    }
    return dirty;
  }

  // Call every frame with the camera's position (metres from the planet's centre).
  update(cam, frame) {
    const show = [], want = [];
    // STREAM: velocity, the point ahead, and the finest level worth building at this speed
    this.motion.update(cam.x, cam.y, cam.z, performance.now());
    this.hasAhead = lookAhead(cam, this.motion, this.ahead, this.mid);
    this.minSplit = minSplitLevel(this.motion.speed, splitAt, sizeOf, LEVELS, this.minSplit);
    if (!this.ready) { this.stats = { shown: 0, building: 0, queued: 0, nodes: 0, tris: 0, finest: 0 }; return; }
    this.finestLeft = FINEST_PER_FRAME;
    // PERF hook (PERF.md, fix 7): the walk of the octree below (~2-3 ms) is skipped on
    // frames where nothing it depends on changed: no chunk built, dropped or dug since
    // the last walk, the camera within 0.25 m of where it was, the same finest level,
    // and at most 3 frames in a row. The shown chunks are still moved with the camera.
    // The walk counts its own steps (not frames) for its "used" and "forced" marks.
    if (this.skipWalk(cam)) { this.lightUpdate(cam); return; }
    frame = this.walkStep(cam);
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
      // STREAM: the neighbours' parents, each once (at most 7; was up to 26 lookups)
      const ex = (n.x & 1) ? 1 : -1, ey = (n.y & 1) ? 1 : -1, ez = (n.z & 1) ? 1 : -1;
      for (let q = 1; q < 8; q++) {
        const px = px0 + ((q & 1) ? ((n.x + ex) >> 1) - px0 : 0), py = py0 + ((q & 2) ? ((n.y + ey) >> 1) - py0 : 0), pz = pz0 + ((q & 4) ? ((n.z + ez) >> 1) - pz0 : 0);
        if (px === px0 && py === py0 && pz === pz0) continue;
        const pk = keyOf(pl, px, py, pz);
        if (!shownSet.has(pk)) continue; // only block against visible unsplit L+1 leaves!
        const p = this.nodes.get(pk);
        if (!p) continue;
        p.forceSplit = frame;
        for (let k = 0; k < 8; k++) {
          const c = this.kid(p, k);
          if (c.shell) { c.used = frame; if (c.state !== 3) this.request(c, want, frame); }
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
        const forced = n.forceSplit >= frame - 1;
        let wantsSplit = n.l > 0 && (this.pathDist(n, cam) < splitAt(n.l) * n.size || forced); // STREAM: path, not just the camera
        // STREAM: below the speed's finest level a chunk splits only to keep finer
        // chunks that are already built on screen until it is built itself (no holes)
        let keepOnly = false;
        if (wantsSplit && !forced && n.l < this.minSplit) { if (n.state === 3) wantsSplit = false; else keepOnly = true; }
        if (wantsSplit) {
          const kids = [];
          let ready = true;
          const l = n.l - 1;
          for (let k = 0; k < 8; k++) {
            const c = this.kid(n, k);
            if (!c.shell) continue;
            c.used = frame;
            kids.push(c);
            if (c.state !== 3) { ready = false; if (!keepOnly) this.request(c, want, frame); }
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
    this.updCalls = (this.updCalls || 0) + 1;
    const dirty = this.maskDirty(splitSet); // STREAM
    for (const n of want) {
      if (n.state === 1) n.wantMask = this.maskFor(n, splitSet, dirty);
    }
    for (const n of show) {
      if (n.empty && !n.remesh) continue;
      const desired = this.maskFor(n, splitSet, dirty);
      if (desired !== n.mask && desired !== n.wantMask) {
        n.wantMask = desired;
        if (n.remesh !== 'building') n.remesh = true;
      }
      if (n.remesh === true && n.state === 3) want.push(n);
    }

    // VOXEL (0.5 m level): plants grow on the 1 m chunks (placement.js plants
    // per 1 m chunk), so where 0.5 m chunks are shown their 1 m parent hosts the
    // plants; a parent hidden under them is still rebuilt at once after a dig.
    let plantShow = show, finestShown = 0;
    if (HALF) {
      plantShow = [];
      const seen = new Set();
      for (const n of show) {
        if (n.l !== 0) { plantShow.push(n); continue; }
        finestShown++;
        const p = this.nodes.get(keyOf(1, Math.floor(n.x / 2), Math.floor(n.y / 2), Math.floor(n.z / 2)));
        if (!p || seen.has(p.key)) continue;
        seen.add(p.key); plantShow.push(p);
        if (p.urgent && p.remesh === true && p.state === 3) want.push(p);
      }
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
    this.plantShown = plantShow;
    this.plants.update(plantShow, cam);  // VOXEL: plantShow = show, with 1 m parents for 0.5 m chunks
    this.rocks.update(show, cam);      // ROCKS hook
    this.ribbons.update(cam);          // RIVERS hook

    // build the most needed chunks first: urgent edits, then smallest angular
    // distance (so nearby ground refines to 1 m AND nearby visible seam remeshes
    // stitch immediately instead of waiting behind 500 horizon chunks!)
    // STREAM: by distance to the camera's path (chunk sizes), chunks behind last at speed
    const M = this.motion, A = this.hasAhead ? this.ahead : null;
    for (const n of want) n.prio = priority(n.ox, n.oy, n.oz, n.size, cam, this.mid, A, M);
    want.sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0)
      || a.prio - b.prio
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
      let i = 0;
      while (i < want.length && performance.now() - t0 < 12) {
        const n = want[i];
        if (!this.takeFinest(n)) { i++; continue; }   // VOXEL: 0.5 m builds per frame capped
        want.splice(i, 1);
        const mask = n.wantMask || NO_FINER;
        const doPlace = !n.remesh || n.urgent;
        n.urgent = false;
        const res = buildChunk(this.shape, n.ox, n.oy, n.oz, n.size / CH, { mask });
        if (res && doPlace && !(HALF && n.l === 0)) res.plants = placePlants(this.shape, res, n.ox, n.oy, n.oz, n.size / CH);
        if (res && doPlace) res.rocks = placeRocks(this.shape, res, n.ox, n.oy, n.oz, n.size / CH); // ROCKS hook
        this.finish(n, res, mask, doPlace);
      }
    }

    // forget chunks not used for a while
    if (this.nodes.size > MAX_NODES) {
      const old = [...this.nodes.values()].filter((n) => n.used < frame - 30 && n.state !== 2 && !n.remesh).sort((a, b) => a.used - b.used);
      for (let i = 0; i < old.length && this.nodes.size > MAX_NODES * 0.8; i++) { this.dispose(old[i]); this.nodes.delete(old[i].key); old[i].dead = true; }
    }
    let building = 0, finestCached = 0;
    for (const n of this.nodes.values()) { if (n.state === 2 || n.remesh === 'building') building++; if (n.l === 0) finestCached++; }
    // VOXEL: bound the 0.5 m chunks kept in memory (those not on screen go first)
    if (HALF && finestCached > MAX_FINEST) {
      const old = [];
      for (const n of this.nodes.values()) if (n.l === 0 && n.used < frame && n.state !== 2 && !n.remesh) old.push(n);
      old.sort((a, b) => a.used - b.used);
      for (let i = 0; i < old.length && finestCached > MAX_FINEST * 0.8; i++, finestCached--) { this.dispose(old[i]); this.nodes.delete(old[i].key); old[i].dead = true; }
    }
    this.stats = { shown: show.length, building, queued: want.length, nodes: this.nodes.size, tris, finest: finestShown, finestCached,
      speed: this.motion.speed, finestBuilt: this.minSplit - 1, workers: this.workers.length }; // STREAM: speed (m/s), finest level built
  }

  // PERF hook (fix 7): may this frame skip the walk?
  skipWalk(cam) {
    const W = this.lastWalk;
    if (!W || this.changed || W.gen !== this.gen || W.minSplit !== this.minSplit || this.lazyRun >= 3) return false;
    const dx = cam.x - W.x, dy = cam.y - W.y, dz = cam.z - W.z;
    return dx * dx + dy * dy + dz * dz < 0.0625;
  }
  walkStep(cam) {
    const W = this.lastWalk || (this.lastWalk = { x: 0, y: 0, z: 0, gen: -1, minSplit: -1, n: 0 });
    W.x = cam.x; W.y = cam.y; W.z = cam.z; W.gen = this.gen; W.minSplit = this.minSplit; W.n++;
    this.changed = false; this.lazyRun = 0;
    this.walks = (this.walks || 0) + 1;
    return W.n;
  }
  // a frame without the walk: move the shown chunks, plants, rocks and ribbons; keep the workers busy
  lightUpdate(cam) {
    this.lazyRun++;
    this.lazyFrames = (this.lazyFrames || 0) + 1;
    for (const n of this.shown) if (n.group) n.group.position.set(n.ox - cam.x, n.oy - cam.y, n.oz - cam.z);
    this.plants.update(this.plantShown || this.shown, cam);
    this.rocks.update(this.shown, cam);
    this.ribbons.update(cam);
    if (this.workers.length && this.want) {
      while (this.idle.length && this.want.length) {
        const w = this.idle.pop();
        if (!this.dispatch(w)) { this.idle.push(w); break; }
      }
    }
  }

  // VOXEL: may chunk n be built now? 0.5 m chunks: at most FINEST_PER_FRAME
  // started per frame, except rebuilds after a dig (urgent), which go at once.
  takeFinest(n) {
    if (!HALF || n.l !== 0 || n.urgent) return true;
    if (this.finestLeft <= 0) return false;
    this.finestLeft--;
    return true;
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
  // STREAM: of the next few (about the same priority), one next to a chunk this
  // worker built lately, so its height cache holds most of the nodes (field.js).
  dispatch(w) {
    if (this.paused) return false; // PERF hook (pagecare.js): no new chunk while the tab is hidden
    const want = this.want || [];
    const look = Math.min(8, this.workers.length + 2);
    const ci = PICK_I, cn = PICK_N;
    let nc = 0, i = 0;
    while (i < want.length && nc < look) {
      const n = want[i];
      if (!this.nodes.has(n.key)) { want.splice(i, 1); continue; }
      const isInitial = n.state === 1;
      const isRemesh = n.state === 3 && n.remesh === true;
      if (!isInitial && !isRemesh) { want.splice(i, 1); continue; }
      if (HALF && n.l === 0 && !n.urgent && this.finestLeft <= 0) { i++; continue; } // VOXEL: left for the next frame
      if (n.urgent && nc === 0) { ci[0] = i; cn[0] = n; nc = 1; break; }            // a dig's rebuild: at once
      if (n.urgent) break;
      ci[nc] = i; cn[nc] = n; nc++; i++;
    }
    if (!nc) return false;
    const pick = nc > 1 && w.recent ? pickForWorker(cn, nc, w.recent) : 0;
    const n = cn[pick];
    want.splice(ci[pick], 1);
    this.takeFinest(n);
    if (w.recent) { w.recent.push(n); if (w.recent.length > 24) w.recent.shift(); }
    const isInitial = n.state === 1;
    const doPlace = isInitial || n.urgent;
    const mask = n.wantMask || NO_FINER;
    if (isInitial) n.state = 2;
    else n.remesh = 'building';
    n.urgent = false;
    // VOXEL: 0.5 m chunks place rocks but no plants (their 1 m parent hosts those)
    w.postMessage({ type: 'build', key: n.key, gen: this.gen, ox: n.ox, oy: n.oy, oz: n.oz, s: n.size / CH, mask, place: doPlace,
      plants: !(HALF && n.l === 0) });
    return true;
  }

  finish(n, res, mask = NO_FINER, doPlace = true) {
    this.changed = true; // PERF hook (fix 7): the next frame walks the octree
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
      const gm = new THREE.Mesh(g, this.groundMat);
      gm.matrixAutoUpdate = false; // PERF hook (fix 9): no transform of its own (the group carries the place)
      group.add(gm);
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
      m.matrixAutoUpdate = false; // PERF hook (fix 9)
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
    if (n.group && n.group.visible) this.changed = true; // PERF hook (fix 7): only a shown chunk's going needs a new walk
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

    // mark affected cached chunks for immediate rebuild (edits.js opAffectsChunk). VOXEL:
    // a chunk next to a finer one also samples at half its voxel there (mesher.js), so
    // a 0.3 m dig by a 0.5 m chunk rebuilds the 1 m chunk beside it too.
    for (const n of this.nodes.values()) {
      const d = n.size / CH;
      const finerNear = (n.mask && n.mask.includes('1')) || (n.wantMask && n.wantMask.includes('1'));
      if (!opAffectsChunk(rec, n.ox, n.oy, n.oz, n.size, finerNear ? d / 2 : d)) continue;
      n.urgent = true; n.remesh = true; n.empty = false;
    }
    this.changed = true; // PERF hook (fix 7): a dig is rebuilt at once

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
  // VOXEL: at the finest mesh's detail (minWave 2 x finest voxel: 1 m at 0.5 m, 2 m at 1 m)
  groundHeight(x, y, z) {
    let h = this.shape.height(x, y, z, 2 * this.finest);
    if (this.edits.n) h = heightUnderOps(this.edits.a, this.edits.n, x, y, z, h);
    return h;
  }
  // Ground height and water surface (sea, river or lake) together: out[0], out[1].
  groundWater(x, y, z, out) {
    this.shape.heightWater(x, y, z, 2 * this.finest, out);
    if (this.edits.n) out[0] = heightUnderOps(this.edits.a, this.edits.n, x, y, z, out[0]);
    return out;
  }
}
