// FACTIONS (browser side of factionmath.js): people remember what you do. The
// Wardens, the Scribes, the Heard (the cult who want the Nail pulled out) and the
// ordinary folk each keep a standing with you, saved per planet; FACTIONS.md has
// the design, factionmath.js the rules and numbers, factions.text.js every line.
//
// What it does (no new key):
//   - Acts count only when someone saw or heard them: a kill, a blow, a loud
//     Verse near a Warden or a Scribe, a sealed Verse a Warden sees. The news
//     lands a minute later on the witness's faction and the folk, unless every
//     witness is killed first. The Choir's stages (The Hum, Heard) are noticed
//     by the cult at once. A one-line note says when a standing moves.
//   - Each person meets you by their faction's tier: friendly, wary, refusing,
//     warning you off, or (Survival only) attacking. Armed people fight through
//     weapons.js (a.wpn.hostileUntil); the unarmed run.
//   - The Wardens' Founder Seal: a Warden fighting you binds your voice (25 s):
//     cant.castActive (X and the grimoire's Cast button) refuses, and says why.
//   - The Heard Cantors: rare, on the Watched side, mostly at night and in the
//     Wink, more as your Heard meter rises (none while Unheard). They walk to
//     your loudest recent Verse; at The Hum or above one comes to you and makes
//     its one offer (E accepts: a forbidden word; walking away refuses, and it
//     turns on you). Hostile Cantors keep their distance and speak a shove or a
//     kindling Verse (the fire system's own ignite) on a cooldown; their Verses
//     are heard (your meter rises a little, horrors near are drawn). A dead
//     Cantor may carry a scrap that teaches a forbidden word when searched.
//   - Talking: E on a living person within 3 m, after every other E use. One
//     line by faction, tier, time of day and your Heard stage. Trusted Scribes
//     teach a word for food or ore (one a day each); trusted Wardens give a
//     ration or arrows once a day; others may take a share of food.
//   - The Warden waystation refuses its cache and rest to one the Wardens hunt.
//   - The pack drawer (I) lists each faction's tier.
// Creative: standings still change; nobody attacks, binds or casts at you.
//
// Hooks (on the instances, as weapons.js does): livingWorld.update (its frame,
// before weapons.js), cant.onVerseHeard, livingWorld.onCreatureAlert /
// onCreatureHurt / onCreatureKilled, cant.castActive, survival.pickup (E),
// body.extraPrompt, dig.renderDrawer, and weapons.js W.sidesWith (who answers a
// cry for help). main.js: one import and one install line, marked "FACTIONS hook".

import * as THREE from 'three';
import { CREATURE_SPECS } from './creaturemath.js';
import { HOSTILE_S, ARMED, CALL_M } from './weaponmath.js';
import { heardMeter, watchedShare } from './heard.js';
import { choirStage, LEXICON } from './cant.js';
import { weatherState } from './weatherhook.js';
import {
  FACTIONS, FACTION_IDS, factionOf, tierOf, TIER_RANK, EVENTS, killEvent, hurtEvent, sightRadius, witnessesOf,
  Standing, stageEvents, verseClass, wardenTurns, hostility, RECRUIT, newRecruit, stepRecruit, CULT, cantorChance,
  cantorCap, lineKey, pickLine, dayIndex, forbiddenWord, scribeWord, tradePayment, foodToGive, TRADE, sidesWith,
  BIND, shouldBind, cantorVerse, cantorCooldown, wardenGift, canTradeToday,
} from './factionmath.js';
import { LINES, RECRUIT as RTXT, CANTOR, BOUND, TALK, WAYSTATION, NOTES, NEWS_LOST, SEEN } from './factions.text.js';

const TALK_M = 3;               // m from your feet to a person you can talk to
const LOOT_REACH = 2.8;         // weapons.js: m to a body you can search
const REST_NEAR_M = 5;          // body.js REST_REACH (3.5 m) and a little: the waystation hearth
const LOUD_KEEP_S = 600;        // a loud Verse draws the cult for this long
const HURT_EVERY_S = 30;        // one "you struck" event per person per this long (a fight is one act)
const WARN_GRACE_S = 8;         // after a warning, closer than WARN_CLOSE_M after this: they attack
const WARN_CLOSE_M = 6;
const SCRAP_CHANCE = 0.6;       // a dead Cantor carries a written scrap
const CANTOR_HEX = 0x9b2d6f;    // the cult's Verse ring (wine-violet; cantfx's Unnamed is 0xe879f9)
const SEAL_HEX = 0xfbbf24;      // cantfx VOICE_HEX.FOUNDER
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const nameOf = (id) => (CREATURE_SPECS[id] ? CREATURE_SPECS[id].name.toLowerCase() : id);
const hashU = (n) => { let h = (n | 0) * 2654435761; h ^= h >>> 15; return h >>> 0; };

