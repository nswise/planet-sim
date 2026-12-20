// RPG PROGRESSION: experience and diminishing returns, the level curve, attributes,
// skills, feats, unlearning, saves (RPG.md "Progression"); the Smithy Forge station.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PROG, XP, Sheet, xpToNext, totalXpFor, levelFromXp, XP_CAP, attrPointsAt, featPicksAt, repeatMul, recordRepeat, gapMul,
  attrContribs, skillContribs, featContribs, heavyLack, sinewFor, skillGain, combatChallenge, weaponSkill, dangerLvl,
  FEATS, BRANCHES, featById, featBlocker, oreXp, craftXp, nightXp, unlearnPayment, progKey, loadSheet, saveSheet, SKILL_IDS, ATTR_IDS,
} from '../src/engine/progmath.js';
import { Stats, STAT_DEFS } from '../src/engine/stats.js';
import { craftedItem, craftShift, stationTier, hasForgePrefab } from '../src/engine/itemcraft.js';
import { rng } from '../src/engine/itemmath.js';
import { MineralId } from '../src/engine/minerals.js';
import { FORBIDDEN } from '../src/engine/factionmath.js';

const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };
const WORSE_UP = new Set(['gloam_draw_pct', 'fatigue_pct', 'audibility_pct', 'heard_per_hour']);   // stats where more is worse
const lvlSheet = (L) => { const s = new Sheet(); s.xp = totalXpFor(L); return s; };

test('the experience table: danger orders the slain, firsts and acts have their values', () => {
  const S = XP.SLAY;
  assert.ok(S.wolf < S.orc && S.orc < S.troll && S.troll < S.shoggoth, 'a wolf is small, trolls and horrors large');
  for (const h of ['choir_stalker', 'mi_go', 'star_spawn', 'shoggoth']) assert.ok(S[h] > S.troll * 1.2, h);
  assert.ok(S.warden > 0 && S.villager > 0, 'folk and Wardens give experience (the factions remember)');
  assert.ok(oreXp(MineralId.ORICHALCUM) > oreXp(MineralId.SILVER) && oreXp(MineralId.SILVER) > oreXp(MineralId.IRON_ORE));
  assert.equal(oreXp(MineralId.SOIL), 0, 'soil is no ore');
  assert.equal(craftXp({ min: 10 }), Math.round(XP.CRAFT_MIN + 12));
  assert.equal(craftXp({ min: 1e5 }), XP.CRAFT_MAX, 'a first craft is capped');
  assert.ok(nightXp(30) > nightXp(1), 'a Watched night stays worth it at higher levels');
  assert.ok(XP.WORD > 0 && XP.RELIC_FIRST > XP.RELIC_AGAIN && XP.OFFER_REFUSED > 0 && XP.ROOM > XP.BUILD_PIECE);
});

test('diminishing returns: the same easy act pays less and less, and recovers with time', () => {
  const s = lvlSheet(1);
  const gains = [];
  for (let i = 0; i < 12; i++) gains.push(s.addXp(XP.SLAY.wolf, { key: 'slay:wolf', danger: dangerLvl('wolf') }).xp);
  assert.equal(gains[0], XP.SLAY.wolf, 'the first wolf pays in full');
  for (let i = 1; i < gains.length; i++) assert.ok(gains[i] <= gains[i - 1], 'each repeat pays no more than the last');
  assert.ok(gains[11] <= XP.SLAY.wolf * 0.3, `the 12th wolf in a row pays ${gains[11]}`);
  s.playS += PROG.REPEAT_HALF_S * 8;          // a long while later
  assert.ok(s.addXp(XP.SLAY.wolf, { key: 'slay:wolf', danger: 4 }).xp >= XP.SLAY.wolf * 0.85, 'memory of the repeats fades');
  // a different act is not touched
  assert.equal(s.addXp(XP.SLAY.troll, { key: 'slay:troll', danger: 32 }).xp, XP.SLAY.troll);
  // the level gap: a wolf is no test at level 25
  assert.equal(gapMul(5, 4), 1);
  assert.ok(gapMul(25, 4) <= 0.1 && gapMul(25, 4) >= PROG.MUL_MIN);
  const hi = lvlSheet(25);
  assert.ok(hi.addXp(XP.SLAY.wolf, { key: 'slay:wolf', danger: 4 }).xp <= 3, 'farming wolves at level 25 is pointless');
  // raw acts (firsts) are never diminished
  const r = {}; recordRepeat(r, 'k', 0); recordRepeat(r, 'k', 0);
  assert.ok(repeatMul(r, 'k', 0) < 0.7);
});

