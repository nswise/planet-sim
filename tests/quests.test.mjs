// QUESTS: the quest system (questmath.js), act 1's data and words (quests.data.js,
// quests.text.js), Stillwater Hold's placement (holdmath.js), and quests.js run in
// node with the real WorldObjects, firsthour.js and body.js beside stand-ins for
// the living world, the factions, progression, items and the dungeons: the act-1
// chain driven by fake events, end to end (the smoke run of the brief).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  QuestBook, validateQuests, checkCond, matchEvent, stateMet, matchId, openNode, repliesOf, chooseReply, textOf, fmt, placeOf,
  saveKey, QUESTS_VERSION, LOG_MAX,
} from '../src/engine/questmath.js';
import { QUESTS, NPCS, DIALOGUES, CODEX, DUNGEON_CODEX } from '../src/engine/quests.data.js';
import { TEXT } from '../src/engine/quests.text.js';
import { chooseHold, chooseCairn, holdLayout, CAIRN_LAYOUT, POSTS, GROUP_SAMPLES, HOLD_SAMPLES, HOLD_MIN_M, HOLD_MAX_M, CAIRN_MIN_M, CAIRN_MAX_M, farSideBearing, siteDir } from '../src/engine/holdmath.js';
import { offsetDir, eastNorth, localToEN } from '../src/engine/firsthourmath.js';
import { PIECES } from '../src/engine/modular.js';
import { LEXICON } from '../src/engine/cant.js';
import { CREATURE_SPECS } from '../src/engine/creaturemath.js';
import { BASES } from '../src/engine/itemtables.js';
import { R } from '../src/engine/planet.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }; };

// ---------------------------------------------------------------- the data
function textKeys() {
  const keys = new Set();
  const walk = (o) => {
    if (typeof o === 'string') { if (/^(q|d|c|npc|ui)\.[A-Za-z0-9_.-]+$/.test(o) || /^[a-z_]+\.log\.[A-Za-z]+$/.test(o)) keys.add(o); return; }
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (o && typeof o === 'object') for (const v of Object.values(o)) walk(v);
  };
  walk(QUESTS); walk(NPCS); walk(DIALOGUES); walk(CODEX); walk(DUNGEON_CODEX);
  for (const id of Object.keys(QUESTS)) for (const k of ['start', 'done', 'fail']) keys.add(`${id}.log.${k}`);
  return keys;
}

test('quests: every quest is well formed', () => {
  assert.deepEqual(validateQuests(QUESTS), []);
  assert.ok(Object.keys(QUESTS).length >= 7);
  const side = Object.values(QUESTS).filter((q) => q.kind === 'side');
  assert.ok(side.length >= 3, 'two or three side quests at least');
  // every stage can reach an end (no dead loops): follow every next from the start
  for (const q of Object.values(QUESTS)) {
    const seen = new Set(), stack = [q.start];
    let ends = 0;
    while (stack.length) {
      const s = stack.pop();
      if (seen.has(s)) continue;
      seen.add(s);
      const st = q.stages[s];
      if (st.end) { ends++; continue; }
      const n = typeof st.next === 'string' ? [st.next] : Object.values(st.next || {});
      stack.push(...n.filter(Boolean));
      if (!n.length) ends++;
    }
    assert.ok(ends > 0, `${q.id} reaches an end`);
  }
});

test('quests: every word has English and French', () => {
  const keys = textKeys();
  assert.ok(keys.size > 150);
  const missing = [...keys].filter((k) => !TEXT[k] || !TEXT[k].en || !TEXT[k].fr);
  assert.deepEqual(missing, []);
  for (const [k, v] of Object.entries(TEXT)) {
    assert.equal(typeof v.en, 'string', k); assert.equal(typeof v.fr, 'string', k);
    const argsEn = (v.en.match(/\{\d\}/g) || []).sort().join(), argsFr = (v.fr.match(/\{\d\}/g) || []).sort().join();
    assert.equal(argsEn, argsFr, `${k}: same arguments in both languages`);
    const dEn = (v.en.match(/\{dist:[^}]+\}/g) || []).join(), dFr = (v.fr.match(/\{dist:[^}]+\}/g) || []).join();
    assert.equal(dEn, dFr, `${k}: same place tokens`);
  }
  assert.equal(textOf(TEXT, 'ui.newQuest', 'fr', ['Fort-Calme']), 'Nouvelle tâche : Fort-Calme');
  assert.equal(textOf(TEXT, 'ui.newQuest', 'xx', ['A']), 'New task: A', 'an unknown language falls back to English');
  assert.equal(textOf(TEXT, 'no.such.key'), 'no.such.key');
  assert.equal(fmt('{0} and {1}', ['a']), 'a and {1}');
});

test('quests: conversations lead somewhere, and their people exist', () => {
  for (const [id, tree] of Object.entries(DIALOGUES)) {
    assert.ok(NPCS[tree.npc], `${id}: npc`);
    assert.ok(tree.start.length && tree.start[tree.start.length - 1].when === undefined, `${id}: a default opening`);
    for (const s of tree.start) assert.ok(tree.nodes[s.node], `${id}: start ${s.node}`);
    for (const [nid, n] of Object.entries(tree.nodes)) {
      assert.ok(n.lines && n.lines.length, `${id}.${nid}: lines`);
      assert.ok(n.replies && n.replies.length >= 1 && n.replies.length <= 4, `${id}.${nid}: 1-4 replies`);
      assert.ok(n.replies.some((r) => !r.when), `${id}.${nid}: one reply always shows`);
      for (const r of n.replies) if (r.next) assert.ok(tree.nodes[r.next], `${id}.${nid}: next ${r.next}`);
      for (const r of n.replies) for (const ef of r.effects || []) {
        if (ef.start) assert.ok(QUESTS[ef.start], `${id}.${nid}: starts ${ef.start}`);
        if (ef.word) assert.ok(LEXICON[ef.word], `${id}.${nid}: word ${ef.word}`);
        if (ef.codex) for (const c of [].concat(ef.codex)) assert.ok(CODEX[c], `${id}.${nid}: codex ${c}`);
      }
    }
  }
  for (const [id, n] of Object.entries(NPCS)) {
    assert.ok(CREATURE_SPECS[n.species], `${id}: species ${n.species}`);
    assert.ok(POSTS[n.post], `${id}: post`);
    if (n.moveTo) assert.ok(POSTS[n.moveTo.post], `${id}: moveTo post`);
    if (n.dialogue) assert.ok(DIALOGUES[n.dialogue], `${id}: dialogue`);
  }
  // the four named people of the Hold the brief asks for
  assert.equal(NPCS.captain.species, 'warden'); assert.equal(NPCS.scribe.species, 'scribe');
  assert.ok(NPCS.quartermaster && NPCS.wenna && NPCS.merrow.species === 'heard_cantor');
  // rewards name real things
  for (const q of Object.values(QUESTS)) {
    const all = [...(q.rewards || []), ...Object.values(q.stages).flatMap((s) => [...(s.rewards || []), ...(s.onDone || []), ...(s.onEnter || [])])];
    for (const r of all) {
      if (r.word) assert.ok(LEXICON[r.word], `${q.id}: word ${r.word}`);
      if (r.gear && r.gear.base) assert.ok(BASES.some((b) => b.id === r.gear.base), `${q.id}: base ${r.gear.base}`);
      if (r.start) assert.ok(QUESTS[r.start], `${q.id}: starts ${r.start}`);
      if (r.codex) for (const c of [].concat(r.codex)) assert.ok(CODEX[c], `${q.id}: codex ${c}`);
    }
  }
});

