// ACTS (slice 3): the story's places (storymath.js) snapped to land on the real
// terrain (planet.js PlanetShape), the four later Keystones (keystonemath.js) as
// dungeon kinds (solvable, two-word seals, geometry), their bosses' patterns, the
// quests, people, conversations and Codex of acts 2 and 3 (acts.data.js,
// acts.text.js) driven by fake events, and the ending's ledger.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { PlanetShape, R } from '../src/engine/planet.js';
import { buildWorldMap } from '../src/engine/tectonics.js';
import * as SM from '../src/engine/storymath.js';
import { STORY_PLACES, dirOf, arcKm, storyPlace } from '../src/engine/storyplaces.js';
import * as KM from '../src/engine/keystonemath.js';
import * as D from '../src/engine/dungeonmath.js';
import { opSize, fingerprint } from '../src/engine/edits.js';
import { MAP_VERSION } from '../src/engine/mapcache.js';
import { QuestBook, validateQuests, openNode, repliesOf, checkCond } from '../src/engine/questmath.js';
import { QUESTS, NPCS, DIALOGUES, CODEX, DUNGEON_CODEX } from '../src/engine/quests.data.js';
import { TEXT } from '../src/engine/quests.text.js';
import { ACT_QUESTS, ACT_NPCS, ACT_DIALOGUES, ACT_CODEX, ACT_DUNGEON_CODEX, STORY_POSTS, LEDGER_KEYSTONES, TRUTHS, HOST_PEOPLE, hostFriendly } from '../src/engine/acts.data.js';
import { ACT_TEXT } from '../src/engine/acts.text.js';
import { POSTS } from '../src/engine/holdmath.js';
import { TEXT as DTEXT, dungeonName } from '../src/engine/dungeons.text.js';
import { LEXICON } from '../src/engine/cant.js';
import { CREATURE_SPECS } from '../src/engine/creaturemath.js';
import { relicById } from '../src/engine/itemtables.js';

const R0 = 3390000;
const SEEDS = Array.from({ length: 40 }, (_, i) => (i * 2654435761 + 91) >>> 0);
const KS = ['keystone_saal', 'keystone_oumbra', 'keystone_ithrax', 'keystone_hollow'];
// the ground as the game samples it: the planet's noise, and (withMap) the baked world map of plates,
// erosion and rivers that lod.js / the workers build at N = 256 (~20 s in node: only for the default world)
const worldOf = (seed, withMap = false) => {
  const shape = new PlanetShape(seed), o = [0, 0];
  if (withMap) shape.setMap(buildWorldMap(seed, R, (x, y, z) => shape.moisture(x, y, z), 256));
  return (d) => { shape.heightWater(d[0], d[1], d[2], 1, o); return [o[0], o[1]]; };
};

// ---------------------------------------------------------------- the story's places
test('story places: snapped to dry, flat land within snapKm and inside clearKm on the default world', () => {
  const sample = worldOf('Talveno', true);
  const seed = `${fingerprint('Talveno', MAP_VERSION)}|story`;   // as acts.js seeds it
  const L = SM.layoutStory({ seed, sample, R: R0 });
  for (const p of STORY_PLACES) {
    const s = L.snapped[p.id];
    assert.ok(s, p.id);
    assert.ok(s.dry && s.flat, `${p.id} dry and flat`);
    assert.ok(s.km <= p.snapKm, `${p.id} within snapKm (${s.km} km)`);
    assert.ok(s.km <= p.clearKm, `${p.id} within clearKm (${s.km} km), so nothing of the atlas lies on it`);
    const [h, w] = sample(s.dir);
    assert.ok(h > 0.5 && h > w + 1, `${p.id} above the sea and dry`);
    assert.ok(Math.abs(arcKm(s.dir, dirOf(p.lat, p.lon)) - s.km) < 0.05);
  }
  // fixed by the seed
  const again = SM.layoutStory({ seed, sample, R: R0 });
  assert.equal(JSON.stringify(again), JSON.stringify(L));
  // the derived sites
  for (const k of ['keystone_2', 'keystone_3', 'keystone_4', 'keystone_5']) {
    const c = L.sites[`contact_${k}`];
    assert.ok(c, `contact of ${k}`);
    const m = arcKm(c.dir, L.snapped[k].dir) * 1000;
    assert.ok(m >= 290 && m <= 710, `${k}'s contact ${m.toFixed(0)} m from the vault`);
    const [h, w] = sample(c.dir); assert.ok(h > w + 1);
  }
  const nail = L.snapped.nailhead.dir;
  const host = arcKm(L.sites.hostcamp.dir, nail);
  assert.ok(host >= 14.9 && host <= 35.1, `the Heard host ${host.toFixed(1)} km from the Nailhead`);
  const arch = arcKm(L.snapped.archive.dir, nail);
  assert.ok(arch > 650 && arch < 1100, `the Last Archive ${arch.toFixed(0)} km from the Nailhead: its pillar (200 km tall) shows over the horizon`);
  assert.ok(Math.sqrt(2 * 3390 * 200) > arch, 'a 200 km pillar clears the horizon at the Archive');
  for (const s of Object.values(L.sites)) assert.ok(Number.isFinite(s.yaw) && s.dir.every(Number.isFinite));
  // the Keystones keep to their regions: Saal on the equatorial corridor, Ithrax at the pole, the Shelf and the Nailhead on the Far Side
  const lat = (d) => Math.asin(d[1]) * 180 / Math.PI;
  assert.ok(Math.abs(lat(L.snapped.keystone_2.dir)) < 15);
  assert.ok(lat(L.snapped.keystone_4.dir) > 75);
  assert.ok(L.snapped.keystone_5.dir[0] < 0 && L.snapped.nailhead.dir[0] < -0.98);
});