test('the level curve reaches 40 in a long play', () => {
  assert.equal(levelFromXp(0).level, 1);
  assert.equal(xpToNext(1), PROG.XP_BASE);
  for (let L = 1; L < PROG.LEVEL_CAP - 1; L++) assert.ok(xpToNext(L + 1) > xpToNext(L), 'each level costs more');
  assert.equal(levelFromXp(totalXpFor(10)).level, 10);
  assert.equal(levelFromXp(totalXpFor(10) - 1).level, 9);
  assert.equal(levelFromXp(1e12).level, PROG.LEVEL_CAP);
  assert.equal(levelFromXp(XP_CAP).need, Infinity);
  assert.ok(XP_CAP > 300000 && XP_CAP < 600000, `the cap at ${XP_CAP} xp`);
  // a rough long play: ~2,500 xp an hour of mid-game -> the cap takes well over a hundred hours
  assert.ok(XP_CAP / 2500 > 120);
  assert.equal(attrPointsAt(1), 0);
  assert.equal(attrPointsAt(5), 5);
  assert.equal(attrPointsAt(40), 39 + 8);
  assert.equal(featPicksAt(2), 0);
  assert.equal(featPicksAt(3), 1);
  assert.equal(featPicksAt(40), 13);
  const s = new Sheet();
  const r = s.addXp(totalXpFor(4), { raw: true });
  assert.equal(r.levels, 3);
  assert.equal(s.level, 4);
});

test('attributes feed stats through source attr; heavy gear asks for Sinew', () => {
  const st = new Stats();
  st.set('attr', attrContribs({ sinew: 10, poise: 4, grit: 6, voice: 2 }));
  assert.equal(st.get('melee_dmg_pct'), 15);
  assert.equal(st.get('carry_kg'), 5);
  assert.equal(st.get('ranged_dmg_pct'), 6);
  assert.equal(st.get('max_health'), 9);
  assert.ok(Math.abs(st.get('cant_power_pct') - 2.4) < 1e-9);
  assert.ok(st.get('fatigue_pct') < 0);
  // spending: points only when free, capped
  const s = lvlSheet(3);
  assert.equal(s.attrFree(), 2);
  assert.ok(s.spendAttr('grit') && s.spendAttr('grit'));
  assert.ok(!s.spendAttr('grit'), 'no point left');
  assert.ok(!s.spendAttr('nonsense'));
  // Sinew for heavy gear (a soft requirement): mail, plate and big weapons
  assert.ok(sinewFor('mail_body') >= 8 && sinewFor('plate_body') >= 8);
  assert.equal(sinewFor('leather_body'), 0, 'leather asks nothing');
  assert.equal(sinewFor('steel_sword'), 0, 'a 1.2 kg sword asks nothing');
  assert.ok(sinewFor('orichalcum_axe') > 0);
  const worn = [{ base: 'plate_body', name: 'Steel Breastplate' }, { base: 'leather_feet', name: 'boots' }];
  const l = heavyLack(worn, 2);
  assert.equal(l.items.length, 1);
  assert.ok(l.lack > 0);
  const pen = attrContribs({ sinew: 2 }, l.lack);
  assert.ok(pen.attack_speed_pct < 0 && pen.fatigue_pct > 0, 'lacking Sinew: slower blows, more fatigue');
  assert.equal(heavyLack(worn, 20).lack, 0);
  for (const a of ATTR_IDS) for (const k of Object.keys(attrContribs({ [a]: 1 }))) assert.ok(STAT_DEFS[k], `${a} feeds a known stat (${k})`);
});

