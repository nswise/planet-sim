// ACTS (slice 3): the four later Keystones as dungeon kinds, pure (no three.js,
// no browser; tests/acts.test.mjs, tools/perf/smoke-acts.mjs). dungeonmath.js
// merges these tables into its own (a marked ACTS block), so the generator,
// the carving and the furnishing treat them as Founder vaults like keystone_1;
// dungeons.js reads the themes, the bosses' patterns and the relics from here.
//
// One Keystone per Voice of the Choir (LORE.md section 3, GAME.md act 2):
//   keystone_saal    Saal's Rift: drowned halls and flooded cisterns along the
//                    tidal corridor; the seal answers HUSH + BELL; the boss, the
//                    Tollmass, rings like the Drowned Bell (a toll you jump or
//                    walk away from).
//   keystone_oumbra  Oumbra's Fall: star-iron caverns under a ringfall basin; the
//                    seal answers BIND + STONE; the boss, the Brood-Mother,
//                    gives birth when hurt.
//   keystone_ithrax  Ithrax's Crown: ice halls and mirrors under the aurora; the
//                    seal answers VEIL + LIGHT; the boss, the Unblinking, sees
//                    you (its gaze feeds the Heard meter) and steps to you.
//   keystone_hollow  The Hollow Shelf: silent halls; the seal answers HUSH + SOFT
//                    and only to a quiet Verse; the boss must not be named: every
//                    Verse feeds it, HUSH stills it (then your blows tell).
//
// A seal with two words: each word is cut into its own wall before the seal
// (dungeonmath.js places one inscription per word, a key never behind its door),
// and the Verse spoken at the seal must hold both.
//
// Game numbers (not measurements) are in the tables below; the bosses' life is
// a creature's killJ (weaponmath.js HEALTH) x scale^3 x hpMul. Figures used:
// a person's jump at 4.0 m/s under 7.8 m/s2 is airborne 2 x 4.0 / 7.8 = 1.03 s
// (physics.js), so a toll warned 1.4 s ahead can be jumped.

// ---------- room templates (interior metres; dungeonmath.js TEMPLATES rules) ----------
export const KEYSTONE_TEMPLATES = {
  // Saal: a hall whose floor is a flooded basin a step deep (0.5 m, a person's step is 0.58 m)
  drowned:     { w: 10, d: 10, h: 4.8, basin: { depth: 0.5, inset: 1.0 }, style: 'founder', theme: 'water' },
  bell_hall:   { w: 20, d: 20, h: 8, cells: [2, 2], pillars: [[-6, -6], [6, -6], [-6, 6], [6, 6], [0, -7.2], [0, 7.2], [-7.2, 0], [7.2, 0]], pr: 0.7, role: 'boss', style: 'founder', theme: 'bell' },
  // Oumbra: star-iron columns left standing in a rough cavern
  brood:       { w: 9, d: 9, h: 5, pillars: [[-2.1, 1.6], [2.3, -1.9]], pr: 0.6, style: 'founder', theme: 'stariron' },
  brood_hall:  { w: 20, d: 20, h: 8, cells: [2, 2], pillars: [[-6, 4.5], [5.5, -5], [3, 6.5], [-4.5, -6]], pr: 0.9, role: 'boss', style: 'founder', theme: 'nest' },
  // Ithrax: long halls of ice and mirrors
  mirror:      { w: 8, d: 10, h: 5, style: 'founder', theme: 'mirror' },
  crown_hall:  { w: 20, d: 20, h: 8, cells: [2, 2], pillars: [[-5, -5], [5, -5], [-5, 5], [5, 5]], pr: 0.6, role: 'boss', style: 'founder', theme: 'crown' },
  // the Hollow Shelf: small still chambers, and a great empty hall with nowhere to hide
  silent:      { w: 7, d: 7, h: 4, style: 'founder', theme: 'silence' },
  hollow_hall: { w: 20, d: 20, h: 8, cells: [2, 2], role: 'boss', style: 'founder', theme: 'empty' },
};

