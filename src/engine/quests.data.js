// QUESTS: act 1 as data: the quests, the named people, their conversations and
// the Codex. Every word shown is a key into quests.text.js (English and French);
// QUESTS.md documents the format, so a new quest is one more entry here plus its
// lines there. Checked by tests/quests.test.mjs (validateQuests, every key has
// both languages, every dialogue reply leads somewhere).
//
// The story (GAME.md act 1, LORE.md): you wake at a Warden waystation whose
// hearth was cold for a generation. A waybill among the dead Warden's things
// names Stillwater Hold. Its captain lost a garrison at the first Keystone, one
// of five Founder sanctums that hold the Nail in its socket, and its light has
// gone out. The Scribe who has been reading the waystation's stones tells you
// what a Keystone is and gives you a Founder word to carry down. The Keystone is
// breached by the Heard; you relight it or tear its heart out, and the choice
// (and to whom you bring the heart) is remembered. The ending opens the long road
// to the other four. Side quests: a barrow, a hunt, and a pilgrim taken by a
// Heard Cantor at the Hollow Cairn.

import { ARROW_KG } from './weaponmath.js';

const XP_ACT1 = {   // game numbers (progmath.js XP scale: a wolf 25, a Cantor 140, a new word 120, a night 300+)
  COLD_HEARTH: 120, STILLWATER: 150, KEYSTONE: 1400, MISSING: 450, BARROW: 400, HUNT: 260,
};

const talk = (id, npc, text, o = {}) => ({ id, type: 'talk', npc, text, ...o });
const flag = (id, f, text, o = {}) => ({ id, type: 'flag', flag: f, text, ...o });