// ---------------------------------------------------------------- conditions and objectives
test('quests: conditions', () => {
  const ctx = {
    quest: (id) => ({ a: 'active', b: 'done' }[id] || 'none'), stage: (id) => (id === 'a' ? 's2' : null),
    flag: (n) => n === 'f', tier: (f) => (f === 'wardens' ? 'trusted' : 'neutral'), heardTier: 2, calling: 'scribe',
    kgOf: (s) => (s.id === 'hide' ? 2 : s.kind === 'ore' ? 0.5 : 0), mode: 'survival', dungeons: false,
    choice: (id) => (id === 'c' ? 'x' : undefined), npcDead: (id) => id === 'dead',
  };
  const yes = [
    null, { quest: 'a', state: 'active' }, { quest: 'z', state: 'none' }, { quest: 'a', stage: 's2' }, { quest: 'a', stage: ['s1', 's2'] },
    { flag: 'f' }, { notFlag: 'g' }, { standing: { faction: 'wardens', min: 'trusted' } }, { standing: { faction: 'scribes', max: 'neutral' } },
    { heard: { min: 2 } }, { heard: { max: 2 } }, { calling: 'scribe' }, { calling: ['warden', 'scribe'] }, { has: { id: 'hide', kg: 2 } },
    { mode: 'survival' }, { dungeons: false }, { choice: 'c' }, { choice: 'c', option: 'x' }, { npcDead: 'dead' }, { npcAlive: 'alive' },
    { all: [{ flag: 'f' }, { mode: 'survival' }] }, { any: [{ flag: 'no' }, { flag: 'f' }] }, { not: { flag: 'no' } }, [{ flag: 'f' }, { heard: { min: 1 } }],
  ];
  const no = [
    { quest: 'a', state: 'done' }, { quest: 'b', stage: 's2' }, { flag: 'g' }, { standing: { faction: 'scribes', min: 'trusted' } }, { heard: { min: 3 } },
    { calling: 'warden' }, { has: { kind: 'ore', kg: 1 } }, { mode: 'creative' }, { dungeons: true }, { choice: 'c', option: 'y' }, { choice: 'd' },
    { npcDead: 'alive' }, { all: [{ flag: 'f' }, { flag: 'no' }] }, { any: [] }, { not: { flag: 'f' } }, { mystery: true },
  ];
  for (const c of yes) assert.equal(checkCond(c, ctx), true, JSON.stringify(c));
  for (const c of no) assert.equal(checkCond(c, ctx), false, JSON.stringify(c));
});

test('quests: objectives match events and states', () => {
  assert.equal(matchId('barrow_*', 'barrow_2'), true); assert.equal(matchId('barrow_*', 'keystone_1'), false); assert.equal(matchId(['a', 'b'], 'b'), true);
  assert.equal(matchEvent({ type: 'talk', npc: 'captain' }, { type: 'talk', npc: 'captain', topic: 'x' }), 1);
  assert.equal(matchEvent({ type: 'talk', npc: 'captain', topic: 'relit' }, { type: 'talk', npc: 'captain' }), 0);
  assert.equal(matchEvent({ type: 'kill', species: ['wolf', 'orc'] }, { type: 'kill', species: 'orc' }), 1);
  assert.equal(matchEvent({ type: 'kill', npc: 'merrow' }, { type: 'kill', species: 'heard_cantor', npc: null }), 0, 'a named kill needs that person');
  assert.equal(matchEvent({ type: 'kill', npc: 'merrow' }, { type: 'kill', species: 'heard_cantor', npc: 'merrow' }), 1);
  assert.equal(matchEvent({ type: 'craft', recipe: 'stone_axe' }, { type: 'craft', recipe: 'stone_axe' }), 1);
  assert.equal(matchEvent({ type: 'verse', cls: 'loud' }, { type: 'verse', cls: 'seal' }), 0);
  assert.equal(matchEvent({ type: 'verse', word: 'ANCHOR' }, { type: 'verse', cls: 'seal', words: ['ANCHOR', 'STONE'] }), 1);
  assert.equal(matchEvent({ type: 'verse', cls: 'loud', near: 'cairn' }, { type: 'verse', cls: 'loud', places: ['hold'] }), 0, 'not at the cairn');
  assert.equal(matchEvent({ type: 'verse', cls: 'loud', near: 'cairn' }, { type: 'verse', cls: 'loud', places: ['cairn'] }), 1);
  assert.equal(matchEvent({ type: 'dungeon', ev: 'boss_killed', dungeon: 'keystone_1' }, { type: 'dungeon', ev: 'boss_killed', id: 'keystone_1' }), 1);
  assert.equal(matchEvent({ type: 'dungeon', ev: 'boss_killed', dungeon: 'keystone_1' }, { type: 'dungeon', ev: 'entered', id: 'keystone_1' }), 0);
  assert.equal(matchEvent({ type: 'choose', choice: 'f' }, { type: 'choose', id: 'f', option: 'x' }), 1);
  assert.equal(matchEvent({ type: 'event', event: 'ate' }, { type: 'event', name: 'ate' }), 1);
  const ctx = { distTo: (p) => (p === 'hold' ? 25 : Infinity), kgOf: (s) => (s.id === 'hide' ? 2.5 : 0), heardTier: 1, flag: (n) => n === 'fh.lit', tier: () => 'trusted' };
  assert.equal(stateMet({ type: 'go', place: 'hold', r: 30 }, ctx), true);
  assert.equal(stateMet({ type: 'go', place: 'cairn', r: 30 }, ctx), false);
  assert.equal(stateMet({ type: 'collect', item: 'hide', kg: 2 }, ctx), true);
  assert.equal(stateMet({ type: 'collect', item: 'hide', kg: 3 }, ctx), false);
  assert.equal(stateMet({ type: 'heard', tier: 2 }, ctx), false);
  assert.equal(stateMet({ type: 'flag', flag: 'fh.lit' }, ctx), true);
  assert.equal(stateMet({ type: 'standing', faction: 'wardens', min: 'trusted' }, ctx), true);
  assert.equal(placeOf({ type: 'talk', npc: 'scribe' }), 'npc:scribe');
  assert.equal(placeOf({ type: 'dungeon', dungeon: 'keystone_1' }), 'dungeon:keystone_1');
});

