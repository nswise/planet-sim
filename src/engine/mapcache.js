// Keeps each seed's world map in the browser's own storage (IndexedDB), so
// plates and erosion are worked out only the first time a seed is opened.
// If the browser refuses storage, everything still works, just slower.

const DB = 'moon-world-maps', STORE = 'maps';
// bump when tectonics.js changes its output. The whole map object is stored
// (structured clone), so new typed-array layers are cached with no field list.
// 8: tidal heating layers (tidal, tidalHeat, vent, quakeRate, quakeMax, tidalActivity).
// 9: rivers: more and larger deltas, estuaries (estu), alluvial fans (fans, fnear).
export const MAP_VERSION = 10;
// layers a cached map of this version must have; a map missing one is rebuilt
export const MAP_FIELDS = ['height', 'flow', 'quake', 'volc', 'tidal', 'vent', 'quakeRate', 'quakeMax', 'estu', 'fans'];

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadMap(seed) {
  try {
    const db = await open();
    return await new Promise((resolve) => {
      const r = db.transaction(STORE).objectStore(STORE).get(`${MAP_VERSION}:${seed}`);
      r.onsuccess = () => { const m = r.result; resolve(m && MAP_FIELDS.every((k) => m[k]) ? m : null); };
      r.onerror = () => resolve(null);
    });
  } catch { return null; }
}

export async function saveMap(seed, map) {
  try {
    const db = await open();
    const tx = db.transaction(STORE, 'readwrite');
    const st = tx.objectStore(STORE);
    // keep only the latest few seeds
    const keys = await new Promise((res) => { const r = st.getAllKeys(); r.onsuccess = () => res(r.result); r.onerror = () => res([]); });
    for (const k of keys.slice(0, Math.max(0, keys.length - 4))) st.delete(k);
    st.put(map, `${MAP_VERSION}:${seed}`);
  } catch { /* storage refused: fine */ }
}
