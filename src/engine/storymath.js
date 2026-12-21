// ACTS (slice 3): where the story's places lie and what they look like, and the
// ending's ledger (pure: no three.js, no browser; tests/acts.test.mjs). acts.js
// puts these in the world.
//
//   - snapPlace: each STORY_PLACES entry (storyplaces.js) is moved to suitable
//     land within its snapKm: dry (every sample's water surface at least 1 m
//     under the ground, the ground above sea level) and flat enough over the
//     site. The search widens in bands (the nominal point, then rings of 5, 15,
//     30 ... km) and takes the best site of the first band that has one, so a
//     place stays as near its nominal point as the ground allows (inside its
//     clearKm when it can). Deterministic per planet seed.
//   - sites near a snapped place: a Keystone's local contact (0.3-0.7 km from
//     the vault), the Heard host's camp (15-35 km from the Nailhead, on the
//     side the host comes from).
//   - layouts: the prefabs of each settlement (site frame: x right, z towards the
//     way in; holdmath.js conventions) and where its people stand.
//   - the ledger: Keystones relit and plundered, the side taken, and which of
//     the four endings (GAME.md section 2) the game will allow (slice 5).

import { STORY_PLACES, dirOf, arcKm } from './storyplaces.js';
import { offsetDir, eastNorth, localToEN, localFrame, yawFacing, rng, hashStr } from './firsthourmath.js';

export const STORY_VERSION = 1;
const DRY = 1.0;          // m: the water surface at least this far under the ground (dungeonmath.js PLACE.DRY)
const BANDS_KM = [0, 5, 15, 30, 60, 100, 160, 250, 400, 600, 900];
const TRIES = 28;         // candidates per band

// sample rings (site frame m) and the most the ground may vary over them, per kind
export const SNAP = {
  keystone:   { ring: [[0, 0], [20, 0], [-20, 0], [0, 20], [0, -20], [0, -30], [30, 30], [-30, 30], [30, -30], [-30, -30]], spread: [10, 18, 28] },
  nailhead:   { ring: [[0, 0], [30, 0], [-30, 0], [0, 30], [0, -30], [48, 0], [-48, 0], [0, 48], [0, -48], [34, 34], [-34, 34], [34, -34], [-34, -34]], spread: [8, 14, 24] },
  settlement: { ring: [[0, 0], [12, 0], [-12, 0], [0, 12], [0, -12], [9, 9], [-9, -9], [9, -9], [-9, 9]], spread: [3, 5, 8] },
  camp:       { ring: [[0, 0], [7, 0], [-7, 0], [0, 7], [0, -7]], spread: [2.5, 4, 6] },
};
const kindOfPlace = (p) => (p.kind === 'keystone' ? 'keystone' : p.kind === 'nailhead' ? 'nailhead' : 'settlement');

