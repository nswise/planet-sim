import test from 'node:test';
import assert from 'node:assert/strict';
import { compileVerse, PRESET_VERSES, STARTER_WORDS } from '../src/engine/cant.js';
import { BodyState } from '../src/engine/bodymath.js';
import {
  CANT_COST, verseLoudness, verseBodyCost, payVerseCost, ambientGloam, verseGloamNeed, planGloamDraw,
  storeCapacity, GloamStore, hearingRadius, horrorRadius, reactionFor, whoHears, applyAlarms,
  verseAlarmBehavior, wordsFound, CAST_WORD_SOURCES, WORLD_WORD_SOURCES,
} from '../src/engine/cantcost.js';

const starter = { clauses: [{ verb: 'WAKE', noun: 'LIGHT', vector: 'SELF', marks: [] }] };
const preset = (name) => PRESET_VERSES.find((v) => v.name.startsWith(name));

test('body cost: a quiet starter verse is a breath, a loud vulgar verse is a real cost', () => {
  const small = verseBodyCost(compileVerse(starter, { watched: 1 }));
  assert.ok(small.coreDropC < 0.03, `starter ${small.coreDropC} C`);
  assert.ok(small.fatiguePts < 0.5, `starter ${small.fatiguePts} fatigue`);
  const big = verseBodyCost(compileVerse(preset('Star-Call'), { watched: 1 }));
  assert.ok(big.coreDropC > 0.25 && big.coreDropC < 0.6, `Star-Call ${big.coreDropC} C`);
  assert.ok(big.fatiguePts > 4 && big.fatiguePts < 10, `Star-Call ${big.fatiguePts} fatigue`);
  // a Vulgar idiom costs more than a Borderline single clause, which costs more than the starter
  const mid = verseBodyCost(compileVerse(preset("Quarryman"), { watched: 1 }));
  const gale = verseBodyCost(compileVerse(preset('Gale-Sled'), { watched: 1 }));
  assert.ok(small.units < mid.units && mid.units < gale.units && gale.units < big.units);
  // the heat is 260 kJ per kelvin of core (bodymath) and 72 kJ per Fatigue point
  assert.ok(Math.abs(big.heatKJ / big.coreDropC - 260.25) < 0.1);
  assert.equal(CANT_COST.KJ_PER_FATIGUE, 72);
  // warmth points: 2 C of core = 100 points
  assert.ok(Math.abs(big.warmthPts - big.coreDropC * 50) < 1e-9);
});

test('body cost: the same Verse costs the same body anywhere (loudness before exposure)', () => {
  const w = compileVerse(preset('Gale-Sled'), { watched: 1 });
  const f = compileVerse(preset('Gale-Sled'), { watched: 0 });
  assert.ok(w.audibilityDelta > 10 * f.audibilityDelta);
  assert.ok(Math.abs(verseLoudness(w) - verseLoudness(f)) < 0.2);
  assert.ok(Math.abs(verseBodyCost(w).units - verseBodyCost(f).units) < 0.1);
  assert.equal(verseBodyCost({ valid: false }).units, 0);
});

test('paying: a rested warm body pays in full; a spent one speaks weakly but still speaks', () => {
  const cost = verseBodyCost(compileVerse(preset('Star-Call'), { watched: 1 }));
  const fresh = new BodyState();
  const c0 = fresh.core, f0 = fresh.fatigue;
  const r = payVerseCost(fresh, cost);
  assert.equal(r.factor, 1);
  assert.equal(r.note, '');
  assert.ok(Math.abs((c0 - fresh.core) - cost.coreDropC) < 1e-9);
  assert.ok(Math.abs((fresh.fatigue - f0) - cost.fatiguePts) < 1e-9);

  const worn = new BodyState(); worn.fatigue = 98;
  const rw = payVerseCost(worn, cost);
  assert.ok(rw.worn && !rw.cold);
  assert.equal(worn.fatigue, 100);
  assert.ok(rw.factor >= CANT_COST.MIN_BODY_FACTOR && rw.factor < CANT_COST.CRACK_BELOW);
  assert.match(rw.note, /cracks/);

  const cold = new BodyState(); cold.core = 35.1;
  const rc = payVerseCost(cold, cost);
  assert.ok(rc.cold);
  assert.ok(Math.abs(cold.core - 35.0) < 1e-9, 'the Cant never takes the core below 35 C');
  assert.ok(rc.factor >= CANT_COST.MIN_BODY_FACTOR);

  const empty = new BodyState(); empty.core = 35; empty.fatigue = 100;
  assert.equal(payVerseCost(empty, cost).factor, CANT_COST.MIN_BODY_FACTOR);
});

