// How long the far river ribbons (riverribbonmesh.js) take to build for the whole
// moon on the page's thread, and their per-frame cost once built. Build like bench.mjs.
import './stubs.mjs';
import * as THREE from 'three';
import { PlanetShape, R } from '../../src/engine/planet.js';
import { buildWorldMap } from '../../src/engine/tectonics.js';
import { RiverRibbons } from '../../src/engine/riverribbonmesh.js';
const shape = new PlanetShape('Talveno');
const map = buildWorldMap('Talveno', R, (x, y, z) => shape.moisture(x, y, z), 256, () => {});
shape.setMap(map);
const scene = new THREE.Scene();
const rb = new RiverRibbons(scene);
rb.setMap(shape, map);
const la = 28 * Math.PI / 180, lo = -16 * Math.PI / 180;
const cam = new THREE.Vector3(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo)).multiplyScalar(R + 600);
let frames = 0, ms = 0;
const t0 = performance.now();
while (rb.stats.farDone < rb.stats.far && frames < 200000) { const a = performance.now(); rb.update(cam); ms += performance.now() - a; frames++; }
console.log('far tiles', rb.stats.far, 'built in', frames, 'frames (', (frames / 60).toFixed(0), 's at 60 fps ),', (ms / frames).toFixed(2), 'ms/frame while building');
let m2 = 0; for (let i = 0; i < 1000; i++) { const a = performance.now(); rb.update(cam); m2 += performance.now() - a; }
console.log('after: ', (m2 / 1000).toFixed(3), 'ms/frame; meshes', rb.group.children.length);