test('skills grow by use, slower near the top and from easy foes; their bonuses', () => {
  let s = 0;
  const a = skillGain(0, 1), b = skillGain(50, 1) - 50, c = skillGain(90, 1) - 90;
  assert.ok(a > b && b > c && c > 0, 'gains fall with rank');
  let n = 0;
  while (s < 100 && n < 1e5) { s = skillGain(s, 1, 1); n++; }
  assert.ok(n > 800 && n < 1500, `0 -> 100 in ${n} fair uses`);
  assert.equal(skillGain(100, 50), 100, 'capped at 100');
  assert.ok(combatChallenge(4, 60) < combatChallenge(32, 60), 'a troll teaches more than a wolf');
  assert.equal(combatChallenge(4, 90), 0.05, 'a wolf teaches a master next to nothing');
  assert.equal(weaponSkill('steel_sword'), 'blades');
  assert.equal(weaponSkill('iron_spear'), 'hafts');
  assert.equal(weaponSkill('club'), 'hafts');
  assert.equal(weaponSkill('self_bow'), 'bows');
  assert.equal(weaponSkill('hands'), 'fists');
  // a rank-up is reported once, at the whole rank
  const sh = new Sheet();
  const r = sh.gainSkill('mining', 3);
  assert.ok(r.rankUp >= 1 && sh.rank('mining') === r.rankUp);
  assert.equal(sh.gainSkill('nonsense', 1).rankUp, 0);
  // bonuses: whole ranks; weapon skills only in hand
  const k = { blades: 50, mining: 40.9, smithing: 100 };
  const out = skillContribs(k, null);
  assert.equal(out.dig_speed_pct, 25 * 0.4, 'Mining 40 -> +10 % digging');
  assert.equal(out.melee_dmg_pct, undefined, 'Blades gives nothing with no blade in hand');
  assert.equal(out.craft_rarity_pct, 30);
  assert.equal(skillContribs(k, 'blades').melee_dmg_pct, 10);
  for (const id of SKILL_IDS) assert.ok(id in sh.skills);
});

test('crafting skill raises crafted quality and rarity odds', () => {
  const w = { plain: 45, marked: 40, storied: 15 };
  const w2 = craftShift(w, 30);
  assert.ok(w2.plain < w.plain && w2.marked > w.marked && w2.storied > w.storied);
  assert.equal(craftShift(w, 0), w);
  let q0 = 0, q1 = 0, r0 = 0, r1 = 0;
  for (let i = 0; i < 400; i++) {
    const a = craftedItem('mail_body', 3, rng(i + 1), 0, { quality: 0, rarityPct: 0 });
    const b = craftedItem('mail_body', 3, rng(i + 1), 0, { quality: 5, rarityPct: 30 });
    q0 += a.quality; q1 += b.quality;
    r0 += a.rarity !== 'plain'; r1 += b.rarity !== 'plain';
  }
  assert.ok(q1 > q0 + 400 * 4, 'quality up by the skill');
  assert.ok(r1 > r0, `more marked and storied: ${r0} -> ${r1} of 400`);
  assert.ok(craftedItem('mail_body', 3, rng(9), 0, { quality: 50, rarityPct: 0 }).quality <= 20, 'quality stays within 20 %');
});

