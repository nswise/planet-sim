// PROGRESSION (browser side of progmath.js): the character's level, attributes,
// skills and feats, fed by what you do, and the Character section of the pack
// drawer. RPG.md "Progression" has the design and every table.
//
// No new key:
//   - I (the pack drawer): a Character section at the top: level and the
//     experience bar, the four attributes (+ when points are free), the skills
//     with their ranks, the feats you hold (✕ asks a trusted Scribe to unlearn
//     one) and the feat picker when one is due. A short line over the HUD tells
//     of experience, rank-ups ("Mining 23") and level-ups.
//   - E: with an unlearning asked for, E on a Scribe who trusts you pays them and
//     forgets the feat (once a game day). Comes before every other E use.
// Survival: everything is gained by doing. Creative: its own sheet (saved apart),
// nothing is gained, a debug row grants levels, skill ranks and resets; the
// sheet's stats apply in both modes, as gear's do.
//
// Hooks (on the instances, as the other RPG modules do; main.js has one import
// and one install line): livingWorld.onCreatureHurt / onCreatureKilled (slaying,
// weapon skills, warding), cant.castActive and cant.onWordDiscovered (the Cant,
// warding, words), survival.crafter.produce (first crafts, smithing, the Thrifty
// Hand), pack.addMineral / addRemoved (mining, first ores), pack._add (foraging
// and butchering yield), fallingTrees.fellTree (woodcraft), worldObjects.place
// (building, its thrift), the items store's add / takeGround (relics),
// survival.pickup and body.extraPrompt (E: unlearning; foraging is counted while
// E runs, butchering while creaturehunt.js's job runs), body.update (the frame:
// play clock, held weapon, the Watched night, rooms, the Heard's offers, the
// Wardens' binding), dig.renderDrawer (the section). Stats: stats.js sources
// 'attr', 'skills', 'feats'.

import { stats } from './stats.js';
import {
  Sheet, loadSheet, saveSheet, PROG, XP, ATTRS, ATTR_IDS, SKILLS, SKILL_IDS, SKILL_UNITS, FEATS, BRANCHES,
  featById, featBlocker, featReqText, featContribs, attrContribs, skillContribs, heavyLack, levelFromXp,
  weaponSkill, combatChallenge, dangerLvl, oreXp, isOre, craftXp, nightXp, digUnits, unlearnPayment,
} from './progmath.js';
import { weaponSpec } from './weaponmath.js';
import { TIER } from './modular.js';
import { LEXICON } from './cant.js';
import { FORBIDDEN, forbiddenWord, scribeWord, factionOf, TIER_RANK, dayIndex } from './factionmath.js';
import { watchedShare } from './heard.js';
import { weatherState } from './weatherhook.js';
import { MINERALS } from './minerals.js';
import { fmtMass } from './pack.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FORAGE_IDS = new Set(['wild berries', 'mushrooms', 'hazelnuts']);   // bodymath.js forage finds
const SCRIBE_M = 3.5;            // m from your feet to a Scribe you can ask
const ROOM_CELL = 6;             // m: one room per cell of this size counts once
const TIER_W = { wattle: 1, timber: 1.5, ironbound: 2, stone: 3, founder: 4 };   // game numbers: XP weight of a modular tier
const EYE = 1.7;