// ---------------------------------------------------------------- the quests
export const QUESTS = {
  cold_hearth: {
    id: 'cold_hearth', kind: 'main', act: 1, title: 'q.cold_hearth.title', summary: 'q.cold_hearth.summary', giver: 'waystation',
    autoStart: true,
    start: 'wake',
    stages: {
      wake: {
        text: 'q.cold_hearth.wake',
        objectives: [
          flag('hearth', 'fh.lit', 'q.cold_hearth.wake.hearth', { place: 'waystation' }),
          flag('seal', 'fh.seal', 'q.cold_hearth.wake.seal', { place: 'waystation' }),
          flag('eat', 'fh.eat', 'q.cold_hearth.wake.eat', { optional: true }),
          flag('axe', 'fh.axe', 'q.cold_hearth.wake.axe', { optional: true }),
          flag('wink', 'fh.wink', 'q.cold_hearth.wake.wink', { optional: true }),
        ],
        onDone: [{ log: 'cold_hearth.log.waybill', a: ['@from:waystation:hold'], codex: 'waystation' }],
        next: 'done',
      },
      done: { end: 'done' },
    },
    rewards: [{ xp: XP_ACT1.COLD_HEARTH }, { start: 'stillwater' }],
  },

  stillwater: {
    id: 'stillwater', kind: 'main', act: 1, title: 'q.stillwater.title', summary: 'q.stillwater.summary', giver: 'waystation',
    autoStart: { any: [{ quest: 'cold_hearth', state: 'done' }, { flag: 'seen_hold' }] },
    start: 'reach',
    stages: {
      reach: {
        text: 'q.stillwater.reach',
        objectives: [{ id: 'hold', type: 'go', place: 'hold', r: 30, text: 'q.stillwater.reach.hold' }],
        onDone: [{ codex: 'stillwater' }],
        next: 'captain',
      },
      captain: {
        text: 'q.stillwater.captain',
        objectives: [talk('captain', 'captain', 'q.stillwater.captain.captain')],
        next: 'done',
      },
      done: { end: 'done' },
    },
    rewards: [{ xp: XP_ACT1.STILLWATER }, { standing: { wardens: 4 } }, { codex: 'wardens' }],
    failIf: [{ npcDead: 'captain', log: 'stillwater.log.captainDead' }],
  },

  keystone: {
    id: 'keystone', kind: 'main', act: 1, title: 'q.keystone.title', summary: 'q.keystone.summary', giver: 'captain',
    start: 'ask',
    stages: {
      ask: {
        text: 'q.keystone.ask', need: 'any',
        objectives: [
          talk('scribe', 'scribe', 'q.keystone.ask.scribe', { topic: 'keystone', when: { npcAlive: 'scribe' } }),
          // if Hale is dead, his notes are still in the archive
          { id: 'notes', type: 'go', place: 'npc:scribe', r: 4, text: 'q.keystone.ask.notes', when: { npcDead: 'scribe' }, onDone: [{ word: 'ANCHOR' }, { log: 'keystone.log.haleNotes' }, { codex: 'keystones' }] },
        ],
        next: 'find',
      },
      find: {
        text: 'q.keystone.find', need: 'any',
        objectives: [
          { id: 'found', type: 'dungeon', ev: 'discovered', dungeon: 'keystone_1', text: 'q.keystone.find.found' },
          { id: 'near', type: 'go', place: 'dungeon:keystone_1', r: 60, text: 'q.keystone.find.found', hidden: true },
        ],
        next: 'enter',
      },
      enter: {
        text: 'q.keystone.enter',
        objectives: [{ id: 'enter', type: 'dungeon', ev: 'entered', dungeon: 'keystone_1', text: 'q.keystone.enter.enter' }],
        next: 'warden',
      },
      warden: {
        text: 'q.keystone.warden',
        objectives: [{ id: 'boss', type: 'dungeon', ev: 'boss_killed', dungeon: 'keystone_1', text: 'q.keystone.warden.boss' }],
        onDone: [{ codex: 'heard' }],
        next: 'heart',
      },
      heart: {
        text: 'q.keystone.heart', need: 'any',
        objectives: [
          { id: 'relight', type: 'dungeon', ev: 'keystone_relit', dungeon: 'keystone_1', text: 'q.keystone.heart.relight' },
          { id: 'take', type: 'dungeon', ev: 'relic_taken', dungeon: 'keystone_1', text: 'q.keystone.heart.take' },
        ],
        next: { relight: 'relit', take: 'taken' },
      },
      relit: {
        text: 'q.keystone.relit', log: 'keystone.log.relit',
        need: 'any',
        objectives: [
          talk('report', 'captain', 'q.keystone.relit.report', { topic: 'relit', when: { npcAlive: 'captain' } }),
          talk('reportHale', 'scribe', 'q.keystone.relit.reportScribe', { topic: 'relit', when: { all: [{ npcDead: 'captain' }, { npcAlive: 'scribe' }] } }),
          { id: 'alone', type: 'go', place: 'hold', r: 30, text: 'q.keystone.relit.alone', when: { all: [{ npcDead: 'captain' }, { npcDead: 'scribe' }] } },
        ],
        next: 'end_relit',
      },
      taken: {
        text: 'q.keystone.taken', log: 'keystone.log.taken', need: 'any',
        objectives: [
          talk('captain', 'captain', 'q.keystone.taken.captain', { topic: 'heart_captain', when: { npcAlive: 'captain' } }),
          talk('scribe', 'scribe', 'q.keystone.taken.scribe', { topic: 'heart_scribe', when: { npcAlive: 'scribe' } }),
        ],
        next: { captain: 'end_captain', scribe: 'end_scribe' },
      },
      end_relit: { end: 'done', rewards: [{ standing: { wardens: 15, folk: 5 } }, { word: 'WHEN' }, { gear: { rarity: 'storied', ilvl: 14 } }, { flag: 'keystone1_relit' }, { log: 'keystone.log.endRelit' }] },
      end_captain: { end: 'done', rewards: [{ standing: { wardens: 6, scribes: -6 } }, { gear: { base: 'heater_shield', ilvl: 14 } }, { flag: 'heart_to_wardens' }, { log: 'keystone.log.endCaptain' }] },
      end_scribe: { end: 'done', rewards: [{ standing: { scribes: 15, wardens: -10 } }, { word: 'DEEP' }, { gear: { base: 'tuning_bar', ilvl: 14 } }, { flag: 'heart_to_scribes' }, { log: 'keystone.log.endScribe' }] },
    },
    rewards: [{ xp: XP_ACT1.KEYSTONE }, { flag: 'act1_done' }, { codex: 'nail' }, { start: 'longroad' }],
    // the heart taken, and nobody left at the Hold to bring it to
    failIf: [{ when: { all: [{ quest: 'keystone', stage: 'taken' }, { npcDead: 'captain' }, { npcDead: 'scribe' }] }, log: 'keystone.log.nobody' }],
  },

  longroad: {
    id: 'longroad', kind: 'main', act: 2, title: 'q.longroad.title', summary: 'q.longroad.summary', giver: 'scribe',
    start: 'ask',
    stages: {
      ask: {
        text: 'q.longroad.ask',
        objectives: [talk('scribe', 'scribe', 'q.longroad.ask.scribe', { topic: 'longroad' })],
        onDone: [{ codex: 'roads' }],
        next: 'road',
      },
      road: {
        text: 'q.longroad.road',
        objectives: [flag('second', 'keystone2_found', 'q.longroad.road.second')],
        next: 'done',
      },
      done: { end: 'done' },
    },
  },

  missing: {
    id: 'missing', kind: 'side', act: 1, title: 'q.missing.title', summary: 'q.missing.summary', giver: 'wenna',
    start: 'cairn',
    stages: {
      cairn: {
        text: 'q.missing.cairn',
        objectives: [{ id: 'cairn', type: 'go', place: 'cairn', r: 35, text: 'q.missing.cairn.cairn' }],
        next: 'face',
      },
      face: {
        text: 'q.missing.face', need: 'any',
        // Merrow already dead (you met at the cairn before Wenna asked): Aldo wanders free
        onEnter: [{ when: { npcDead: 'merrow' }, choose: { id: 'aldo_fate', option: 'slain' } }],
        objectives: [
          { id: 'fate', type: 'choose', choice: 'aldo_fate', text: 'q.missing.face.fate', place: 'npc:merrow' },
          { id: 'slain', type: 'kill', npc: 'merrow', text: 'q.missing.face.slain', optional: false, hidden: true },
        ],
        next: { 'fate=fight': 'fight', 'fate=bargain': 'pay', 'fate=kin': 'free', 'fate=slain': 'free', slain: 'free' },
      },
      fight: {
        text: 'q.missing.fight',
        objectives: [{ id: 'slain', type: 'kill', npc: 'merrow', text: 'q.missing.fight.slain' }],
        next: 'free',
      },
      pay: {
        text: 'q.missing.pay',
        objectives: [{ id: 'verse', type: 'verse', cls: 'loud', near: 'cairn', text: 'q.missing.pay.verse', place: 'cairn' }],
        onDone: [{ flag: 'merrow_gone' }, { standing: { heard: 6 } }, { log: 'missing.log.paid' }],
        next: 'free',
      },
      free: {
        text: 'q.missing.free', onEnter: [{ flag: 'aldo_freed' }],
        objectives: [talk('aldo', 'aldo', 'q.missing.free.aldo')],
        onDone: [{ flag: 'aldo_home' }],
        next: 'home',
      },
      home: {
        text: 'q.missing.home',
        objectives: [talk('wenna', 'wenna', 'q.missing.home.wenna', { topic: 'aldo_home' })],
        next: 'done',
      },
      done: { end: 'done' },
    },
    rewards: [{ xp: XP_ACT1.MISSING }, { standing: { folk: 10, wardens: 3 } }, { gear: { base: 'iron_charm', ilvl: 10 } }],
    failIf: [{ npcDead: 'aldo', log: 'missing.log.aldoDead' }, { npcDead: 'wenna', log: 'missing.log.wennaDead' }],
  },

  barrow: {
    id: 'barrow', kind: 'side', act: 1, title: 'q.barrow.title', summary: 'q.barrow.summary', giver: 'quartermaster',
    start: 'find',
    stages: {
      find: {
        text: 'q.barrow.find',
        objectives: [{ id: 'found', type: 'dungeon', ev: 'discovered', dungeon: 'barrow_*', text: 'q.barrow.find.found' }],
        next: 'clear',
      },
      clear: {
        text: 'q.barrow.clear', need: 'any',
        objectives: [
          { id: 'boss', type: 'dungeon', ev: 'boss_killed', dungeon: 'barrow_*', text: 'q.barrow.clear.boss' },
          { id: 'relic', type: 'dungeon', ev: 'relic_taken', dungeon: 'barrow_*', text: 'q.barrow.clear.relic', hidden: true },
        ],
        next: 'tell',
      },
      tell: {
        text: 'q.barrow.tell',
        objectives: [talk('maud', 'quartermaster', 'q.barrow.tell.maud', { topic: 'barrow' })],
        next: 'done',
      },
      done: { end: 'done' },
    },
    rewards: [{ xp: XP_ACT1.BARROW }, { standing: { wardens: 3, folk: 4 } }, { gear: { rarity: 'marked', ilvl: 10 } }],
    failIf: [{ npcDead: 'quartermaster', log: 'barrow.log.maudDead' }],
  },

  hunt: {
    id: 'hunt', kind: 'side', act: 1, title: 'q.hunt.title', summary: 'q.hunt.summary', giver: 'quartermaster',
    start: 'hunt',
    stages: {
      hunt: {
        text: 'q.hunt.hunt',
        objectives: [{ id: 'beasts', type: 'kill', species: ['wolf', 'goblin', 'orc', 'giant_spider', 'troll'], count: 2, text: 'q.hunt.hunt.beasts' }],
        next: 'hides',
      },
      hides: {
        text: 'q.hunt.hides',
        objectives: [
          { id: 'hide', type: 'collect', item: 'hide', kg: 2, text: 'q.hunt.hides.hide', when: { mode: 'survival' } },
          talk('maud', 'quartermaster', 'q.hunt.hides.maud', { topic: 'hides' }),
        ],
        next: 'done',
      },
      done: { end: 'done' },
    },
    rewards: [{ xp: XP_ACT1.HUNT }, { standing: { folk: 5, wardens: 2 } }, { gear: { base: 'leather_cape', ilvl: 8 } }],
    failIf: [{ npcDead: 'quartermaster', log: 'hunt.log.maudDead' }],
  },
};