test('story places: other worlds (their noise ground, no baked map) snap to dry land too, further out when the sea lies there', () => {
  for (const seed of ['Ossuar', 'Aster-7']) {
    const sample = worldOf(seed);
    const t0 = performance.now();
    const L = SM.layoutStory({ seed, sample, R: R0 });
    const ms = performance.now() - t0;
    assert.ok(ms < 1500, `${seed}: ${ms.toFixed(0)} ms`);
    for (const p of STORY_PLACES) {
      const s = L.snapped[p.id];
      assert.ok(s.dry, `${seed} ${p.id} dry`);
      assert.ok(s.km <= Math.max(3 * p.snapKm, 600) + 1, `${seed} ${p.id} ${s.km} km`);
    }
  }
  // a world of sea: the nominal point is kept, marked wet
  const s = SM.snapPlace({ place: storyPlace('nailhead'), seed: 1, sample: () => [-50, 0], R: R0 });
  assert.equal(s.dry, false); assert.equal(s.km, 0);
});

test('story places: layouts and posts', () => {
  for (const lay of [...Object.values(SM.CONTACT_LAYOUTS), SM.archiveLayout(), SM.HERMIT_LAYOUT, SM.HOSTCAMP_LAYOUT, SM.NAILHEAD_LAYOUT]) {
    assert.ok(lay.length >= 4);
    for (const p of lay) assert.ok(typeof p.prefab === 'string' && Number.isFinite(p.x) && Number.isFinite(p.z));
  }
  // the archive's hall: 4 m modules meet edge to edge (12 x 12 m)
  const hall = SM.archiveLayout().filter((p) => p.group === 'hall' && p.y === 0);
  assert.equal(hall.length, 12);
  // the ring of the Nailhead keeps the way in (+z) open
  assert.ok(!SM.NAILHEAD_LAYOUT.some((p) => Math.abs(p.x) < 6 && Math.abs(p.z - SM.NAIL_RING_R) < 4));
  for (const [id, P] of Object.entries(STORY_POSTS)) {
    assert.ok(POSTS[id] === P, `${id} merged into holdmath.js POSTS`);
    assert.ok(['contact_keystone_2', 'contact_keystone_3', 'contact_keystone_4', 'contact_keystone_5', 'archive', 'hermit', 'hostcamp', 'nailhead'].includes(P.site), id);
  }
  for (const [id, n] of Object.entries(ACT_NPCS)) {
    assert.ok(STORY_POSTS[n.post], `${id} has a post`);
    assert.ok(CREATURE_SPECS[n.species], `${id} species ${n.species}`);
    if (n.dialogue) assert.ok(ACT_DIALOGUES[n.dialogue], `${id} conversation`);
  }
});

// ---------------------------------------------------------------- the Keystones as dungeons
test('keystones 2-5: layouts fixed by seed, solvable, keys and both seal words before their doors', () => {
  for (const kind of KS) {
    const K = D.KINDS[kind];
    assert.ok(K && K.seal.words.length === 2, kind);
    for (const s of SEEDS) {
      const L = D.generateLayout(kind, s);
      assert.ok(L, `${kind} ${s}`);
      assert.equal(JSON.stringify(D.generateLayout(kind, s).rooms), JSON.stringify(L.rooms));
      assert.ok(D.solvable(L), `${kind} ${s} solvable`);
      assert.ok(D.keysBeforeLocks(L), `${kind} ${s} keys before locks`);
      const seal = L.edges.find((e) => e.type === 'seal');
      assert.ok(seal && seal.words && seal.words.join() === K.seal.words.join(), `${kind} ${s} its seal of two words`);
      assert.equal(!!seal.quiet, kind === 'keystone_hollow');
      for (const wd of seal.words) assert.ok(L.rooms.some((r) => r.inscription === wd), `${kind} ${s} word ${wd} on a wall`);
      // the seal is not solvable with one word alone
      const one = { keys: new Set(L.keys.map((k) => k.key)), words: new Set([seal.words[0]]), boss: true };
      if (D.solvable.length >= 2) { /* solvable(L, state) plays with what is held */ }
      assert.equal(KM.opensSealEdge(seal, one.words), false);
      assert.equal(KM.opensSealEdge(seal, new Set(seal.words), 'plain'), true);
      assert.ok(L.rooms.some((r) => D.TEMPLATES[r.tpl].role === 'boss'));
      assert.ok(L.rooms.some((r) => r.tpl === 'keystone'));
      assert.ok(L.exits.some((x) => x.kind === 'lift'));
      assert.ok(L.rooms.length >= K.rooms[0] && L.rooms.length <= K.rooms[1] + 2, `${kind} ${s} rooms ${L.rooms.length}`);
    }
  }
  // keystone_1 is untouched (the same seeds give the same layout kinds: one seal word, BIND)
  const k1 = D.generateLayout('keystone', 7);
  const s1 = k1.edges.find((e) => e.type === 'seal');
  assert.ok(s1 && !s1.words && s1.word === D.KINDS.keystone.seal.word);
});