export function installProgression(d) {
  const { livingWorld: lw, survival, body, dig, worldObjects, PREFABS, cant, fallingTrees, terrain, $ } = d;
  if (!dig || !dig.pack || dig.__prog) return null;
  dig.__prog = true;
  const pack = dig.pack;
  const storage = typeof localStorage !== 'undefined' ? localStorage : null;
  const P = { sheet: new Sheet(), perfMs: 0, errors: 0, fold: false, branch: 'warden', pending: null, held: undefined, lack: { lack: 0, items: [] } };
  const isSurv = () => !!(survival && survival.isSurvival && survival.isSurvival());
  const toast = (m) => { if (body && body.toast) body.toast(m); else if (dig.toast) dig.toast(m); };
  const items = () => (typeof window !== 'undefined' ? window.__items : null);
  const factions = () => (typeof window !== 'undefined' ? window.__factions : null);
  let key = '', fp = null, mode = 'creative', saveT = 0, uiVer = -1, savedVer = -1;

  // ---------- loading and the stats ----------
  function loadIfNeeded() {
    const f = terrain && terrain.fp;
    if (!f || pack.fp !== f) return false;
    const m = isSurv() ? 'survival' : 'creative';
    const k = f + '|' + m;
    if (k === key) return true;
    if (key) save();
    key = k; fp = f; mode = m;
    P.sheet = loadSheet(storage, fp, mode);
    savedVer = P.sheet.version;
    P.held = undefined; P.pending = null;
    applyAll();
    uiVer = -1;
    return true;
  }
  function save() { if (fp && P.sheet.version !== savedVer) { saveSheet(storage, fp, mode, P.sheet); savedVer = P.sheet.version; } }
  function applyAttr() { stats.set('attr', attrContribs(P.sheet.attrs, P.lack.lack)); }
  function applySkills() { stats.set('skills', skillContribs(P.sheet.skills, P.held || null)); }
  function applyFeats() { stats.set('feats', featContribs(P.sheet.feats)); }
  function applyAll() { updateLack(); applyAttr(); applySkills(); applyFeats(); }
  function updateLack() {
    const I = items();
    P.lack = I && I.gear ? heavyLack(I.gear.worn(), P.sheet.attrs.sinew) : { lack: 0, items: [] };
  }

  // ---------- gaining (Survival only) ----------
  function xp(amount, opts, why) {
    if (!isSurv() || !loadIfNeeded()) return 0;
    const r = P.sheet.addXp(amount, opts || {});
    if (r.xp > 0) line(`+${r.xp} xp${why ? ` · ${why}` : ''}`);
    if (r.levels > 0) levelUp(r.level);
    return r.xp;
  }
  function skill(id, units, challenge = 1, rkey = null) {
    if (!isSurv() || !loadIfNeeded() || !(units > 0)) return;
    const r = P.sheet.gainSkill(id, units, challenge, rkey);
    if (r.rankUp) {
      line(`${SKILLS[id].name} ${r.rankUp}`);
      if (!SKILLS[id].held || P.held === id) applySkills();
    }
  }
  function levelUp(L) {
    const S = P.sheet, bits = [];
    if (S.attrFree()) bits.push(`${S.attrFree()} attribute point${S.attrFree() > 1 ? 's' : ''}`);
    if (S.featFree()) bits.push('a feat to choose');
    line(`Level ${L}`, 4.5);
    toast(`Level ${L}${bits.length ? `: ${bits.join(' and ')} (I)` : ''}`);
  }

  // ---------- slaying, weapon skills, warding ----------
  if (lw && lw.onCreatureKilled) {
    lw.onCreatureKilled((ev) => {
      if (!ev || !ev.id || !isSurv()) return;
      const id = ev.id, name = id.replace(/_/g, ' ');
      xp(XP.SLAY[id] ?? XP.SLAY_DEFAULT, { key: `slay:${id}`, danger: dangerLvl(id) }, name);
      if (id === 'heard_cantor' && loadIfNeeded() && P.sheet.firsts.cantors++ === 0) xp(XP.CANTOR_FIRST, { raw: true }, 'your first Heard Cantor');
    });
  }
  if (lw && lw.onCreatureHurt) {
    lw.onCreatureHurt((ev) => {
      if (!ev || !ev.id || !isSurv() || !loadIfNeeded()) return;
      const src = ev.source;
      const sk = src === 'melee' || src === 'brace' ? weaponSkill(ev.weapon || 'hands') : src === 'arrow' || src === 'thrown' ? 'bows' : src === 'cant' ? 'cant' : null;
      const units = (ev.hpLeft <= 0 ? SKILL_UNITS.KILL : 0) + SKILL_UNITS.HIT * (src === 'cant' ? 0.5 : 1);
      const d = dangerLvl(ev.id);
      if (sk) skill(sk, units, combatChallenge(d, P.sheet.skills[sk]));
      if (ev.kind === 'horror') skill('warding', SKILL_UNITS.HORROR_HIT * (ev.hpLeft <= 0 ? 3 : 1), combatChallenge(d, P.sheet.skills.warding));
    });
  }

  // ---------- the Cant: casting, words ----------
  if (cant && cant.castActive && !cant.__prog) {
    cant.__prog = true;
    const cast0 = cant.castActive.bind(cant);
    cant.castActive = (ctx) => {
      const comp = cast0(ctx);
      try {
        if (comp && comp.valid && comp.cast && isSurv()) {
          const n = Array.isArray(comp.clauses) ? comp.clauses.length : 1;
          skill('cant', SKILL_UNITS.CAST + SKILL_UNITS.CAST_CLAUSE * Math.max(0, n - 1), 1, `cast:${comp.name || ''}`);
          if (comp.hasSoft) skill('warding', SKILL_UNITS.SOFT_CAST, 1, 'cast:soft');
        }
      } catch (e) { P.errors++; P.lastError = e; }
      return comp;
    };
  }
  if (cant) {
    const prev = cant.onWordDiscovered;
    cant.onWordDiscovered = (w, source) => {
      if (prev) prev(w, source);
      if (!isSurv() || !loadIfNeeded() || !P.sheet.first('words', w)) return;
      xp(FORBIDDEN.includes(w) ? XP.WORD_FORBIDDEN : XP.WORD, { raw: true }, `the word ${w}`);
    };
  }

  // ---------- crafting: first crafts, smithing, the Thrifty Hand ----------
  const crafter = survival && survival.crafter;
  if (crafter && crafter.produce) {
    const produce0 = crafter.produce.bind(crafter);
    crafter.produce = (r) => {
      const out = produce0(r);
      try {
        if (r && isSurv() && loadIfNeeded()) {
          if (P.sheet.first('recipes', r.id)) xp(craftXp(r), { raw: true }, `first ${r.name}`);
          skill('smithing', SKILL_UNITS.CRAFT_MIN + SKILL_UNITS.CRAFT_PER_MIN * (r.min || 0), 1, `craft:${r.id}`);
          const it = r.out && r.out.item;
          if (it && it.kind === 'currency' && P.sheet.feats.includes('thrifty_hand')) {
            pack._add(it.id, it.name, it.kind, it.kg * 0.5);
            line(`Thrifty Hand: half again of the ${it.name}`);
          }
        }
      } catch (e) { P.errors++; P.lastError = e; }
      return out;
    };
  }

  // ---------- mining, first ores ----------
  let scooping = false;
  const addMin0 = pack.addMineral.bind(pack);
  pack.addMineral = (mn, m3) => {
    const out = addMin0(mn, m3);
    try { if (m3 > 0 && !scooping) mined([mn]); } catch (e) { P.errors++; P.lastError = e; }
    return out;
  };
  const addRem0 = pack.addRemoved.bind(pack);
  pack.addRemoved = (removed) => {
    scooping = true;
    let out;
    try { out = addRem0(removed); } finally { scooping = false; }
    try { const mns = Object.entries(removed || {}).filter(([, v]) => v > 0).map(([k]) => +k); if (mns.length) mined(mns); } catch (e) { P.errors++; P.lastError = e; }
    return out;
  };
  // one scoop or chip: the hardest rock in it sets the effort
  function mined(mns) {
    if (!isSurv() || !loadIfNeeded()) return;
    let u = 0;
    for (const mn of mns) {
      u = Math.max(u, digUnits(mn));
      if (isOre(mn) && P.sheet.first('ores', mn)) xp(oreXp(mn), { raw: true }, `first ${(MINERALS[mn] || {}).name || 'ore'}`);
    }
    skill('mining', u);
  }

  // ---------- foraging and butchering (yield and skill) ----------
  // butchering: creaturehunt.js's job (window.__creatures.job) ran within the last second
  let inPickup = false, jobSeenT = -1e9;
  const butchering = () => { const H = typeof window !== 'undefined' ? window.__creatures : null; return !!(H && H.job) || performance.now() - jobSeenT < 1000; };
  const add0 = pack._add.bind(pack);
  pack._add = (id, name, kind, kg, extra) => {
    let k = kg;
    try {
      if (isSurv() && kg > 0) {
        const forage = inPickup && kind === 'food' && FORAGE_IDS.has(id);
        const butcher = !inPickup && (id === 'raw meat' || id === 'hide') && butchering();   // not salvaged rawhide
        if (forage || butcher) {
          k = kg * Math.max(0.1, 1 + stats.get('forage_pct') / 100);
          skill('foraging', forage ? SKILL_UNITS.FORAGE : SKILL_UNITS.BUTCHER_PER_KG * kg, 1, forage ? 'forage' : null);
        }
      }
    } catch (e) { P.errors++; P.lastError = e; k = kg; }
    return add0(id, name, kind, k, extra);
  };

  // ---------- felling ----------
  if (fallingTrees && fallingTrees.fellTree) {
    const fell0 = fallingTrees.fellTree.bind(fallingTrees);
    fallingTrees.fellTree = (tr, dir, opts = {}) => {
      const r = fell0(tr, dir, opts);
      try {
        if (r && opts && opts.leaveStump && isSurv()) {
          skill('woodcraft', SKILL_UNITS.FELL);
          xp(XP.FELL, { key: 'fell' }, null);
        }
      } catch (e) { P.errors++; P.lastError = e; }
      return r;
    };
  }

  // ---------- building: skill, thrift, modular pieces ----------
  if (worldObjects && worldObjects.place) {
    const place0 = worldObjects.place.bind(worldObjects);
    worldObjects.place = (id, pos, yaw, opts = {}) => {
      const inst = place0(id, pos, yaw, opts);
      try {
        if (inst && !(opts && opts.save === false) && isSurv() && loadIfNeeded()) {
          const def = PREFABS && PREFABS[id];
          skill('building', SKILL_UNITS.BUILD, 1, `build:${id}`);
          if (def && def.mod) xp(XP.BUILD_PIECE * (TIER_W[def.mod.tier] || 1), { key: `buildxp:${def.mod.type}` }, null);
          thrift(inst);
        }
      } catch (e) { P.errors++; P.lastError = e; }
      return inst;
    };
  }
  // build_save_pct: skilled hands waste less: that share of the receipt comes back,
  // and the receipt shrinks to match (so taking it down refunds what was really used)
  function thrift(inst) {
    const f = clamp(stats.get('build_save_pct'), 0, 50) / 100;
    const L = survival && survival.ledger;
    if (!(f > 0) || !L || !L.map) return;
    const rc = L.map.get(inst.id);
    if (!Array.isArray(rc)) return;
    let kg = 0;
    for (const r of rc) {
      const k = r.kg * f;
      if (!(k > 0)) continue;
      const it = pack.items[r.id] || (pack.items[r.id] = { name: r.name || r.id, kind: r.kind || 'rubble', kg: 0 });
      it.kg += k; r.kg -= k; kg += k;
      if (r.mineral !== undefined && it.mineral === undefined) it.mineral = r.mineral;
    }
    if (kg > 0) { pack.dirty = true; L.dirty = true; line(`Building thrift: ${fmtMass(kg)} saved`); }
  }

  // ---------- relics (the items store) ----------
  let gearHooked = null;
  function hookGear() {
    const I = items();
    if (!I || !I.gear || gearHooked === I.gear) return;
    const g = gearHooked = I.gear;
    const add1 = g.add.bind(g), take1 = g.takeGround.bind(g);
    g.add = (it) => { const ok = add1(it); if (ok) relic(it); return ok; };
    g.takeGround = (gr) => { const it = take1(gr); if (it) relic(it); return it; };
  }
  function relic(it) {
    try {
      if (!it || it.rarity !== 'relic' || !isSurv() || !loadIfNeeded()) return;
      const first = P.sheet.first('relics', it.relic || it.name);
      xp(first ? XP.RELIC_FIRST : XP.RELIC_AGAIN, { raw: first, key: first ? null : 'relic' }, `a Founder relic: ${it.name}`);
    } catch (e) { P.errors++; P.lastError = e; }
  }

  // ---------- E: unlearning with a trusted Scribe (first) ----------
  const feetOf = (p) => { const l = Math.hypot(p.x, p.y, p.z) || 1; return { x: p.x - p.x / l * EYE, y: p.y - p.y / l * EYE, z: p.z - p.z / l * EYE }; };
  function scribeNear(p) {
    if (!lw || !lw.agents || !p) return null;
    const f = feetOf(p);
    let best = null, bd = SCRIBE_M * SCRIBE_M;
    for (const a of lw.agents) {
      if (a.dead || factionOf(a.id) !== 'scribes') continue;
      const dd = (a.pos.x - f.x) ** 2 + (a.pos.y - f.y) ** 2 + (a.pos.z - f.z) ** 2;
      if (dd < bd) { bd = dd; best = a; }
    }
    return best;
  }
  const scribesTrust = () => { const FX = factions(); return !!(FX && FX.tierOf && TIER_RANK[FX.tierOf('scribes')] >= TIER_RANK.trusted); };
  const today = () => { const ws = weatherState(); return dayIndex(ws && Number.isFinite(ws.clock) ? ws.clock : 0); };
  let lastPos = null;
  function unlearn(id, p) {
    const f = featById(id);
    if (!f || !P.sheet.feats.includes(id)) return false;
    if (!isSurv()) { P.sheet.feats = P.sheet.feats.filter((g) => g !== id); P.sheet.touch(); applyFeats(); toast(`Creative: ${f.name} set aside`); return true; }
    const s = scribeNear(p || lastPos);
    if (!s || !scribesTrust()) {
      P.pending = id;
      toast(`To forget ${f.name}, find a Scribe who trusts you and press E (once a day, for goods)`);
      return false;
    }
    const pay = unlearnPayment(pack.items);
    if (!pay) { toast(`The Scribe wants ${PROG.UNLEARN.ORE_KG} kg of ore or metal, or ${PROG.UNLEARN.FOOD_KG} kg of food, to help you forget ${f.name}`); return true; }
    const r = P.sheet.unlearnFeat(id, today());
    if (!r.ok) { toast(r.reason === 'once a day' ? 'Scribe: "One forgetting a day. Come back tomorrow."' : `Scribe: "Not that one: ${r.reason}."`); return true; }
    const it = pack.items[pay.id];
    const nm = (it && it.name ? it.name : pay.id).toLowerCase();
    if (it) { it.kg -= pay.kg; if (it.kg <= 1e-6) delete pack.items[pay.id]; pack.dirty = true; }
    P.pending = null;
    applyFeats();
    toast(`Scribe: "Say it back to me, wrong, until it is gone." You forget ${f.name} (${pay.kg} kg of ${nm}). A feat is yours to choose again (I).`);
    if (f.special && /^word/.test(f.special)) setTimeout(() => toast('The words it taught you stay.'), 2600);
    if (dig.renderDrawer) dig.renderDrawer();
    return true;
  }
  if (survival && survival.pickup) {
    const pk0 = survival.pickup;
    survival.pickup = (p, F) => {
      lastPos = p;
      if (P.pending && scribeNear(p) && scribesTrust()) return unlearn(P.pending, p) || true;
      inPickup = true;
      try { return pk0(p, F); } finally { inPickup = false; }
    };
  }
  if (body) {
    const ep0 = body.extraPrompt;
    body.extraPrompt = (p) => {
      if (P.pending && scribeNear(p) && scribesTrust()) { const f = featById(P.pending); return `E: ask the Scribe to help you forget ${f ? f.name : 'a feat'}`; }
      return ep0 ? ep0(p) : '';
    };
  }

  // ---------- choosing feats, spending points ----------
  function chooseFeat(id) {
    const r = P.sheet.chooseFeat(id);
    if (!r.ok) { toast(`${(featById(id) || {}).name || id}: ${r.reason}`); return; }
    const f = r.feat;
    applyFeats();
    line(`Feat: ${f.name}`, 4);
    toast(`${f.name}: ${f.line}`);
    special(f);
    if (f.notice && isSurv()) { const FX = factions(); if (FX && FX.apply) try { FX.apply(f.notice); } catch (e) { /* the factions are busy */ } }
  }
  function special(f) {
    if (!f.special || !cant || !cant.discoverWord) return;
    const has = (w) => !!(cant.knownWords && cant.knownWords.has(w));
    if (f.special === 'word' || f.special === 'word2') {
      const w = scribeWord(Object.keys(LEXICON), has, FORBIDDEN, Math.floor(Math.random() * 1e6));
      if (w) cant.discoverWord(w, f.name); else toast(`${f.name}: you already know every word a margin could hold`);
    } else if (f.special === 'word_forbidden') {
      const w = forbiddenWord(has);
      if (w) cant.discoverWord(w, f.name);
    }
  }
  function spend(a) { if (P.sheet.spendAttr(a)) { if (a === 'sinew') updateLack(); applyAttr(); } }

  // ---------- the frame (after the body's and the other RPG modules') ----------
  if (body && body.update) {
    const up0 = body.update;
    body.update = (io) => {
      up0(io);
      const t0 = performance.now();
      try { frame(io, t0); } catch (e) { P.errors++; P.lastError = e; }   // never break the frame (__progression.lastError)
      P.perfMs += (performance.now() - t0 - P.perfMs) * 0.05;
    };
  }
  let slowT = 0, roomT = 0, gearVer = -1, boundPrev = 0, night = null;
  const seenOffers = new WeakSet();
  function frame(io, now) {
    if (!io || !io.pos) return;
    lastPos = io.pos;
    if (!loadIfNeeded()) return;
    const dt = Math.min(0.25, Math.max(0, io.dt || 0));
    const surv = isSurv();
    if (surv) P.sheet.playS += dt;
    { const H = typeof window !== 'undefined' ? window.__creatures : null; if (H && H.job) jobSeenT = now; }
    fadeLine(now);
    // the Wardens' binding: Unbound Tongue's second chance (each new binding)
    const FX = factions();
    if (FX && typeof FX.bound === 'number') {
      if (FX.bound > 0 && boundPrev <= 0 && P.sheet.feats.includes('unbound_tongue') && Math.random() < 0.35) { FX.bound = 0; toast('Unbound Tongue: the Seal slides off your throat'); }
      boundPrev = FX.bound;
    }
    if (now - slowT < 250) { if (uiVer !== P.sheet.version && drawerOpen()) render(); return; }
    slowT = now;
    hookGear();
    // the weapon in your hand sets which weapon skill counts
    const tid = dig.tool && dig.tool.id;
    const held = tid ? (weaponSpec(tid) ? weaponSkill(tid) : null) : 'fists';
    if (held !== P.held) { P.held = held; applySkills(); }
    // heavy gear and Sinew
    const I = items();
    if (I && I.gear && I.gear.version !== gearVer) { gearVer = I.gear.version; const l0 = P.lack.lack; updateLack(); if (P.lack.lack !== l0) applyAttr(); uiVer = -1; }
    if (surv) {
      nightStep(io);
      if (now - roomT > 1000) { roomT = now; roomCheck(io); offerCheck(); }
    } else { night = null; clockPrev = null; }
    if (now - saveT > 5000) { saveT = now; save(); }
    if (uiVer !== P.sheet.version && drawerOpen()) render();
  }
  // a night on the Watched side, alive: counted at dawn, in game time (the
  // weather clock, hours: a night lasts ~30 h at time scale 1)
  let clockPrev = null;
  function nightStep(io) {
    const c = lw && lw.minds && lw.minds.ctx;
    const isNight = !!(c && c.night);
    const ws = weatherState(), clk = ws && Number.isFinite(ws.clock) ? ws.clock : null;
    const dtR = clk !== null && clockPrev !== null ? clamp((clk - clockPrev) * 3600, 0, 7200) : 0;   // a jump (rest by a fire: 8 h in ~20 s) still counts, a reload does not
    clockPrev = clk;
    if (isNight) {
      if (!night) night = { t: 0, watched: 0, fell: false };
      night.t += dtR;
      const p = io.pos, l = Math.hypot(p.x, p.y, p.z) || 1;
      if (watchedShare(p.x / l) > 0.5) night.watched += dtR;
      if (body && body.down) night.fell = true;
    } else if (night) {
      const n = night; night = null;
      if (n.t >= XP.NIGHT_MIN_S && !n.fell && n.watched / n.t >= XP.NIGHT_WATCHED_SHARE) {
        P.sheet.nights++;
        xp(nightXp(P.sheet.level), { raw: true }, 'you lived through a night under the Eye');
      }
    }
  }
  // a closed modular room under a roof (modularbuild.js shelter): once per spot
  function roomCheck(io) {
    const M = typeof window !== 'undefined' ? window.__modular : null;
    const sh = M && M.shelter;
    if (!sh || !sh.cover || !(sh.value >= 0.95) || !worldObjects || !worldObjects.near) return;
    const near = worldObjects.near(io.pos, 10);
    let tier = null;
    for (const it of near) { const def = PREFABS && PREFABS[it.prefab]; if (def && def.mod) { if (!tier || (TIER[def.mod.tier] && TIER[def.mod.tier].rank > TIER[tier].rank)) tier = def.mod.tier; } }
    if (!tier) return;
    const p = io.pos, k = `${Math.round(p.x / ROOM_CELL)},${Math.round(p.y / ROOM_CELL)},${Math.round(p.z / ROOM_CELL)}`;
    if (P.sheet.first('rooms', k)) xp(XP.ROOM * (TIER_W[tier] || 1), { key: 'room' }, `a ${TIER[tier].name.toLowerCase()} room of your own`);
  }
  // a Heard Cantor's offer turned away (walking off refuses it: factions.js)
  function offerCheck() {
    if (!lw || !lw.agents) return;
    for (const a of lw.agents) {
      if (a.id !== 'heard_cantor' || !a.fac || !a.fac.rec || a.fac.rec.phase !== 'refused' || seenOffers.has(a)) continue;
      seenOffers.add(a);
      xp(XP.OFFER_REFUSED, { raw: true }, 'you turned the Heard away');
    }
  }

  // ---------- the HUD line ----------
  let lineEl = null, lineUntil = 0;
  function line(txt, secs = 2.6) {
    if (typeof document === 'undefined' || !document.body) return;
    if (!lineEl) {
      lineEl = document.createElement('div');
      lineEl.id = 'rpgProgLine';
      lineEl.style.cssText = 'position:fixed;left:50%;bottom:84px;transform:translateX(-50%);padding:2px 10px;border-radius:5px;background:rgba(12,10,8,0.66);color:#e6d7b0;font:12px/1.4 var(--font-text, system-ui, sans-serif);pointer-events:none;display:none;text-shadow:0 1px 2px #000;z-index:20';
      document.body.appendChild(lineEl);
    }
    lineEl.textContent = txt;
    const hidden = typeof document.getElementById === 'function' && document.getElementById('panel') && document.getElementById('panel').classList && document.getElementById('panel').classList.contains('hudHidden');
    lineEl.style.display = hidden ? 'none' : 'block';
    lineUntil = performance.now() + secs * 1000;
  }
  function fadeLine(now) { if (lineEl && lineUntil && now > lineUntil) { lineEl.style.display = 'none'; lineUntil = 0; } }

  // ---------- the Character section of the pack drawer (I) ----------
  const drawerOpen = () => { const inv = typeof document !== 'undefined' && $ && $('invDrawer'); return !!(inv && inv.classList && inv.classList.contains('open')); };
  let el = null;
  function ensureEl() {
    if (el || typeof document === 'undefined' || !$) return el;
    const inv = $('invDrawer');
    if (!inv) return null;
    el = document.createElement('div');
    el.id = 'rpgChar';
    el.style.cssText = 'font-size:12px;margin:0 0 10px;border-bottom:1px solid #3a342b;padding-bottom:8px';
    const before = $('rpgGear') || $('toolGrid');
    inv.insertBefore(el, before || null);
    el.addEventListener('click', onClick);
    return el;
  }
  const bar = (frac, col) => `<div style="height:4px;background:#14110d;border-radius:2px;overflow:hidden;margin-top:2px"><div style="height:100%;width:${Math.round(clamp(frac, 0, 1) * 100)}%;background:${col}"></div></div>`;
  const btn = (act, label, extra = '', title = '') => `<button data-act="${act}" ${extra} ${title ? `title="${esc(title)}"` : ''} style="font-size:10px;padding:0 5px">${label}</button>`;
  function render() {
    const e = ensureEl();
    if (!e) return;
    // the items drawer may have put its Gear section first: keep Character above it
    const g = $('rpgGear');
    if (g && e.parentNode && e.nextSibling !== g && g.parentNode === e.parentNode) e.parentNode.insertBefore(e, g);
    const S = P.sheet, surv = isSurv();
    uiVer = S.version;
    const lv = levelFromXp(S.xp);
    let h = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px"><b>Character</b><span style="opacity:0.75">Level ${lv.level}${S.attrFree() ? ` · <span style="color:#e6c36a">${S.attrFree()} point${S.attrFree() > 1 ? 's' : ''}</span>` : ''}${S.featFree() ? ' · <span style="color:#e6c36a">a feat</span>' : ''} ${btn('fold', P.fold ? '▸' : '▾', 'style="margin-left:4px"')}</span></div>`;
    h += `<div style="font-size:10.5px;opacity:0.7">${Number.isFinite(lv.need) ? `${Math.round(lv.into).toLocaleString()} / ${lv.need.toLocaleString()} xp to level ${lv.level + 1}` : 'The last level: nothing more to learn by experience'}${surv ? '' : ' · Creative: nothing is gained'}</div>`;
    h += bar(Number.isFinite(lv.need) ? lv.into / lv.need : 1, '#c8a24a');
    { const CL = typeof window !== 'undefined' ? window.__callings : null, cl = CL && CL.line ? CL.line() : ''; if (cl) h += `<div style="font-size:10.5px;opacity:0.8;margin-top:3px" title="${esc(CL.title ? CL.title() : '')}">${esc(cl)}</div>`; }   // CALLINGS hook (see callingsui.js): your calling
    if (P.fold) { e.innerHTML = h; return; }
    // attributes
    h += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:2px 8px;margin-top:6px">';
    for (const a of ATTR_IDS) {
      const A = ATTRS[a], n = S.attrs[a];
      const plus = S.attrFree() && n < PROG.ATTR_MAX ? btn('attr', '+', `data-a="${a}"`, `Add a point to ${A.name}`) : '';
      const per = Object.entries(A.per).map(([k, v]) => `${v > 0 ? '+' : ''}${v} ${k.replace(/_pct$/, ' %').replace(/_/g, ' ')}`).join(', ');
      h += `<div title="${esc(`${A.name}: ${A.line}. Each point: ${per}`)}" style="display:flex;justify-content:space-between"><span>${A.name}</span><span><b>${n}</b> ${plus}</span></div>`;
    }
    h += '</div>';
    if (P.lack.lack > 0) h += `<div style="font-size:10.5px;color:#e28b8b;margin-top:3px" title="${esc(P.lack.items.map((x) => `${x.name}: Sinew ${x.need}`).join('\n'))}">Heavy gear wants more Sinew (${P.lack.lack} short): slower blows, more fatigue</div>`;
    // skills
    h += '<div style="font-size:11px;opacity:0.6;margin:6px 0 2px">Skills</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:2px 8px">';
    for (const id of SKILL_IDS) {
      const s = S.skills[id], r = Math.floor(s), Sk = SKILLS[id];
      const gives = Object.entries(Sk.at100).map(([k, v]) => `${v > 0 ? '+' : ''}${+(v * r / 100).toFixed(2)} ${k.replace(/_pct$/, ' %').replace(/_/g, ' ')}`).join(', ');
      const on = !Sk.held || P.held === id;
      h += `<div title="${esc(`${Sk.name} ${r}: ${gives}${Sk.held ? (on ? ' (in hand)' : ' (while you hold one)') : ''}`)}" style="opacity:${on ? 1 : 0.6}"><div style="display:flex;justify-content:space-between;font-size:11px"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${Sk.name}</span><b>${r}</b></div>${bar(s - r, '#7fb4f2')}</div>`;
    }
    h += '</div>';
    // feats held
    h += `<div style="font-size:11px;opacity:0.6;margin:6px 0 2px">Feats${S.feats.length ? '' : ': none yet (one every 3 levels)'}</div>`;
    for (const id of S.feats) {
      const f = featById(id);
      if (!f) continue;
      h += `<div style="display:flex;align-items:center;gap:4px" title="${esc(`${f.line}\n${statText(f)}`)}"><span style="flex:1;color:${f.branch === 'choir' ? '#cf9fff' : '#e9dec4'}">${esc(f.name)}</span><span style="font-size:10px;opacity:0.55">${esc(BRANCHES[f.branch])}</span>${btn('unlearn', '✕', `data-f="${id}"`, surv ? 'Unlearn: a Scribe who trusts you, once a day, for goods' : 'Creative: set it aside')}</div>`;
    }
    if (P.pending && featById(P.pending)) h += `<div style="font-size:10.5px;color:#e6c36a">To forget ${esc(featById(P.pending).name)}: E on a Scribe who trusts you ${btn('cancelUnlearn', 'never mind')}</div>`;
    // the picker
    if (S.featFree()) h += picker(S);
    if (!surv) h += `<div style="font-size:11px;opacity:0.6;margin:6px 0 2px">Creative: grant</div><div style="display:flex;gap:3px;flex-wrap:wrap">${btn('dbgLevel', '+1 level')}${btn('dbgSkills', '+10 skills')}${btn('dbgReset', 'Reset sheet')}</div>`;
    e.innerHTML = h;
  }
  function statText(f) { return Object.entries(f.stats || {}).map(([k, v]) => `${v > 0 ? '+' : ''}${v} ${k.replace(/_pct$/, ' %').replace(/_/g, ' ')}`).concat(f.special ? [specialText(f.special)] : []).concat(f.notice ? ['the Heard take notice'] : []).join(' · '); }
  function specialText(s) { return s === 'bindbreak' ? 'a second chance to break a Warden\'s binding' : s === 'currency' ? 'currency recipes give half again' : s === 'word_forbidden' ? 'learn a forbidden word' : 'learn a Cant word'; }
  function picker(S) {
    let h = `<div style="margin-top:6px;padding:5px;border:1px solid #6b5a2e;border-radius:6px;background:rgba(40,34,20,0.35)"><div style="font-size:11px;color:#e6c36a;margin-bottom:3px">Choose a feat (${S.featFree()})</div><div style="display:flex;gap:2px;flex-wrap:wrap;margin-bottom:4px">`;
    for (const [b, name] of Object.entries(BRANCHES)) h += `<button data-act="branch" data-b="${b}" style="font-size:9.5px;padding:0 4px;${b === P.branch ? 'outline:1px solid #e6c36a' : ''};${b === 'choir' ? 'color:#cf9fff' : ''}">${esc(name)}</button>`;
    h += '</div>';
    for (const f of FEATS.filter((x) => x.branch === P.branch)) {
      const why = featBlocker(S.sheetView(), f.id);
      h += `<button data-act="feat" data-f="${f.id}" ${why ? 'disabled' : ''} title="${esc(`${f.line}\nNeeds: ${featReqText(f)}${why ? `\nNot yet: ${why}` : ''}`)}" style="display:block;width:100%;text-align:left;font-size:11px;padding:2px 5px;margin-bottom:2px;${why ? 'opacity:0.45' : ''}"><b>${esc(f.name)}</b><br><span style="opacity:0.75">${esc(statText(f))}</span>${why ? `<br><span style="opacity:0.7;font-size:10px">needs ${esc(why)}</span>` : ''}</button>`;
    }
    return h + '</div>';
  }
  function onClick(e) {
    const t = e.target.closest && e.target.closest('[data-act]');
    if (!t) return;
    e.stopPropagation();
    const act = t.dataset.act, S = P.sheet;
    if (act === 'fold') P.fold = !P.fold;
    else if (act === 'attr') spend(t.dataset.a);
    else if (act === 'branch') P.branch = t.dataset.b;
    else if (act === 'feat') chooseFeat(t.dataset.f);
    else if (act === 'unlearn') unlearn(t.dataset.f, lastPos);
    else if (act === 'cancelUnlearn') P.pending = null;
    else if (act === 'dbgLevel' && !isSurv()) { const L = S.level; if (L < PROG.LEVEL_CAP) S.addXp(levelFromXp(S.xp).need - levelFromXp(S.xp).into, { raw: true }); }
    else if (act === 'dbgSkills' && !isSurv()) { for (const id of SKILL_IDS) S.skills[id] = Math.min(PROG.SKILL_MAX, Math.floor(S.skills[id]) + 10); S.touch(); applySkills(); }
    else if (act === 'dbgReset' && !isSurv()) { P.sheet = new Sheet(); P.sheet.version = S.version + 1; applyAll(); }
    uiVer = -1;
    render();
  }
  if (dig.renderDrawer) {
    const rd0 = dig.renderDrawer.bind(dig);
    dig.renderDrawer = (open) => {
      const r = rd0(open);
      if (open || drawerOpen()) render(); else uiVer = -1;
      return r;
    };
  }

  // ---------- console and tests ----------
  P.xp = xp; P.skill = skill; P.chooseFeat = chooseFeat; P.spend = spend; P.unlearn = unlearn; P.render = render; P.save = save;
  P.perf = () => ({ ms: +P.perfMs.toFixed(4), level: P.sheet.level, xp: P.sheet.xp, held: P.held, errors: P.errors });
  P._frame = frame;
  if (typeof window !== 'undefined') window.__progression = P;
  return P;
}