function siteAt(dir, ring, sample, R) {
  let lo = Infinity, hi = -Infinity, h0 = NaN;
  for (let k = 0; k < ring.length; k++) {
    const [x, z] = ring[k];
    const d = x || z ? offsetDir(dir, x, z, R) : dir;
    const s = sample(d);
    const h = s[0], w = s[1];
    if (!Number.isFinite(h) || h < 0.5 || (Number.isFinite(w) && w > h - DRY)) return null;
    if (k === 0) h0 = h;
    if (h < lo) lo = h; if (h > hi) hi = h;
  }
  return { h: h0, lo, hi, spread: hi - lo };
}
// A point at `km` and bearing `a` (rad from north) from unit direction d, on the sphere.
export function travel(d, km, a, Rm) {
  if (!(km > 0)) return d.slice();
  // tangent offset is fine to a few km; beyond, go along the great circle
  const ang = (km * 1000) / Rm;
  const n = localFrame(d);   // the same east and north as offsetDir / eastNorth
  const tx = n.N[0] * Math.cos(a) + n.E[0] * Math.sin(a), ty = n.N[1] * Math.cos(a) + n.E[1] * Math.sin(a), tz = n.N[2] * Math.cos(a) + n.E[2] * Math.sin(a);
  const c = Math.cos(ang), s = Math.sin(ang);
  const p = [d[0] * c + tx * s, d[1] * c + ty * s, d[2] * c + tz * s];
  const l = Math.hypot(p[0], p[1], p[2]);
  return [p[0] / l, p[1] / l, p[2] / l];
}
// o: { place (a STORY_PLACES entry), seed, sample(dir) -> [ground m, water m], R }.
// Returns { id, dir, h, base, spread, km (from the nominal point), flat, dry }.
export function snapPlace(o) {
  const p = o.place, R = o.R, cfg = SNAP[o.kind || kindOfPlace(p)];
  const nominal = Array.isArray(p.dir) ? p.dir : dirOf(p.lat, p.lon);
  const rnd = rng(hashStr(`${o.seed}|${p.id}|snap`));
  const maxKm = p.snapKm || 100;
  let rough = null;
  for (let pass = 0; pass < cfg.spread.length; pass++) {
    const lim = cfg.spread[pass];
    for (let b = 0; b < BANDS_KM.length; b++) {
      const r0 = BANDS_KM[b], r1 = b + 1 < BANDS_KM.length ? BANDS_KM[b + 1] : maxKm;
      if (r0 > maxKm) break;
      let best = null;
      const n = r0 === 0 ? 1 + Math.floor(TRIES / 4) : TRIES;
      for (let k = 0; k < n; k++) {
        let dir;
        if (r0 === 0 && k === 0) dir = nominal;
        else {
          const lo = r0, hi = Math.min(r1, maxKm);
          const km = r0 === 0 ? rnd() * Math.min(hi, 5) : Math.sqrt(lo * lo + rnd() * (hi * hi - lo * lo));   // area-uniform in the band
          dir = travel(nominal, km, rnd() * Math.PI * 2, R);
        }
        const s = siteAt(dir, cfg.ring, o.sample, R);
        if (!s) continue;
        const km = arcKm(nominal, dir);
        const score = -s.spread - km / 40;
        const cand = { dir, h: s.h, base: s.lo, spread: s.spread, km, score };
        if (s.spread <= lim) { if (!best || score > best.score) best = cand; }
        else if (!rough || s.spread < rough.spread) rough = cand;
      }
      if (best) return out(p, best, true, true);
    }
  }
  if (rough) return out(p, rough, false, true);
  // nothing dry within snapKm (a world whose sea lies there): look further out, to three times as far (600 km at least)
  if (!o.wide && maxKm < 3000) return snapPlace({ ...o, wide: true, place: { ...p, snapKm: Math.max(maxKm * 3, 600) } });
  // nothing dry within reach: keep the nominal point (the tests say how often)
  const s = o.sample(nominal);
  return { id: p.id, dir: nominal.slice(), h: s[0], base: s[0], spread: 0, km: 0, flat: false, dry: false };
}
const out = (p, c, flat, dry) => ({ id: p.id, dir: c.dir, h: c.h, base: c.base, spread: +c.spread.toFixed(2), km: +c.km.toFixed(2), flat, dry });

// A small site (a camp, a hut) near a snapped place: between minM and maxM away,
// dry and as flat as the ground allows; `towards` (unit dir) biases the bearing.
// Returns { dir, yaw (the way in faces the anchor), h, base, spread, dist } or null.
export function chooseNear(o) {
  const R = o.R, rnd = rng(hashStr(`${o.seed}|${o.id}|near`)), cfg = SNAP[o.kind || 'camp'];
  let fa = null;
  if (o.towards) { const en = eastNorth(o.anchor, o.towards, R); fa = Math.atan2(en.east, en.north); }
  let best = null;
  for (let i = 0; i < (o.tries || 48); i++) {
    const a = fa != null ? fa + (rnd() - 0.5) * (o.spreadRad || Math.PI * 0.8) : rnd() * Math.PI * 2;
    const dist = o.minM + rnd() * (o.maxM - o.minM);
    const dir = dist > 20000 ? travel(o.anchor, dist / 1000, a, R) : offsetDir(o.anchor, Math.sin(a) * dist, Math.cos(a) * dist, R);
    const s = siteAt(dir, cfg.ring, o.sample, R);
    if (!s) continue;
    const off = fa != null ? Math.abs(((a - fa + Math.PI * 3) % (Math.PI * 2)) - Math.PI) : 0;
    const flatOk = s.spread <= cfg.spread[cfg.spread.length - 1];
    const score = -s.spread - off * 0.8 + (flatOk ? 10 : 0) + 0.1 * rnd();
    if (!best || score > best.score) {
      const back = eastNorth(dir, o.anchor, R);
      best = { dir, yaw: yawFacing(back.east, back.north), h: s.h, base: s.lo, spread: +s.spread.toFixed(2), dist: Math.round(dist), score };
    }
  }
  if (best) delete best.score;
  return best;
}

