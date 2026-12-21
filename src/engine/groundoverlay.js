// Two small textures laid over the ground near the player, read by the ground
// shader (ground.js, the marked GROUND OVERLAY blocks):
// - burnt ground (fire.js): 128 x 128 texels of 2 m (256 m across), 1 = burnt;
// - rain puddles (puddles.js): 48 x 48 texels of 1 m, the water depth (1 = 0.25 m).
// Each has a centre, kept relative to the camera every frame so float32 stays
// precise, and two along-ground axes (east, north at the centre), and a size in
// metres (0 = off). Typed values are shared by reference with the material.

import * as THREE from 'three';

function tex(n) {
  const t = new THREE.DataTexture(new Uint8Array(n * n), n, n, THREE.RedFormat, THREE.UnsignedByteType);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

export const BURN_N = 128, BURN_CELL = 2, PUD_N = 48, PUD_CELL = 1;

export const groundOverlay = {
  tBurn: { value: tex(BURN_N) },
  uBurnC: { value: new THREE.Vector4(0, 0, 0, 0) },   // centre - camera (m), size (m; 0 = off)
  uBurnE: { value: new THREE.Vector3(1, 0, 0) },
  uBurnN: { value: new THREE.Vector3(0, 0, 1) },
  tPud: { value: tex(PUD_N) },
  uPudC: { value: new THREE.Vector4(0, 0, 0, 0) },
  uPudE: { value: new THREE.Vector3(1, 0, 0) },
  uPudN: { value: new THREE.Vector3(0, 0, 1) },
};

// ROADS hook (see roads.js): the Founder Roads' worn track near the player:
// 256 x 256 texels of 3 m (768 m across), 1 = the middle of the track.
export const ROAD_N = 256, ROAD_CELL = 3;
groundOverlay.tRoad = { value: tex(ROAD_N) };
groundOverlay.uRoadC = { value: new THREE.Vector4(0, 0, 0, 0) };   // centre - camera (m), size (m; 0 = off)
groundOverlay.uRoadE = { value: new THREE.Vector3(1, 0, 0) };
groundOverlay.uRoadN = { value: new THREE.Vector3(0, 0, 1) };
// end ROADS hook
