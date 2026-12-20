// ACTS (slice 3): acts 2 and 3 as quest data, in the act-1 format (QUESTS.md):
// the quests, the named people of the Keystone regions and the Far Side, their
// conversations and the Codex. Every word shown is a key into acts.text.js
// (English and French). quests.data.js merges these tables into its own (a
// marked ACTS block) so quests.js runs them like act 1; ACTS.md is the story.
//
// The shape of it (GAME.md section 2):
//   act 2, "The Long Road": four Keystones in any order (Saal's Rift, Oumbra's
//     Fall, Ithrax's Crown, the Hollow Shelf). Each has a local contact, a vault,
//     a boss, the same choice as the first (relight it or take its heart) and a
//     truth: the Founders were jailers; Ossuar's Bearer drew the First Nail out
//     of pity; the Watcher has known you since you woke; the Unnamed is the
//     Choir's own silence, and its name is the Cant's last word.
//   act 3, "The Far Side": the Last Archive, the hermit who once reached the
//     Nailhead and turned back (you are what he was: a Bearer), the Heard host
//     camped across the road, the ring of the Nailhead, and the sealed shaft
//     (the way down opens in slice 5).
//   faction chains, three quests each, for the Wardens, the Scribes and the
//     Heard; the last of each asks you to stand with them (the choice
//     `sided_with`), which only one may have.
// The ledger the ending reads (acts.js keeps it current): flags ks2_relit ...
// ks5_relit, ks2_plundered ... (and keystone 1's), choices relit_count,
// plundered_count, sided_with, flags heard_ever and ending_<id> (storymath.js ledger).

import { STORY_POSTS } from './storymath.js';

const XP = {   // game numbers on progmath.js's scale (act 1's Keystone: 1,400)
  KEYSTONE: 2200, ACT2: 3000, FARSIDE: 2600, SHAFT: 600, CHAIN1: 600, CHAIN2: 900, CHAIN3: 1400,
};
const talk = (id, npc, text, o = {}) => ({ id, type: 'talk', npc, text, ...o });
const flag = (id, f, text, o = {}) => ({ id, type: 'flag', flag: f, text, ...o });
const act2On = { quest: 'act2', state: ['active', 'done'] };
const noSide = { not: { choice: 'sided_with' } };
const sided = (option) => ({ choice: 'sided_with', option });
const againstHeard = { any: [sided('wardens'), sided('scribes')] };

// ---------------------------------------------------------------- one Keystone's quest
// n: 2..5; kq: the quest id; npc: the local contact; truth: the Codex entry it reveals.
function keystoneQuest(n, kq, npc, truth, voice) {
  const dg = `keystone_${n}`, here = `story:${dg}`, camp = `story:contact_${dg}`;
  const k = (s) => `q.${kq}.${s}`;
  const after = (id) => [
    talk(id, npc, k('tell.npc'), { topic: `${kq}_after`, when: { npcAlive: npc } }),
    { id: `${id}Alone`, type: 'dungeon', ev: 'left', dungeon: dg, text: k('tell.alone'), when: { npcDead: npc } },
  ];
  return {
    id: kq, kind: 'main', act: 2, title: k('title'), summary: k('summary'), giver: npc,
    autoStart: act2On,
    start: 'find',
    stages: {
      find: {
        text: k('find'), need: 'any',
        objectives: [
          { id: 'camp', type: 'go', place: camp, r: 40, text: k('find.camp') },
          { id: 'found', type: 'dungeon', ev: 'discovered', dungeon: dg, text: k('find.found'), hidden: true },
        ],
        onDone: [{ flag: 'keystone2_found' }, { codex: [voice, `ks_${voice}`] }, { log: `${kq}.log.found` }],
        next: 'contact',
      },
      contact: {
        text: k('contact'), need: 'any',
        objectives: [
          talk('npc', npc, k('contact.npc'), { topic: `${kq}_rift`, when: { npcAlive: npc }, place: camp }),
          { id: 'enter', type: 'dungeon', ev: 'entered', dungeon: dg, text: k('contact.enter'), place: here },
        ],
        next: { enter: 'boss', default: 'enter' },
      },
      enter: {
        text: k('enter'),
        objectives: [{ id: 'enter', type: 'dungeon', ev: 'entered', dungeon: dg, text: k('enter.enter') }],
        next: 'boss',
      },
      boss: {
        text: k('boss'),
        objectives: [{ id: 'boss', type: 'dungeon', ev: 'boss_killed', dungeon: dg, text: k('boss.boss') }],
        next: 'heart',
      },
      heart: {
        text: k('heart'), need: 'any',
        objectives: [
          { id: 'relight', type: 'dungeon', ev: 'keystone_relit', dungeon: dg, text: k('heart.relight') },
          { id: 'take', type: 'dungeon', ev: 'relic_taken', dungeon: dg, text: k('heart.take') },
        ],
        next: { relight: 'relit', take: 'taken' },
      },
      relit: {
        text: k('relit'), log: `${kq}.log.relit`, need: 'any',
        onEnter: [{ flag: `ks${n}_relit` }, { flag: 'ks_any_relit' }, { codex: truth }],
        objectives: after('tell'),
        next: 'end_relit',
      },
      taken: {
        text: k('taken'), log: `${kq}.log.taken`, need: 'any',
        onEnter: [{ flag: `ks${n}_plundered` }, { codex: truth }],
        objectives: after('tell'),
        next: 'end_taken',
      },
      end_relit: { end: 'done', rewards: [{ standing: { wardens: 10, folk: 4, heard: -6 } }, { flag: `ks${n}_done` }, { log: `${kq}.log.endRelit` }] },
      end_taken: { end: 'done', rewards: [{ standing: { heard: 12, wardens: -12 } }, { flag: `ks${n}_done` }, { log: `${kq}.log.endTaken` }] },
    },
    rewards: [{ xp: XP.KEYSTONE }, { gear: { rarity: 'storied', ilvl: 28 + 3 * (n - 2) } }],
  };
}