// The story's places once snapped (deterministic): { id: snapped } plus the
// derived sites. o: { seed, sample, R, places? (default STORY_PLACES) }.
export function layoutStory(o) {
  const places = o.places || STORY_PLACES;
  const snapped = {};
  for (const p of places) snapped[p.id] = snapOne(p, o);
  return { v: STORY_VERSION, snapped, sites: deriveSites(snapped, o) };
}
// One place snapped, with its name, kind and Voice (acts.js snaps one a frame).
export const snapOne = (p, o) => ({ ...snapPlace({ place: p, seed: o.seed, sample: o.sample, R: o.R }), name: p.name, kind: p.kind, voice: p.voice || null });
// The sites that hang off the snapped places: the Keystones' contacts, the Far Side
// settlements' frames, the Nailhead and the Heard host's camp.
export function deriveSites(snapped, o) {
  const places = o.places || STORY_PLACES;
  const sites = {};
  // the Keystones' local contacts: a camp 0.3-0.7 km from each vault, away from its way in (north of it)
  for (const p of places) {
    if (p.kind !== 'keystone' || !snapped[p.id]) continue;
    const a = snapped[p.id].dir;
    const c = chooseNear({ id: `contact_${p.id}`, anchor: a, minM: 300, maxM: 700, seed: o.seed, sample: o.sample, R: o.R, kind: 'camp' });
    if (c) sites[`contact_${p.id}`] = c;
  }
  // the Far Side settlements that are story places (the Last Archive, the hermit): their own frame, gate towards the Nailhead
  const nail = snapped.nailhead;
  for (const p of places) {
    if (p.kind !== 'settlement' || !snapped[p.id]) continue;
    const s = snapped[p.id];
    const yaw = nail ? (() => { const en = eastNorth(s.dir, nail.dir, o.R); return yawFacing(en.east, en.north); })() : 0;
    sites[p.id] = { dir: s.dir, yaw, h: s.h, base: s.base, spread: s.spread, dist: 0 };
  }
  // the Nailhead itself (the ring and the shaft), and the Heard host 15-35 km off, towards the Watched side
  if (nail) {
    sites.nailhead = { dir: nail.dir, yaw: 0, h: nail.h, base: nail.base, spread: nail.spread, dist: 0 };
    const towards = snapped.archive ? snapped.archive.dir : dirOf(0, 120);
    const c = chooseNear({ id: 'hostcamp', anchor: nail.dir, towards, minM: 15000, maxM: 35000, seed: o.seed, sample: o.sample, R: o.R, kind: 'settlement', tries: 64, spreadRad: Math.PI * 0.6 });
    if (c) sites.hostcamp = c;
  }
  return sites;
}

