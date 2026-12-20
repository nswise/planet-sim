// FACTIONS (step 4): the pure rules of people and the three factions (factionmath.js, FACTIONS.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FACTIONS, FACTION_IDS, factionOf, tierOf, atLeast, EVENTS, eventDeltas, killEvent, hurtEvent, GIFT_DELTA,
  WITNESS, sightRadius, witnessesOf, toldBy, landedDeltas, WitnessQueue, Standing, DRIFT, stageEvents,
  verseClass, wardenTurns, hostility, RECRUIT, newRecruit, stepRecruit, CULT, cantorChance, cantorCap,
  lineKey, pickLine, dayIndex, FORBIDDEN, forbiddenWord, scribeWord, tradePayment, foodToGive,
  sidesWith, BIND, shouldBind, cantorVerse, cantorCooldown, wardenGift, canTradeToday,
} from '../src/engine/factionmath.js';
import { LINES, NOTES, RECRUIT as RTXT, TALK } from '../src/engine/factions.text.js';
import { CREATURE_SPECS } from '../src/engine/creaturemath.js';
import { HEALTH, ATTACKS, LOOT, ARMED } from '../src/engine/weaponmath.js';
import { LEXICON } from '../src/engine/cant.js';

const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };
const P = (x, y = 0, z = 0) => ({ x, y, z });

test('factions: who belongs where; the cult species exists and is an npc of the heard', () => {
  assert.deepEqual(FACTION_IDS.sort(), ['folk', 'heard', 'scribes', 'wardens']);
  assert.equal(factionOf('warden'), 'wardens');
  assert.equal(factionOf('scribe'), 'scribes');
  assert.equal(factionOf('heard_cantor'), 'heard');
  for (const s of ['pilgrim', 'traveller', 'villager', 'scout', 'elf', 'dwarf']) assert.equal(factionOf(s), 'folk', s);
  for (const s of ['wolf', 'stag', 'orc', 'choir_stalker']) assert.equal(factionOf(s), null, s);
  const c = CREATURE_SPECS.heard_cantor;
  assert.equal(c.kind, 'npc'); assert.equal(c.faction, 'heard'); assert.equal(c.model, 'pilgrim');
  assert.ok(HEALTH.heard_cantor > 0 && ATTACKS.heard_cantor && LOOT.heard_cantor);
  assert.ok(!ARMED.has('heard_cantor'));   // they cast; weapons.js does not make them swing
  // every species named in a faction is a real npc species
  for (const f of Object.values(FACTIONS)) for (const s of f.species) assert.equal(CREATURE_SPECS[s]?.kind, 'npc', s);
});

test('factions: tier thresholds', () => {
  assert.equal(tierOf(-100), 'hunted'); assert.equal(tierOf(-60), 'hunted');
  assert.equal(tierOf(-59.9), 'hostile'); assert.equal(tierOf(-25), 'hostile');
  assert.equal(tierOf(-24.9), 'wary'); assert.equal(tierOf(-0.01), 'wary');
  assert.equal(tierOf(0), 'neutral'); assert.equal(tierOf(24.9), 'neutral');
  assert.equal(tierOf(25), 'trusted'); assert.equal(tierOf(59.9), 'trusted');
  assert.equal(tierOf(60), 'sworn'); assert.equal(tierOf(100), 'sworn');
  assert.equal(tierOf(NaN), 'neutral');
  assert.ok(atLeast('trusted', 'neutral') && !atLeast('wary', 'neutral'));
});