// ---------------------------------------------------------------- the quests
export const ACT_QUESTS = {
  act2: {
    id: 'act2', kind: 'main', act: 2, title: 'q.act2.title', summary: 'q.act2.summary', giver: 'scribe',
    autoStart: { any: [{ quest: 'longroad', stage: 'road' }, { quest: 'longroad', state: 'done' }] },
    start: 'four',
    stages: {
      four: {
        text: 'q.act2.four',
        onEnter: [{ codex: 'voices' }],
        objectives: [
          flag('saal', 'ks2_done', 'q.act2.four.saal', { place: 'story:keystone_2' }),
          flag('oumbra', 'ks3_done', 'q.act2.four.oumbra', { place: 'story:keystone_3' }),
          flag('ithrax', 'ks4_done', 'q.act2.four.ithrax', { place: 'story:keystone_4' }),
          flag('hollow', 'ks5_done', 'q.act2.four.hollow', { place: 'story:keystone_5' }),
        ],
        next: 'done',
      },
      done: { end: 'done' },
    },
    rewards: [{ xp: XP.ACT2 }, { flag: 'act2_done' }, { codex: 'truth' }, { start: 'far_side' }],
  },
  ks_saal: keystoneQuest(2, 'ks_saal', 'ottilie', 'rev_jailers', 'saal'),
  ks_oumbra: keystoneQuest(3, 'ks_oumbra', 'haskel', 'rev_ossuar', 'oumbra'),
  ks_ithrax: keystoneQuest(4, 'ks_ithrax', 'ilse', 'rev_seen', 'watcher'),
  ks_hollow: keystoneQuest(5, 'ks_hollow', 'rook', 'rev_name', 'unnamed'),

  far_side: {
    id: 'far_side', kind: 'main', act: 3, title: 'q.far_side.title', summary: 'q.far_side.summary', giver: 'dole',
    // after the four Keystones, or as soon as you walk into the Archive's country
    autoStart: { any: [{ flag: 'act2_done' }, { flag: 'near_archive' }] },
    start: 'archive',
    stages: {
      archive: {
        text: 'q.far_side.archive',
        objectives: [{ id: 'reach', type: 'go', place: 'story:archive', r: 40, text: 'q.far_side.archive.reach' }],
        onDone: [{ codex: ['farside', 'archive'] }],
        next: 'dole',
      },
      dole: {
        text: 'q.far_side.dole', need: 'any',
        objectives: [
          talk('dole', 'dole', 'q.far_side.dole.dole', { topic: 'nailhead', when: { npcAlive: 'dole' } }),
          { id: 'books', type: 'go', place: 'npc:dole', r: 5, text: 'q.far_side.dole.books', when: { npcDead: 'dole' }, onDone: [{ codex: 'nailhead' }] },
        ],
        next: 'hermit',
      },
      hermit: {
        text: 'q.far_side.hermit', need: 'any',
        objectives: [
          talk('corwen', 'corwen', 'q.far_side.hermit.corwen', { topic: 'bearer', when: { npcAlive: 'corwen' } }),
          { id: 'hut', type: 'go', place: 'story:hermit', r: 8, text: 'q.far_side.hermit.hut', when: { npcDead: 'corwen' }, onDone: [{ codex: 'bearer' }] },
        ],
        onDone: [{ flag: 'bearer_known' }],
        next: 'host',
      },
      host: {
        text: 'q.far_side.host',
        objectives: [{ id: 'see', type: 'go', place: 'story:hostcamp', r: 260, text: 'q.far_side.host.see' }],
        onDone: [{ codex: 'host' }, { log: 'far_side.log.host' }],
        next: 'ring',
      },
      ring: {
        text: 'q.far_side.ring',
        objectives: [{ id: 'ring', type: 'go', place: 'story:nailhead', r: 60, text: 'q.far_side.ring.ring' }],
        onDone: [{ codex: 'nailring' }],
        next: 'done',
      },
      done: { end: 'done' },
    },
    rewards: [{ xp: XP.FARSIDE }, { flag: 'act3_ring' }, { start: 'the_shaft' }],
  },

  the_shaft: {
    id: 'the_shaft', kind: 'main', act: 3, title: 'q.the_shaft.title', summary: 'q.the_shaft.summary', giver: 'corwen',
    start: 'stand',
    stages: {
      stand: {
        text: 'q.the_shaft.stand',
        objectives: [{ id: 'seal', type: 'go', place: 'story:shaft', r: 9, text: 'q.the_shaft.stand.seal' }],
        onDone: [{ codex: 'shaft' }, { log: 'the_shaft.log.sealed' }],
        rewards: [{ xp: XP.SHAFT }],
        next: 'wait',
      },
      // the seal answers in slice 5 (the Nailhead's descent and the endings): nothing sets this yet
      wait: {
        text: 'q.the_shaft.wait',
        objectives: [flag('open', 'shaft_open', 'q.the_shaft.wait.open', { place: 'story:shaft' })],
        next: 'done',
      },
      done: { end: 'done' },
    },
  },

  // ---------------------------------------------------------------- the Wardens
  w_hearths: {
    id: 'w_hearths', kind: 'side', act: 2, title: 'q.w_hearths.title', summary: 'q.w_hearths.summary', giver: 'captain',
    autoStart: { all: [act2On, { standing: { faction: 'wardens', min: 'wary' } }] },
    start: 'light',
    stages: {
      light: {
        text: 'q.w_hearths.light', need: 'any',
        objectives: [
          flag('roads', 'roads_lit_2', 'q.w_hearths.light.roads'),
          flag('keystone', 'ks_any_relit', 'q.w_hearths.light.keystone'),
        ],
        next: 'tell',
      },
      tell: {
        text: 'q.w_hearths.tell', need: 'any',
        objectives: [
          talk('ilse', 'ilse', 'q.w_hearths.tell.ilse', { topic: 'hearths' }),
          talk('penn', 'penn', 'q.w_hearths.tell.penn', { topic: 'hearths' }),
        ],
        next: 'done',
      },
      done: { end: 'done' },
    },
    rewards: [{ xp: XP.CHAIN1 }, { standing: { wardens: 8, folk: 3 } }, { gear: { rarity: 'marked', ilvl: 26 } }],
  },
  w_turned: {
    id: 'w_turned', kind: 'side', act: 2, title: 'q.w_turned.title', summary: 'q.w_turned.summary', giver: 'ilse',
    start: 'hunt',
    stages: {
      hunt: {
        text: 'q.w_turned.hunt',
        objectives: [{ id: 'cantors', type: 'kill', species: 'heard_cantor', count: 4, text: 'q.w_turned.hunt.cantors' }],
        next: 'tell',
      },
      tell: {
        text: 'q.w_turned.tell', need: 'any',
        objectives: [
          talk('ilse', 'ilse', 'q.w_turned.tell.ilse', { topic: 'turned', when: { npcAlive: 'ilse' } }),
          talk('penn', 'penn', 'q.w_turned.tell.penn', { topic: 'turned' }),
        ],
        next: 'done',
      },
      done: { end: 'done' },
    },
    rewards: [{ xp: XP.CHAIN2 }, { standing: { wardens: 12, heard: -10 } }, { word: 'LONG' }, { gear: { rarity: 'storied', ilvl: 32 } }],
  },
  w_oath: {
    id: 'w_oath', kind: 'side', act: 3, title: 'q.w_oath.title', summary: 'q.w_oath.summary', giver: 'penn',
    start: 'oath',
    stages: {
      oath: {
        text: 'q.w_oath.oath',
        objectives: [{ id: 'oath', type: 'choose', choice: 'sided_with', options: ['wardens'], text: 'q.w_oath.oath.oath', place: 'npc:penn' }],
        next: 'done',
      },
      done: { end: 'done' },
    },
    rewards: [{ xp: XP.CHAIN3 }, { standing: { wardens: 20, scribes: -5, heard: -25 } }, { flag: 'oath_wardens' }, { gear: { rarity: 'storied', ilvl: 40 } }],
    failIf: [{ when: { all: [{ choice: 'sided_with' }, { not: { choice: 'sided_with', option: 'wardens' } }] }, log: 'w_oath.log.other' }],
  },

  // ---------------------------------------------------------------- the Scribes
  s_walls: {
    id: 's_walls', kind: 'side', act: 2, title: 'q.s_walls.title', summary: 'q.s_walls.summary', giver: 'scribe',
    autoStart: { all: [act2On, { standing: { faction: 'scribes', min: 'wary' } }] },
    start: 'read',
    stages: {
      read: {
        text: 'q.s_walls.read',
        objectives: [{ id: 'walls', type: 'dungeon', ev: 'word_learned', dungeon: ['keystone_2', 'keystone_3', 'keystone_4', 'keystone_5'], count: 2, text: 'q.s_walls.read.walls' }],
        next: 'tell',
      },
      tell: {
        text: 'q.s_walls.tell', need: 'any',
        objectives: [
          talk('rook', 'rook', 'q.s_walls.tell.rook', { topic: 'walls' }),
          talk('dole', 'dole', 'q.s_walls.tell.dole', { topic: 'walls' }),
        ],
        next: 'done',
      },
      done: { end: 'done' },
    },
    rewards: [{ xp: XP.CHAIN1 }, { standing: { scribes: 8 } }, { gear: { rarity: 'marked', ilvl: 26 } }],
  },
  s_cut: {
    id: 's_cut', kind: 'side', act: 2, title: 'q.s_cut.title', summary: 'q.s_cut.summary', giver: 'rook',
    start: 'soft',
    stages: {
      soft: {
        text: 'q.s_cut.soft',
        objectives: [{ id: 'verse', type: 'verse', cls: 'seal', near: 'story:contact_keystone_5', text: 'q.s_cut.soft.verse', place: 'story:contact_keystone_5' }],
        next: 'tell',
      },
      tell: {
        text: 'q.s_cut.tell',
        objectives: [talk('rook', 'rook', 'q.s_cut.tell.rook', { topic: 'cut' })],
        next: 'done',
      },
      done: { end: 'done' },
    },
    rewards: [{ xp: XP.CHAIN2 }, { standing: { scribes: 12, heard: -4 } }, { word: 'OMEN' }, { codex: 'cutword' }],
    failIf: [{ npcDead: 'rook', log: 's_cut.log.rookDead' }],
  },
  s_margin: {
    id: 's_margin', kind: 'side', act: 3, title: 'q.s_margin.title', summary: 'q.s_margin.summary', giver: 'dole',
    start: 'oath',
    stages: {
      oath: {
        text: 'q.s_margin.oath',
        objectives: [{ id: 'oath', type: 'choose', choice: 'sided_with', options: ['scribes'], text: 'q.s_margin.oath.oath', place: 'npc:dole' }],
        next: 'done',
      },
      done: { end: 'done' },
    },
    rewards: [{ xp: XP.CHAIN3 }, { standing: { scribes: 20, wardens: -5, heard: -15 } }, { flag: 'oath_scribes' }, { gear: { rarity: 'storied', ilvl: 40 } }],
    failIf: [{ when: { all: [{ choice: 'sided_with' }, { not: { choice: 'sided_with', option: 'scribes' } }] }, log: 's_margin.log.other' }],
  },

  // ---------------------------------------------------------------- the Heard
  h_hum: {
    id: 'h_hum', kind: 'side', act: 2, title: 'q.h_hum.title', summary: 'q.h_hum.summary', giver: 'ide',
    autoStart: { all: [act2On, { heard: { min: 2 } }, noSide] },
    start: 'find',
    stages: {
      find: {
        text: 'q.h_hum.find',
        objectives: [talk('ide', 'ide', 'q.h_hum.find.ide')],
        next: 'verse',
      },
      verse: {
        text: 'q.h_hum.verse',
        objectives: [{ id: 'loud', type: 'verse', cls: 'loud', text: 'q.h_hum.verse.loud' }],
        next: 'tell',
      },
      tell: {
        text: 'q.h_hum.tell',
        objectives: [talk('ide', 'ide', 'q.h_hum.tell.ide', { topic: 'hum' })],
        next: 'done',
      },
      done: { end: 'done' },
    },
    rewards: [{ xp: XP.CHAIN1 }, { standing: { heard: 10, wardens: -4 } }],
    failIf: [{ npcDead: 'ide', log: 'h_hum.log.ideDead' }],
  },
  h_doors: {
    id: 'h_doors', kind: 'side', act: 2, title: 'q.h_doors.title', summary: 'q.h_doors.summary', giver: 'ide',
    start: 'heart',
    stages: {
      heart: {
        text: 'q.h_doors.heart',
        objectives: [{ id: 'heart', type: 'dungeon', ev: 'relic_taken', dungeon: ['keystone_2', 'keystone_3', 'keystone_4', 'keystone_5'], text: 'q.h_doors.heart.heart' }],
        next: 'tell',
      },
      tell: {
        text: 'q.h_doors.tell', need: 'any',
        objectives: [
          talk('ide', 'ide', 'q.h_doors.tell.ide', { topic: 'doors', when: { npcAlive: 'ide' } }),
          talk('vael', 'vael', 'q.h_doors.tell.vael', { topic: 'doors' }),
        ],
        next: 'done',
      },
      done: { end: 'done' },
    },
    rewards: [{ xp: XP.CHAIN2 }, { standing: { heard: 15, scribes: -6 } }, { word: 'DREAD' }, { flag: 'host_knows' }],
  },
  h_host: {
    id: 'h_host', kind: 'side', act: 3, title: 'q.h_host.title', summary: 'q.h_host.summary', giver: 'vael',
    start: 'oath',
    stages: {
      oath: {
        text: 'q.h_host.oath',
        objectives: [{ id: 'oath', type: 'choose', choice: 'sided_with', options: ['heard'], text: 'q.h_host.oath.oath', place: 'npc:vael' }],
        next: 'done',
      },
      done: { end: 'done' },
    },
    rewards: [{ xp: XP.CHAIN3 }, { standing: { heard: 25, wardens: -30, scribes: -15 } }, { flag: 'oath_heard' }, { gear: { rarity: 'choir', ilvl: 40 } }],
    failIf: [{ when: { all: [{ choice: 'sided_with' }, { not: { choice: 'sided_with', option: 'heard' } }] }, log: 'h_host.log.other' }],
  },
};