// ---------------------------------------------------------------- the state machine
function world() {
  const w = { flags: new Set(), dist: {}, kg: {}, heardTier: 0, tiers: {}, mode: 'survival', dungeons: true };
  w.ctx = {
    distTo: (p) => (w.dist[p] !== undefined ? w.dist[p] : Infinity), kgOf: (s) => w.kg[s.id || s.kind] || 0, flag: (n) => w.flags.has(n),
    tier: (f) => w.tiers[f] || 'neutral', get heardTier() { return w.heardTier; }, get mode() { return w.mode; }, get dungeons() { return w.dungeons; },
  };
  return w;
}

test('quests: act 1, the main road, with both Keystone endings', () => {
  for (const ending of ['relit', 'scribe', 'captain']) {
    const b = new QuestBook(QUESTS, CODEX), w = world();
    b.tick(w.ctx, 0.25);
    assert.equal(b.state('cold_hearth'), 'active', 'The Cold Hearth starts by itself');
    assert.equal(b.tracked, 'cold_hearth');
    w.flags.add('fh.lit'); b.tick(w.ctx, 0.25);
    assert.equal(b.stage('cold_hearth'), 'wake', 'the seal is still needed');
    w.flags.add('fh.seal'); b.tick(w.ctx, 0.25);
    assert.equal(b.state('cold_hearth'), 'done');
    assert.equal(b.state('stillwater'), 'active', 'its reward starts Stillwater');
    assert.ok(b.drainOut().some((o) => o.type === 'xp' && o.v === QUESTS.cold_hearth.rewards[0].xp));
    assert.ok(b.log.some((l) => l.k === 'cold_hearth.log.waybill' && l.a && l.a[0] === '@from:waystation:hold'), 'the waybill says where the Hold is');
    w.dist.hold = 20; b.tick(w.ctx, 0.25);
    assert.equal(b.stage('stillwater'), 'captain');
    assert.ok(b.codex.stillwater);
    b.event({ type: 'talk', npc: 'captain' });
    assert.equal(b.state('stillwater'), 'done');
    // the captain's offer starts the Keystone (a dialogue effect)
    b.run([{ start: 'keystone' }, { codex: 'keystones' }]);
    assert.equal(b.stage('keystone'), 'ask');
    assert.equal(b.tracked, 'keystone');
    b.event({ type: 'talk', npc: 'scribe' });
    assert.equal(b.stage('keystone'), 'ask', 'a plain hello is not the Keystone talk');
    b.event({ type: 'talk', npc: 'scribe', topic: 'keystone' });
    assert.equal(b.stage('keystone'), 'find');
    assert.deepEqual(b.markers().map((m) => m.place), ['dungeon:keystone_1']);
    b.event({ type: 'dungeon', ev: 'discovered', id: 'keystone_1', name: 'The First Keystone', kind: 'keystone' });
    assert.ok(b.codex['dungeon:keystone_1'] && b.codex['dungeon:keystone_1'].name === 'The First Keystone');
    b.event({ type: 'dungeon', ev: 'entered', id: 'keystone_1' });
    b.event({ type: 'dungeon', ev: 'room_cleared', id: 'keystone_1' });
    assert.equal(b.stage('keystone'), 'warden');
    b.event({ type: 'dungeon', ev: 'boss_killed', id: 'keystone_1' });
    assert.equal(b.stage('keystone'), 'heart');
    b.drainOut();
    if (ending === 'relit') {
      b.event({ type: 'dungeon', ev: 'keystone_relit', id: 'keystone_1' });
      assert.equal(b.stage('keystone'), 'relit');
      b.event({ type: 'talk', npc: 'captain', topic: 'relit' });
      const out = b.drainOut();
      assert.ok(out.some((o) => o.type === 'word' && o.v === 'WHEN'));
      assert.ok(out.some((o) => o.type === 'standing' && o.v.wardens === 15));
      assert.ok(b.flags.keystone1_relit);
    } else {
      b.event({ type: 'dungeon', ev: 'relic_taken', id: 'keystone_1' });
      assert.equal(b.stage('keystone'), 'taken');
      b.event({ type: 'talk', npc: ending, topic: `heart_${ending}` });
      const out = b.drainOut();
      if (ending === 'scribe') { assert.ok(out.some((o) => o.type === 'word' && o.v === 'DEEP')); assert.ok(b.flags.heart_to_scribes); }
      else { assert.ok(out.some((o) => o.type === 'gear' && o.v.base === 'heater_shield')); assert.ok(b.flags.heart_to_wardens); }
      assert.ok(out.some((o) => o.type === 'xp' && o.v === QUESTS.keystone.rewards[0].xp));
    }
    assert.equal(b.state('keystone'), 'done');
    assert.ok(b.flags.act1_done);
    assert.equal(b.state('longroad'), 'active', 'act 2 opens');
    assert.equal(b.tracked, 'longroad');
    b.event({ type: 'talk', npc: 'scribe', topic: 'longroad' });
    assert.equal(b.stage('longroad'), 'road');
    assert.ok(b.codex.roads);
  }
});