test('factions: the event table; standing changes and clamps', () => {
  for (const [id, e] of Object.entries(EVENTS)) {
    assert.ok(e.reason && typeof e.reason === 'string', id);
    for (const f of Object.keys(e.deltas)) assert.ok(FACTIONS[f], `${id}: ${f}`);
  }
  for (const f of FACTION_IDS) { assert.ok(EVENTS[killEvent(f)], f); assert.ok(EVENTS[hurtEvent(f)], f); }
  assert.equal(killEvent(null), null); assert.equal(killEvent('gods'), null);
  // killing a member: big loss with them, smaller with folk
  const kw = eventDeltas('kill_warden');
  assert.ok(kw.wardens <= -40 && kw.folk < 0 && kw.folk > kw.wardens);
  // killing a cultist: a gain with Wardens and Scribes, a loss with the Heard
  const kh = eventDeltas('kill_heard');
  assert.ok(kh.wardens > 0 && kh.scribes > 0 && kh.heard < 0);
  // loud Verse heard by a Warden: loss with Wardens, small gain with the Heard
  const vl = eventDeltas('verse_loud');
  assert.ok(vl.wardens < 0 && vl.heard > 0 && vl.heard < 5);
  assert.ok(eventDeltas('verse_seal').wardens > 0);
  // gifts go to the receiver's faction (and a little to folk); the cult takes no gifts
  assert.deepEqual(eventDeltas('gift', 'scribes'), { scribes: GIFT_DELTA.own, folk: GIFT_DELTA.folk });
  assert.deepEqual(eventDeltas('gift', 'folk'), { folk: GIFT_DELTA.own });
  assert.deepEqual(eventDeltas('gift', 'heard'), {});
  assert.deepEqual(eventDeltas('nonsense'), {});

  const s = new Standing();
  const ch = s.apply('kill_warden');
  assert.equal(s.get('wardens'), EVENTS.kill_warden.deltas.wardens);
  assert.ok(ch.some((c) => c.faction === 'wardens' && c.tierFrom === 'neutral' && c.tierTo === 'hostile'));
  s.apply('kill_warden'); s.apply('kill_warden');
  assert.equal(s.get('wardens'), -100);            // clamped
  assert.equal(s.add('wardens', -5), null);        // no change at the floor
  assert.equal(s.tier('wardens'), 'hunted');
  for (let i = 0; i < 40; i++) s.apply('trade');
  assert.equal(s.get('scribes'), 100);             // clamped at the top too
  assert.equal(s.add('nobody', 5), null);
  assert.equal(s.add('folk', NaN), null);
});

test('factions: drift back towards 0, but murder (hunted) is remembered', () => {
  const s = new Standing();
  s.add('scribes', 30); s.add('folk', -30); s.add('wardens', -80);
  s.drift(DRIFT.DAY_H);                            // one in-game day
  assert.ok(Math.abs(s.get('scribes') - (30 - DRIFT.PER_DAY)) < 1e-9);
  assert.ok(Math.abs(s.get('folk') - (-30 + DRIFT.PER_DAY)) < 1e-9);
  assert.equal(s.get('wardens'), -80);             // hunted: no drift
  s.drift(DRIFT.DAY_H * 100);                      // a long time
  assert.equal(s.get('scribes'), 0); assert.equal(s.get('folk'), 0);   // never overshoots
  assert.equal(s.get('wardens'), -80);
  s.drift(-5); s.drift(NaN);                       // nonsense does nothing
  assert.equal(s.get('wardens'), -80);
});

test('factions: witnesses: who sees, who they tell', () => {
  assert.equal(sightRadius({}), WITNESS.SIGHT_M);
  assert.ok(sightRadius({ night: true }) < WITNESS.SIGHT_M);
  assert.ok(sightRadius({ night: true, wink: true, forest: true }) >= WITNESS.HEAR_M);
  const agents = [
    { uid: 1, id: 'warden', pos: P(10) },
    { uid: 2, id: 'pilgrim', pos: P(50) },
    { uid: 3, id: 'scribe', pos: P(90) },            // too far
    { uid: 4, id: 'wolf', pos: P(5) },               // not a person
    { uid: 5, id: 'villager', pos: P(3), dead: true },
    { uid: 6, id: 'scout', pos: P(2) },              // the victim
  ];
  const w = witnessesOf(agents, P(0), {}, 6);
  assert.deepEqual(w.map((x) => x.uid).sort(), [1, 2]);
  assert.deepEqual(witnessesOf(agents, P(0), { night: true }, 6).map((x) => x.uid), [1]);
  assert.deepEqual([...toldBy([{ faction: 'heard' }])], ['heard']);
  assert.ok(toldBy([{ faction: 'folk' }]).has('wardens'));
  // only what the told factions hear lands
  assert.deepEqual(landedDeltas(eventDeltas('kill_heard'), [{ uid: 9, faction: 'heard' }]), { heard: EVENTS.kill_heard.deltas.heard });
});