// ---------------------------------------------------------------- the named people
// species: a creaturemath.js id (spawned persistent); post: holdmath.js POSTS;
// when: spawned only while this holds; faction: for the dialogue's colour; dialogue: below.
export const NPCS = {
  captain: { species: 'warden', post: 'captain', faction: 'wardens', dialogue: 'captain', name: 'npc.captain', role: 'npc.captain.role' },
  quartermaster: { species: 'warden', post: 'quartermaster', faction: 'wardens', dialogue: 'quartermaster', name: 'npc.quartermaster', role: 'npc.quartermaster.role' },
  scribe: { species: 'scribe', post: 'scribe', faction: 'scribes', dialogue: 'scribe', name: 'npc.scribe', role: 'npc.scribe.role' },
  wenna: { species: 'pilgrim', post: 'wenna', faction: 'folk', dialogue: 'wenna', name: 'npc.wenna', role: 'npc.wenna.role' },
  aldo: {
    species: 'pilgrim', post: 'aldo', faction: 'folk', dialogue: 'aldo', name: 'npc.aldo', role: 'npc.aldo.role',
    when: { any: [{ quest: 'missing', state: 'active' }, { quest: 'missing', state: 'done' }] },
    moveTo: { when: { flag: 'aldo_home' }, post: 'aldo_home' },
  },
  merrow: {
    species: 'heard_cantor', post: 'merrow', faction: 'heard', dialogue: 'merrow', name: 'npc.merrow', role: 'npc.merrow.role',
    when: { all: [{ notFlag: 'merrow_gone' }, { not: { quest: 'missing', state: ['done', 'failed'] } }] },
  },
  guard1: { species: 'warden', post: 'guard1', faction: 'wardens' },
  guard2: { species: 'warden', post: 'guard2', faction: 'wardens' },
};