test('keystones 2-5: geometry is voxel boxes the chunks see, the route stays in carved air, steps are a step high', () => {
  for (const kind of KS) for (const s of SEEDS.slice(0, 10)) {
    const L = D.generateLayout(kind, s);
    const ground = (x, z) => 2 * Math.sin(x / 37) + 1.5 * Math.cos(z / 29);
    const y0 = D.chooseY0(L, ground);
    const traps = D.rollTraps(L);
    const boxes = D.carveBoxes(L, y0, ground, new Set(L.edges.map((e) => e.idx)), traps);
    for (const b of boxes) {
      const op = new Float64Array(12); op[2] = 1; op[7] = b.h[0]; op[8] = b.h[1]; op[9] = b.h[2];
      assert.ok(opSize(op) >= (b.tag.startsWith('pillar') ? 0.25 : 0.5), `${kind} ${b.tag}`);
    }
    const air = (p) => {
      let inSub = false;
      for (const b of boxes) {
        if (Math.abs(p[0] - b.c[0]) > b.h[0] + 1e-6 || Math.abs(p[1] - b.c[1]) > b.h[1] + 1e-6 || Math.abs(p[2] - b.c[2]) > b.h[2] + 1e-6) continue;
        if (b.mode === 'sub') inSub = true; else if (!b.tag.startsWith('plug')) inSub = false;
      }
      return inSub;
    };
    for (const dest of [null, L.rooms.find((r) => r.tpl === 'keystone').idx]) {
      const pts = dest == null ? D.route(L, y0, ground) : D.route(L, y0, ground, dest);
      assert.ok(pts.length > 10);
      for (const p of pts) {
        assert.ok(air([p[0], p[1] + 0.4, p[2]]), `${kind} ${s} knee ${p.map((v) => v.toFixed(1))}`);
        assert.ok(air([p[0], p[1] + 1.9, p[2]]), `${kind} ${s} head ${p.map((v) => v.toFixed(1))}`);
      }
      for (let k = 1; k < pts.length; k++) assert.ok(Math.abs(pts[k][1] - pts[k - 1][1]) <= 0.58 + 1e-9 || Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][2] - pts[k - 1][2]) > 1.5);
    }
  }
});

test('keystones 2-5: tables, themes, relics, names, op slots', () => {
  for (const kind of KS) {
    for (const lvl of D.SPAWNS[kind]) for (const [c] of lvl) assert.ok(CREATURE_SPECS[c], `${kind} spawns ${c}`);
    const B = D.BOSSES[kind];
    assert.ok(B && CREATURE_SPECS[B.creature] && B.pattern, kind);
    if (B.summon) assert.ok(CREATURE_SPECS[B.summon]);
    const th = KM.KEYSTONE_THEMES[kind];
    assert.ok(th && relicById(th.relic), `${kind} relic ${th.relic}`);
    for (const lang of ['en', 'fr']) assert.ok(DTEXT[lang].bosses[B.name], `${lang} boss name ${B.name}`);
    for (const w of D.KINDS[kind].seal.words) assert.ok(LEXICON[w], w);
  }
  for (const [pid, kind] of Object.entries(KM.KEYSTONE_OF_PLACE)) {
    assert.ok(storyPlace(pid) && D.KINDS[kind]);
    for (const lang of ['en', 'fr']) {
      assert.ok(dungeonName(DTEXT[lang], { id: pid, kind }).length > 3);
      assert.ok(DTEXT[lang].acts.title[pid] && DTEXT[lang].acts.heart[pid]);
    }
    const id = D.opId(KM.STORY_DUNGEON_IDX[pid], D.OP_ID_LATE + 999);
    assert.ok(id > 0 && id < 1, 'story Keystones carve before every dig of the player');
    assert.ok(D.opId(KM.STORY_DUNGEON_IDX[pid], 0) > D.opId(50, D.OP_ID_LATE + 999), 'and never collide with the placed dungeons');
  }
  // the acts lines of the dungeons exist in both languages, as functions or text alike
  for (const k of Object.keys(DTEXT.en.acts)) assert.equal(typeof DTEXT.en.acts[k], typeof DTEXT.fr.acts[k], k);
  assert.ok(KM.isKeystoneKind('keystone') && KM.isKeystoneKind('keystone_saal') && !KM.isKeystoneKind('barrow'));
  // the Crown's sight puzzle: only its words want the lamp out
  assert.equal(KM.readsInDark('keystone_ithrax'), true);
  for (const k of ['keystone', 'keystone_saal', 'keystone_oumbra', 'keystone_hollow', 'barrow']) assert.equal(KM.readsInDark(k), false, k);
  for (const lang of ['en', 'fr']) assert.ok(DTEXT[lang].acts.glare.length > 20);
});