// ---------------------------------------------------------------- layouts
// Site frame: x right, z towards the way in, m; y over the part's base. 'own' parts
// sit on their own ground (holdmath.js P).
const H = Math.PI / 2;
const P = (prefab, x, z, yaw = 0, o = {}) => ({ prefab, x, z, y: o.y || 0, yaw, group: o.group || 'own', sink: o.sink || 0 });
const MOD = (type, tier = 'stone') => `mod_${type}_${tier}`;
export const CONTACT_LAYOUTS = {
  // Saal's Rift: a diver's camp by the rift, nets and a lamp for the drowned
  keystone_2: [P('warden_fire_pit', 0, 0, 0, { sink: 0.04 }), P('cottage_small', 0, -8, 0, { sink: 0.1 }), P('wooden_crate', 3.2, -2.4, 0.4, { sink: 0.06 }), P('wooden_crate', 3.8, -1.2, 1.1, { sink: 0.06 }), P('iron_lantern', -2.6, 2.4), P('stone_well', -5, -1, 0.2, { sink: 0.1 })],
  // Oumbra's Fall: a prospector's camp: a forge for star-iron, crates of ore
  keystone_3: [P('warden_fire_pit', 0, 0, 0, { sink: 0.04 }), P('smithy_forge', -4.5, -2.5, H, { sink: 0.05 }), P('wooden_crate', 3, -3, 0.2, { sink: 0.06 }), P('wooden_crate', 3.6, -4.2, 0.9, { sink: 0.06 }), P('wooden_crate', 2.4, -4.6, 0.5, { sink: 0.06 }), P('iron_lantern', 2.8, 2.6)],
  // Ithrax's Crown: the aurora watch: a tower and a hearth
  keystone_4: [P('watchtower', 0, -9, 0, { sink: 0.1 }), P('warden_fire_pit', 0, 0, 0, { sink: 0.04 }), P('iron_lantern', -3, 2.2), P('iron_lantern', 3, 2.2), P('wooden_crate', -3.6, -2, 0.3, { sink: 0.06 })],
  // the Hollow Shelf: a silent Scribe's cell beside a Founder seal
  keystone_5: [P('cottage_small', 0, -8, 0, { sink: 0.1 }), P('founder_seal', 4.5, -1.5, 0, { sink: 0.12 }), P('warden_ash_ring', 0, 0, 0, { sink: 0.04 }), P('iron_lantern', -2.8, 2.4)],
};
// the Last Archive: a stone hall of the Scribes (12 x 12 m of ashlar in 4 m modules, a 3 m storey under a
// flat stone roof), a reading court of standing stones, a watchtower, a well, a fire
export function archiveLayout() {
  const L = [];
  const hall = { group: 'hall' };
  // walls: x -6..6, z -2..-14; the front (z = -2) has the doorway in the middle
  L.push(P(MOD('window'), -4, -2, 0, hall), P(MOD('doorway'), 0, -2, 0, hall), P(MOD('window'), 4, -2, 0, hall));
  for (const x of [-4, 0, 4]) L.push(P(MOD('wall'), x, -14, 0, hall));
  for (const z of [-4, -8, -12]) { L.push(P(MOD(z === -8 ? 'window' : 'wall'), -6, z, H, hall), P(MOD(z === -8 ? 'window' : 'wall'), 6, z, H, hall)); }
  for (const x of [-4, 0, 4]) for (const z of [-4, -8, -12]) L.push(P(MOD('floor'), x, z, 0, { ...hall, y: 3 }));
  L.push(P('monolith_circle', 0, 14, 0, { sink: 0.2 }));
  L.push(P('watchtower', 14, -8, 0, { sink: 0.1 }));
  L.push(P('warden_fire_pit', -8, 3, 0, { sink: 0.04 }), P('stone_well', 8, 4, 0.3, { sink: 0.1 }));
  L.push(P('wooden_crate', -9, -4, 0.2, { sink: 0.06 }), P('wooden_crate', -9.3, -5.2, 0.9, { sink: 0.06 }));
  L.push(P('iron_lantern', -1.8, 0.4), P('iron_lantern', 1.8, 0.4), P('founder_seal', 0, -15.6, 0, { sink: 0.12 }));
  return L;
}
export const ARCHIVE_GROUPS = { hall: [[-6, -2], [6, -2], [-6, -14], [6, -14], [0, -8]] };
export const HERMIT_LAYOUT = [P('cottage_small', 0, -6, 0, { sink: 0.1 }), P('warden_fire_pit', 0, 1, 0, { sink: 0.04 }), P('stone_well', 4.5, -1, 0.2, { sink: 0.1 }), P('wooden_crate', -3.6, -1.2, 0.6, { sink: 0.06 }), P('eldritch_monolith', -9, 6, 0.5, { sink: 0.3 })];
export const HOSTCAMP_LAYOUT = (() => {
  const L = [P('ritual_altar', 0, -4, 0, { sink: 0.08 }), P('eldritch_monolith', -5, -9, 0.2, { sink: 0.3 }), P('eldritch_monolith', 5, -9, -0.2, { sink: 0.3 }), P('ruin_arch', 0, 9, 0, { sink: 0.15 })];
  for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + 0.3; L.push(P('warden_ash_ring', Math.cos(a) * 12, Math.sin(a) * 12 - 2, 0, { sink: 0.04 })); }
  for (const [x, z] of [[-9, 3], [9, 3], [-10, -6], [10, -6]]) L.push(P('wooden_crate', x, z, x * 0.1, { sink: 0.06 }));
  return L;
})();
// the Nailhead: a ring of Founder ruins (r 42 m) around the shaft, and a Warden vigil at its edge
export const NAIL_RING_R = 42;
export const NAILHEAD_LAYOUT = (() => {
  const L = [];
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const x = Math.sin(a) * NAIL_RING_R, z = Math.cos(a) * NAIL_RING_R;
    if (k === 0) continue;                                     // the way in from the vigil (+z)
    L.push(P(k % 4 === 2 ? 'ruin_arch' : k % 2 ? 'stone_pillar' : 'eldritch_monolith', x, z, -a + (k % 4 === 2 ? H : 0), { sink: 0.25 }));
  }
  // the vigil: a hut and a hearth outside the ring, by the way in
  L.push(P('cottage_small', -9, 58, Math.PI, { sink: 0.1 }), P('warden_fire_pit', 0, 52, 0, { sink: 0.04 }), P('iron_lantern', -3, 47), P('iron_lantern', 3, 47), P('wooden_crate', 6, 56, 0.4, { sink: 0.06 }));
  return L;
})();
// where the people stand: { site, at: [x, z], face: [x, z] } (quests.js reads them through holdmath.js POSTS)
export const STORY_POSTS = {
  ottilie: { site: 'contact_keystone_2', at: [1.6, 1.8], face: [0, 0] },
  haskel: { site: 'contact_keystone_3', at: [-2.4, -0.8], face: [0, 0] },
  ilse: { site: 'contact_keystone_4', at: [1.8, 1.4], face: [0, 0] },
  rook: { site: 'contact_keystone_5', at: [1.4, 1.6], face: [0, 0] },
  ide: { site: 'contact_keystone_3', at: [9, 7], face: [0, 0] },
  dole: { site: 'archive', at: [1.4, -7], face: [0, -2] },
  archive_scribe: { site: 'archive', at: [-6.5, 2], face: [-8, 3] },
  corwen: { site: 'hermit', at: [1.4, 2.4], face: [0, 1] },
  vael: { site: 'hostcamp', at: [0, -1.6], face: [0, 4] },
  host1: { site: 'hostcamp', at: [-6, 4], face: [0, 0] },
  host2: { site: 'hostcamp', at: [6, 4], face: [0, 0] },
  host3: { site: 'hostcamp', at: [0, 7.5], face: [0, 12] },
  penn: { site: 'nailhead', at: [1.8, 50], face: [0, 40] },
  vigil1: { site: 'nailhead', at: [-4, 46], face: [-4, 30] },
};