// trades at the quartermaster's (game numbers; the masses are real: a trail ration
// portion 0.5 kg as bodymath.js, a flint-tipped arrow ~30 g as weaponmath.js)
const RATION = { id: 'trail ration', name: 'Trail ration', kind: 'food', kg: 0.5 };
const ARROWS6 = { id: 'arrows', name: 'Arrows (flint)', kind: 'ammo', kg: 6 * ARROW_KG.arrows };

// ---------------------------------------------------------------- conversations
// start: the first entry whose `when` holds opens the conversation; nodes: lines
// (text keys; {dist:place} shows the distance and bearing there) and up to four
// replies, each with an optional condition, effects and the next node (none ends).
const END = 'd.common.leave';
export const DIALOGUES = {
  captain: {
    npc: 'captain',
    start: [
      { when: { standing: { faction: 'wardens', max: 'wary' } }, node: 'cold' },
      { when: { quest: 'keystone', stage: 'relit' }, node: 'relit' },
      { when: { quest: 'keystone', stage: 'taken' }, node: 'taken' },
      { when: { quest: 'keystone', state: 'done' }, node: 'after' },
      { when: { quest: 'keystone', state: 'active' }, node: 'waiting' },
      { when: { quest: 'stillwater', state: 'done' }, node: 'offer' },
      { node: 'first' },
    ],
    nodes: {
      cold: { lines: ['d.captain.cold.1'], replies: [{ text: END }] },
      first: {
        lines: ['d.captain.first.1', 'd.captain.first.2'],
        replies: [
          { text: 'd.captain.first.r1', next: 'who' },
          { text: 'd.captain.first.r2', next: 'hold' },
        ],
      },
      who: {
        lines: ['d.captain.who.1', 'd.captain.who.2'],
        replies: [{ text: 'd.captain.who.r1', next: 'offer' }, { text: 'd.captain.who.r2', next: 'hold' }],
      },
      hold: {
        lines: ['d.captain.hold.1', 'd.captain.hold.2'],
        replies: [{ text: 'd.captain.hold.r1', next: 'offer' }, { text: END }],
      },
      offer: {
        lines: ['d.captain.offer.1', 'd.captain.offer.2', 'd.captain.offer.3'],
        replies: [
          { text: 'd.captain.offer.r1', when: { quest: 'keystone', state: 'none' }, effects: [{ start: 'keystone' }, { codex: 'keystones' }], next: 'sent' },
          { text: 'd.captain.offer.r2', next: 'keystone' },
          { text: 'd.captain.offer.r3' },
        ],
      },
      keystone: {
        lines: ['d.captain.keystone.1', 'd.captain.keystone.2'],
        replies: [
          { text: 'd.captain.offer.r1', when: { quest: 'keystone', state: 'none' }, effects: [{ start: 'keystone' }, { codex: 'keystones' }], next: 'sent' },
          { text: 'd.captain.offer.r3' },
        ],
      },
      sent: { lines: ['d.captain.sent.1', 'd.captain.sent.2'], replies: [{ text: 'd.captain.sent.r1' }] },
      waiting: {
        lines: ['d.captain.waiting.1'],
        replies: [
          { text: 'd.captain.waiting.r1', when: { quest: 'keystone', stage: 'ask' }, next: 'whereScribe' },
          { text: 'd.captain.waiting.r2', when: { quest: 'keystone', stage: ['find', 'enter', 'warden', 'heart'] }, next: 'way' },
          { text: END },
        ],
      },
      whereScribe: { lines: ['d.captain.whereScribe.1'], replies: [{ text: END }] },
      way: { lines: ['d.captain.way.1'], replies: [{ text: END }] },
      relit: {
        lines: ['d.captain.relit.1', 'd.captain.relit.2'],
        replies: [{ text: 'd.captain.relit.r1', effects: [{ event: { type: 'talk', npc: 'captain', topic: 'relit' } }], next: 'afterRelit' }],
      },
      afterRelit: { lines: ['d.captain.afterRelit.1', 'd.captain.afterRelit.2'], replies: [{ text: 'd.captain.after.r1', next: 'others' }, { text: END }] },
      taken: {
        lines: ['d.captain.taken.1'],
        replies: [
          { text: 'd.captain.taken.r1', effects: [{ event: { type: 'talk', npc: 'captain', topic: 'heart_captain' } }], next: 'heartKept' },
          { text: 'd.captain.taken.r2' },
        ],
      },
      heartKept: { lines: ['d.captain.heartKept.1', 'd.captain.heartKept.2'], replies: [{ text: 'd.captain.after.r1', next: 'others' }, { text: END }] },
      after: {
        lines: ['d.captain.after.1'],
        replies: [{ text: 'd.captain.after.r1', next: 'others' }, { text: END }],
      },
      others: { lines: ['d.captain.others.1', 'd.captain.others.2'], replies: [{ text: END }] },
    },
  },

  scribe: {
    npc: 'scribe',
    start: [
      { when: { standing: { faction: 'scribes', max: 'wary' } }, node: 'cold' },
      { when: { quest: 'keystone', stage: 'ask' }, node: 'keystone' },
      { when: { quest: 'keystone', stage: 'taken' }, node: 'heart' },
      { when: { quest: 'longroad', stage: 'ask' }, node: 'longroad' },
      { when: { all: [{ quest: 'keystone', stage: 'relit' }, { npcDead: 'captain' }] }, node: 'relitNoCaptain' },
      { node: 'hello' },
    ],
    nodes: {
      cold: { lines: ['d.scribe.cold.1'], replies: [{ text: END }] },
      hello: {
        lines: ['d.scribe.hello.1', 'd.scribe.hello.2'],
        replies: [
          { text: 'd.scribe.hello.r1', next: 'waystation' },
          { text: 'd.scribe.hello.r2', next: 'founders' },
          { text: 'd.scribe.hello.r3', next: 'choir' },
          { text: END },
        ],
      },
      waystation: {
        lines: ['d.scribe.waystation.1', 'd.scribe.waystation.2', 'd.scribe.waystation.3'],
        replies: [{ text: 'd.scribe.more', next: 'hello2' }, { text: END }],
      },
      founders: {
        lines: ['d.scribe.founders.1', 'd.scribe.founders.2'],
        replies: [{ text: 'd.scribe.founders.r1', effects: [{ codex: 'ossuar' }], next: 'ossuar' }, { text: 'd.scribe.more', next: 'hello2' }, { text: END }],
      },
      ossuar: { lines: ['d.scribe.ossuar.1', 'd.scribe.ossuar.2'], replies: [{ text: 'd.scribe.more', next: 'hello2' }, { text: END }] },
      choir: {
        lines: ['d.scribe.choir.1', 'd.scribe.choir.2', 'd.scribe.choir.3'],
        replies: [{ text: 'd.scribe.more', next: 'hello2' }, { text: END }],
      },
      hello2: {
        lines: ['d.scribe.hello2.1'],
        replies: [
          { text: 'd.scribe.hello.r1', next: 'waystation' },
          { text: 'd.scribe.hello.r2', next: 'founders' },
          { text: 'd.scribe.hello.r3', next: 'choir' },
          { text: END },
        ],
      },
      keystone: {
        lines: ['d.scribe.keystone.1', 'd.scribe.keystone.2', 'd.scribe.keystone.3'],
        replies: [{ text: 'd.scribe.keystone.r1', next: 'word' }],
      },
      word: {
        lines: ['d.scribe.word.1', 'd.scribe.word.2'],
        replies: [{
          text: 'd.scribe.word.r1',
          effects: [{ word: 'ANCHOR' }, { codex: ['keystones', 'founders'] }, { event: { type: 'talk', npc: 'scribe', topic: 'keystone' } }],
        }],
      },
      heart: {
        lines: ['d.scribe.heart.1'],
        replies: [
          { text: 'd.scribe.heart.r1', effects: [{ event: { type: 'talk', npc: 'scribe', topic: 'heart_scribe' } }], next: 'heartKept' },
          { text: 'd.scribe.heart.r2' },
        ],
      },
      heartKept: { lines: ['d.scribe.heartKept.1', 'd.scribe.heartKept.2'], replies: [{ text: END }] },
      relitNoCaptain: {
        lines: ['d.scribe.relitNoCaptain.1'],
        replies: [{ text: 'd.scribe.relitNoCaptain.r1', effects: [{ event: { type: 'talk', npc: 'scribe', topic: 'relit' } }] }],
      },
      longroad: {
        lines: ['d.scribe.longroad.1', 'd.scribe.longroad.2', 'd.scribe.longroad.3'],
        replies: [{ text: 'd.scribe.longroad.r1', effects: [{ event: { type: 'talk', npc: 'scribe', topic: 'longroad' } }] }],
      },
    },
  },

  quartermaster: {
    npc: 'quartermaster',
    start: [
      { when: { standing: { faction: 'wardens', max: 'wary' } }, node: 'cold' },
      { when: { quest: 'barrow', stage: 'tell' }, node: 'barrowDone' },
      { when: { quest: 'hunt', stage: 'hides' }, node: 'hides' },
      { node: 'hello' },
    ],
    nodes: {
      cold: { lines: ['d.qm.cold.1'], replies: [{ text: END }] },
      hello: {
        lines: ['d.qm.hello.1'],
        replies: [
          { text: 'd.qm.hello.trade', next: 'trade' },
          { text: 'd.qm.hello.work', when: { any: [{ quest: 'hunt', state: 'none' }, { all: [{ quest: 'barrow', state: 'none' }, { dungeons: true }] }] }, next: 'work' },
          { text: 'd.qm.hello.news', next: 'news' },
          { text: END },
        ],
      },
      trade: {
        lines: ['d.qm.trade.1'],
        replies: [
          { text: 'd.qm.trade.ration', when: { all: [{ mode: 'survival' }, { has: { id: 'hide', kg: 1 } }] }, effects: [{ take: { id: 'hide', kg: 1 } }, { item: RATION }, { toast: 'd.qm.trade.done' }], next: 'trade' },
          { text: 'd.qm.trade.arrows', when: { all: [{ mode: 'survival' }, { has: { kind: 'ore', kg: 1 } }] }, effects: [{ take: { kind: 'ore', kg: 1 } }, { item: ARROWS6 }, { toast: 'd.qm.trade.done' }], next: 'trade' },
          { text: 'd.qm.trade.none', when: { not: { any: [{ has: { id: 'hide', kg: 1 } }, { has: { kind: 'ore', kg: 1 } }] } }, next: 'hello' },
          { text: 'd.qm.back', next: 'hello' },
        ],
      },
      work: {
        lines: ['d.qm.work.1'],
        replies: [
          { text: 'd.qm.work.hunt', when: { quest: 'hunt', state: 'none' }, effects: [{ start: 'hunt' }], next: 'huntGiven' },
          { text: 'd.qm.work.barrow', when: { all: [{ quest: 'barrow', state: 'none' }, { dungeons: true }] }, effects: [{ start: 'barrow' }], next: 'barrowGiven' },
          { text: 'd.qm.back', next: 'hello' },
        ],
      },
      huntGiven: { lines: ['d.qm.huntGiven.1'], replies: [{ text: 'd.qm.back', next: 'hello' }, { text: END }] },
      barrowGiven: { lines: ['d.qm.barrowGiven.1'], replies: [{ text: 'd.qm.back', next: 'hello' }, { text: END }] },
      news: {
        lines: ['d.qm.news.1', 'd.qm.news.2'],
        replies: [{ text: 'd.qm.back', next: 'hello' }, { text: END }],
      },
      hides: {
        lines: ['d.qm.hides.1'],
        replies: [
          { text: 'd.qm.hides.give', when: { any: [{ mode: 'creative' }, { has: { id: 'hide', kg: 2 } }] }, effects: [{ take: { id: 'hide', kg: 2 } }, { event: { type: 'talk', npc: 'quartermaster', topic: 'hides' } }], next: 'thanks' },
          { text: 'd.qm.hides.notyet', next: 'hello' },
        ],
      },
      barrowDone: {
        lines: ['d.qm.barrowDone.1'],
        replies: [{ text: 'd.qm.barrowDone.r1', effects: [{ event: { type: 'talk', npc: 'quartermaster', topic: 'barrow' } }], next: 'thanks' }],
      },
      thanks: { lines: ['d.qm.thanks.1'], replies: [{ text: 'd.qm.back', next: 'hello' }, { text: END }] },
    },
  },

  wenna: {
    npc: 'wenna',
    start: [
      { when: { quest: 'missing', stage: 'home' }, node: 'home' },
      { when: { quest: 'missing', state: 'failed' }, node: 'grief' },
      { when: { quest: 'missing', state: 'done' }, node: 'after' },
      { when: { quest: 'missing', state: 'active' }, node: 'waiting' },
      { node: 'first' },
    ],
    nodes: {
      first: {
        lines: ['d.wenna.first.1', 'd.wenna.first.2'],
        replies: [{ text: 'd.wenna.first.r1', next: 'tale' }, { text: 'd.wenna.first.r2' }],
      },
      tale: {
        lines: ['d.wenna.tale.1', 'd.wenna.tale.2', 'd.wenna.tale.3'],
        replies: [
          { text: 'd.wenna.tale.r1', effects: [{ start: 'missing' }, { codex: 'folk' }], next: 'thanks' },
          { text: 'd.wenna.tale.r2', next: 'captain' },
          { text: 'd.wenna.tale.r3' },
        ],
      },
      captain: {
        lines: ['d.wenna.captain.1'],
        replies: [{ text: 'd.wenna.tale.r1', effects: [{ start: 'missing' }, { codex: 'folk' }], next: 'thanks' }, { text: 'd.wenna.tale.r3' }],
      },
      thanks: { lines: ['d.wenna.thanks.1'], replies: [{ text: END }] },
      waiting: { lines: ['d.wenna.waiting.1'], replies: [{ text: END }] },
      home: {
        lines: ['d.wenna.home.1', 'd.wenna.home.2'],
        replies: [{ text: 'd.wenna.home.r1', effects: [{ event: { type: 'talk', npc: 'wenna', topic: 'aldo_home' } }] }],
      },
      after: { lines: ['d.wenna.after.1'], replies: [{ text: END }] },
      grief: { lines: ['d.wenna.grief.1'], replies: [{ text: END }] },
    },
  },

  aldo: {
    npc: 'aldo',
    start: [
      { when: { quest: 'missing', stage: 'free' }, node: 'freed' },
      { when: { quest: 'missing', state: 'done' }, node: 'after' },
      { node: 'dazed' },
    ],
    nodes: {
      dazed: { lines: ['d.aldo.dazed.1'], replies: [{ text: END }] },
      freed: {
        lines: ['d.aldo.freed.1', 'd.aldo.freed.2'],
        replies: [{ text: 'd.aldo.freed.r1', effects: [{ codex: 'heard' }] }],
      },
      after: { lines: ['d.aldo.after.1'], replies: [{ text: END }] },
    },
  },

  merrow: {
    npc: 'merrow',
    start: [
      { when: { quest: 'missing', stage: 'face' }, node: 'meet' },
      { when: { quest: 'missing', stage: 'pay' }, node: 'pay' },
      { node: 'idle' },
    ],
    nodes: {
      idle: { lines: ['d.merrow.idle.1'], replies: [{ text: END }] },
      meet: {
        lines: ['d.merrow.meet.1', 'd.merrow.meet.2'],
        replies: [
          { text: 'd.merrow.meet.r1', next: 'listen' },
          { text: 'd.merrow.meet.r2', next: 'price' },
          { text: 'd.merrow.meet.kin', when: { heard: { min: 2 } }, next: 'kin' },
          { text: END },
        ],
      },
      listen: {
        lines: ['d.merrow.listen.1', 'd.merrow.listen.2'],
        replies: [
          { text: 'd.merrow.listen.fight', effects: [{ choose: { id: 'aldo_fate', option: 'fight' } }, { provoke: 'merrow' }] },
          { text: 'd.merrow.meet.r2', next: 'price' },
          { text: END },
        ],
      },
      price: {
        lines: ['d.merrow.price.1', 'd.merrow.price.2'],
        replies: [
          { text: 'd.merrow.price.yes', effects: [{ choose: { id: 'aldo_fate', option: 'bargain' } }], next: 'pay' },
          { text: 'd.merrow.listen.fight', effects: [{ choose: { id: 'aldo_fate', option: 'fight' } }, { provoke: 'merrow' }] },
          { text: END },
        ],
      },
      pay: { lines: ['d.merrow.pay.1'], replies: [{ text: END }] },
      kin: {
        lines: ['d.merrow.kin.1', 'd.merrow.kin.2'],
        replies: [{ text: 'd.merrow.kin.r1', effects: [{ choose: { id: 'aldo_fate', option: 'kin' } }, { flag: 'merrow_gone' }, { standing: { heard: 4 } }, { codex: 'heard' }] }],
      },
    },
  },
};