test('factions: the witness queue: a killed witness takes the news, a living one delivers it', () => {
  const q = new WitnessQueue();
  assert.equal(q.add('kill_folk', []), null);       // nobody saw: it does not count
  assert.equal(q.add('nonsense', [{ uid: 1, faction: 'folk' }]), null);
  q.add('kill_folk', [{ uid: 1, faction: 'folk' }]);
  q.add('kill_scribe', [{ uid: 2, faction: 'scribes' }, { uid: 3, faction: 'wardens' }]);
  const dead = new Set();
  let r = q.step(30, (u) => dead.has(u));
  assert.equal(r.delivered.length, 0); assert.equal(r.dropped.length, 0);
  dead.add(1); dead.add(2);                         // the folk witness and the scribe are killed in time
  r = q.step(10, (u) => dead.has(u));
  assert.equal(r.dropped.length, 1); assert.equal(r.dropped[0].event, 'kill_folk');
  r = q.step(WITNESS.REPORT_S, (u) => dead.has(u));
  assert.equal(r.delivered.length, 1);
  const d = r.delivered[0];
  assert.equal(d.event, 'kill_scribe');
  // the Warden lives and tells the Wardens and the folk, not the Scribes (their witness died)
  assert.deepEqual(Object.keys(d.deltas).sort(), ['folk', 'wardens']);
  assert.equal(q.list.length, 0);
  // the queue saves with the standing and comes back
  q.add('hurt_warden', [{ uid: 7, faction: 'wardens' }]);
  q.step(20);
  const q2 = new WitnessQueue().fromJSON(JSON.parse(JSON.stringify(q.toJSON())));
  assert.equal(q2.list.length, 1); assert.ok(Math.abs(q2.list[0].left - (WITNESS.REPORT_S - 20)) < 0.01);
  assert.equal(new WitnessQueue().fromJSON([{ event: 'x' }, null, 5, { event: 'kill_folk', witnesses: [{ uid: 1, faction: 'gods' }] }]).list.length, 0);
});

test('factions: the Choir stage events and Verse classes', () => {
  let r = stageEvents(0, 1); assert.deepEqual(r.events, []); assert.equal(r.stageSeen, 1);
  r = stageEvents(r.stageSeen, 2); assert.deepEqual(r.events, ['stage_hum']);
  r = stageEvents(r.stageSeen, 4); assert.deepEqual(r.events, ['stage_heard']); assert.equal(r.stageSeen, 3);
  r = stageEvents(r.stageSeen, 3); assert.deepEqual(r.events, []);
  r = stageEvents(r.stageSeen, 0); assert.equal(r.stageSeen, 0);    // back to Unheard: a later rise counts again
  assert.deepEqual(stageEvents(0, 3).events, ['stage_hum', 'stage_heard']);

  assert.equal(verseClass(null), 'plain');
  assert.equal(verseClass({ valid: true, vulgarity: 'VULGAR', audibilityDelta: 3, clauses: [] }), 'loud');
  assert.equal(verseClass({ valid: true, vulgarity: 'BORDERLINE', audibilityDelta: 40, clauses: [] }), 'loud');
  assert.equal(verseClass({ valid: true, vulgarity: 'COINCIDENTAL', audibilityDelta: 2, hasSoft: true, clauses: [] }), 'seal');
  assert.equal(verseClass({ valid: true, vulgarity: 'BORDERLINE', audibilityDelta: 2, clauses: [{ vector: 'ANCHOR' }] }), 'seal');
  assert.equal(verseClass({ valid: true, vulgarity: 'BORDERLINE', audibilityDelta: 4, clauses: [{ vector: 'TOUCH' }] }), 'plain');
  assert.equal(wardenTurns({ cls: 'loud', dist: 10, radius: 60 }), true);
  assert.equal(wardenTurns({ cls: 'loud', dist: 25, radius: 60 }), false);
  assert.equal(wardenTurns({ cls: 'loud', dist: 10, radius: 60, survival: false }), false);
  assert.equal(wardenTurns({ cls: 'seal', dist: 1, radius: 60 }), false);
});