// ---------------------------------------------------------------- the named people
// species: creaturemath.js ids; post: storymath.js STORY_POSTS (merged into holdmath.js POSTS).
export const ACT_NPCS = {
  ottilie: { species: 'villager', post: 'ottilie', faction: 'folk', dialogue: 'ottilie', name: 'npc.ottilie', role: 'npc.ottilie.role' },
  haskel: { species: 'dwarf', post: 'haskel', faction: 'folk', dialogue: 'haskel', name: 'npc.haskel', role: 'npc.haskel.role' },
  ilse: { species: 'warden', post: 'ilse', faction: 'wardens', dialogue: 'ilse', name: 'npc.ilse', role: 'npc.ilse.role' },
  rook: { species: 'scribe', post: 'rook', faction: 'scribes', dialogue: 'rook', name: 'npc.rook', role: 'npc.rook.role' },
  ide: { species: 'heard_cantor', post: 'ide', faction: 'heard', dialogue: 'ide', name: 'npc.ide', role: 'npc.ide.role',
    when: { not: againstHeard } },
  dole: { species: 'scribe', post: 'dole', faction: 'scribes', dialogue: 'dole', name: 'npc.dole', role: 'npc.dole.role' },
  archive_scribe: { species: 'scribe', post: 'archive_scribe', faction: 'scribes' },
  corwen: { species: 'traveller', post: 'corwen', faction: 'folk', dialogue: 'corwen', name: 'npc.corwen', role: 'npc.corwen.role' },
  vael: { species: 'heard_cantor', post: 'vael', faction: 'heard', dialogue: 'vael', name: 'npc.vael', role: 'npc.vael.role' },
  host1: { species: 'heard_cantor', post: 'host1', faction: 'heard' },
  host2: { species: 'heard_cantor', post: 'host2', faction: 'heard' },
  host3: { species: 'heard_cantor', post: 'host3', faction: 'heard' },
  penn: { species: 'warden', post: 'penn', faction: 'wardens', dialogue: 'penn', name: 'npc.penn', role: 'npc.penn.role' },
  vigil1: { species: 'warden', post: 'vigil1', faction: 'wardens' },
};
// the people of the Heard host fight you unless they know you (acts.js): not sided against them, and
// either sworn to them or known for an opened door
export const HOST_PEOPLE = ['vael', 'host1', 'host2', 'host3'];
export const hostFriendly = { all: [{ not: againstHeard }, { any: [sided('heard'), { quest: 'h_doors', state: 'done' }, { quest: 'h_doors', stage: 'tell' }] }] };
export { STORY_POSTS };