test('Gloam: full on the Watched side, weak (never zero) on the Far Side, stored Gloam lifts it', () => {
  assert.equal(ambientGloam(0.57), 1);
  assert.ok(ambientGloam(0.15) > 0.3 && ambientGloam(0.15) < 0.4);
  const comp = compileVerse(starter, { watched: 1 });
  const need = verseGloamNeed(comp);
  assert.ok(Math.abs(need - comp.gloamCost * 0.6) < 1e-9);
  assert.ok(verseGloamNeed(comp, true) < need);
  // Watched, a full pool: full strength, no store used
  const w = planGloamDraw({ need, pool: 17, store: 20, strength: 0.57 });
  assert.equal(w.power, 1); assert.equal(w.fromStore, 0);
  // Far Side, thin: weak
  const f = planGloamDraw({ need, pool: 4.5, store: 0, strength: 0.15 });
  assert.ok(f.power < 0.4 && f.power >= CANT_COST.MIN_POWER, `far side ${f.power}`);
  // Far Side with stored Gloam: the store goes first and the Verse is full
  const fs = planGloamDraw({ need, pool: 4.5, store: 20, strength: 0.15 });
  assert.equal(fs.fromStore, need); assert.equal(fs.fromLocal, 0); assert.equal(fs.power, 1);
  // a drained pool on the Watched side: the store tops up what is missing
  const d = planGloamDraw({ need: 10, pool: 4, store: 3, strength: 0.6 });
  assert.equal(d.fromLocal, 4); assert.equal(d.fromStore, 3);
  assert.ok(Math.abs(d.power - 0.7) < 1e-9);
  // nothing at all: still the floor
  assert.equal(planGloamDraw({ need: 30, pool: 0, store: 0, strength: 0 }).power, CANT_COST.MIN_POWER);
  // a big Verse needs more than a thin pool holds even on the Watched side
  const big = planGloamDraw({ need: verseGloamNeed(compileVerse(preset('Star-Call'), { watched: 1 })), pool: 17, strength: 0.57 });
  assert.ok(big.power < 1);
});

test('GloamStore: Gloamstone holds charge, fills under thick Gloam, not on the Far Side, saves per planet', () => {
  assert.equal(storeCapacity(0, 0), 0);
  assert.ok(storeCapacity(1, 0) > 35 && storeCapacity(1, 0) < 40);
  assert.ok(storeCapacity(500, 0) <= 60);
  assert.ok(Math.abs(storeCapacity(0, 0.4) - 30) < 1e-9);
  const st = new GloamStore();
  st.step(60, 0.15, 2, 0.4);            // Far Side: nothing
  assert.equal(st.charge, 0);
  for (let i = 0; i < 600; i++) st.step(1, 0.6, 2, 0.4);   // ten minutes under the Eye
  assert.ok(Math.abs(st.charge - st.cap) < 1e-6 && st.cap > 80);
  assert.equal(st.spend(10), 10);
  assert.ok(st.spend(1e6) < 1e6);
  assert.equal(st.charge, 0);
  // losing the stone loses the charge it held
  st.charge = 50; st.step(0, 0, 0, 0);
  assert.equal(st.charge, 0);
  const mem = new Map(); const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  st.fp = 'abc'; st.charge = 12.5; assert.ok(st.save(store));
  const st2 = new GloamStore().load('abc', store);
  assert.equal(st2.charge, 12.5);
  assert.equal(new GloamStore().load('other', store).charge, 0);
});

test('hearing: radius grows with loudness (10 m x sqrt(loud) in still air), shrinks in a gale', () => {
  assert.ok(Math.abs(hearingRadius(1) - 10) < 1e-6);
  assert.ok(Math.abs(hearingRadius(100) - 100) < 1e-6);
  assert.equal(hearingRadius(1e9), CANT_COST.HEAR_MAX);
  assert.equal(hearingRadius(0), CANT_COST.HEAR_MIN);
  assert.ok(hearingRadius(50, CANT_COST.AMBIENT_GALE_DB) < hearingRadius(50) / 5);
  assert.ok(horrorRadius(400) > horrorRadius(4));
});

test('reactions: animals flee, people watch (or flee a loud Vulgar Verse close by), horrors come', () => {
  const o = { radius: 50, horrorR: 100, vulgar: false };
  assert.equal(reactionFor('stag', 20, o), 'flee');
  assert.equal(reactionFor('raven', 20, o), 'flee');
  assert.equal(reactionFor('trout', 20, o), 'flee');
  assert.equal(reactionFor('stag', 60, o), null);
  assert.equal(reactionFor('pilgrim', 10, o), 'wary');
  assert.equal(reactionFor('pilgrim', 10, { ...o, vulgar: true }), 'flee');
  assert.equal(reactionFor('pilgrim', 40, { ...o, vulgar: true }), 'wary');
  assert.equal(reactionFor('orc', 10, o), 'wary');
  assert.equal(reactionFor('choir_stalker', 90, o), 'drawn');
  assert.equal(reactionFor('choir_stalker', 120, o), null);
  assert.equal(reactionFor('nonesuch', 1, o), null);
});