test('seals: two words in one Verse; the Hollow Shelf refuses a loud one', () => {
  const e = { word: 'SOFT', words: ['HUSH', 'SOFT'], quiet: true };
  assert.equal(KM.opensSealEdge(e, new Set(['HUSH', 'SOFT']), 'seal'), true);
  assert.equal(KM.opensSealEdge(e, new Set(['HUSH', 'SOFT']), 'loud'), false);
  assert.equal(KM.opensSealEdge(e, new Set(['SOFT']), 'seal'), false);
  assert.equal(KM.opensSealEdge({ word: 'BIND' }, new Set(['BIND']), 'loud'), true);
  assert.equal(D.opensSealEdge, KM.opensSealEdge);
  assert.deepEqual(KM.sealWords({ word: 'BIND' }), ['BIND']);
});

test('bosses: the toll, the brood, the gaze and the one without a name', () => {
  // the Tollmass: warned 1.4 s ahead (a jump at 4 m/s under 7.8 m/s2 is airborne 1.03 s); hurts the grounded near it
  const T = D.BOSSES.keystone_saal, st = KM.newBossState();
  let warnAt = -1, tollAt = -1, hurt = 0;
  for (let t = 0; t < 12; t += 0.25) {
    const o = KM.bossStep(T, st, { dt: 0.25, dist: 6, feet: 0, phase: 1, hp: 1 });
    if (o.warn && warnAt < 0) warnAt = t + 0.25;
    if (o.say === 'toll' && tollAt < 0) { tollAt = t + 0.25; hurt = o.toll; }
  }
  assert.ok(tollAt > 0 && warnAt > 0 && Math.abs(tollAt - warnAt - T.warnS) < 0.26, `warned ${warnAt}, tolled ${tollAt}`);
  assert.ok(2 * 4.0 / 7.8 < T.warnS, 'a toll can be jumped once warned');
  assert.ok(hurt >= T.tollHp[0] && hurt <= T.tollHp[1]);
  const st2 = KM.newBossState();
  let air = 0, far = 0;
  for (let t = 0; t < 10; t += 0.25) air += KM.bossStep(T, st2, { dt: 0.25, dist: 6, feet: 0.9, phase: 1, hp: 1 }).toll;
  const st3 = KM.newBossState();
  for (let t = 0; t < 10; t += 0.25) far += KM.bossStep(T, st3, { dt: 0.25, dist: 20, feet: 0, phase: 1, hp: 1 }).toll;
  assert.equal(air, 0, 'feet off the floor: no harm'); assert.equal(far, 0, 'out of its reach: no harm');
  // the Brood-Mother: a burst at each threshold, once
  const Bm = D.BOSSES.keystone_oumbra, sb = KM.newBossState();
  let born = 0;
  for (const hp of [0.9, 0.7, 0.7, 0.45, 0.2, 0.1]) born += KM.bossStep(Bm, sb, { dt: 0.25, dist: 5, feet: 0, phase: 1, hp }).summon;
  assert.equal(born, Bm.bursts.length * Bm.burstN);
  // the Unblinking: its gaze feeds the Heard meter in reach, and it steps to you
  const G = D.BOSSES.keystone_ithrax, sg = KM.newBossState();
  let heard = 0, blinks = 0;
  for (let t = 0; t < 30; t += 0.25) { const o = KM.bossStep(G, sg, { dt: 0.25, dist: 15, feet: 0, phase: 1, hp: 1 }); heard += o.heard; blinks += o.blink ? 1 : 0; }
  assert.ok(Math.abs(heard - 30 * G.gazeHeard[0]) < 0.5 && blinks >= 2, `heard ${heard}, blinks ${blinks}`);
  // the Unnamed: every Verse feeds it, a loud one more; HUSH stills it and then blows tell in full; its name heals it whole
  const U = D.BOSSES.keystone_hollow, su = KM.newBossState();
  assert.ok(KM.bossHears(U, su, new Set(['PUSH', 'STONE']), 'loud').heal > KM.bossHears(U, su, ['PUSH'], 'plain').heal);
  assert.equal(KM.bossTakesFull(U, su), false);
  const h = KM.bossHears(U, su, new Set(['HUSH', 'SOFT']), 'seal');
  assert.equal(h.heal, 0); assert.equal(h.hush, U.hushS); assert.equal(KM.bossTakesFull(U, su), true);
  KM.bossStep(U, su, { dt: U.hushS + 0.1, dist: 5, feet: 0, phase: 1, hp: 0.5 });
  assert.equal(KM.bossTakesFull(U, su), false, 'the hush wears off');
  assert.equal(KM.bossHears(U, su, ['HOLLOW'], 'plain').heal, 1);
  assert.equal(KM.bossHears(T, st, ['HUSH'], 'plain').heal, 0, 'only the Unnamed listens');
});