test('feats: 36 in six branches, gated, with effects and trade-offs', () => {
  assert.equal(FEATS.length, 36);
  for (const b of Object.keys(BRANCHES)) assert.equal(FEATS.filter((f) => f.branch === b).length, 6, b);
  const names = new Set(FEATS.map((f) => f.name));
  assert.equal(names.size, 36, 'unique names');
  for (const f of FEATS) {
    assert.ok(f.line && f.line.length > 10, `${f.id} has a line of flavour`);
    for (const k of Object.keys(f.stats || {})) assert.ok(STAT_DEFS[k], `${f.id}: ${k} is a known stat`);
    const costly = Object.entries(f.stats || {}).some(([k, v]) => (WORSE_UP.has(k) ? v > 0 : v < 0));
    assert.ok(costly, `${f.id} carries a cost (a trade-off)`);
  }
  for (const f of FEATS.filter((x) => x.branch === 'choir')) assert.ok(f.notice && (f.stats.heard_per_hour > 0 || f.stats.audibility_pct > 0), `${f.id}: the Choir-touched pay in the Heard meter and are noticed`);
  // gating
  const s = lvlSheet(3);
  assert.equal(s.featFree(), 1);
  assert.match(featBlocker(s.sheetView(), 'unbound_tongue'), /Voice/);
  assert.match(featBlocker(s.sheetView(), 'answered'), /level/);
  assert.match(featBlocker(s.sheetView(), 'nope'), /unknown/);
  s.spendAttr('voice'); s.spendAttr('voice');
  assert.equal(featBlocker(s.sheetView(), 'low_voice'), 'Voice 3');
  s.attrs.voice = 3;
  const r = s.chooseFeat('low_voice');
  assert.ok(r.ok);
  assert.equal(s.featFree(), 0);
  assert.ok(!s.chooseFeat('thrifty_breath').ok, 'one pick per three levels');
  assert.deepEqual(featContribs(s.feats), { audibility_pct: -15, cant_power_pct: -5 });
  // exclusions and branch counts
  const t = lvlSheet(30);
  t.attrs.poise = 10; t.skills.bows = 30;
  assert.ok(t.chooseFeat('steady_draw').ok);
  assert.match(featBlocker(t.sheetView(), 'quick_loose'), /not with/);
  assert.match(featBlocker(t.sheetView(), 'answered'), /Choir-touched/);
  t.attrs.voice = 10;
  assert.ok(t.chooseFeat('voice_below').ok && t.chooseFeat('gloam_drinker').ok);
  assert.equal(featBlocker(t.sheetView(), 'answered'), '');
  t.skills.warding = 50; t.chooseFeat('seal_hand'); t.chooseFeat('low_voice');
  assert.ok(t.chooseFeat('answered').ok);
  assert.match(featBlocker(t.sheetView(), 'long_forgetting'), /not with Answered/);
  // the special hooks are named
  assert.equal(featById('unbound_tongue').special, 'bindbreak');
  assert.equal(featById('marginalia').special, 'word');
  assert.equal(featById('thrifty_hand').special, 'currency');
  assert.equal(featById('tide_dark_tongue').special, 'word_forbidden');
  assert.ok(FORBIDDEN.length > 0);
});

test('unlearning a feat: once a game day, not one others rest on; the Scribe\'s price', () => {
  const s = lvlSheet(12);
  s.attrs.voice = 10; s.skills.cant = 40;
  assert.ok(s.chooseFeat('marginalia').ok && s.chooseFeat('second_reading').ok && s.chooseFeat('thrifty_breath').ok);
  const r0 = s.unlearnFeat('marginalia', 5);
  assert.ok(r0.ok, 'Second Reading still has Thrifty Breath beside it');
  assert.equal(s.featFree(), 2, 'the pick comes back');
  assert.equal(s.unlearnFeat('thrifty_breath', 5).reason, 'once a day');
  assert.match(s.unlearnFeat('thrifty_breath', 6).reason, /rests on it/, 'Second Reading needs another Scribe feat');
  assert.ok(s.unlearnFeat('second_reading', 6).ok);
  assert.equal(s.unlearnFeat('nope', 7).reason, 'not yours');
  assert.deepEqual(unlearnPayment({ a: { kind: 'food', kg: 2 }, b: { kind: 'ore', kg: 1.2 } }), { id: 'b', kg: PROG.UNLEARN.ORE_KG }, 'ore before food');
  assert.deepEqual(unlearnPayment({ a: { kind: 'food', kg: 2 } }), { id: 'a', kg: PROG.UNLEARN.FOOD_KG });
  assert.equal(unlearnPayment({ a: { kind: 'food', kg: 0.4 } }), null);
});