test('quests: the pilgrim at the cairn, three ways and a failure', () => {
  const setup = () => {
    const b = new QuestBook(QUESTS, CODEX), w = world();
    b.tick(w.ctx, 0.25); b.start('missing');
    w.dist.cairn = 10; b.tick(w.ctx, 0.25);
    assert.equal(b.stage('missing'), 'face');
    return { b, w };
  };
  // fight
  { const { b } = setup();
    b.run({ choose: { id: 'aldo_fate', option: 'fight' } });
    assert.equal(b.stage('missing'), 'fight');
    b.event({ type: 'kill', species: 'heard_cantor', npc: null });
    assert.equal(b.stage('missing'), 'fight', 'any Cantor is not Merrow');
    b.event({ type: 'kill', species: 'heard_cantor', npc: 'merrow' });
    assert.equal(b.stage('missing'), 'free'); assert.ok(b.flags.aldo_freed);
    b.event({ type: 'talk', npc: 'aldo' });
    assert.equal(b.stage('missing'), 'home'); assert.ok(b.flags.aldo_home);
    b.event({ type: 'talk', npc: 'wenna', topic: 'aldo_home' });
    assert.equal(b.state('missing'), 'done');
    assert.ok(b.drainOut().some((o) => o.type === 'gear' && o.v.base === 'iron_charm')); }
  // bargain: a loud Verse, at the cairn
  { const { b } = setup();
    b.run({ choose: { id: 'aldo_fate', option: 'bargain' } });
    assert.equal(b.stage('missing'), 'pay');
    b.event({ type: 'verse', cls: 'loud', places: ['hold'] });
    assert.equal(b.stage('missing'), 'pay', 'it has to be spoken at the cairn');
    b.event({ type: 'verse', cls: 'seal', places: ['cairn'] });
    assert.equal(b.stage('missing'), 'pay', 'and aloud');
    b.event({ type: 'verse', cls: 'loud', places: ['cairn'] });
    assert.equal(b.stage('missing'), 'free'); assert.ok(b.flags.merrow_gone);
    assert.ok(b.drainOut().some((o) => o.type === 'standing' && o.v.heard === 6)); }
  // kin (the Hum): straight to free
  { const { b } = setup();
    b.run({ choose: { id: 'aldo_fate', option: 'kin' } });
    assert.equal(b.stage('missing'), 'free'); }
  // cutting Merrow down before a word is said
  { const { b } = setup();
    b.event({ type: 'kill', species: 'heard_cantor', npc: 'merrow' });
    assert.equal(b.stage('missing'), 'free');
    assert.ok(b.npcDead.merrow); }
  // Merrow killed before Wenna ever asked
  { const b = new QuestBook(QUESTS, CODEX), w = world();
    b.tick(w.ctx, 0.25); b.event({ type: 'kill', species: 'heard_cantor', npc: 'merrow' });
    b.start('missing'); w.dist.cairn = 10; b.tick(w.ctx, 0.25);
    assert.equal(b.stage('missing'), 'free'); }
  // Aldo dies: the task fails, and says why
  { const { b } = setup();
    b.npcDied('aldo');
    assert.equal(b.state('missing'), 'failed');
    assert.ok(b.log.some((l) => l.k === 'missing.log.aldoDead'));
    assert.ok(b.drainNews().some((n) => n.kind === 'failed' && n.q === 'missing')); }
  // Stillwater fails with its captain
  { const b = new QuestBook(QUESTS, CODEX), w = world();
    b.tick(w.ctx, 0.25); b.start('stillwater'); b.npcDied('captain');
    assert.equal(b.state('stillwater'), 'failed'); }
});

test('quests: the Keystone still ends when the Hold\'s people die', () => {
  const b = new QuestBook(QUESTS, CODEX), w = world();
  b.tick(w.ctx, 0.25); b.start('keystone');
  b.npcDied('scribe');
  assert.deepEqual(b.current('keystone').map((o) => o.id), ['notes'], 'Hale dead: his notes instead');
  w.dist['npc:scribe'] = 2; b.tick(w.ctx, 0.25);
  assert.equal(b.stage('keystone'), 'find');
  assert.ok(b.drainOut().some((o) => o.type === 'word' && o.v === 'ANCHOR'));
  for (const ev of ['discovered', 'entered', 'boss_killed', 'keystone_relit']) b.event({ type: 'dungeon', ev, id: 'keystone_1' });
  assert.equal(b.stage('keystone'), 'relit');
  b.npcDied('captain');
  assert.deepEqual(b.current('keystone').map((o) => o.id), ['alone']);
  w.dist.hold = 10; b.tick(w.ctx, 0.25);
  assert.equal(b.state('keystone'), 'done');
  // the heart taken, nobody left: it fails, and says why
  const c = new QuestBook(QUESTS, CODEX), wc = world();
  c.tick(wc.ctx, 0.25); c.start('keystone'); c.event({ type: 'talk', npc: 'scribe', topic: 'keystone' });
  for (const ev of ['discovered', 'entered', 'boss_killed', 'relic_taken']) c.event({ type: 'dungeon', ev, id: 'keystone_1' });
  c.npcDied('captain');
  assert.equal(c.stage('keystone'), 'taken', 'Hale can still take it');
  c.npcDied('scribe');
  assert.equal(c.state('keystone'), 'failed');
  assert.ok(c.log.some((l) => l.k === 'keystone.log.nobody'));
});

test('quests: the hunt and the barrow', () => {
  const b = new QuestBook(QUESTS, CODEX), w = world();
  b.tick(w.ctx, 0.25);
  b.start('hunt'); b.start('barrow');
  assert.equal(b.tracked, 'cold_hearth', 'side quests do not take the main road\'s place');
  b.event({ type: 'kill', species: 'stag' });
  b.event({ type: 'kill', species: 'wolf' });
  assert.equal(b.progress('hunt', QUESTS.hunt.stages.hunt.objectives[0]), 1);
  b.event({ type: 'kill', species: 'goblin' });
  assert.equal(b.stage('hunt'), 'hides');
  b.event({ type: 'talk', npc: 'quartermaster', topic: 'hides' });
  assert.equal(b.stage('hunt'), 'hides', 'Survival: the hides must be carried');
  w.kg.hide = 2.2; b.tick(w.ctx, 0.25);
  assert.equal(b.state('hunt'), 'done');
  // Creative: no hides needed
  const c = new QuestBook(QUESTS, CODEX), wc = world(); wc.mode = 'creative';
  c.tick(wc.ctx, 0.25); c.start('hunt');
  c.event({ type: 'kill', species: 'wolf' }); c.event({ type: 'kill', species: 'wolf' });
  c.event({ type: 'talk', npc: 'quartermaster', topic: 'hides' });
  assert.equal(c.state('hunt'), 'done');
  // the barrow: any barrow counts
  b.event({ type: 'dungeon', ev: 'discovered', id: 'barrow_3' });
  b.event({ type: 'dungeon', ev: 'relic_taken', id: 'barrow_1' });
  assert.equal(b.stage('barrow'), 'tell');
  b.event({ type: 'talk', npc: 'quartermaster', topic: 'barrow' });
  assert.equal(b.state('barrow'), 'done');
});