// ---------------------------------------------------------------- the quests
test('acts 2-3: the data is valid, every word in English and French, every reply leads somewhere', () => {
  assert.deepEqual(validateQuests(ACT_QUESTS), []);
  for (const [id, q] of Object.entries(ACT_QUESTS)) assert.equal(QUESTS[id], q, `${id} merged into QUESTS`);
  for (const [id, n] of Object.entries(ACT_NPCS)) assert.equal(NPCS[id], n);
  for (const [id, t] of Object.entries(ACT_DIALOGUES)) assert.equal(DIALOGUES[id], t);
  for (const [id, c] of Object.entries(ACT_CODEX)) assert.equal(CODEX[id], c);
  for (const k of Object.keys(ACT_DUNGEON_CODEX)) assert.ok(DUNGEON_CODEX[k] && TEXT[DUNGEON_CODEX[k]]);
  // every key used, both languages, the same arguments and place tokens
  const keys = new Set();
  const walk = (o) => {
    if (typeof o === 'string') { if (/^(q|d|c|npc|ui)\.[A-Za-z0-9_.-]+$/.test(o) || /^[a-z_0-9]+\.log\.[A-Za-z]+$/.test(o)) keys.add(o); return; }
    if (o && typeof o === 'object') for (const v of Object.values(o)) walk(v);
  };
  walk(ACT_QUESTS); walk(ACT_NPCS); walk(ACT_DIALOGUES); walk(ACT_CODEX); walk(ACT_DUNGEON_CODEX);
  for (const id of Object.keys(ACT_QUESTS)) for (const k of ['start', 'done', 'fail']) keys.add(`${id}.log.${k}`);
  for (const q of Object.values(ACT_QUESTS)) for (const s of Object.values(q.stages)) if (s.log) keys.add(s.log);
  const missing = [...keys].filter((k) => !TEXT[k] || !TEXT[k].en || !TEXT[k].fr);   // act 1's shared lines (d.common.leave) count
  assert.deepEqual(missing, []);
  for (const [k, v] of Object.entries(ACT_TEXT)) {
    assert.ok(v.en.length > 0 && v.fr.length > 0, k);
    assert.equal((v.en.match(/\{\d\}/g) || []).sort().join(), (v.fr.match(/\{\d\}/g) || []).sort().join(), k);
    assert.equal((v.en.match(/\{dist:[^}]+\}/g) || []).join(), (v.fr.match(/\{dist:[^}]+\}/g) || []).join(), k);
    assert.equal(TEXT[k], v, `${k} merged into the quest text`);
  }
  assert.ok(Object.keys(ACT_TEXT).length > 500);
  // conversations: every node's lines and replies exist, every next is a node, one to four replies, a start without a condition last
  for (const [id, t] of Object.entries(ACT_DIALOGUES)) {
    assert.ok(t.start.length && !t.start[t.start.length - 1].when, `${id}: the last start has no condition`);
    for (const s of t.start) assert.ok(t.nodes[s.node], `${id}: start ${s.node}`);
    for (const [nid, n] of Object.entries(t.nodes)) {
      assert.ok(n.replies.length >= 1 && n.replies.length <= 4, `${id}.${nid} replies`);
      assert.ok(n.replies.some((r) => !r.when), `${id}.${nid}: one reply always shown`);
      for (const r of n.replies) if (r.next) assert.ok(t.nodes[r.next], `${id}.${nid} -> ${r.next}`);
    }
  }
  // places named exist among the story's places; rewards name real things
  const storyIds = new Set([...STORY_PLACES.map((p) => p.id), 'contact_keystone_2', 'contact_keystone_3', 'contact_keystone_4', 'contact_keystone_5', 'hostcamp', 'shaft']);
  const places = [];
  const walkP = (o) => { if (o && typeof o === 'object') { if (typeof o.place === 'string') places.push(o.place); if (typeof o.near === 'string') places.push(o.near); for (const v of Object.values(o)) walkP(v); } };
  walkP(ACT_QUESTS);
  for (const p of places) {
    if (p.startsWith('story:')) assert.ok(storyIds.has(p.slice(6)), p);
    else if (p.startsWith('npc:')) assert.ok(NPCS[p.slice(4)], p);
    else assert.ok(['waystation', 'hold', 'cairn'].includes(p) || p.startsWith('dungeon:'), p);
  }
  const effects = [];
  const walkE = (o) => { if (Array.isArray(o)) o.forEach(walkE); else if (o && typeof o === 'object') { if (o.word || o.codex || o.start) effects.push(o); for (const v of Object.values(o)) walkE(v); } };
  walkE(ACT_QUESTS); walkE(ACT_DIALOGUES);
  for (const e of effects) {
    if (typeof e.word === 'string' && !e.type) assert.ok(LEXICON[e.word], `word ${e.word}`);
    if (e.codex) for (const c of [].concat(e.codex)) assert.ok(CODEX[c], `codex ${c}`);
    if (typeof e.start === 'string' && !e.stages) assert.ok(QUESTS[e.start], `start ${e.start}`);
  }
  for (const t of TRUTHS) assert.ok(ACT_CODEX[t]);
});