// ---------------------------------------------------------------- the ledger
// The ending's ledger from what happened (counts of the five Keystones relit or
// plundered, the side taken, the Choir's ear) -> which endings slice 5 allows.
// GAME.md section 2: re-drive (Wardens), hush (Scribes: needs the Keystone lore and
// enough of the Cant), draw (the Heard), and the hidden fourth, carry (all five
// relit and the Heard meter never reached Heard).
export const ENDING_RULES = { HUSH_WORDS: 16, HUSH_TRUTHS: 3, DRAW_PLUNDERED: 3 };
export function ledger(o) {
  const relit = Math.max(0, Math.min(5, o.relit | 0)), plundered = Math.max(0, Math.min(5, o.plundered | 0));
  const side = ['wardens', 'scribes', 'heard'].includes(o.sidedWith) ? o.sidedWith : null;
  const truths = o.truths | 0, words = o.words | 0;
  const endings = {
    redrive: side !== 'heard' && (relit >= 1 || side === 'wardens'),
    hush: side !== 'heard' && !!o.hollowDone && truths >= ENDING_RULES.HUSH_TRUTHS && words >= ENDING_RULES.HUSH_WORDS,
    draw: side === 'heard' || plundered >= ENDING_RULES.DRAW_PLUNDERED || !!o.heardEver,
    carry: relit === 5 && !o.heardEver,
  };
  return { relit, plundered, sidedWith: side, truths, words, heardEver: !!o.heardEver, endings };
}
export { STORY_PLACES, dirOf, arcKm, localToEN };