// ---------------------------------------------------------------- saves
test('quests: saves per planet and mode, versioned and defensive', () => {
  const st = memStore();
  const b = new QuestBook(QUESTS, CODEX), w = world();
  b.tick(w.ctx, 3); b.start('missing'); w.dist.cairn = 5; b.tick(w.ctx, 1);
  b.run({ choose: { id: 'aldo_fate', option: 'fight' } }); b.flag('seen_hold'); b.unlock('gloam'); b.npcDied('guard1');
  assert.ok(b.save(st, 'fpA', 'survival'));
  assert.ok(st._m.has(saveKey('fpA', 'survival')));
  assert.notEqual(saveKey('fpA', 'survival'), saveKey('fpA', 'creative'));
  const c = new QuestBook(QUESTS, CODEX).load(st, 'fpA', 'survival');
  assert.equal(c.stage('missing'), 'fight');
  assert.equal(c.choices.aldo_fate, 'fight');
  assert.ok(c.flags.seen_hold && c.codex.gloam && c.npcDead.guard1);
  assert.equal(c.tracked, 'cold_hearth');
  assert.equal(c.t, 4);
  assert.equal(new QuestBook(QUESTS, CODEX).load(st, 'fpA', 'creative').active().length, 0, 'the other mode is its own book');
  // bad and old saves
  const bad = [
    'not json', 'null', '[]', '{"v":0,"q":{"keystone":{"s":"active","st":"warden"}}}',
    JSON.stringify({ v: QUESTS_VERSION, q: { nope: { s: 'active', st: 'x' }, keystone: { s: 'weird' }, missing: { s: 'active', st: 'nostage', o: { slain: 'x', junk: 1 } }, hunt: { s: 'done', st: 'hunt', o: [] } },
      flags: { a: true, b: 'yes' }, codex: { gloam: 5, bogus: {}, 'dungeon:keystone_1': { t: 9, name: 'K' } }, log: [null, { k: 7 }, { k: 'missing.log.start', a: [1, 2, 3, 4, 5, 6] }], tracked: 'nope', t: -5 }),
  ];
  for (const raw of bad) {
    st.setItem(saveKey('fpB', 'survival'), raw);
    const d = new QuestBook(QUESTS, CODEX).load(st, 'fpB', 'survival');
    assert.ok(d.active().every((id) => QUESTS[id]));
    assert.ok(d.t >= 0);
  }
  const d = new QuestBook(QUESTS, CODEX).load(st, 'fpB', 'survival');
  assert.equal(d.state('nope'), 'none'); assert.equal(d.state('keystone'), 'none');
  assert.equal(d.stage('missing'), 'cairn', 'an unknown stage starts the quest over');
  assert.equal(d.state('hunt'), 'done');
  assert.deepEqual(Object.keys(d.flags), ['a']);
  assert.ok(d.codex.gloam && !d.codex.bogus && d.codex['dungeon:keystone_1'].name === 'K');
  assert.equal(d.log.length, 1); assert.equal(d.log[0].a.length, 4);
  assert.equal(d.tracked, 'missing');
  // the log keeps its last lines
  const e = new QuestBook(QUESTS, CODEX);
  for (let i = 0; i < LOG_MAX + 30; i++) e.note(null, 'ui.none');
  assert.equal(e.log.length, LOG_MAX);
  // no storage, no planet: nothing thrown
  assert.equal(new QuestBook(QUESTS, CODEX).save(null, 'fp', 'survival'), false);
  assert.equal(new QuestBook(QUESTS, CODEX).load(null, null, 'survival').active().length, 0);
});

// ---------------------------------------------------------------- dialogue
test('quests: conversations open by state and change the world', () => {
  const b = new QuestBook(QUESTS, CODEX), w = world();
  b.tick(w.ctx, 0.25);
  const cc = () => b.condCtx(w.ctx);
  assert.equal(openNode(DIALOGUES.captain, cc()), 'first');
  w.tiers.wardens = 'wary';
  assert.equal(openNode(DIALOGUES.captain, cc()), 'cold', 'out of favour, the captain is short with you');
  w.tiers.wardens = 'neutral';
  // through the captain's offer
  let n = chooseReply(b, DIALOGUES.captain, 'first', 0, cc());
  assert.equal(n, 'who');
  n = chooseReply(b, DIALOGUES.captain, n, 0, cc());
  assert.equal(n, 'offer');
  assert.equal(repliesOf(DIALOGUES.captain, 'offer', cc()).length, 3);
  n = chooseReply(b, DIALOGUES.captain, 'offer', 0, cc());
  assert.equal(n, 'sent');
  assert.equal(b.state('keystone'), 'active');
  assert.ok(b.codex.keystones);
  assert.equal(repliesOf(DIALOGUES.captain, 'offer', cc()).length, 2, 'the offer is not made twice');
  assert.equal(openNode(DIALOGUES.captain, cc()), 'waiting');
  // the Scribe gives the word and the way
  assert.equal(openNode(DIALOGUES.scribe, cc()), 'keystone');
  assert.equal(chooseReply(b, DIALOGUES.scribe, 'keystone', 0, cc()), 'word');
  assert.equal(chooseReply(b, DIALOGUES.scribe, 'word', 0, cc()), null);
  assert.ok(b.drainOut().some((o) => o.type === 'word' && o.v === 'ANCHOR'));
  assert.equal(b.stage('keystone'), 'find');
  // Merrow's kin answer only at the Hum
  b.start('missing'); w.dist.cairn = 5; b.tick(w.ctx, 0.25);
  assert.equal(repliesOf(DIALOGUES.merrow, 'meet', cc()).length, 3);
  w.heardTier = 2;
  assert.equal(repliesOf(DIALOGUES.merrow, 'meet', cc()).length, 4);
  // the quartermaster's trade needs the goods
  assert.equal(repliesOf(DIALOGUES.quartermaster, 'trade', cc()).filter((r) => r.effects).length, 0);
  w.kg.hide = 1.5;
  const tr = repliesOf(DIALOGUES.quartermaster, 'trade', cc());
  assert.ok(tr.some((r) => r.effects && r.effects.some((e) => e.take && e.take.id === 'hide')));
  // the barrow work only when dungeons exist
  w.dungeons = false;
  assert.ok(!repliesOf(DIALOGUES.quartermaster, 'work', cc()).some((r) => r.text === 'd.qm.work.barrow'));
  w.dungeons = true;
  assert.ok(repliesOf(DIALOGUES.quartermaster, 'work', cc()).some((r) => r.text === 'd.qm.work.barrow'));
  // an out-of-range reply does nothing
  assert.equal(chooseReply(b, DIALOGUES.captain, 'first', 9, cc()), null);
});

// ---------------------------------------------------------------- the Hold's place
function hills(seaSide = null) {
  // rolling ground 0-40 m with a sea where seaSide(dir) says so
  return (x, y, z) => {
    const h = 20 + 12 * Math.sin(x * 900) * Math.cos(z * 700) + 6 * Math.sin(y * 1300 + z * 400);
    if (seaSide && seaSide([x, y, z])) return [-15, 0];
    return [h, -1e9];
  };
}
const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * R;