// ---------- kinds (dungeonmath.js KINDS format) ----------
const base = {
  style: 'founder', levels: 3, entry: 'entry', beforeStair: [null, 'seal'], branchDepth: 2, maxLoops: 2, lift: true,
};
export const KEYSTONE_KINDS = {
  keystone_saal: {
    ...base, rooms: [13, 22], main: [[3, 4], [3, 4], [0, 1]], end: ['bell_hall', 'keystone'],
    mainPool: [
      [['corridor', 3], ['drowned', 2], ['crossing', 2], ['crypt', 1]],
      [['drowned', 3], ['cistern', 2], ['corridor', 2]],
      [['corridor', 3], ['drowned', 1]],
    ],
    sidePool: [['crypt', 2], ['treasury', 2], ['drowned', 2], ['cistern', 1], ['corridor', 1]],
    branches: [4, 6], loopP: 0.35, keyLocks: [1, 2], keyLockP: 1,
    seal: { p: 1, word: 'BELL', words: ['HUSH', 'BELL'] },
    ilvl: 30, levelIlvl: 3,
  },
  keystone_oumbra: {
    ...base, rooms: [13, 22], main: [[3, 4], [2, 3], [0, 1]], end: ['brood_hall', 'keystone'],
    mainPool: [
      [['corridor', 2], ['brood', 3], ['crossing', 2]],
      [['brood', 3], ['pillared', 1], ['corridor', 2]],
      [['corridor', 3], ['brood', 1]],
    ],
    sidePool: [['brood', 3], ['treasury', 2], ['crypt', 1], ['corridor', 1]],
    branches: [5, 7], loopP: 0.4, keyLocks: [2, 2], keyLockP: 1,
    seal: { p: 1, word: 'STONE', words: ['BIND', 'STONE'] },
    ilvl: 30, levelIlvl: 3,
  },
  keystone_ithrax: {
    ...base, rooms: [13, 21], main: [[4, 5], [2, 3], [0, 1]], end: ['crown_hall', 'keystone'],
    mainPool: [
      [['corridor', 3], ['mirror', 3], ['crossing', 1]],
      [['mirror', 3], ['pillared', 1], ['corridor', 2]],
      [['corridor', 3], ['mirror', 1]],
    ],
    sidePool: [['mirror', 2], ['treasury', 2], ['crypt', 1], ['corridor', 1]],
    branches: [4, 6], loopP: 0.3, keyLocks: [1, 2], keyLockP: 1,
    seal: { p: 1, word: 'LIGHT', words: ['VEIL', 'LIGHT'] },
    ilvl: 34, levelIlvl: 3,
  },
  keystone_hollow: {
    ...base, rooms: [12, 20], main: [[2, 3], [2, 3], [1, 2]], end: ['hollow_hall', 'keystone'],
    mainPool: [
      [['corridor', 3], ['silent', 3], ['crypt', 1]],
      [['silent', 3], ['crossing', 1], ['corridor', 2]],
      [['corridor', 3], ['silent', 1]],
    ],
    sidePool: [['silent', 3], ['treasury', 2], ['crypt', 2]],
    branches: [4, 6], loopP: 0.3, keyLocks: [2, 2], keyLockP: 1,
    seal: { p: 1, word: 'SOFT', words: ['HUSH', 'SOFT'], quiet: true },
    ilvl: 38, levelIlvl: 3,
  },
};
export const isKeystoneKind = (kind) => kind === 'keystone' || (typeof kind === 'string' && kind.startsWith('keystone_'));

// ---------- who lives there (dungeonmath.js SPAWNS format: per level) ----------
export const KEYSTONE_SPAWNS = {
  keystone_saal: [
    [['heard_cantor', 1], ['wight', 3]],
    [['wight', 2], ['choir_stalker', 2]],
    [['choir_stalker', 2], ['mi_go', 1], ['shoggoth', 0.25]],
  ],
  keystone_oumbra: [
    [['giant_spider', 3], ['heard_cantor', 1]],
    [['giant_spider', 2], ['mi_go', 2], ['choir_stalker', 1]],
    [['mi_go', 2], ['choir_stalker', 2], ['star_spawn', 0.4]],
  ],
  keystone_ithrax: [
    [['wight', 2], ['heard_cantor', 1]],
    [['choir_stalker', 3], ['wight', 1]],
    [['choir_stalker', 3], ['star_spawn', 0.3]],
  ],
  keystone_hollow: [
    [['wight', 3]],
    [['wight', 2], ['choir_stalker', 1]],
    [['choir_stalker', 2], ['shoggoth', 0.2]],
  ],
};
export const KEYSTONE_SPAWN_COUNT = {
  drowned: [1, 2], brood: [1, 3], mirror: [1, 2], silent: [0, 1],
  bell_hall: [0, 0], brood_hall: [0, 0], crown_hall: [0, 0], hollow_hall: [0, 0],
};
export const KEYSTONE_CHESTS = { drowned: [0, 0], brood: [0, 0], mirror: [0, 0], silent: [0, 0] };
export const KEYSTONE_TRAPS = { drowned: [['vent', 1]], brood: [['pit', 1], ['plate', 2]], mirror: [['plate', 2], ['vent', 1]], silent: [['pit', 2], ['plate', 1]] };