test('factions: hostility decisions', () => {
  // Wardens never attack an unarmed, quiet, non-Heard player at neutral or better
  for (const t of ['neutral', 'trusted', 'sworn']) assert.notEqual(hostility('wardens', t, { armed: false, loud: false }), 'attack', t);
  assert.equal(hostility('wardens', 'neutral', {}), 'neutral');
  assert.equal(hostility('wardens', 'trusted', {}), 'friendly');
  assert.equal(hostility('wardens', 'neutral', { loud: true }), 'warn');
  assert.equal(hostility('wardens', 'wary', {}), 'refuse');
  assert.equal(hostility('wardens', 'hostile', {}), 'warn');
  assert.equal(hostility('wardens', 'hunted', {}), 'attack');
  assert.equal(hostility('wardens', 'wary', { joined: true }), 'attack');   // sworn to the cult
  assert.equal(hostility('wardens', 'hunted', { survival: false }), 'warn');  // Creative: nobody attacks
  assert.equal(hostility('scribes', 'hunted', {}), 'flee');
  assert.equal(hostility('scribes', 'trusted', {}), 'friendly');
  assert.equal(hostility('folk', 'hunted', { armedMember: true }), 'attack');
  assert.equal(hostility('folk', 'hunted', {}), 'flee');
  assert.equal(hostility('folk', 'hostile', {}), 'refuse');
  assert.equal(hostility('heard', 'neutral', { choirTier: 1 }), 'neutral');
  assert.equal(hostility('heard', 'neutral', { choirTier: 2 }), 'recruit');
  assert.equal(hostility('heard', 'neutral', { refused: true }), 'attack');
  assert.equal(hostility('heard', 'neutral', { joined: true }), 'friendly');
  assert.equal(hostility('heard', 'hostile', { choirTier: 3 }), 'attack');
  assert.equal(hostility('heard', 'hostile', { choirTier: 3, survival: false }), 'warn');
  // who comes when a person cries out
  assert.ok(sidesWith('wardens', 'folk') && sidesWith('wardens', 'scribes') && sidesWith('folk', 'folk'));
  assert.ok(!sidesWith('wardens', 'heard') && !sidesWith('heard', 'folk') && sidesWith('heard', 'heard'));
  assert.ok(!sidesWith('scribes', 'wardens') && !sidesWith(null, 'folk'));
});

test('factions: the recruitment state machine (one exchange)', () => {
  // accept
  let r = newRecruit();
  assert.equal(stepRecruit(r, { dt: 1, dist: 50, tier: 1 }).event, null);   // only at The Hum or above
  assert.equal(stepRecruit(r, { dt: 1, dist: 50, tier: 2 }).event, 'approach');
  assert.equal(stepRecruit(r, { dt: 1, dist: 10, tier: 2 }).event, null);
  assert.equal(stepRecruit(r, { dt: 1, dist: 3, tier: 2 }).event, 'offer');
  assert.equal(stepRecruit(r, { dt: 1, dist: 3, tier: 2, accept: true }).event, 'accept');
  assert.equal(r.phase, 'done');
  assert.equal(stepRecruit(r, { dt: 1, dist: 3, tier: 2, accept: true }).event, null);   // only once
  // walking away is a refusal, and a refusal turns hostile after a while
  r = newRecruit();
  stepRecruit(r, { dt: 1, dist: 30, tier: 3 }); stepRecruit(r, { dt: 1, dist: 2, tier: 3 });
  assert.equal(r.phase, 'offer');
  assert.equal(stepRecruit(r, { dt: 1, dist: RECRUIT.WALK_AWAY_M + 1, tier: 3 }).event, 'refuse');
  assert.equal(stepRecruit(r, { dt: RECRUIT.TURN_S / 2, dist: 20, tier: 3 }).event, null);
  assert.equal(stepRecruit(r, { dt: RECRUIT.TURN_S, dist: 20, tier: 3 }).event, 'hostile');
  // waiting too long is a refusal too
  r = newRecruit();
  stepRecruit(r, { dt: 1, dist: 30, tier: 2 }); stepRecruit(r, { dt: 1, dist: 2, tier: 2 });
  assert.equal(stepRecruit(r, { dt: RECRUIT.WAIT_S + 1, dist: 2, tier: 2 }).event, 'refuse');
  // attacked at any point: hostile; already sworn: done; hostile standing: hostile at once
  r = newRecruit(); stepRecruit(r, { dt: 1, dist: 30, tier: 2 });
  assert.equal(stepRecruit(r, { dt: 1, dist: 30, tier: 2, attacked: true }).event, 'hostile');
  r = newRecruit(); stepRecruit(r, { dt: 1, dist: 30, tier: 2, joined: true }); assert.equal(r.phase, 'done');
  r = newRecruit(); assert.equal(stepRecruit(r, { dt: 1, dist: 30, tier: 2, hostileTier: true }).event, 'hostile');
  // the Meter falls back while it comes: it gives up
  r = newRecruit(); stepRecruit(r, { dt: 1, dist: 30, tier: 2 });
  stepRecruit(r, { dt: 1, dist: 30, tier: 1 }); assert.equal(r.phase, 'idle');
});