export function installFactions(d) {
  const { livingWorld: lw, cant, survival, body, dig, fire, firstHour, terrain, $ } = d;
  if (!lw || lw.__factions) return null;
  lw.__factions = true;
  const minds = lw.minds, pack = dig && dig.pack;
  const S = new Standing();
  const isSurv = () => !!(survival && survival.isSurvival && survival.isSurvival());
  const now = () => (minds.ctx ? minds.ctx.now || 0 : 0);
  const weapons = () => (typeof window !== 'undefined' ? window.__weapons : null);
  const FX = {
    S, perfMs: 0, bound: 0, offer: null, pending: null, lastLoud: null, tier: 0,
    pos: new THREE.Vector3(), U: new THREE.Vector3(0, 1, 0), F: new THREE.Vector3(0, 0, -1), notes: [],
    tradeDays: new Map(),
  };
  const fac = (a) => a.fac || (a.fac = { rec: newRecruit(), cd: 2 + Math.random() * 3, lastBind: -1e9, fightSince: 0, warnedAt: -1e9, hurtAt: -1e9 });

  // ---------- notes and toasts ----------
  let toastT = 0;
  const queue = [];
  const say = (msg) => {
    if (!msg || queue.includes(msg)) return;
    if (queue.length >= 5) queue.shift();          // a busy fight: keep the latest few
    queue.push(msg);
  };
  function noteChanges(changes) {
    // one note per faction, worse or better
    for (const c of changes || []) {
      const n = NOTES[c.faction];
      if (!n) continue;
      say(c.d < 0 ? n.worse : n.better);
      if (c.tierFrom !== c.tierTo) say(`${FACTIONS[c.faction].short}: ${c.tierTo}`);
    }
    if (changes && changes.length) redraw();
  }
  const applyNow = (event, to = null) => noteChanges(S.apply(event, to));
  const redraw = () => { if (drawerOpen() && dig.renderDrawer) dig.renderDrawer(true); };
  const drawerOpen = () => { const e = $ && $('invDrawer'); return !!(e && e.classList.contains('open')); };

  // ---------- witnesses ----------
  function envNow() { const c = minds.ctx || {}; return { night: !!c.night, wink: !!c.wink }; }
  // An act at pos (the victim, if any, excluded as a witness unless it lives: pass skip for a kill).
  function witnessed(event, pos, skip = null, opts = {}) {
    const ws = opts.witnesses || witnessesOf(lw.agents, pos, envNow(), skip);
    const e = S.queue.add(event, ws, { to: opts.to || null });
    if (e) S.dirty = true;
    return ws.length;
  }

  // ---------- the Choir's ear: Verses ----------
  if (cant && cant.onVerseHeard) cant.onVerseHeard((ev) => {
    const comp = ev.comp, cls = verseClass(comp), surv = isSurv(), t = now();
    const aud = comp && comp.valid ? comp.audibilityDelta || 0 : 0;
    // the cult walks towards your loudest recent Verse
    const L = FX.lastLoud, age = L ? t - L.t : Infinity;
    if (aud > 0 && (!L || age > LOUD_KEEP_S || aud >= L.aud * Math.exp(-age / LOUD_KEEP_S))) FX.lastLoud = { x: ev.pos.x, y: ev.pos.y, z: ev.pos.z, aud, t };
    const wardens = [], scribes = [];
    for (const h of ev.heard) {
      const a = h.agent;
      if (!a || a.dead) continue;
      if (a.id === 'heard_cantor') { const r = fac(a).rec; if (r.phase === 'idle' || r.phase === 'approach') h.reaction = 'drawn'; else h.reaction = null; continue; }
      if (a.id === 'warden') {
        if (cls === 'loud') {
          wardens.push({ uid: a.uid, faction: 'wardens' });
          if (wardenTurns({ cls, dist: h.dist, radius: ev.radius, armed: true, survival: surv })) {
            h.reaction = null;            // it does not flee: it comes for you
            const st = a.wpn || (a.wpn = {});
            st.hostileUntil = t + HOSTILE_S.npc; st.fleeUntil = 0;
          }
        } else if (cls === 'seal' && h.dist <= sightRadius(envNow())) wardens.push({ uid: a.uid, faction: 'wardens' });
      } else if (a.id === 'scribe' && cls === 'loud') scribes.push({ uid: a.uid, faction: 'scribes' });
    }
    if (wardens.length) witnessed(cls === 'loud' ? 'verse_loud' : 'verse_seal', ev.pos, null, { witnesses: wardens });
    // the cult needs no witness for a loud Verse: the Choir carries it to them (quietly, no note)
    if (wardens.length && cls === 'loud') S.add('heard', EVENTS.verse_loud.deltas.heard || 0);
    if (scribes.length) witnessed('verse_loud_scribe', ev.pos, null, { witnesses: scribes });
  });

  // ---------- the Wardens' Founder Seal on your voice ----------
  if (cant && cant.castActive && !cant.__factions) {
    cant.__factions = true;
    const cast0 = cant.castActive.bind(cant);
    cant.castActive = (ctx) => {
      if (FX.bound > 0) {
        const msg = BOUND.cast(Math.ceil(FX.bound));
        if (cant._toast) cant._toast(msg);
        return { valid: false, reason: msg };
      }
      return cast0(ctx);
    };
  }
  function bindVoice(a) {
    FX.bound = BIND.S;
    fac(a).lastBind = now();
    say(BOUND.start(BIND.S));
    pulse(FX.pos.clone().addScaledVector(FX.U, -1.5), SEAL_HEX, 3.5, 1.2);
    pulse(a.pos.clone().addScaledVector(FX.U, 0.2), SEAL_HEX, 2, 0.8);
  }
  const pulse = (p, hex, r, s) => { if (cant && cant._spawnPulse) cant._spawnPulse(p, FX.U, hex, r, s); };

  // ---------- blows and deaths ----------
  const playerSources = new Set(['melee', 'arrow', 'thrown', 'boulder', 'brace', 'cant']);
  if (lw.onCreatureHurt) lw.onCreatureHurt((ev) => {
    const a = ev.agent, f = factionOf(ev.id);
    if (!f || !a || ev.reaction === 'dead' || !playerSources.has(ev.source)) return;
    const st = fac(a), t = now();
    if (a.id === 'heard_cantor') {
      st.attacked = true;
      // the cult answers together
      for (const o of lw.agents) if (o !== a && !o.dead && o.id === 'heard_cantor' && o.pos.distanceTo(a.pos) < CALL_M) fac(o).attacked = true;
    }
    // defending yourself against someone fighting you is not a new act
    const fighting = (a.wpn && a.wpn.hostileUntil > t && st.fightSince && t - st.fightSince > 0.5) || st.rec.phase === 'hostile';
    if (fighting || t - st.hurtAt < HURT_EVERY_S) return;
    st.hurtAt = t;
    witnessed(hurtEvent(f), a.pos, null);        // the one struck is a witness too, if it lives
  });
  if (lw.onCreatureKilled) lw.onCreatureKilled((ev) => {
    const a = ev.agent, f = factionOf(ev.id);
    if (!f || !a || !ev.person) return;
    if (a.id === 'heard_cantor' && Math.random() < SCRAP_CHANCE) fac(a).scrap = true;
    const n = witnessed(killEvent(f), a.pos, a.uid);
    if (n) say(SEEN(n));
  });
  // who answers a cry for help (weapons.js callForHelp)
  const W0 = weapons();
  if (W0) W0.sidesWith = (o, src) => sidesWith(factionOf(o.id), factionOf(src.id));

  // ---------- meeting people ----------
  const armedPlayer = () => { const W = weapons(); const w = W && W.held ? W.held() : null; return !!(w && w.cls !== 'fist'); };
  const loudLately = () => !!(FX.lastLoud && now() - FX.lastLoud.t < 90 && FX.lastLoud.aud >= 8);
  function moodOf(a, f) {
    return hostility(f, S.tier(f), {
      survival: isSurv(), armed: armedPlayer(), loud: loudLately(), joined: S.joined, choirTier: FX.tier,
      refused: !!(a.fac && a.fac.rec.phase === 'refused'), armedMember: ARMED.has(a.id),
    });
  }
  function setMode(a, mode, hold = 0.6, target = null) {
    const m = minds.mind(a), t = now();
    m.forced = mode; m.forcedUntil = t + hold; m.mode = mode;
    if (target) { m.lastKnown = { x: target.x, y: target.y, z: target.z }; m.lastT = t; }
  }
  function attack(a) {
    const st = a.wpn || (a.wpn = {}), t = now();
    if (!(st.hostileUntil > t)) st.hostileUntil = t + HOSTILE_S.npc;
    st.fleeUntil = 0;
  }
  // The creatures' alert hook: a person who notices you meets you by their tier.
  if (lw.onCreatureAlert) lw.onCreatureAlert((ev) => {
    const a = ev.agent, f = a && factionOf(a.id);
    if (!f || f === 'heard' || a.dead) return;
    const r = meet(a, f, ev.dist);
    if (r) ev.reaction = r;
  });
  // Returns a mind mode to use now, or null (keep the default).
  function meet(a, f, dist) {
    const mood = moodOf(a, f), st = fac(a), t = now(), surv = isSurv();
    if (mood === 'attack' && surv) {
      if (ARMED.has(a.id)) { attack(a); return 'attack'; }
      (a.wpn || (a.wpn = {})).fleeUntil = t + 12; return 'backoff';
    }
    if (mood === 'flee') { (a.wpn || (a.wpn = {})).fleeUntil = t + 10; return 'backoff'; }
    if (mood === 'warn' && dist < 25) {
      if (t - st.warnedAt > 60) {
        st.warnedAt = t;
        say(`${cap(nameOf(a.id))}: "${pickLine(LINES, f, 'warn', hashU(a.uid))}"`);
      } else if (surv && ARMED.has(a.id) && t - st.warnedAt > WARN_GRACE_S && dist < WARN_CLOSE_M && S.tier(f) === 'hostile') {
        attack(a); return 'attack';      // you were told
      }
      return ARMED.has(a.id) ? 'threaten' : 'backoff';
    }
    return null;
  }
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // ---------- the cult ----------
  let cultT = CULT.CHECK_S * 0.5;
  function cultSpawn(args) {
    if (!(args.alt < 60) || !terrain || !terrain.ready || !lw._trySpawnNear) return;
    const c = minds.ctx || {};
    const p = cantorChance({ tier: FX.tier, night: !!c.night, wink: !!c.wink, watched: watchedShare(args.U.x) });
    if (!(p > 0)) return;
    let n = 0;
    for (const a of lw.agents) if (a.id === 'heard_cantor' && !a.dead) n++;
    if (n >= cantorCap(FX.tier) || Math.random() >= p) return;
    lw._trySpawnNear('heard_cantor', args.pos, args.U, args.N, args.E, null);
  }
  // Its wine-dark robe: the pilgrim's model tinted once it has loaded.
  const tintCol = new THREE.Color(), emCol = new THREE.Color();
  function tint(a) {
    if (a.fac && a.fac.tinted) return;
    if (!a.loaded) return;
    fac(a).tinted = true;
    const sp = a.spec || {};
    tintCol.setHex(sp.tint || 0x4a1830); emCol.setHex(sp.robeEmissive || 0x1c0828);
    a.group.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const out = mats.map((m) => {
        const c = m.clone();
        if (c.color) c.color.lerp(tintCol, 0.7);
        if (c.emissive) c.emissive.copy(emCol);
        return c;
      });
      o.material = Array.isArray(o.material) ? out : out[0];
    });
  }
  // One Cantor, 4 Hz: recruitment, its walk, its fight.
  const feet = new THREE.Vector3(), tmp = new THREE.Vector3();
  function cantorTick(a, dt, pos) {
    const st = fac(a), t = now(), surv = isSurv(), dist = a.pos.distanceTo(feet);
    tint(a);
    const heardRank = TIER_RANK[S.tier('heard')];
    const accept = FX.offer && FX.offer.a === a && FX.offer.accepted;
    const r = stepRecruit(st.rec, { dt, dist, tier: FX.tier, attacked: st.attacked, accept, joined: S.joined, hostileTier: heardRank <= 1 });
    if (r.event === 'offer') {
      const word = forbiddenWord((w) => cant && cant.knownWords && cant.knownWords.has(w));
      FX.offer = { a, word, accepted: false };
    } else if (r.event === 'accept') acceptOffer(a);
    else if (r.event === 'refuse') { say(RTXT.refuse); applyNow('recruit_refuse'); if (FX.offer && FX.offer.a === a) FX.offer = null; }
    else if (r.event === 'hostile') { if (dist < 60) say(RTXT.hostile); if (FX.offer && FX.offer.a === a) FX.offer = null; }
    if (FX.offer && FX.offer.a === a && st.rec.phase !== 'offer') FX.offer = null;
    // what it does
    const ph = st.rec.phase;
    const mood = ph === 'hostile' ? (surv ? 'attack' : 'warn') : moodOf(a, 'heard');
    if (ph === 'hostile' && mood === 'attack') {
      a.verseAlarm = null;
      if (a.wpn && (a.hp === undefined || a.hp >= 0.3)) a.wpn.fleeUntil = 0;   // badly hurt, it runs
      if (a.wpn && a.wpn.fleeUntil > t) return;
      if (dist > CULT.KEEP_M[1]) setMode(a, 'drawn', 0.6, feet);
      else if (dist < CULT.KEEP_M[0]) { minds.mind(a).threat = { x: feet.x, y: feet.y, z: feet.z }; setMode(a, 'backoff'); }
      else setMode(a, 'stare');
      st.cd -= dt;
      const v = cantorVerse({ dist, cooldown: st.cd, fuelUnderYou: true, seed: hashU(a.uid + Math.floor(t)) });
      if (v.ok) { st.cd = cantorCooldown(Math.random()); cantorCast(a, v.verse, dist); }
      return;
    }
    if (ph === 'hostile') { setMode(a, dist < 10 ? 'backoff' : 'stare'); return; }
    if (ph === 'approach') { a.verseAlarm = null; setMode(a, 'drawn', 0.6, feet); return; }
    if (ph === 'offer') { a.verseAlarm = null; setMode(a, 'greet'); return; }
    if (ph === 'refused') { setMode(a, 'stare'); return; }
    if (mood === 'friendly' && dist < 20) { setMode(a, 'greet'); return; }
    // idle: towards your loudest recent Verse
    const L = FX.lastLoud;
    if (!a.verseAlarm && L && t - L.t < LOUD_KEEP_S && Math.hypot(a.pos.x - L.x, a.pos.y - L.y, a.pos.z - L.z) > 6) setMode(a, 'drawn', 0.6, L);
  }
  function acceptOffer(a) {
    const o = FX.offer || {};
    const word = o.word || forbiddenWord((w) => cant && cant.knownWords && cant.knownWords.has(w));
    if (word && cant && cant.discoverWord) cant.discoverWord(word, 'a Heard Cantor\'s offer');
    say(word ? RTXT.accept(word) : RTXT.acceptNoWord);
    S.joined = true;
    applyNow('recruit_accept');
    FX.offer = null;
    if (a) fac(a).rec.phase = 'done';
  }
  function cantorCast(a, verse, dist) {
    tmp.copy(a.pos).normalize();
    pulse(a.pos.clone().addScaledVector(tmp, 1.2), CANTOR_HEX, 2.2, 0.9);
    const snd = cant && cant.d && cant.d.soundscape;
    if (snd && snd.playCantVoice) { try { snd.playCantVoice('UNNAMED', true, false); } catch (e) { /* no audio */ } }
    let done = false;
    if (verse === 'kindle' && fire && fire.ignite) {
      const r = fire.ignite(feet.clone());
      if (r && r.ok) { done = true; say(CANTOR.kindle); pulse(feet.clone(), CANTOR_HEX, 1.6, 0.8); }
    }
    if (!done) {
      // the shove: away from the Cantor along the ground, and a little up
      const away = tmp.subVectors(feet, a.pos);
      away.addScaledVector(FX.U, -away.dot(FX.U));
      if (away.lengthSq() < 1e-6) away.copy(FX.F).negate();
      away.normalize().addScaledVector(FX.U, 0.35).normalize();
      if (d.boost) d.boost(away, CULT.SHOVE_MS);
      const hp = CULT.SHOVE_HP[0] + Math.random() * (CULT.SHOVE_HP[1] - CULT.SHOVE_HP[0]);
      if (body && body.hurt) body.hurt(hp, `${CANTOR.shove} (-${Math.round(hp)} Health)`);
      else say(CANTOR.shove);
      pulse(feet.clone(), CANTOR_HEX, 1.4, 0.7);
    }
    // its Verse is heard too
    if (dist <= CULT.HEARD_NEAR_M) {
      heardMeter.add(verse === 'kindle' ? CULT.HEARD_KINDLE : CULT.HEARD_SHOVE, 'heard_cantor');
      if (!FX.heardSaid) { FX.heardSaid = true; say(CANTOR.heard); }
    }
    for (const o of lw.agents) {
      if (o.dead || !o.spec || o.spec.kind !== 'horror' || o.pos.distanceTo(a.pos) > CULT.HORROR_DRAW_M) continue;
      o.verseAlarm = { reaction: 'drawn', t: 20, target: { x: a.pos.x, y: a.pos.y, z: a.pos.z } };
    }
  }

  // ---------- E: the offer, the waystation, talking (last) ----------
  function cantorBodyNear(pos) {
    feet.copy(pos).addScaledVector(tmp.copy(pos).normalize(), -1.7);
    for (const a of lw.agents) if (a.dead && a.id === 'heard_cantor' && a.fac && a.fac.scrap && !a.looted && a.pos.distanceTo(feet) < LOOT_REACH) return a;
    return null;
  }
  function personNear(pos, F) {
    feet.copy(pos).addScaledVector(tmp.copy(pos).normalize(), -1.7);
    let best = null, bs = -Infinity;
    for (const a of lw.agents) {
      if (a.dead || !factionOf(a.id)) continue;
      const dd = a.pos.distanceTo(feet);
      if (dd > TALK_M) continue;
      const fx = (a.pos.x - feet.x) * F.x + (a.pos.y - feet.y) * F.y + (a.pos.z - feet.z) * F.z;
      const s = fx / Math.max(dd, 0.1) - dd * 0.2;
      if (s > bs) { bs = s; best = a; }
    }
    return best;
  }
  function waystationRefusal(pos) {
    if (!firstHour || S.tier('wardens') !== 'hunted' || !isSurv()) return null;
    if (firstHour.target) return firstHour.target.kind === 'cache' ? WAYSTATION.cache : null;   // the pages and the Seal stay readable
    const info = firstHour.siteInfo ? firstHour.siteInfo() : null;
    if (info && info.lit && firstHour.respawn && firstHour.respawn.distanceTo(pos) < REST_NEAR_M) return WAYSTATION.rest;
    return null;
  }
  if (survival && survival.pickup) {
    const pick0 = survival.pickup;
    survival.pickup = (pos, F) => {
      if (body && body.isResting && body.isResting()) return pick0(pos, F);
      // the Cantor's offer, while it stands before you
      if (FX.offer && FX.offer.a && !FX.offer.a.dead && FX.offer.a.pos.distanceTo(feet.copy(pos).addScaledVector(tmp.copy(pos).normalize(), -1.7)) < RECRUIT.OFFER_M + 1.5) {
        FX.offer.accepted = true; acceptOffer(FX.offer.a); return true;
      }
      const why = waystationRefusal(pos);
      if (why) { if (firstHour.showNote) firstHour.showNote(null, why); else say(why); return true; }
      const scrapA = cantorBodyNear(pos);
      const r = pick0(pos, F);
      if (scrapA && scrapA.looted) readScrap(scrapA);
      if (r) return r;
      const p = personNear(pos, F);
      if (p) { talk(p); return true; }
      return r;
    };
  }
  function readScrap(a) {
    a.fac.scrap = false;
    const word = forbiddenWord((w) => cant && cant.knownWords && cant.knownWords.has(w));
    if (word && cant && cant.discoverWord) { cant.discoverWord(word, 'heard_scrap'); say(CANTOR.scrap(word)); }
    else say(CANTOR.scrapNothing);
  }
  if (body) {
    // Survival among trees: foraging would take E before the talk fallback above,
    // so body.js asks here first (after gathering your pile and resting).
    body.beforeForage = (pos, F) => {
      if (FX.offer) return false;
      const p = personNear(pos, F);
      if (!p) return false;
      talk(p); return true;
    };
    const ep0 = body.extraPrompt;
    body.extraPrompt = (pos) => {
      if (FX.offer) return RTXT.prompt;
      const prev = ep0 ? ep0(pos) : '';
      if (prev) return prev;
      return talkPrompt(pos);
    };
  }
  function talkPrompt(pos) {
    const p = personNear(pos, FX.F);
    if (p && FX.promptHook) { const s = FX.promptHook(p); if (s) return s; }   // QUESTS hook (see quests.js): a named person's name
    return p ? TALK.prompt(nameOf(p.id)) : '';
  }
  function today() { const ws = weatherState(); return dayIndex(ws && Number.isFinite(ws.clock) ? ws.clock : 0); }
  function speak(a, line) { if (line) say(`${cap(nameOf(a.id))}: "${line}"`); }
  function talk(a) {
    if (FX.talkHook && FX.talkHook(a)) { FX.pending = null; return; }   // QUESTS hook (see quests.js): named people open a conversation
    const f = factionOf(a.id), tier = S.tier(f), mood = moodOf(a, f), t = now();
    const c = minds.ctx || {}, seed = hashU(a.uid * 31 + today());
    const stage = FX.tier;
    // a second E on an offer you were just made
    const pend = FX.pending;
    if (pend && pend.a === a && t < pend.until) { FX.pending = null; return pend.go(); }
    FX.pending = null;
    if (f === 'heard' && FX.offer && FX.offer.a === a) { acceptOffer(a); return; }
    const key = lineKey({ faction: f, tier, mood, night: !!c.night, stage, seed });
    // they turn to you
    if (mood !== 'attack' && mood !== 'flee') setMode(a, 'greet', 4);
    if (mood === 'attack' && isSurv()) { speak(a, pickLine(LINES, f, 'hunted', seed)); meet(a, f, 0); return; }
    if (mood === 'warn') { fac(a).warnedAt = t; speak(a, pickLine(LINES, f, 'warn', seed)); return; }
    speak(a, pickLine(LINES, f, key, seed));
    if (mood === 'refuse' || mood === 'flee' || mood === 'wary') return;
    // trusted Scribes teach a word for food or ore, one a day each
    if (f === 'scribes' && TIER_RANK[tier] >= TIER_RANK.trusted) return scribeOffer(a, seed);
    // trusted Wardens give a ration or arrows once a day
    if (f === 'wardens' && TIER_RANK[tier] >= TIER_RANK.trusted) return wardenGive(a);
    // anyone else may take a share of food (once each)
    if (f !== 'heard' && !fac(a).gifted && pack && isSurv() && foodToGive(pack.items)) {
      say(TALK.giftAsk);
      FX.pending = { a, until: t + TRADE.OFFER_S, go: () => giveFood(a, f) };
    }
  }
  function giveFood(a, f) {
    const g = pack && foodToGive(pack.items);
    if (!g) { say(TALK.giftNone); return; }
    take(g.id, g.kg);
    fac(a).gifted = true;
    say(TALK.giftDone);
    applyNow('gift', f);
  }
  function take(id, kg) {
    const it = pack.items[id];
    if (!it) return;
    it.kg -= kg; if (it.kg <= 1e-6) delete pack.items[id];
    pack.dirty = true;
    if (dig.renderDrawer) dig.renderDrawer();
  }
  function scribeOffer(a, seed) {
    const day = today();
    if (!canTradeToday(FX.tradeDays, a.uid, day)) { say(TALK.tradeToday); return; }
    const words = Object.keys(LEXICON);
    const word = scribeWord(words, (w) => !!(cant && cant.knownWords && cant.knownWords.has(w)), undefined, seed);
    if (!word) { say(TALK.tradeNoWord); return; }
    const surv = isSurv();
    const pay = surv ? tradePayment(pack && pack.items) : null;
    if (surv && !pay) { say(TALK.tradeNoPay); return; }
    const price = pay ? `${pay.kg} kg of ${(pack.items[pay.id].name || pay.id).toLowerCase()}` : 'a story of the road';
    say(TALK.tradeOffer(word, price));
    FX.pending = {
      a, until: now() + TRADE.OFFER_S, go: () => {
        if (pay) { if (!pack.items[pay.id] || pack.items[pay.id].kg < pay.kg - 1e-9) { say(TALK.tradeNoPay); return; } take(pay.id, pay.kg); }
        FX.tradeDays.set(a.uid, day);
        if (cant && cant.discoverWord) cant.discoverWord(word, 'a Scribe\'s lesson');
        say(TALK.tradeDone(word));
        applyNow('trade');
      },
    };
  }
  function wardenGive(a) {
    if (!isSurv()) { say(TALK.wardenGiftCreative); return; }
    const day = today();
    if (S.wardenGiftDay === day) { say(TALK.wardenGiftToday); return; }
    const g = wardenGift(!!(pack && pack.owns && pack.owns('self_bow')));
    pack._add(g.id, g.name, g.kind, g.kg);
    S.wardenGiftDay = day; S.dirty = true;
    if (dig.renderDrawer) dig.renderDrawer();
    say(TALK.wardenGift(g.words));
  }

  // ---------- the pack drawer: standing ----------
  if (dig && dig.renderDrawer) {
    const rd0 = dig.renderDrawer.bind(dig);
    dig.renderDrawer = (open) => {
      rd0(open);
      const grid = typeof document !== 'undefined' && $ && $('toolGrid');
      if (!grid) return;
      const h = document.createElement('div');
      h.className = 'dim'; h.style.cssText = 'grid-column:1/-1;font-size:11px;margin-top:6px;line-height:1.5';
      const parts = ['wardens', 'scribes', 'folk', 'heard'].map((f) => `${FACTIONS[f].short} ${S.tier(f)}`);
      h.textContent = `Standing: ${parts.join(' · ')}${S.joined ? ' · you took the Heard\'s word' : ''}${FX.bound > 0 ? ` · voice bound ${Math.ceil(FX.bound)} s` : ''}`;
      grid.appendChild(h);
    };
  }

  // ---------- the frame (before weapons.js and the living world step) ----------
  let slowT = 0, slowDt = 0, saveT = 0, lastClock = null, driftT = 0;
  function pre(args) {
    const { pos, dt } = args;
    FX.pos.copy(pos); FX.U.copy(args.U); FX.F.copy(args.F);
    feet.copy(pos).addScaledVector(FX.U, -1.7);
    const fp = terrain && terrain.fp;
    if (fp && fp !== S.fp) { S.load(fp); FX.offer = null; FX.tradeDays.clear(); lastClock = null; }
    if (FX.bound > 0) FX.bound = Math.max(0, FX.bound - dt);
    if (FX.offer && (!FX.offer.a || FX.offer.a.dead || !lw.agents.includes(FX.offer.a))) FX.offer = null;   // it left, or died
    slowT += dt; slowDt += dt;
    if (slowT < 0.25) return;
    slowT = 0;
    const sdt = slowDt; slowDt = 0;
    const t = now(), surv = isSurv();
    // the Choir's stage: the cult notices you
    FX.tier = choirStage(heardMeter.total).tier;
    const se = stageEvents(S.stageSeen, FX.tier);
    if (se.stageSeen !== S.stageSeen) { S.stageSeen = se.stageSeen; S.dirty = true; }
    for (const e of se.events) applyNow(e);
    // the news on its way: a witness killed takes it; one who lives tells
    if (S.queue.list.length) {
      const dead = new Set();
      for (const a of lw.agents) if (a.dead) dead.add(a.uid);
      const r = S.queue.step(sdt, (u) => dead.has(u));
      if (r.dropped.length) say(NEWS_LOST);
      for (const dv of r.delivered) noteChanges(S.applyDeltas(dv.deltas));
      if (r.dropped.length || r.delivered.length) S.dirty = true;
    }
    // drift over in-game hours
    driftT += sdt;
    if (driftT >= 1) {
      driftT = 0;
      const ws = weatherState(), clock = ws && Number.isFinite(ws.clock) ? ws.clock : null;
      if (clock !== null) {
        if (lastClock !== null) S.drift(clamp(clock - lastClock, 0, 24));
        lastClock = clock;
      }
    }
    // the cult comes
    cultT -= sdt;
    if (cultT <= 0) { cultT = CULT.CHECK_S; cultSpawn(args); }
    // people
    for (const a of lw.agents) {
      if (a.dead) continue;
      const f = factionOf(a.id);
      if (!f) continue;
      if (f === 'heard') { cantorTick(a, sdt, pos); continue; }
      const st = fac(a);
      const dist = a.pos.distanceTo(feet);
      if (a.wpn && a.wpn.hostileUntil > t) {
        if (!st.fightSince) st.fightSince = t;
        // a Warden fighting you binds your voice
        if (a.id === 'warden' && surv && shouldBind({ fighting: t - st.fightSince, dist, lastBind: t - st.lastBind, boundLeft: FX.bound })) bindVoice(a);
        continue;
      }
      st.fightSince = 0;
      if (dist > 40) continue;
      const m = a.mind;
      if (!m || m.state === 'unaware') continue;
      const r = meet(a, f, dist);
      if (r && r !== 'attack') setMode(a, r, 0.6);
    }
    // save
    saveT += sdt;
    if (saveT >= 2) { saveT = 0; if (S.dirty) S.save(); }
  }
  // HUD: the bound voice, the offer; in Creative (no body prompt) the talk prompt
  let hudEl = null, hudT = 0, hudTxt = '';
  function hud() {
    const tn = typeof performance !== 'undefined' ? performance.now() : 0;
    // one toast at a time on the body's toast line
    if (tn - toastT > 3400 && queue.length) {
      toastT = tn;
      const m = queue.shift();
      if (body && body.toast) body.toast(m); else if (dig && dig.toast) dig.toast(m);
    }
    if (tn - hudT < 100) return;
    hudT = tn;
    if (typeof document === 'undefined' || !document.body) return;
    if (!hudEl) {
      hudEl = document.createElement('div');
      hudEl.id = 'factionHud';
      hudEl.style.cssText = 'position:fixed;left:50%;bottom:204px;transform:translateX(-50%);max-width:560px;padding:4px 12px;border-radius:6px;background:rgba(16,8,14,0.55);color:#efe2ea;font:12px/1.45 system-ui,sans-serif;pointer-events:none;display:none;text-align:center';
      document.body.appendChild(hudEl);
    }
    const lines = [];
    if (FX.bound > 0) lines.push(BOUND.hud(Math.ceil(FX.bound)));
    if (FX.offer) lines.push(FX.offer.word ? RTXT.offer(FX.offer.word) : RTXT.offerNoWord);
    else if (!isSurv()) { const p = talkPrompt(FX.pos); if (p) lines.push(p); }
    const txt = lines.join('\n');
    if (txt === hudTxt) return;
    hudTxt = txt;
    hudEl.style.display = txt ? 'block' : 'none';
    hudEl.style.whiteSpace = 'pre-line';
    hudEl.textContent = txt;
  }

  const up0 = lw.update.bind(lw);
  lw.update = (args) => {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    if (lw.enabled && terrain && terrain.ready) pre(args);
    const tA = typeof performance !== 'undefined' ? performance.now() : 0;
    up0(args);
    const tB = typeof performance !== 'undefined' ? performance.now() : 0;
    hud();
    FX.perfMs += ((typeof performance !== 'undefined' ? performance.now() : 0) - t0 - (tB - tA) - FX.perfMs) * 0.05;   // this module's own share
  };

  // ---------- for other systems and debugging ----------
  FX.apply = (event, to) => applyNow(event, to);            // an act the faction itself saw
  FX.applyDeltas = (deltas) => noteChanges(S.applyDeltas(deltas));   // QUESTS hook (see quests.js): a quest's reward or price in standing
  FX.witnessed = (event, pos, opts) => witnessed(event, pos, null, opts || {});
  FX.tierOf = (f) => S.tier(f);
  FX.standing = () => { const o = {}; for (const f of FACTION_IDS) o[f] = { v: +S.get(f).toFixed(1), tier: tierOf(S.get(f)) }; return o; };
  FX.isBound = () => FX.bound > 0;
  FX.perf = () => ({ ms: +FX.perfMs.toFixed(3), queue: S.queue.list.length });
  FX.events = EVENTS;
  FX.notesWaiting = queue;                                   // the notes not yet shown (one every 3.4 s)
  if (typeof window !== 'undefined') window.__factions = FX;
  return FX;
}