test('saves: per planet and mode, versioned, old and bad saves load safely', () => {
  const st = memStore();
  const s = lvlSheet(9);
  s.attrs.grit = 4; s.skills.mining = 33.3; s.first('ores', 13); s.first('words', 'FLAME');
  s.attrs.voice = 3; s.chooseFeat('low_voice');
  s.addXp(10, { key: 'slay:wolf', danger: 4 });
  assert.ok(saveSheet(st, 'fpA', 'survival', s));
  assert.ok(st.m.has(progKey('fpA', 'survival')));
  assert.ok(!st.m.has(progKey('fpA', 'creative')), 'Creative is saved apart');
  const b = loadSheet(st, 'fpA', 'survival');
  assert.equal(b.level, s.level);
  assert.equal(b.attrs.grit, 4);
  assert.equal(Math.round(b.skills.mining * 10), 333);
  assert.deepEqual(b.feats, ['low_voice']);
  assert.ok(b.firsts.ores.includes('13') && b.firsts.words.includes('FLAME'));
  assert.ok(b.rep['slay:wolf'], 'recent repeats are kept');
  // a fresh sheet for an unknown planet or mode
  assert.equal(loadSheet(st, 'fpB', 'survival').xp, 0);
  assert.equal(loadSheet(st, 'fpA', 'creative').xp, 0);
  // bad JSON, wrong types, a newer version, over-spent points, unknown feats and skills
  st.setItem(progKey('x', 'survival'), '{not json');
  assert.equal(loadSheet(st, 'x', 'survival').xp, 0);
  st.setItem(progKey('y', 'survival'), JSON.stringify({ v: 99, xp: 1e6 }));
  assert.equal(loadSheet(st, 'y', 'survival').xp, 0, 'a newer save is not read');
  st.setItem(progKey('z', 'survival'), JSON.stringify({ v: 1, xp: totalXpFor(4), attrs: { sinew: 50, grit: 'x', voice: 9 }, skills: { mining: 500, bogus: 3, cant: -4 }, feats: ['low_voice', 'nonsense', 7, 'answered'], firsts: { words: 'FLAME', ores: [13, null, {}] }, rep: { a: 'b', c: [2, 1e12] }, unlearnDay: 'q' }));
  const z = loadSheet(st, 'z', 'survival');
  assert.equal(z.level, 4);
  assert.ok(ATTR_IDS.reduce((t, a) => t + z.attrs[a], 0) <= attrPointsAt(4), 'no more points than the level gives');
  assert.equal(z.skills.mining, 100);
  assert.equal(z.skills.cant, 0);
  assert.ok(!('bogus' in z.skills));
  assert.ok(z.feats.every((f) => featById(f)) && z.feats.length <= featPicksAt(4), 'only known feats the sheet may hold');
  assert.deepEqual(z.firsts.words, []);
  assert.deepEqual(z.firsts.ores, ['13']);
  assert.equal(z.rep.a, undefined);
  assert.equal(z.unlearnDay, -1);
  // no storage at all
  assert.equal(loadSheet(null, 'fpA', 'survival').xp, 0);
  assert.equal(saveSheet(null, 'fpA', 'survival', s), false);
});

test('the Smithy Forge is the forge station (forge recipes look for it)', async () => {
  const { PIECE_VOLUMES } = await import('../src/engine/buildcost.table.js');
  const { costFromVolumes, ADJUST } = await import('../src/engine/buildcost.js');
  assert.ok(PIECE_VOLUMES.smithy_forge, 'measured by tools/measure-prefabs.mjs');
  const c = costFromVolumes(PIECE_VOLUMES.smithy_forge, ADJUST.smithy_forge);
  assert.ok(c.stone > 1500 && c.iron > 50 && c.iron < 150 && c.timber > 50, `a stone hearth, an iron anvil, timber bellows: ${JSON.stringify(c)}`);
  assert.ok(!c.blackstone, 'the coals are not charged as stone');
  assert.ok(hasForgePrefab({ smithy_forge: {} }));
  assert.equal(stationTier([{ prefab: 'smithy_forge', pos: { x: 0, y: 0, z: 0 } }], { x: 3, y: 0, z: 0 }), 3);
  assert.equal(stationTier([{ prefab: 'smithy_forge', pos: { x: 0, y: 0, z: 0 } }], { x: 9, y: 0, z: 0 }), 0);
});
