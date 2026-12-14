// Keeps each seed's world map in the browser's own storage (IndexedDB), so
// plates and erosion are worked out only the first time a seed is opened.
// If the browser refuses storage, everything still works, just slower.

const DB = 'moon-world-maps', STORE = 'maps';
export const MAP_VERSION = 2; // bump when tectonics.js changes its output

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
      r.onsuccess = () => resolve(r.result || null);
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