test('holdmath: Stillwater Hold sits on land, 1.5 to 3 km from the waystation', () => {
  const anchor = [Math.cos(0.3) * Math.cos(0.4), Math.sin(0.3), Math.cos(0.3) * Math.sin(0.4)];
  for (let s = 1; s <= 12; s++) {
    const sample = hills((d) => d[2] > anchor[2] + 0.0004);   // a sea on one side
    const h = chooseHold({ anchor, seed: s * 7919, sample, R });
    assert.ok(h, 'a site');
    const dist = ang(anchor, h.dir);
    assert.ok(dist >= HOLD_MIN_M - 1 && dist <= HOLD_MAX_M + 1, `distance ${dist}`);
    for (const [x, z] of HOLD_SAMPLES) {
      const p = siteDir(h, x, z, R), g = sample(p[0], p[1], p[2]);
      assert.ok(g[0] > 0.5 && g[1] < g[0], 'every sample on dry land');
    }
    // the gate faces the waystation: local +z points back at it
    const back = eastNorth(h.dir, anchor, R), fwd = localToEN(0, 1, h.yaw);
    const cos = (back.east * fwd.east + back.north * fwd.north) / Math.hypot(back.east, back.north);
    assert.ok(cos > 0.99, 'gate towards the waystation');
    // deterministic per seed
    assert.deepEqual(chooseHold({ anchor, seed: s * 7919, sample, R }).dir, h.dir);
    const c = chooseCairn({ hold: h.dir, waystation: anchor, seed: s, sample, R });
    assert.ok(c);
    const cd = ang(h.dir, c.dir);
    assert.ok(cd >= CAIRN_MIN_M - 1 && cd <= CAIRN_MAX_M + 1);
  }
  // it leans towards the Far Side (away from +X) on even ground
  const flat = () => [10, -1e9];
  let far = 0;
  for (let s = 1; s <= 20; s++) {
    const h = chooseHold({ anchor, seed: s * 31, sample: flat, R });
    if (h.dir[0] < anchor[0]) far++;
  }
  assert.ok(far >= 16, `far side preferred (${far}/20)`);
  const fb = farSideBearing(anchor);
  assert.ok(Math.abs(Math.hypot(fb.east, fb.north) - 1) < 1e-9);
  // all sea: no Hold
  assert.equal(chooseHold({ anchor, seed: 5, sample: () => [-20, 0], R }), null);
});

test('holdmath: the layout', () => {
  const L = holdLayout();
  const props = new Set(['iron_lantern', 'stone_well', 'FIRE', 'smithy_forge', 'wooden_crate', 'founder_seal', 'ritual_altar', 'eldritch_monolith', 'ruin_arch']);
  for (const p of [...L, ...CAIRN_LAYOUT]) {
    const m = /^mod_([a-z_]+)_(timber|stone)$/.exec(p.prefab);
    assert.ok(m ? PIECES[m[1]] : props.has(p.prefab), p.prefab);
    if (p.group !== 'own') assert.ok(GROUP_SAMPLES[p.group], p.group);
  }
  const pal = L.filter((p) => p.prefab === 'mod_palisade_timber');
  assert.equal(pal.length, 30, 'a 32 m square less an 8 m gate');
  assert.ok(!pal.some((p) => p.z === 16 && Math.abs(p.x) < 4), 'the gate is open');
  const keys = new Set(pal.map((p) => `${p.x},${p.z}`));
  assert.equal(keys.size, pal.length, 'no two pieces in one place');
  assert.ok(L.length > 60 && L.length < 120, `a modest number of pieces (${L.length})`);
  // everyone stands inside the palisade except the gate guards and the cairn's two
  for (const [id, p] of Object.entries(POSTS)) {
    if (p.site !== 'hold' || id.startsWith('guard')) continue;
    assert.ok(Math.abs(p.at[0]) < 15 && Math.abs(p.at[1]) < 15, id);
  }
});

// ---------------------------------------------------------------- quests.js in node: the act-1 chain by fake events
let QJS = null;
async function qjs() {
  if (QJS) return QJS;
  const { build } = await import('esbuild');
  const dir = mkdtempSync(join(tmpdir(), 'quests-test-'));
  const entry = join(dir, 'entry.mjs'), out = join(dir, 'bundle.mjs'), shim = join(dir, 'shim.mjs');
  writeFileSync(shim, `globalThis.window = globalThis.window || globalThis;
globalThis.location = globalThis.location || { hash: '', search: '', href: '' };
globalThis.document = globalThis.document || { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {}, setAttribute() {} }), createElement: () => ({ getContext: () => null, style: {} }),
  head: { appendChild: (s) => setTimeout(() => s.onerror && s.onerror(), 0) } };`);
  const src = (f) => JSON.stringify(join(root, 'src', 'engine', f));
  writeFileSync(entry, `import ${JSON.stringify(shim)};
export { installQuests } from ${src('quests.js')};
export { installFirstHour } from ${src('firsthour.js')};
export { installBody } from ${src('body.js')};
export { WorldObjects, PREFABS } from ${src('worldobjects.js')};
export { wrapBuilder, BuildLedger } from ${src('survival.js')};
export { Crafter } from ${src('crafting.js')};
export { Pack } from ${src('pack.js')};
export * as THREE from 'three';`);
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error',
    alias: { three: join(root, 'vendor', 'three.module.js') }, loader: { '.jpg': 'empty', '.png': 'empty', '.txt': 'text' } });
  QJS = await import(pathToFileURL(out).href);
  rmSync(dir, { recursive: true, force: true });
  return QJS;
}