// ---------------------------------------------------------------- conversations
const END = 'd.common.leave';
const ev = (npc, topic) => ({ event: { type: 'talk', npc, topic } });
// the shared shape of a Keystone contact: first meeting, the vault (the quest's topic), the truth afterwards
function contactTalk(npc, kq, extra = {}) {
  const d = (s) => `d.${npc}.${s}`;
  return {
    npc,
    start: [
      ...(extra.coldFaction ? [{ when: { standing: { faction: extra.coldFaction, max: 'hostile' } }, node: 'cold' }] : []),
      { when: { quest: kq, stage: ['relit', 'taken'] }, node: 'after' },
      { when: { quest: kq, stage: ['find', 'contact'] }, node: 'first' },
      ...(extra.start || []),
      { when: { quest: kq, state: 'done' }, node: 'later' },
      { node: 'idle' },
    ],
    nodes: {
      ...(extra.coldFaction ? { cold: { lines: [d('cold.1')], replies: [{ text: END }] } } : {}),
      idle: { lines: [d('idle.1')], replies: [...(extra.idleReplies || []), { text: d('ask.vault'), next: 'vault' }, { text: END }] },
      first: { lines: [d('first.1'), d('first.2')], replies: [{ text: d('first.r1'), next: 'vault' }, { text: d('first.r2'), next: 'voice' }, ...(extra.firstReplies || []), { text: END }] },
      vault: {
        lines: [d('vault.1'), d('vault.2'), d('vault.3')],
        replies: [{ text: d('vault.r1'), effects: [ev(npc, `${kq}_rift`)], next: 'seal' }, { text: d('first.r2'), next: 'voice' }, { text: END, effects: [ev(npc, `${kq}_rift`)] }],
      },
      seal: { lines: [d('seal.1'), d('seal.2')], replies: [{ text: d('seal.r1') }] },
      voice: { lines: [d('voice.1'), d('voice.2')], replies: [{ text: d('voice.r1'), next: 'vault' }, { text: END }] },
      after: {
        lines: [d('after.1'), d('after.2')],
        replies: [{ text: d('after.r1'), effects: [ev(npc, `${kq}_after`)], next: 'truth' }],
      },
      truth: { lines: [d('truth.1'), d('truth.2'), d('truth.3')], replies: [...(extra.truthReplies || []), { text: d('truth.r1') }] },
      later: { lines: [d('later.1')], replies: [...(extra.idleReplies || []), { text: END }] },
      ...(extra.nodes || {}),
    },
  };
}