test('factions: the cult comes rarely, at night, on the Watched side, more as the Meter rises', () => {
  assert.equal(cantorChance({ tier: 0, night: true }), 0);                  // none while Unheard
  assert.equal(cantorChance({ tier: 3, night: true, watched: 0.2 }), 0);    // not on the Far Side
  const n1 = cantorChance({ tier: 1, night: true }), n3 = cantorChance({ tier: 3, night: true });
  assert.ok(n1 > 0 && n3 > n1);
  assert.ok(cantorChance({ tier: 3, night: false }) < n3);
  assert.ok(cantorChance({ tier: 3, night: true, wink: true }) > n3);
  assert.equal(cantorCap(0), 0); assert.ok(cantorCap(4) <= 3 && cantorCap(2) >= 1);
  // casting
  assert.equal(cantorVerse({ dist: 10, cooldown: 1 }).ok, false);
  assert.equal(cantorVerse({ dist: CULT.CAST_M + 1 }).ok, false);
  assert.equal(cantorVerse({ dist: 10 }).verse, 'shove');
  assert.equal(cantorVerse({ dist: 10, fuelUnderYou: true, seed: 3 }).verse, 'kindle');
  assert.ok(cantorCooldown(0) === CULT.CAST_CD[0] && cantorCooldown(1) === CULT.CAST_CD[1]);
  // the Seal on your voice
  assert.equal(shouldBind({ fighting: 5, dist: 8 }), true);
  assert.equal(shouldBind({ fighting: 1, dist: 8 }), false);
  assert.equal(shouldBind({ fighting: 5, dist: BIND.RANGE_M + 1 }), false);
  assert.equal(shouldBind({ fighting: 5, dist: 8, lastBind: 10 }), false);
  assert.equal(shouldBind({ fighting: 5, dist: 8, boundLeft: 3 }), false);
});

test('factions: talking, words and trade', () => {
  // every key lineKey can return has lines for the factions it is used with
  const keys = new Set();
  for (const faction of FACTION_IDS) for (const tier of ['hunted', 'hostile', 'wary', 'neutral', 'trusted', 'sworn'])
    for (const mood of ['attack', 'warn', 'refuse', 'flee', 'wary', 'neutral', 'friendly', 'recruit'])
      for (const night of [false, true]) for (const stage of [0, 2]) for (const seed of [0, 1]) {
        const k = lineKey({ faction, tier, mood, night, stage, seed });
        keys.add(`${faction}:${k}`);
        assert.ok(pickLine(LINES, faction, k, seed).length > 0, `${faction} ${k}`);
      }
  assert.ok(keys.has('wardens:warn') && keys.has('wardens:hunted') && keys.has('heard:heard'));
  assert.equal(pickLine(LINES, 'nobody', 'day'), '');
  for (const f of FACTION_IDS) assert.ok(NOTES[f].worse && NOTES[f].better);
  assert.ok(RTXT.offer('FLESH').includes('FLESH') && TALK.tradeOffer('WIND', 'ore').includes('WIND'));
  assert.equal(dayIndex(DRIFT.DAY_H * 2.5), 2); assert.equal(dayIndex(NaN), 0);
  // forbidden words are real Unnamed words; Scribes never teach them
  for (const w of FORBIDDEN) assert.equal(LEXICON[w]?.voice, 'UNNAMED', w);
  assert.equal(forbiddenWord(() => false), FORBIDDEN[0]);
  assert.equal(forbiddenWord(() => true), null);
  const words = Object.keys(LEXICON);
  const known = new Set(['HUSH', 'WAKE']);
  for (let seed = 0; seed < 20; seed++) {
    const w = scribeWord(words, (x) => known.has(x), FORBIDDEN, seed);
    assert.ok(w && !FORBIDDEN.includes(w) && !known.has(w));
  }
  assert.equal(scribeWord(['FLESH', 'HUSH'], (x) => x === 'HUSH'), null);
  // payment: ore or metal first, else food; not enough of anything: null
  assert.deepEqual(tradePayment({ a: { kind: 'food', kg: 1 }, b: { kind: 'ore', kg: 0.6 } }), { id: 'b', kg: 0.5 });
  assert.deepEqual(tradePayment({ a: { kind: 'food', kg: 1 } }), { id: 'a', kg: 0.5 });
  assert.equal(tradePayment({ a: { kind: 'food', kg: 0.2 }, b: { kind: 'timber', kg: 9 } }), null);
  assert.deepEqual(foodToGive({ x: { kind: 'food', kg: 0.5 } }), { id: 'x', kg: 0.5 });
  assert.equal(foodToGive({}), null);
  assert.equal(wardenGift(true).id, 'arrows'); assert.equal(wardenGift(false).id, 'trail ration');
  const days = new Map();
  assert.ok(canTradeToday(days, 5, 3)); days.set(5, 3);
  assert.ok(!canTradeToday(days, 5, 3) && canTradeToday(days, 5, 4) && canTradeToday(days, 6, 3));
});

