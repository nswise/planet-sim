// Photo textures (Poly Haven and ambientCG, both CC0 public domain; see
// CREDITS.md). They are packed into the single game file at build time.

import * as THREE from 'three';
import grassUrl from '../assets/textures/grass.jpg';
import soilUrl from '../assets/textures/soil.jpg';
import sandUrl from '../assets/textures/sand.jpg';
import gravelUrl from '../assets/textures/gravel.jpg';
import rockUrl from '../assets/textures/rock.jpg';
import snowUrl from '../assets/textures/snow.jpg';
import barkUrl from '../assets/textures/bark.jpg';
import leavesUrl from '../assets/textures/leaves.png';

const URLS = { grass: grassUrl, soil: soilUrl, sand: sandUrl, gravel: gravelUrl, rock: rockUrl, snow: snowUrl, bark: barkUrl, leaves: leavesUrl };
const cache = {};
const canLoad = typeof Image !== 'undefined';

// A texture by name, or null where images can't load (the headless tests).
export function photo(name) {
  if (!canLoad) return null;
  if (cache[name]) return cache[name];
  const t = new THREE.TextureLoader().load(URLS[name]);
  t.flipY = false; // atlases are laid out from the top, like the painted ones
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  cache[name] = t;
  return t;
}