export const ACT_DIALOGUES = {
  ottilie: contactTalk('ottilie', 'ks_saal'),
  haskel: contactTalk('haskel', 'ks_oumbra'),
  ilse: contactTalk('ilse', 'ks_ithrax', {
    coldFaction: 'wardens',
    start: [
      { when: { quest: 'w_hearths', stage: 'tell' }, node: 'hearths' },
      { when: { quest: 'w_turned', stage: 'tell' }, node: 'turnedDone' },
    ],
    firstReplies: [{ text: 'd.ilse.ask.hearths', when: { quest: 'w_hearths', stage: 'tell' }, next: 'hearths' }],
    idleReplies: [{ text: 'd.ilse.ask.work', when: { all: [{ quest: 'w_turned', state: 'none' }, { not: { standing: { faction: 'wardens', max: 'wary' } } }] }, next: 'turned' }],
    truthReplies: [{ text: 'd.ilse.ask.work', when: { all: [{ quest: 'w_turned', state: 'none' }, { not: { standing: { faction: 'wardens', max: 'wary' } } }] }, next: 'turned' }],
    nodes: {
      hearths: { lines: ['d.ilse.hearths.1', 'd.ilse.hearths.2'], replies: [{ text: 'd.ilse.hearths.r1', effects: [ev('ilse', 'hearths')], next: 'idle' }] },
      turned: {
        lines: ['d.ilse.turned.1', 'd.ilse.turned.2'],
        replies: [{ text: 'd.ilse.turned.yes', effects: [{ start: 'w_turned' }], next: 'turnedGiven' }, { text: 'd.ilse.turned.no' }],
      },
      turnedGiven: { lines: ['d.ilse.turnedGiven.1'], replies: [{ text: END }] },
      turnedDone: { lines: ['d.ilse.turnedDone.1', 'd.ilse.turnedDone.2'], replies: [{ text: 'd.ilse.turnedDone.r1', effects: [ev('ilse', 'turned')] }] },
    },
  }),
  rook: contactTalk('rook', 'ks_hollow', {
    start: [
      { when: { quest: 's_walls', stage: 'tell' }, node: 'walls' },
      { when: { quest: 's_cut', stage: 'tell' }, node: 'cutDone' },
      { when: { quest: 's_cut', stage: 'soft' }, node: 'cutWait' },
    ],
    firstReplies: [{ text: 'd.rook.ask.walls', when: { quest: 's_walls', stage: 'tell' }, next: 'walls' }],
    idleReplies: [{ text: 'd.rook.ask.cut', when: { all: [{ quest: 's_cut', state: 'none' }, { any: [{ quest: 's_walls', state: 'done' }, { quest: 'ks_hollow', state: 'done' }] }] }, next: 'cut' }],
    truthReplies: [{ text: 'd.rook.ask.cut', when: { quest: 's_cut', state: 'none' }, next: 'cut' }],
    nodes: {
      walls: { lines: ['d.rook.walls.1', 'd.rook.walls.2'], replies: [{ text: 'd.rook.walls.r1', effects: [ev('rook', 'walls')], next: 'idle' }] },
      cut: {
        lines: ['d.rook.cut.1', 'd.rook.cut.2', 'd.rook.cut.3'],
        replies: [{ text: 'd.rook.cut.yes', effects: [{ start: 's_cut' }], next: 'cutWait' }, { text: 'd.rook.cut.no' }],
      },
      cutWait: { lines: ['d.rook.cutWait.1'], replies: [{ text: END }] },
      cutDone: { lines: ['d.rook.cutDone.1', 'd.rook.cutDone.2'], replies: [{ text: 'd.rook.cutDone.r1', effects: [ev('rook', 'cut')] }] },
    },
  }),

  ide: {
    npc: 'ide',
    start: [
      { when: { quest: 'h_doors', stage: 'tell' }, node: 'doorsDone' },
      { when: { quest: 'h_hum', stage: 'tell' }, node: 'humDone' },
      { when: { quest: 'h_hum', stage: 'verse' }, node: 'humWait' },
      { when: { heard: { min: 2 } }, node: 'hum' },
      { node: 'idle' },
    ],
    nodes: {
      idle: { lines: ['d.ide.idle.1', 'd.ide.idle.2'], replies: [{ text: 'd.ide.idle.r1', next: 'sister' }, { text: END }] },
      sister: { lines: ['d.ide.sister.1', 'd.ide.sister.2'], replies: [{ text: END }] },
      hum: {
        lines: ['d.ide.hum.1', 'd.ide.hum.2'],
        replies: [
          { text: 'd.ide.hum.r1', when: { quest: 'h_hum', state: ['none', 'active'] }, next: 'hum2' },
          { text: 'd.ide.idle.r1', next: 'sister' },
          { text: 'd.ide.doors.ask', when: { all: [{ quest: 'h_hum', state: 'done' }, { quest: 'h_doors', state: 'none' }] }, next: 'doors' },
          { text: END },
        ],
      },
      hum2: { lines: ['d.ide.hum2.1', 'd.ide.hum2.2'], replies: [{ text: 'd.ide.hum2.r1', effects: [{ start: 'h_hum' }, ev('ide', 'meet'), { codex: 'heardhost' }] }] },
      humWait: { lines: ['d.ide.humWait.1'], replies: [{ text: END }] },
      humDone: { lines: ['d.ide.humDone.1', 'd.ide.humDone.2'], replies: [{ text: 'd.ide.humDone.r1', effects: [ev('ide', 'hum')], next: 'doors' }] },
      doors: {
        lines: ['d.ide.doors.1', 'd.ide.doors.2'],
        replies: [{ text: 'd.ide.doors.yes', when: { quest: 'h_doors', state: 'none' }, effects: [{ start: 'h_doors' }] }, { text: 'd.ide.doors.no' }],
      },
      doorsDone: { lines: ['d.ide.doorsDone.1', 'd.ide.doorsDone.2'], replies: [{ text: 'd.ide.doorsDone.r1', effects: [ev('ide', 'doors')] }] },
    },
  },

  dole: {
    npc: 'dole',
    start: [
      { when: { standing: { faction: 'scribes', max: 'hostile' } }, node: 'cold' },
      { when: { quest: 'far_side', stage: 'dole' }, node: 'first' },
      { when: { quest: 's_walls', stage: 'tell' }, node: 'walls' },
      { node: 'idle' },
    ],
    nodes: {
      cold: { lines: ['d.dole.cold.1'], replies: [{ text: END }] },
      first: { lines: ['d.dole.first.1', 'd.dole.first.2'], replies: [{ text: 'd.dole.first.r1', next: 'nailhead' }] },
      nailhead: {
        lines: ['d.dole.nailhead.1', 'd.dole.nailhead.2', 'd.dole.nailhead.3'],
        replies: [{ text: 'd.dole.nailhead.r1', next: 'host' }, { text: 'd.dole.nailhead.r2', next: 'hermit' }],
      },
      host: { lines: ['d.dole.host.1', 'd.dole.host.2'], replies: [{ text: 'd.dole.nailhead.r2', next: 'hermit' }] },
      hermit: {
        lines: ['d.dole.hermit.1', 'd.dole.hermit.2'],
        replies: [{ text: 'd.dole.hermit.r1', effects: [ev('dole', 'nailhead'), { codex: ['nailhead', 'host'] }] }],
      },
      walls: { lines: ['d.dole.walls.1'], replies: [{ text: 'd.dole.walls.r1', effects: [ev('dole', 'walls')], next: 'idle' }] },
      idle: {
        lines: ['d.dole.idle.1'],
        replies: [
          { text: 'd.dole.ask.archive', next: 'archive' },
          { text: 'd.dole.ask.margin', when: { all: [{ quest: 's_margin', state: 'none' }, noSide, { quest: 's_cut', state: 'done' }, { standing: { faction: 'scribes', min: 'trusted' } }] }, next: 'margin' },
          { text: 'd.dole.ask.side', when: { all: [{ quest: 's_margin', state: 'none' }, noSide, { not: { all: [{ quest: 's_cut', state: 'done' }, { standing: { faction: 'scribes', min: 'trusted' } }] } }] }, next: 'notYet' },
          { text: END },
        ],
      },
      archive: { lines: ['d.dole.archive.1', 'd.dole.archive.2'], replies: [{ text: 'd.dole.back', next: 'idle' }, { text: END }] },
      notYet: { lines: ['d.dole.notYet.1'], replies: [{ text: 'd.dole.back', next: 'idle' }, { text: END }] },
      margin: {
        lines: ['d.dole.margin.1', 'd.dole.margin.2', 'd.dole.margin.3'],
        replies: [
          { text: 'd.dole.margin.yes', effects: [{ start: 's_margin' }, { choose: { id: 'sided_with', option: 'scribes' } }], next: 'sworn' },
          { text: 'd.dole.margin.no', next: 'idle' },
        ],
      },
      sworn: { lines: ['d.dole.sworn.1'], replies: [{ text: END }] },
    },
  },

  corwen: {
    npc: 'corwen',
    start: [
      { when: { quest: 'far_side', stage: 'hermit' }, node: 'first' },
      { when: { flag: 'bearer_known' }, node: 'idle' },
      { node: 'stranger' },
    ],
    nodes: {
      stranger: { lines: ['d.corwen.stranger.1'], replies: [{ text: 'd.corwen.stranger.r1', next: 'first' }, { text: END }] },
      first: { lines: ['d.corwen.first.1', 'd.corwen.first.2'], replies: [{ text: 'd.corwen.first.r1', next: 'went' }] },
      went: { lines: ['d.corwen.went.1', 'd.corwen.went.2', 'd.corwen.went.3'], replies: [{ text: 'd.corwen.went.r1', next: 'bearer' }] },
      bearer: { lines: ['d.corwen.bearer.1', 'd.corwen.bearer.2', 'd.corwen.bearer.3'], replies: [{ text: 'd.corwen.bearer.r1', next: 'choice' }, { text: 'd.corwen.bearer.r2', next: 'choice' }] },
      choice: {
        lines: ['d.corwen.choice.1', 'd.corwen.choice.2'],
        replies: [{ text: 'd.corwen.choice.r1', effects: [ev('corwen', 'bearer'), { codex: 'bearer' }] }],
      },
      idle: { lines: ['d.corwen.idle.1'], replies: [{ text: 'd.corwen.ask.shaft', next: 'shaft' }, { text: 'd.corwen.ask.why', next: 'why' }, { text: END }] },
      shaft: { lines: ['d.corwen.shaft.1', 'd.corwen.shaft.2'], replies: [{ text: 'd.corwen.back', next: 'idle' }, { text: END }] },
      why: { lines: ['d.corwen.why.1', 'd.corwen.why.2'], replies: [{ text: 'd.corwen.back', next: 'idle' }, { text: END }] },
    },
  },

  vael: {
    npc: 'vael',
    start: [
      { when: { quest: 'h_doors', stage: 'tell' }, node: 'doors' },
      { when: { choice: 'sided_with', option: 'heard' }, node: 'sworn' },
      { node: 'first' },
    ],
    nodes: {
      first: { lines: ['d.vael.first.1', 'd.vael.first.2'], replies: [{ text: 'd.vael.first.r1', next: 'host' }, { text: 'd.vael.first.r2', next: 'why' }, { text: END }] },
      host: { lines: ['d.vael.host.1', 'd.vael.host.2'], replies: [{ text: 'd.vael.first.r2', next: 'why' }, { text: 'd.vael.ask.join', when: { all: [{ quest: 'h_host', state: 'none' }, noSide] }, next: 'join' }, { text: END }] },
      why: { lines: ['d.vael.why.1', 'd.vael.why.2', 'd.vael.why.3'], replies: [{ text: 'd.vael.ask.join', when: { all: [{ quest: 'h_host', state: 'none' }, noSide] }, next: 'join' }, { text: END }] },
      join: {
        lines: ['d.vael.join.1', 'd.vael.join.2'],
        replies: [
          { text: 'd.vael.join.yes', when: { quest: 'h_doors', state: 'done' }, effects: [{ start: 'h_host' }, { choose: { id: 'sided_with', option: 'heard' } }], next: 'sworn' },
          { text: 'd.vael.join.notyet', when: { not: { quest: 'h_doors', state: 'done' } }, next: 'proof' },
          { text: 'd.vael.join.no' },
        ],
      },
      proof: { lines: ['d.vael.proof.1'], replies: [{ text: END }] },
      doors: { lines: ['d.vael.doors.1', 'd.vael.doors.2'], replies: [{ text: 'd.vael.doors.r1', effects: [ev('vael', 'doors')], next: 'host' }] },
      sworn: { lines: ['d.vael.sworn.1', 'd.vael.sworn.2'], replies: [{ text: END }] },
    },
  },

  penn: {
    npc: 'penn',
    start: [
      { when: { standing: { faction: 'wardens', max: 'hostile' } }, node: 'cold' },
      { when: { quest: 'w_hearths', stage: 'tell' }, node: 'hearths' },
      { when: { quest: 'w_turned', stage: 'tell' }, node: 'turned' },
      { when: { choice: 'sided_with', option: 'wardens' }, node: 'sworn' },
      { node: 'first' },
    ],
    nodes: {
      cold: { lines: ['d.penn.cold.1'], replies: [{ text: END }] },
      first: {
        lines: ['d.penn.first.1', 'd.penn.first.2'],
        replies: [
          { text: 'd.penn.ask.vigil', next: 'vigil' },
          { text: 'd.penn.ask.shaft', next: 'shaft' },
          { text: 'd.penn.ask.oath', when: { all: [{ quest: 'w_oath', state: 'none' }, noSide, { quest: 'w_turned', state: 'done' }, { standing: { faction: 'wardens', min: 'trusted' } }] }, next: 'oath' },
          { text: 'd.penn.ask.side', when: { all: [{ quest: 'w_oath', state: 'none' }, noSide, { not: { all: [{ quest: 'w_turned', state: 'done' }, { standing: { faction: 'wardens', min: 'trusted' } }] } }] }, next: 'notYet' },
        ],
      },
      vigil: { lines: ['d.penn.vigil.1', 'd.penn.vigil.2'], replies: [{ text: 'd.penn.back', next: 'first' }, { text: END }] },
      shaft: { lines: ['d.penn.shaft.1', 'd.penn.shaft.2'], replies: [{ text: 'd.penn.back', next: 'first' }, { text: END }] },
      notYet: { lines: ['d.penn.notYet.1'], replies: [{ text: 'd.penn.back', next: 'first' }, { text: END }] },
      oath: {
        lines: ['d.penn.oath.1', 'd.penn.oath.2', 'd.penn.oath.3'],
        replies: [
          { text: 'd.penn.oath.yes', effects: [{ start: 'w_oath' }, { choose: { id: 'sided_with', option: 'wardens' } }], next: 'sworn' },
          { text: 'd.penn.oath.no', next: 'first' },
        ],
      },
      sworn: { lines: ['d.penn.sworn.1'], replies: [{ text: 'd.penn.ask.shaft', next: 'shaft' }, { text: END }] },
      hearths: { lines: ['d.penn.hearths.1'], replies: [{ text: 'd.penn.hearths.r1', effects: [ev('penn', 'hearths')], next: 'first' }] },
      turned: { lines: ['d.penn.turned.1'], replies: [{ text: 'd.penn.turned.r1', effects: [ev('penn', 'turned')], next: 'first' }] },
    },
  },
};