// a QuestBook with a fake game around it
function fakeGame() {
  const g = { flags: new Set(), tiers: { wardens: 'neutral', scribes: 'neutral', heard: 'neutral', folk: 'neutral' }, heardTier: 0, dist: {} };
  const book = new QuestBook(QUESTS, CODEX);
  book.ctx = {
    flag: (n) => g.flags.has(n), tier: (f) => g.tiers[f] || 'neutral', get heardTier() { return g.heardTier; },
    distTo: (pl) => (g.dist[pl] !== undefined ? g.dist[pl] : Infinity), kgOf: () => 0, mode: 'survival', dungeons: true,
  };
  const tick = () => book.tick(book.ctx, 0.25);
  const talk = (npc, topic) => book.event({ type: 'talk', npc, topic });
  const dg = (ev, id) => book.event({ type: 'dungeon', ev, id });
  // a conversation played through by reply texts
  const say = (npc, ...texts) => {
    const tree = DIALOGUES[NPCS[npc].dialogue];
    let node = openNode(tree, book.condCtx());
    talk(npc);
    for (const t of texts) {
      const rs = repliesOf(tree, node, book.condCtx());
      const r = rs.find((x) => x.text === t);
      assert.ok(r, `${npc} at ${node}: no reply ${t} (have ${rs.map((x) => x.text).join(', ')})`);
      if (r.effects) book.run(r.effects, null);
      node = r.next || null;
      if (!node) break;
    }
    return node;
  };
  return { g, book, tick, talk, dg, say };
}

test('act 2: the Long Road opens four Keystone quests; each one walks camp, vault, boss, choice and truth', () => {
  const { g, book, tick, talk, dg, say } = fakeGame();
  book.start('longroad'); talk('scribe', 'longroad'); tick();
  assert.equal(book.state('act2'), 'active');
  for (const q of ['ks_saal', 'ks_oumbra', 'ks_ithrax', 'ks_hollow']) assert.equal(book.state(q), 'active', q);
  assert.ok(book.codex.voices);
  // Saal's Rift: the camp, Ottilie, the vault, the boss, relit, the truth told
  g.dist['story:contact_keystone_2'] = 20; tick(); tick();
  assert.equal(book.stage('ks_saal'), 'contact');
  assert.equal(book.state('longroad'), 'done', 'the second Keystone found closes the Long Road');
  assert.ok(book.codex.saal && book.codex.ks_saal);
  const end = say('ottilie', 'd.ottilie.first.r1', 'd.ottilie.vault.r1');
  assert.equal(end, 'seal');
  assert.equal(book.stage('ks_saal'), 'enter');
  dg('entered', 'keystone_2'); assert.equal(book.stage('ks_saal'), 'boss');
  dg('boss_killed', 'keystone_2'); assert.equal(book.stage('ks_saal'), 'heart');
  dg('keystone_relit', 'keystone_2');
  assert.equal(book.stage('ks_saal'), 'relit');
  assert.ok(book.flags.ks2_relit && book.codex.rev_jailers);
  say('ottilie', 'd.ottilie.after.r1', 'd.ottilie.truth.r1');
  assert.equal(book.state('ks_saal'), 'done');
  assert.ok(book.flags.ks2_done);
  // Oumbra's Fall alone (the contact skipped): the vault first, the heart taken, the climb out tells it
  dg('discovered', 'keystone_3'); dg('entered', 'keystone_3');
  assert.equal(book.stage('ks_oumbra'), 'boss');
  dg('boss_killed', 'keystone_3'); dg('relic_taken', 'keystone_3');
  assert.equal(book.stage('ks_oumbra'), 'taken');
  assert.ok(book.flags.ks3_plundered && book.codex.rev_ossuar);
  book.npcDied('haskel'); dg('left', 'keystone_3');
  assert.equal(book.state('ks_oumbra'), 'done', 'with Haskel dead, climbing out ends it');
  // the other two
  for (const [n, q, npc] of [[4, 'ks_ithrax', 'ilse'], [5, 'ks_hollow', 'rook']]) {
    dg('discovered', `keystone_${n}`); dg('entered', `keystone_${n}`); dg('boss_killed', `keystone_${n}`); dg('keystone_relit', `keystone_${n}`);
    talk(npc, `${q}_after`);
    assert.equal(book.state(q), 'done', q);
  }
  tick();
  assert.equal(book.state('act2'), 'done');
  assert.ok(book.flags.act2_done && book.codex.truth && book.codex.rev_seen && book.codex.rev_name);
  assert.equal(book.state('far_side'), 'active', 'the Far Side follows');
});