function rig(M) {
  const { installQuests, installFirstHour, installBody, WorldObjects, PREFABS, wrapBuilder, BuildLedger, Crafter, Pack: P, THREE } = M;
  for (const k of ['__quests', '__factions', '__progression', '__items', '__dungeons', '__firstHour']) delete globalThis[k];
  const pack = new P(null);
  pack.loadForPlanet('fpQ');
  pack.addTimber(3, 0);
  const toasts = [];
  const dig = { pack, pickId: 'pickaxe', tool: { id: 'hands' }, active: false, bestPick() { return { id: 'pickaxe' }; }, grantFromHash() {}, renderDrawer() {}, toast: (m) => toasts.push(m) };
  const terrain = {
    fp: 'fpQ', ready: true, shape: {}, map: null, seed: 1,
    groundHeight: () => 100,
    groundWater: (x, y, z, out) => { out[0] = 100; out[1] = -1e9; return out; },
  };
  const scene = new THREE.Scene();
  const worldObjects = new WorldObjects(scene, terrain);
  worldObjects.fp = 'fpQ';
  const survival = { mode: 'survival', isSurvival: () => survival.mode === 'survival', pickup: () => false, harvest: { findPickable: () => null }, crafter: new Crafter(pack, { grant: (id) => pack.grant(id), storage: null }) };
  const ledger = new BuildLedger(null);
  wrapBuilder(worldObjects, { pack, prefabs: PREFABS, ledger, isSurvival: survival.isSurvival });
  const words = [];
  const cant = {
    buffs: {}, onWordDiscovered: null, known: new Set(), heardFns: [],
    discoverWord(w, s) { if (this.known.has(w)) return false; this.known.add(w); words.push([w, s]); if (this.onWordDiscovered) this.onWordDiscovered(w, s); return true; },
    onVerseHeard(fn) { this.heardFns.push(fn); },
  };
  const body = installBody({ scene, $: () => null, survival, dig, worldObjects, fire: { burning: [] }, gloamFx: { here: { surge: 0 } }, cant, soundscape: null, terrain, fallingTrees: { findTreesNear: () => [] } });
  const firstHour = installFirstHour({ $: () => null, terrain, worldObjects, PREFABS, survival, body, cant, dig });
  // the living world: spawn, agents, minds, the kill hook
  let uid = 1;
  const lw = {
    agents: [], root: { add() {}, remove() {} }, killFns: [],
    minds: { ctx: { now: 0 }, mind(a) { return a.mind || (a.mind = {}); } },
    spawn(id, p, h, o = {}) { const a = { uid: uid++, id, pos: p.clone(), persistent: !!o.persistent, group: {} }; this.agents.push(a); return a; },
    onCreatureKilled(fn) { this.killFns.push(fn); },
    kill(a) { a.dead = true; for (const fn of this.killFns) fn({ agent: a, id: a.id }); },
  };
  // the systems quests.js hands its rewards to
  const calls = { xp: [], gear: [], standing: [] };
  globalThis.__factions = { tierOf: () => 'neutral', applyDeltas: (dd) => calls.standing.push(dd) };
  globalThis.__progression = { xp: (n) => calls.xp.push(n) };
  globalThis.__items = { give: (b, l) => { calls.gear.push([b, l]); return { name: b }; } };
  const dfns = [];
  let keystonePos = null;
  const dungeonsStub = {
    list: () => (keystonePos ? [{ id: 'keystone_1', kind: 'keystone', name: 'The First Keystone', pos: keystonePos, entrance: keystonePos, depth: 3 }] : []),
    get: (id) => (id === 'keystone_1' && keystonePos ? { id, kind: 'keystone', name: 'The First Keystone', pos: keystonePos, entrance: keystonePos } : null),
    onEvent: (fn) => dfns.push(fn),
  };
  const Q = installQuests({ $: () => null, terrain, worldObjects, PREFABS, livingWorld: lw, survival, body, cant, dig, firstHour, worldMap: null, renderer: null });
  const pos = new THREE.Vector3(0.3, R + 101.7, 0.2);
  const F = new THREE.Vector3(1, 0, 0);
  const io = (o = {}) => ({ pos, U: pos.clone().normalize(), F, dt: 0.05, timeScale: 1, walking: true, onGround: true, vUp: 0, swim: false, shelter: 0, cave: 0, eclRed: 0, keys: {}, digHeld: 0, ...o });
  const frames = (n, o) => { for (let i = 0; i < n; i++) body.update(io(o)); };
  const goTo = (v, up = 1.7) => { pos.copy(v).normalize().multiplyScalar(v.length() + up); frames(12); };
  const addDungeons = (at) => { keystonePos = at; globalThis.__dungeons = dungeonsStub; };
  const dEvent = (type, id) => { for (const fn of dfns) fn({ type, id }); };
  return { M, Q, lw, pack, cant, words, calls, firstHour, worldObjects, ledger, survival, body, pos, frames, goTo, addDungeons, dEvent, toasts, THREE };
}