test('whoHears + applyAlarms + verseAlarmBehavior: set at cast time, steer each frame, then let go', () => {
  const cast = { x: 3390000, y: 0, z: 0 };
  const at = (dx, dz) => ({ x: cast.x, y: dx, z: dz });
  const agents = [
    { id: 'stag', pos: at(20, 0) },
    { id: 'pilgrim', pos: at(0, 25) },
    { id: 'choir_stalker', pos: at(-60, 0) },
    { id: 'wolf', pos: at(500, 0) },
  ];
  const comp = compileVerse(preset('Gale-Sled'), { watched: 1 });
  const ev = whoHears(agents, cast, comp);
  const byId = Object.fromEntries(ev.heard.map((h) => [h.agent.id, h.reaction]));
  assert.equal(byId.stag, 'flee');
  assert.equal(byId.pilgrim, 'wary');
  assert.equal(byId.choir_stalker, 'drawn');
  assert.equal(byId.wolf, undefined, 'too far to hear');
  // a listener (a faction) may change a reaction before it is applied
  ev.heard.find((h) => h.agent.id === 'pilgrim').reaction = null;
  assert.equal(applyAlarms(ev, cast), 2);
  assert.equal(agents[1].verseAlarm, undefined);

  const stag = agents[0];
  const b = verseAlarmBehavior(stag, { dt: 0.1 });
  assert.equal(b.state, 'flee'); assert.equal(b.clip, 'Run'); assert.ok(b.steer);
  const st = agents[2];
  const s1 = verseAlarmBehavior(st, { dt: 0.1 });
  assert.equal(s1.state, 'drawn'); assert.deepEqual(s1.target, cast);
  assert.equal(verseAlarmBehavior(st, { dt: 0.1, playerLookingAt: true }), null, 'a watched Stalker freezes as usual');
  assert.ok(st.verseAlarm, 'but keeps its alarm');
  st.pos = { x: cast.x, y: 1, z: 1 };
  assert.equal(verseAlarmBehavior(st, { dt: 0.1 }), null, 'arrived where the Verse was spoken');
  assert.equal(st.verseAlarm, null);
  // the alarm runs out
  assert.equal(verseAlarmBehavior(stag, { dt: 1000 }), null);
  assert.equal(stag.verseAlarm, null);
  assert.equal(verseAlarmBehavior({ id: 'stag' }, { dt: 1 }), null);
  // a quiet starter verse on the Far Side reaches few
  const fresh = [{ id: 'stag', pos: at(20, 0) }, { id: 'pilgrim', pos: at(0, 25) }, { id: 'choir_stalker', pos: at(-60, 0) }];
  const quiet = whoHears(fresh, cast, compileVerse(starter, { watched: 0 }));
  assert.equal(quiet.heard.length, 0);
  assert.equal(whoHears(fresh, cast, compileVerse(preset('Star-Call'), { watched: 1 })).heard.length, 3);
});

test('discovery: words from casting beside things and from the world, never re-taught', () => {
  const known = new Set(STARTER_WORDS);
  const found = wordsFound(CAST_WORD_SOURCES, { nearFire: true, highWind: true, nearWater: false, snowy: true, nearAltar: false }, known).map((f) => f.word);
  assert.deepEqual(found.sort(), ['EMBER', 'WATER', 'WIND']);
  known.add('EMBER');
  assert.ok(!wordsFound(CAST_WORD_SOURCES, { nearFire: true }, known).some((f) => f.word === 'EMBER'));
  assert.deepEqual(wordsFound(WORLD_WORD_SOURCES, { heard: 0, packKg: () => 0 }, known), []);
  const hum = wordsFound(WORLD_WORD_SOURCES, { heard: 120, packKg: () => 0 }, known).map((f) => f.word);
  assert.deepEqual(hum, ['FLESH', 'DREAD']);
  const ore = wordsFound(WORLD_WORD_SOURCES, { heard: 0, packKg: (id) => (id === 'star-iron' ? 2 : 0) }, known).map((f) => f.word);
  assert.deepEqual(ore, ['VEIN']);
  for (const s of [...CAST_WORD_SOURCES, ...WORLD_WORD_SOURCES]) assert.ok(!STARTER_WORDS.includes(s.word));
});