test('act 3: the Archive, the hermit, the Host, the ring and the sealed shaft (waits for slice 5)', () => {
  const { g, book, tick, say } = fakeGame();
  g.flags.add('near_archive'); tick();
  assert.equal(book.state('far_side'), 'active', 'walking into the Archive\'s country starts act 3');
  g.dist['story:archive'] = 10; tick();
  assert.equal(book.stage('far_side'), 'dole');
  assert.ok(book.codex.archive && book.codex.farside);
  say('dole', 'd.dole.first.r1', 'd.dole.nailhead.r1', 'd.dole.nailhead.r2', 'd.dole.hermit.r1');
  assert.equal(book.stage('far_side'), 'hermit');
  assert.ok(book.codex.nailhead && book.codex.host);
  say('corwen', 'd.corwen.first.r1', 'd.corwen.went.r1', 'd.corwen.bearer.r1', 'd.corwen.choice.r1');
  assert.ok(book.flags.bearer_known && book.codex.bearer);
  assert.equal(book.stage('far_side'), 'host');
  g.dist['story:hostcamp'] = 200; tick();
  g.dist['story:nailhead'] = 30; tick();
  assert.equal(book.state('far_side'), 'done');
  assert.equal(book.state('the_shaft'), 'active');
  g.dist['story:shaft'] = 3; tick();
  assert.equal(book.stage('the_shaft'), 'wait');
  assert.ok(book.codex.shaft);
  tick(); assert.equal(book.state('the_shaft'), 'active', 'the seal stays shut until slice 5');
  g.flags.add('shaft_open'); tick();
  assert.equal(book.state('the_shaft'), 'done');
});

test('factions: three chains each; one oath only, and the others fail', () => {
  const { g, book, tick, talk, dg, say } = fakeGame();
  book.start('longroad'); talk('scribe', 'longroad');
  g.tiers.wardens = 'wary'; g.tiers.scribes = 'wary'; tick();
  assert.equal(book.state('w_hearths'), 'active');
  assert.equal(book.state('s_walls'), 'active');
  // Wardens: hearths, the Turned, the oath
  g.flags.add('roads_lit_2'); tick();
  assert.equal(book.stage('w_hearths'), 'tell');
  g.dist['story:contact_keystone_4'] = 10; tick();   // at the Pole Watch's tower
  say('ilse', 'd.ilse.ask.hearths', 'd.ilse.hearths.r1');   // met at the Pole Watch for the first time: the hearths come up
  assert.equal(book.state('w_hearths'), 'done');
  g.tiers.wardens = 'trusted';
  say('ilse', 'd.ilse.first.r1', 'd.ilse.vault.r1');   // she tells of the Crown's vault: the Keystone quest moves on
  assert.equal(book.stage('ks_ithrax'), 'enter');
  say('ilse', 'd.ilse.ask.work', 'd.ilse.turned.yes');
  assert.equal(book.state('w_turned'), 'active');
  for (let k = 0; k < 4; k++) book.event({ type: 'kill', species: 'heard_cantor' });
  say('ilse', 'd.ilse.turnedDone.r1');
  assert.equal(book.state('w_turned'), 'done');
  // Scribes: two walls read, Rook; then the lesson
  dg('word_learned', 'keystone_2'); dg('word_learned', 'keystone_4');
  assert.equal(book.stage('s_walls'), 'tell');
  g.dist['story:contact_keystone_5'] = 10; tick();   // at Rook's cell on the Shelf
  say('rook', 'd.rook.ask.walls', 'd.rook.walls.r1');
  assert.equal(book.state('s_walls'), 'done');
  say('rook', 'd.rook.first.r1', 'd.rook.vault.r1');
  say('rook', 'd.rook.ask.cut', 'd.rook.cut.yes');
  assert.equal(book.state('s_cut'), 'active');
  book.event({ type: 'verse', cls: 'loud', words: ['PUSH'], places: ['story:contact_keystone_5'] });
  assert.equal(book.stage('s_cut'), 'soft', 'a loud Verse does not count');
  book.event({ type: 'verse', cls: 'seal', words: ['SOFT'], places: ['story:contact_keystone_5'] });
  say('rook', 'd.rook.cutDone.r1');
  assert.equal(book.state('s_cut'), 'done');
  // the Heard: Ide talks only to those who hear
  g.heardTier = 2; tick();
  assert.equal(book.state('h_hum'), 'active');
  // the Wardens' oath at the vigil
  const n = say('penn', 'd.penn.ask.oath', 'd.penn.oath.yes');
  assert.equal(n, 'sworn');
  assert.equal(book.choices.sided_with, 'wardens');
  assert.equal(book.state('w_oath'), 'done');
  tick();
  assert.equal(book.state('h_hum'), 'active');
  // the others can no longer be sworn: their offers are gone, and a started oath fails
  g.tiers.scribes = 'trusted';
  const dt = DIALOGUES.dole, rs = repliesOf(dt, 'idle', book.condCtx()).map((r) => r.text);
  assert.ok(!rs.includes('d.dole.ask.margin') && !rs.includes('d.dole.ask.side'));
  book.start('s_margin'); tick();
  assert.equal(book.state('s_margin'), 'failed');
  // the Host knows you only if you have not sworn against it
  assert.equal(checkCond(hostFriendly, book.condCtx()), false);
  assert.ok(HOST_PEOPLE.every((id) => NPCS[id]));
});