test('factions: save and load per planet, defensively', () => {
  const store = memStore();
  const s = new Standing().load('fp1', store);
  assert.equal(Standing.key('fp1'), 'planet-sim-factions-fp1');
  s.apply('kill_heard'); s.add('scribes', 33); s.stageSeen = 2; s.wardenGiftDay = 4; s.joined = true;
  s.queue.add('kill_folk', [{ uid: 3, faction: 'folk' }]);
  assert.ok(s.save(store));
  const t = new Standing().load('fp1', store);
  for (const f of FACTION_IDS) assert.ok(Math.abs(t.get(f) - s.get(f)) < 1e-3, f);
  assert.equal(t.stageSeen, 2); assert.equal(t.wardenGiftDay, 4); assert.equal(t.joined, true);
  assert.equal(t.queue.list.length, 1);
  // another planet starts fresh
  assert.equal(new Standing().load('fp2', store).get('scribes'), 0);
  // bad saved values: garbage, wrong version, out of range, wrong types
  store.setItem(Standing.key('bad'), '{not json');
  assert.equal(new Standing().load('bad', store).get('wardens'), 0);
  store.setItem(Standing.key('old'), JSON.stringify({ v: 999, s: { wardens: -90 } }));
  assert.equal(new Standing().load('old', store).get('wardens'), 0);
  store.setItem(Standing.key('odd'), JSON.stringify({ v: 1, s: { wardens: 'x', scribes: 500, heard: -1e9, folk: null }, stageSeen: 99, wardenGiftDay: 'q', joined: 'yes', queue: 'no' }));
  const o = new Standing().load('odd', store);
  assert.equal(o.get('wardens'), 0); assert.equal(o.get('scribes'), 100); assert.equal(o.get('heard'), -100); assert.equal(o.get('folk'), 0);
  assert.equal(o.stageSeen, 4); assert.equal(o.wardenGiftDay, -1); assert.equal(o.joined, false); assert.equal(o.queue.list.length, 0);
  assert.equal(o.fp, 'odd');
  // no storage at all
  assert.equal(new Standing().load('x', null).save(null), false);
});

test('factions: per-frame cost of the pure parts with 30 people', () => {
  const ids = ['warden', 'scribe', 'pilgrim', 'villager', 'scout', 'heard_cantor'];
  const agents = [];
  for (let i = 0; i < 30; i++) agents.push({ uid: i + 1, id: ids[i % ids.length], pos: P(Math.cos(i) * 40, Math.sin(i) * 40, i) });
  const s = new Standing();
  const recs = agents.map(() => newRecruit());
  const N = 2000;
  const t0 = performance.now();
  for (let k = 0; k < N; k++) {
    // what factions.js does each frame: every person's hostility and recruitment, the queue, the drift
    for (let i = 0; i < agents.length; i++) {
      const f = factionOf(agents[i].id);
      hostility(f, s.tier(f), { choirTier: 2, survival: true });
      if (f === 'heard') stepRecruit(recs[i], { dt: 1 / 60, dist: 40, tier: 2 });
    }
    if (k % 30 === 0) s.queue.add('hurt_folk', witnessesOf(agents, P(0), {}, 1));
    s.queue.step(1 / 60);
    s.drift(1 / 60 / 3600);
  }
  const ms = (performance.now() - t0) / N;
  console.log(`factions pure frame with 30 people: ${(ms * 1000).toFixed(1)} µs`);
  assert.ok(ms < 1, `${ms} ms per frame`);
});