// ---------- the bosses (dungeonmath.js BOSSES format, plus a pattern) ----------
// Effective life (J of blunt blows, weaponmath.js HEALTH x scale^3 x hpMul):
// Tollmass 12,000 x 0.8^3 x 1.6 = 9.8 kJ; Brood-Mother 1,600 x 2.0^3 x 1.4 = 17.9 kJ;
// the Unblinking 2,500 x 1.4^3 x 1.6 = 11.0 kJ; the Unnamed 1,400 x 1.5^3 x 3.0 =
// 14.2 kJ (4.7 kJ while hushed). The first Keystone's Turned Lamp is 3.3 kJ: the
// later vaults lie thousands of kilometres out, where the moon is more dangerous.
// The Tollmass (a shoggoth) and the Unblinking (a choir stalker) are horrors:
// plain iron does a twentieth (weaponmath.js HORROR_ORDINARY); star-iron,
// orichalcum, deep silver, fire and the Cant bite in full. Their contacts say so.
export const KEYSTONE_BOSSES = {
  keystone_saal: {
    creature: 'shoggoth', scale: 0.8, hpMul: 1.6, name: 'tollmass', summon: 'wight', summonS: [20, 12], summonCap: 2,
    pattern: 'toll', tollS: [9, 6], warnS: 1.4, tollR: 14, tollHp: [8, 13], tollHeard: 2,
  },
  keystone_oumbra: {
    creature: 'giant_spider', scale: 2.0, hpMul: 1.4, name: 'broodMother', summon: 'giant_spider', summonS: [14, 8], summonCap: 4,
    pattern: 'brood', bursts: [0.75, 0.5, 0.25], burstN: 2,
  },
  keystone_ithrax: {
    creature: 'choir_stalker', scale: 1.4, hpMul: 1.6, name: 'unblinking', summon: null,
    pattern: 'gaze', gazeR: 24, gazeHeard: [0.4, 1.5], blinkS: [10, 6], blinkMinM: 9, blinkToM: 3.2,
  },
  keystone_hollow: {
    creature: 'wight', scale: 1.5, hpMul: 3.0, name: 'unnamed', summon: 'wight', summonS: [22, 14], summonCap: 2,
    pattern: 'unnamed', hearR: 40, healLoud: 0.25, healPlain: 0.08, healName: 1, hushS: 10,
  },
};

// ---------- what each holds and how it looks ----------
// relic: an itemtables.js RELICS id laid in the reliquary with the rest (Survival).
// rune / spire: the colours of its rune light and its spire's tip and beam (idle).
export const KEYSTONE_THEMES = {
  keystone: { relic: null, rune: 0x62d6b4, spire: 0x7ee8c8, fog: null },
  keystone_saal: { relic: 'bell_clapper', rune: 0x4aa8d8, spire: 0x5cc0f0, water: true },
  keystone_oumbra: { relic: 'mother_ring', rune: 0xc06aff, spire: 0xb070ff, crystals: true },
  keystone_ithrax: { relic: 'eyeshut_visor', rune: 0xbfe8ff, spire: 0xd8f4ff, mirrors: true, readDark: true },
  keystone_hollow: { relic: 'last_word', rune: 0x9aa0a8, spire: 0xb8bcc4, silence: true },
};
// The Crown's sight puzzle: its ice walls throw a lit lamp back at you, so its
// inscriptions (both seal words among them) can only be read with your lantern out
// (main.js L): "don't follow your reflection, follow the runes" (Sister Ilse).
export const readsInDark = (kind) => !!(KEYSTONE_THEMES[kind] && KEYSTONE_THEMES[kind].readDark);
// which story place (storyplaces.js) holds which kind
export const KEYSTONE_OF_PLACE = { keystone_2: 'keystone_saal', keystone_3: 'keystone_oumbra', keystone_4: 'keystone_ithrax', keystone_5: 'keystone_hollow' };
export const PLACE_OF_KIND = Object.fromEntries(Object.entries(KEYSTONE_OF_PLACE).map(([p, k]) => [k, p]));
// op-id slots for the story's Keystones (dungeonmath.js opId: far above any placed dungeon's index)
export const STORY_DUNGEON_IDX = { keystone_2: 9002, keystone_3: 9003, keystone_4: 9004, keystone_5: 9005 };