test('the Heard chain: the hum answered, a heart taken, the oath to the Host; the Host knows you', () => {
  const { g, book, tick, talk, dg, say } = fakeGame();
  book.start('longroad'); talk('scribe', 'longroad'); g.heardTier = 2; tick();
  assert.equal(book.state('h_hum'), 'active');
  say('ide', 'd.ide.hum.r1', 'd.ide.hum2.r1');
  assert.equal(book.stage('h_hum'), 'verse');
  book.event({ type: 'verse', cls: 'loud', words: ['PUSH', 'FORCE'], places: [] });
  say('ide', 'd.ide.humDone.r1', 'd.ide.doors.yes');
  assert.equal(book.state('h_hum'), 'done');
  assert.equal(book.state('h_doors'), 'active');
  dg('relic_taken', 'keystone_4');
  assert.equal(book.stage('h_doors'), 'tell');
  assert.equal(checkCond(hostFriendly, book.condCtx()), true, 'a bolt drawn: the Host lets you walk its camp');
  say('vael', 'd.vael.doors.r1', 'd.vael.ask.join', 'd.vael.join.yes');
  assert.equal(book.state('h_doors'), 'done');
  assert.equal(book.choices.sided_with, 'heard');
  assert.equal(book.state('h_host'), 'done');
  assert.ok(book.flags.oath_heard && book.flags.host_knows);
});

// ---------------------------------------------------------------- the ending's ledger
test('the ledger: Keystones relit and plundered, the side taken, the endings the game allows', () => {
  assert.equal(LEDGER_KEYSTONES.length, 5);
  const all5 = SM.ledger({ relit: 5, plundered: 0, sidedWith: 'wardens', truths: 4, words: 20, hollowDone: true, heardEver: false });
  assert.deepEqual(all5.endings, { redrive: true, hush: true, draw: false, carry: true });
  const heard = SM.ledger({ relit: 1, plundered: 3, sidedWith: 'heard', truths: 2, words: 10, heardEver: true });
  assert.deepEqual(heard.endings, { redrive: false, hush: false, draw: true, carry: false });
  const sIn = { relit: 2, plundered: 2, sidedWith: 'scribes', truths: 3, words: 12, hollowDone: true };
  assert.equal(SM.ledger(sIn).endings.hush, false, 'the last word wants enough of the Cant');
  assert.equal(SM.ledger({ ...sIn, words: 16 }).endings.hush, true);
  assert.equal(SM.ledger({ ...sIn, words: 16, hollowDone: false }).endings.hush, false, 'and the Hollow Shelf behind you');
  const heardOnce = SM.ledger({ relit: 5, plundered: 0, heardEver: true });
  assert.equal(heardOnce.endings.carry, false, 'carry it: all five relit and never Heard');
  assert.equal(heardOnce.endings.draw, true);
  const clamp = SM.ledger({ relit: 9, plundered: -2, sidedWith: 'nobody' });
  assert.equal(clamp.relit, 5); assert.equal(clamp.plundered, 0); assert.equal(clamp.sidedWith, null);
  // the quest book keeps the flags the ledger reads
  const { book, talk, dg, tick } = fakeGame();
  book.start('longroad'); talk('scribe', 'longroad'); tick();
  dg('discovered', 'keystone_5'); dg('entered', 'keystone_5'); dg('boss_killed', 'keystone_5'); dg('relic_taken', 'keystone_5');
  assert.ok(book.flags.ks5_plundered && !book.flags.ks5_relit);
  for (const k of LEDGER_KEYSTONES.slice(1)) assert.ok(/^ks\d_relit$/.test(k.relit) && /^ks\d_plundered$/.test(k.plundered));
});