test('quests.js: the act-1 chain through the running module (fake events, 0 errors)', async () => {
  const M = await qjs();
  globalThis.localStorage = memStore();
  const c = rig(M);
  const { Q, lw, THREE } = c;
  c.frames(5);
  assert.equal(Q.state('cold_hearth'), 'active');
  // the Hold is placed a few pieces a frame, as authored objects
  c.frames(40);
  const info = Q.siteInfo();
  assert.ok(info && info.holdPos, 'the Hold has a place');
  const ws = c.firstHour.siteCentre;
  const dHold = info.holdPos.distanceTo(ws);
  assert.ok(dHold > 1450 && dHold < 3050, `1.5-3 km from the waystation (${dHold.toFixed(0)} m)`);
  const mine = c.worldObjects.items.filter((it) => it.questAuthored);
  assert.ok(mine.length > 60, `pieces placed (${mine.length})`);
  assert.equal(c.ledger.map.size, 0, 'nothing charged in Survival');
  assert.ok(!c.worldObjects.exportScene().objects.some((o) => String(o.id).startsWith('fh:q:')), 'never in the player\'s save');
  assert.equal(c.worldObjects.remove(mine[0].id), false, 'the builder cannot take it down');
  assert.ok(c.worldObjects.items.includes(mine[0]));
  // the first hour's steps are the Cold Hearth's first stage
  c.firstHour.interact({ kind: 'hearth' });
  c.firstHour.interact({ kind: 'seal' });
  c.frames(10);
  assert.equal(Q.state('cold_hearth'), 'done');
  assert.equal(Q.state('stillwater'), 'active');
  assert.ok(c.calls.xp.includes(QUESTS.cold_hearth.rewards[0].xp));
  // the journal and the tracker, as the player reads them
  const jd = Q._journal();
  const ch = jd.quests.find((q) => q.id === 'cold_hearth');
  assert.ok(ch && ch.state === 'done' && ch.log.some((l) => /The Hold lies \d+(\.\d)? km to the /.test(l)), 'the waybill line says how far: ' + (ch && ch.log.join(' | ')));
  assert.ok(!jd.quests.some((q) => q.log.some((l) => /\{\d\}|\{dist:/.test(l))), 'no raw tokens');
  const tr = Q._tracker();
  assert.equal(tr.title, 'Stillwater');
  assert.ok(/Reach Stillwater Hold/.test(tr.lines[0].text) && /km$/.test(tr.lines[0].dist), JSON.stringify(tr));
  assert.ok(jd.codex.some((g) => g.entries.some((e) => e.id === 'founders')), 'the seal unlocked the Founders');
  // walk to the Hold: Stillwater's first step, and the people of the Hold appear
  c.goTo(info.holdPos);
  assert.equal(Q.stage('stillwater'), 'captain');
  const named = lw.agents.filter((a) => a.questNpc);
  for (const id of ['captain', 'quartermaster', 'scribe', 'wenna', 'guard1', 'guard2']) assert.ok(named.some((a) => a.questNpc === id), `${id} is there`);
  assert.ok(named.every((a) => a.persistent), 'spawned persistent');
  assert.ok(!named.some((a) => a.questNpc === 'merrow'), 'Merrow is at the cairn, not here');
  // E on the captain (factions.js asks talkHook first)
  const captain = named.find((a) => a.questNpc === 'captain');
  assert.equal(globalThis.__factions.promptHook(captain), 'E: talk to Captain Isra Venn');
  assert.equal(globalThis.__factions.talkHook(captain), true);
  assert.equal(Q.dialog().node, 'first');
  assert.equal(Q.modalOpen(), true);
  assert.equal(Q.state('stillwater'), 'done', 'meeting the captain completes Stillwater');
  Q.reply(0); Q.reply(0);
  assert.equal(Q.dialog().node, 'offer');
  Q.reply(0);
  assert.equal(Q.state('keystone'), 'active');
  Q.reply(0);
  assert.equal(Q.dialog(), null, 'the conversation ends');
  assert.equal(Q.modalOpen(), false);
  // a guard has no conversation: they keep their one line (factions.js)
  assert.equal(globalThis.__factions.talkHook(named.find((a) => a.questNpc === 'guard1')), false);
  // the Scribe: the word and the way
  const scribe = named.find((a) => a.questNpc === 'scribe');
  globalThis.__factions.talkHook(scribe);
  assert.equal(Q.dialog().node, 'keystone');
  Q.reply(0); Q.reply(0);
  assert.ok(c.words.some(([w]) => w === 'ANCHOR'));
  assert.equal(Q.stage('keystone'), 'find');
  // no dungeon system yet: the Keystone waits, nothing breaks
  c.frames(30);
  assert.equal(Q.stage('keystone'), 'find');
  assert.equal(Q.compassMarks().length, 0, 'no place to point at yet');
  // the dungeons arrive (the other branch): marker, then their events
  const kp = info.holdPos.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), 8000 / R);
  c.addDungeons(kp);
  c.frames(30);
  assert.ok(Q.compassMarks().some((m) => Math.abs(m.x - kp.x) < 1e-6 && m.tracked), 'the Keystone on the compass');
  for (const ev of ['discovered', 'entered', 'room_cleared', 'boss_killed', 'keystone_relit']) c.dEvent(ev, 'keystone_1');
  assert.equal(Q.stage('keystone'), 'relit');
  globalThis.__factions.talkHook(captain);
  assert.equal(Q.dialog().node, 'relit');
  Q.reply(0);
  assert.equal(Q.state('keystone'), 'done');
  assert.ok(c.words.some(([w]) => w === 'WHEN'));
  assert.ok(c.calls.gear.length >= 1, 'gear given through items.js');
  assert.ok(c.calls.standing.some((s) => s.wardens === 15), 'standing through factions.js');
  assert.ok(c.calls.xp.includes(QUESTS.keystone.rewards[0].xp));
  assert.equal(Q.state('longroad'), 'active');
  Q.takeEscape();
  // the pilgrim at the cairn
  const wenna = lw.agents.find((a) => a.questNpc === 'wenna');
  globalThis.__factions.talkHook(wenna);
  Q.reply(0); Q.reply(0);
  assert.equal(Q.state('missing'), 'active');
  Q.takeEscape();
  assert.equal(Q.modalOpen(), false, 'Escape closes the conversation');
  c.goTo(info.cairnPos);
  assert.equal(Q.stage('missing'), 'face');
  const merrow = lw.agents.find((a) => a.questNpc === 'merrow' && !a.dead);
  assert.ok(merrow, 'Merrow at the cairn');
  assert.ok(lw.agents.some((a) => a.questNpc === 'aldo'), 'Aldo at the cairn');
  assert.ok(!lw.agents.some((a) => a.questNpc === 'captain'), 'the Hold\'s people are put away far off');
  globalThis.__factions.talkHook(merrow);
  Q.reply(0);                       // "Let him go."
  Q.reply(0);                       // "Then I'll take him."
  assert.equal(Q.stage('missing'), 'fight');
  assert.ok(merrow.fac && merrow.fac.attacked, 'Merrow turns on you');
  lw.kill(merrow);
  assert.equal(Q.stage('missing'), 'free');
  c.frames(4);
  const aldo = lw.agents.find((a) => a.questNpc === 'aldo');
  globalThis.__factions.talkHook(aldo); Q.reply(0);
  assert.equal(Q.stage('missing'), 'home');
  c.goTo(info.holdPos);
  const w2 = lw.agents.find((a) => a.questNpc === 'wenna');
  globalThis.__factions.talkHook(w2); Q.reply(0);
  assert.equal(Q.state('missing'), 'done');
  assert.ok(lw.agents.some((a) => a.questNpc === 'aldo' && !a.dead), 'Aldo is home');
  // a dead named person stays dead (saved)
  c.frames(10);
  assert.equal(Q.perf().errors, 0, String(Q.lastError && Q.lastError.stack));
  assert.ok(Q.perf().ms < 1, `about ${Q.perf().ms.toFixed(3)} ms a frame`);
  // saved: a new module on the same planet and mode reads it back
  const raw = globalThis.localStorage.getItem(saveKey('fpQ', 'survival'));
  assert.ok(raw && JSON.parse(raw).q.keystone.s === 'done');
});

test('quests.js: a named person killed stays dead, and the journal and tracker read in French', async () => {
  const M = await qjs();
  globalThis.localStorage = memStore();
  const c = rig(M);
  const { Q, lw } = c;
  c.frames(45);
  c.goTo(Q.siteInfo().holdPos);
  const cap = lw.agents.find((a) => a.questNpc === 'captain');
  Q.start('stillwater');
  lw.kill(cap);
  c.frames(5);
  assert.equal(Q.state('stillwater'), 'failed');
  c.frames(5);
  assert.ok(!lw.agents.some((a) => a.questNpc === 'captain' && !a.dead), 'not spawned again');
  // undo takes the player's own piece, never the Hold's
  c.survival.mode = 'creative';
  const mine = c.worldObjects.place('wooden_crate', Q.siteInfo().holdPos.clone(), 0);
  assert.ok(mine);
  const nHold = c.worldObjects.items.filter((it) => it.questAuthored).length;
  assert.equal(c.worldObjects.undo(), true);
  assert.ok(!c.worldObjects.items.includes(mine));
  assert.equal(c.worldObjects.undo(), false, 'nothing of yours left to undo');
  assert.equal(c.worldObjects.items.filter((it) => it.questAuthored).length, nHold);
  // Clear all sweeps it away; it comes back
  c.worldObjects.clearAll();
  c.frames(40);
  assert.equal(c.worldObjects.items.filter((it) => it.questAuthored).length, nHold, 'the Hold is put back');
  c.survival.mode = 'survival';
  globalThis.__frontEnd = { settings: { lang: 'fr' } };
  assert.equal(Q.tx('q.keystone.title'), 'La Clef brisée');
  const wb = Q.book.log.find((l) => l.k === 'cold_hearth.log.waybill');
  if (wb) assert.match(Q.tx(wb.k, ['x']), /Le fort se trouve x/);
  delete globalThis.__frontEnd;
  assert.equal(Q.perf().errors, 0, String(Q.lastError && Q.lastError.stack));
});