// ---------------------------------------------------------------- the Codex
export const ACT_CODEX = {
  voices: { title: 'c.voices.title', text: 'c.voices.text', group: 'world' },
  saal: { title: 'c.saal.title', text: 'c.saal.text', group: 'world' },
  oumbra: { title: 'c.oumbra.title', text: 'c.oumbra.text', group: 'world' },
  watcher: { title: 'c.watcher.title', text: 'c.watcher.text', group: 'world' },
  unnamed: { title: 'c.unnamed.title', text: 'c.unnamed.text', group: 'world' },
  ks_saal: { title: 'c.ks_saal.title', text: 'c.ks_saal.text', group: 'places' },
  ks_oumbra: { title: 'c.ks_oumbra.title', text: 'c.ks_oumbra.text', group: 'places' },
  ks_watcher: { title: 'c.ks_watcher.title', text: 'c.ks_watcher.text', group: 'places' },
  ks_unnamed: { title: 'c.ks_unnamed.title', text: 'c.ks_unnamed.text', group: 'places' },
  rev_jailers: { title: 'c.rev_jailers.title', text: 'c.rev_jailers.text', group: 'world' },
  rev_ossuar: { title: 'c.rev_ossuar.title', text: 'c.rev_ossuar.text', group: 'world' },
  rev_seen: { title: 'c.rev_seen.title', text: 'c.rev_seen.text', group: 'world' },
  rev_name: { title: 'c.rev_name.title', text: 'c.rev_name.text', group: 'world' },
  truth: { title: 'c.truth.title', text: 'c.truth.text', group: 'world' },
  farside: { title: 'c.farside.title', text: 'c.farside.text', group: 'places' },
  archive: { title: 'c.archive.title', text: 'c.archive.text', group: 'places' },
  nailhead: { title: 'c.nailhead.title', text: 'c.nailhead.text', group: 'places' },
  nailring: { title: 'c.nailring.title', text: 'c.nailring.text', group: 'places' },
  shaft: { title: 'c.shaft.title', text: 'c.shaft.text', group: 'places' },
  bearer: { title: 'c.bearer.title', text: 'c.bearer.text', group: 'world' },
  host: { title: 'c.host.title', text: 'c.host.text', group: 'people' },
  heardhost: { title: 'c.heardhost.title', text: 'c.heardhost.text', group: 'people' },
  cutword: { title: 'c.cutword.title', text: 'c.cutword.text', group: 'world' },
};
// the Codex text of each later Keystone's dungeon entry (by its kind)
export const ACT_DUNGEON_CODEX = {
  keystone_saal: 'c.dungeon.keystone_saal', keystone_oumbra: 'c.dungeon.keystone_oumbra',
  keystone_ithrax: 'c.dungeon.keystone_ithrax', keystone_hollow: 'c.dungeon.keystone_hollow',
};
// the Keystones of the ledger: dungeon id -> the flags the quest book keeps
export const LEDGER_KEYSTONES = [
  { id: 'keystone_1', relit: 'keystone1_relit', plundered: 'ks1_plundered' },
  { id: 'keystone_2', relit: 'ks2_relit', plundered: 'ks2_plundered' },
  { id: 'keystone_3', relit: 'ks3_relit', plundered: 'ks3_plundered' },
  { id: 'keystone_4', relit: 'ks4_relit', plundered: 'ks4_plundered' },
  { id: 'keystone_5', relit: 'ks5_relit', plundered: 'ks5_plundered' },
];
export const TRUTHS = ['rev_jailers', 'rev_ossuar', 'rev_seen', 'rev_name'];