// ---------- a seal with one word or two ----------
// e: an edge { word, words?, quiet? }; words: a Set of the Verse's words; cls: its
// class (factionmath.js verseClass: 'loud', 'seal' or 'plain').
export function sealWords(e) { return e && Array.isArray(e.words) && e.words.length ? e.words : e && e.word ? [e.word] : []; }
export function opensSealEdge(e, words, cls = 'plain') {
  if (!e || !words) return false;
  if (e.quiet && cls === 'loud') return false;
  const ws = sealWords(e);
  return ws.length > 0 && ws.every((w) => words.has(w));
}

// ---------- the bosses' patterns (pure; dungeons.js applies what they say) ----------
// st: the boss's own state, kept on its agent; io: { dt, dist (m to you), feet (m of
// your feet over its floor), phase (1 or 2), hp (0..1) }. Returns `out` filled:
// { warn, toll (hurt hp), heard (to add), blink, summon (n), say (text key) }.
export function newBossState() { return { t: 0, next: 0, warned: false, blinkT: 0, bursts: 0, hushT: 0, heal: 0 }; }
export function bossStep(B, st, io, out = {}) {
  out.warn = false; out.toll = 0; out.heard = 0; out.blink = false; out.summon = 0; out.say = null;
  if (!B || !B.pattern || !st) return out;
  const dt = io.dt || 0, ph = io.phase === 2 ? 1 : 0;
  st.t += dt;
  if (st.hushT > 0) st.hushT = Math.max(0, st.hushT - dt);
  switch (B.pattern) {
    case 'toll': {
      if (!st.next) st.next = st.t + B.tollS[ph];
      if (!st.warned && st.t >= st.next - B.warnS) { st.warned = true; out.warn = true; out.say = 'tollWarn'; }
      if (st.t >= st.next) {
        st.warned = false; st.next = st.t + B.tollS[ph];
        out.say = 'toll';
        if (io.dist <= B.tollR && io.feet < 0.4) {
          const k = 1 - Math.max(0, io.dist - 4) / (B.tollR - 4);   // full near the boss, less at the edge
          out.toll = Math.round(B.tollHp[0] + (B.tollHp[1] - B.tollHp[0]) * Math.max(0, Math.min(1, k)));
          out.heard = B.tollHeard;
        }
      }
      break;
    }
    case 'brood': {
      while (st.bursts < B.bursts.length && io.hp < B.bursts[st.bursts]) { st.bursts++; out.summon += B.burstN; out.say = 'brood'; }
      break;
    }
    case 'gaze': {
      if (io.dist <= B.gazeR) out.heard = B.gazeHeard[ph] * dt;
      st.blinkT += dt;
      if (st.blinkT >= B.blinkS[ph] && io.dist > B.blinkMinM && io.dist < 40) { st.blinkT = 0; out.blink = true; out.say = 'blink'; }
      break;
    }
    case 'unnamed': break;   // it answers Verses (bossHears), not time
    default: break;
  }
  return out;
}
// The Unnamed hears a Verse spoken within B.hearR: returns { heal (0..1 of its life), hush (s), say }.
// words: the Verse's words (Set or array); cls: 'loud' | 'seal' | 'plain'.
export function bossHears(B, st, words, cls) {
  const out = { heal: 0, hush: 0, say: null };
  if (!B || B.pattern !== 'unnamed' || !st) return out;
  const has = (w) => (words && (words.has ? words.has(w) : words.includes(w)));
  if (has('HOLLOW')) { out.heal = B.healName; out.say = 'named'; return out; }     // the forbidden word near it: it remembers itself
  if (has('HUSH')) { st.hushT = B.hushS; out.hush = B.hushS; out.say = 'hushed'; return out; }
  out.heal = cls === 'loud' ? B.healLoud : B.healPlain;
  out.say = 'fed';
  return out;
}
// How much of a blow's harm the boss keeps (dungeons.js restores the rest: hpMul).
// While the Unnamed is hushed, every blow tells in full.
export const bossTakesFull = (B, st) => !!(B && B.pattern === 'unnamed' && st && st.hushT > 0);