// ---------------------------------------------------------------- the Codex
// Unlocked by discovering things (quests.js decides when; QUESTS.md lists them).
// Dungeons get their own entries as they are found ('dungeon:<id>', text by kind).
export const CODEX = {
  ithrax: { title: 'c.ithrax.title', text: 'c.ithrax.text', group: 'world' },
  founders: { title: 'c.founders.title', text: 'c.founders.text', group: 'world' },
  choir: { title: 'c.choir.title', text: 'c.choir.text', group: 'world' },
  ossuar: { title: 'c.ossuar.title', text: 'c.ossuar.text', group: 'world' },
  gloam: { title: 'c.gloam.title', text: 'c.gloam.text', group: 'world' },
  wink: { title: 'c.wink.title', text: 'c.wink.text', group: 'world' },
  nail: { title: 'c.nail.title', text: 'c.nail.text', group: 'world' },
  cant: { title: 'c.cant.title', text: 'c.cant.text', group: 'world' },
  keystones: { title: 'c.keystones.title', text: 'c.keystones.text', group: 'world' },
  roads: { title: 'c.roads.title', text: 'c.roads.text', group: 'world' },
  wardens: { title: 'c.wardens.title', text: 'c.wardens.text', group: 'people' },
  scribes: { title: 'c.scribes.title', text: 'c.scribes.text', group: 'people' },
  heard: { title: 'c.heard.title', text: 'c.heard.text', group: 'people' },
  folk: { title: 'c.folk.title', text: 'c.folk.text', group: 'people' },
  waystation: { title: 'c.waystation.title', text: 'c.waystation.text', group: 'places' },
  stillwater: { title: 'c.stillwater.title', text: 'c.stillwater.text', group: 'places' },
};
// dungeon entries: the text by kind (__dungeons.list() kind), else the generic one
export const DUNGEON_CODEX = { keystone: 'c.dungeon.keystone', barrow: 'c.dungeon.barrow', default: 'c.dungeon.default' };

// ---------------------------------------------------------------- ACTS (slice 3)
// Acts 2 and 3 and the faction chains (acts.data.js; ACTS.md is the story) join
// act 1's tables, so quests.js runs them the same way; their people stand at the
// story's places (storymath.js STORY_POSTS, placed by acts.js).
import { ACT_QUESTS, ACT_NPCS, ACT_DIALOGUES, ACT_CODEX, ACT_DUNGEON_CODEX, STORY_POSTS } from './acts.data.js';
import { POSTS as HOLD_POSTS } from './holdmath.js';
Object.assign(QUESTS, ACT_QUESTS);
Object.assign(NPCS, ACT_NPCS);
Object.assign(DIALOGUES, ACT_DIALOGUES);
Object.assign(CODEX, ACT_CODEX);
Object.assign(DUNGEON_CODEX, ACT_DUNGEON_CODEX);
Object.assign(HOLD_POSTS, STORY_POSTS);
// ---------------------------------------------------------------- end ACTS
