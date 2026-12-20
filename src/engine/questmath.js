// QUESTS: the pure core of the quest system (no DOM, no three.js; tested in node,
// tests/quests.test.mjs). QUESTS.md documents the data format.
//
// A quest is data (quests.data.js): stages, each with objectives; a stage is done
// when its objectives are (all, any one, or a count), then it moves to the next
// stage, which may depend on which objective finished it or on a choice made in
// a dialogue (branching). A stage marked `end: 'done'` completes the quest (its
// rewards, and the stage's own, are granted); `end: 'fail'` fails it. A quest can
// also fail when a condition becomes true (`failIf`: a named person dead, a flag).
//
// Objectives come in two families:
//   - events, pushed in by the browser side (quests.js) from the game's hooks:
//     talk, kill, craft, verse, dungeon (discovered / entered / room_cleared /
//     boss_killed / relic_taken / keystone_relit / left), choose, event (a named
//     game event such as 'ate');
//   - states, checked a few times a second against a context: go (within r m of
//     a place), collect (kg of an item or kind in the pack), heard (the Choir
//     stage), flag (a world or quest flag), standing (a faction tier).
//
// Effects (stage onEnter / onDone, dialogue replies, rewards) that touch only the
// book run here (start a quest, set a flag, unlock a Codex entry, log a line,
// record a choice). Effects that touch the game (xp, items, gear, standing,
// words, taking items) are put in `book.out`, which the browser side drains and
// runs through the existing systems (progression, items, factions, cant, pack).
//
// Saved per planet and mode (versioned key), loaded defensively: anything
// missing, unknown or malformed is dropped, never thrown.

export const QUESTS_VERSION = 1;
export const saveKey = (fp, mode) => `talveno-quests-v${QUESTS_VERSION}-${fp}-${mode === 'survival' ? 'survival' : 'creative'}`;
export const LOG_MAX = 240;          // lines kept in the journal's log
export const TIER_ORDER = ['hunted', 'hostile', 'wary', 'neutral', 'trusted', 'sworn'];   // factionmath.js TIERS, low to high

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const STATE_TYPES = new Set(['go', 'collect', 'heard', 'flag', 'standing']);
export const isStateObjective = (o) => !!o && STATE_TYPES.has(o.type);

// ---------------------------------------------------------------- patterns
// 'barrow_*' matches 'barrow_2'; an array matches any of its entries; '*' or a
// missing pattern matches anything.
export function matchId(pattern, id) {
  if (pattern == null || pattern === '*') return true;
  if (Array.isArray(pattern)) return pattern.some((p) => matchId(p, id));
  if (typeof pattern !== 'string' || typeof id !== 'string') return false;
  if (pattern.endsWith('*')) return id.startsWith(pattern.slice(0, -1));
  return pattern === id;
}

// ---------------------------------------------------------------- conditions
// ctx (all optional): { quest(id) -> 'none'|'active'|'done'|'failed', stage(id),
// flag(name) -> bool, tier(faction) -> tier id, heardTier, calling, kgOf(sel),
// mode, dungeons (bool), choice(id), npcDead(id) }
export function checkCond(c, ctx = {}) {
  if (c == null) return true;
  if (Array.isArray(c)) return c.every((x) => checkCond(x, ctx));
  if (!isObj(c)) return !!c;
  if (c.all) return c.all.every((x) => checkCond(x, ctx));
  if (c.any) return c.any.some((x) => checkCond(x, ctx));
  if (c.not) return !checkCond(c.not, ctx);
  if (c.quest) {
    const st = ctx.quest ? ctx.quest(c.quest) : 'none';
    if (c.state && (Array.isArray(c.state) ? !c.state.includes(st) : c.state !== st)) return false;
    if (c.stage) {
      const sg = ctx.stage ? ctx.stage(c.quest) : null;
      if (st !== 'active' || (Array.isArray(c.stage) ? !c.stage.includes(sg) : sg !== c.stage)) return false;
    }
    return true;
  }
  if (c.flag) return !!(ctx.flag && ctx.flag(c.flag));
  if (c.notFlag) return !(ctx.flag && ctx.flag(c.notFlag));
  if (c.standing) {
    const t = ctx.tier ? ctx.tier(c.standing.faction) : 'neutral';
    const r = TIER_ORDER.indexOf(t);
    if (c.standing.min && r < TIER_ORDER.indexOf(c.standing.min)) return false;
    if (c.standing.max && r > TIER_ORDER.indexOf(c.standing.max)) return false;
    return true;
  }
  if (c.heard) {
    const h = Number.isFinite(ctx.heardTier) ? ctx.heardTier : 0;
    if (Number.isFinite(c.heard.min) && h < c.heard.min) return false;
    if (Number.isFinite(c.heard.max) && h > c.heard.max) return false;
    return true;
  }
  if (c.calling) return Array.isArray(c.calling) ? c.calling.includes(ctx.calling) : ctx.calling === c.calling;
  if (c.has) return !!ctx.kgOf && ctx.kgOf(c.has) >= (c.has.kg || 1e-6);
  if (c.mode) return ctx.mode === c.mode;
  if (c.dungeons !== undefined) return !!ctx.dungeons === !!c.dungeons;
  if (c.choice) {
    const v = ctx.choice ? ctx.choice(c.choice) : undefined;
    return c.option === undefined ? v !== undefined : v === c.option;
  }
  if (c.npcDead) return !!(ctx.npcDead && ctx.npcDead(c.npcDead));
  if (c.npcAlive) return !(ctx.npcDead && ctx.npcDead(c.npcAlive));
  return false;   // an unknown condition never opens anything
}

// ---------------------------------------------------------------- objectives
const need = (o) => Math.max(1, Math.floor(o.count || 1));
// Does event ev advance objective o? Returns the amount (0 = no).
export function matchEvent(o, ev) {
  if (!o || !ev) return 0;
  if (o.near && !(Array.isArray(ev.places) && ev.places.includes(o.near))) return 0;   // it has to happen there
  switch (o.type) {
    case 'talk': return ev.type === 'talk' && ev.npc === o.npc && (!o.topic || ev.topic === o.topic) ? 1 : 0;
    case 'kill': {
      if (ev.type !== 'kill') return 0;
      if (o.npc) return ev.npc === o.npc ? 1 : 0;
      return matchId(o.species, ev.species) ? 1 : 0;
    }
    case 'craft': return ev.type === 'craft' && matchId(o.recipe, ev.recipe) ? 1 : 0;
    case 'verse': {
      if (ev.type !== 'verse') return 0;
      if (o.cls && ev.cls !== o.cls) return 0;
      if (o.word && !(Array.isArray(ev.words) && ev.words.includes(o.word))) return 0;
      return 1;
    }
    case 'dungeon': return ev.type === 'dungeon' && (!o.ev || ev.ev === o.ev) && matchId(o.dungeon, ev.id) ? 1 : 0;
    case 'choose': return ev.type === 'choose' && ev.id === o.choice && (!o.options || o.options.includes(ev.option)) ? 1 : 0;
    case 'event': return ev.type === 'event' && ev.name === o.event ? 1 : 0;
    default: return 0;
  }
}
// Is state objective o met now?
export function stateMet(o, ctx = {}) {
  switch (o.type) {
    case 'go': {
      const d = ctx.distTo ? ctx.distTo(o.place) : Infinity;
      return Number.isFinite(d) && d <= (o.r || 30);
    }
    case 'collect': return !!ctx.kgOf && ctx.kgOf({ id: o.item, kind: o.kind }) >= (o.kg || 1e-6) - 1e-9;
    case 'heard': return (Number.isFinite(ctx.heardTier) ? ctx.heardTier : 0) >= (o.tier || 0);
    case 'flag': return !!(ctx.flag && ctx.flag(o.flag));
    case 'standing': return checkCond({ standing: { faction: o.faction, min: o.min, max: o.max } }, ctx);
    default: return false;
  }
}

// ---------------------------------------------------------------- validating the data
// Returns a list of problems (empty = fine). Used by the tests on every quest.
export function validateQuests(defs) {
  const out = [];
  const known = new Set(['talk', 'kill', 'craft', 'verse', 'dungeon', 'choose', 'event', ...STATE_TYPES]);
  for (const [id, q] of Object.entries(defs || {})) {
    if (q.id !== id) out.push(`${id}: id mismatch`);
    if (!q.title) out.push(`${id}: no title`);
    if (!isObj(q.stages) || !q.stages[q.start]) { out.push(`${id}: no start stage`); continue; }
    for (const [sid, s] of Object.entries(q.stages)) {
      if (s.end && s.end !== 'done' && s.end !== 'fail') out.push(`${id}.${sid}: bad end`);
      const objs = s.objectives || [];
      if (!s.end && !objs.length) out.push(`${id}.${sid}: no objectives`);
      const ids = new Set();
      for (const o of objs) {
        if (!o.id) out.push(`${id}.${sid}: objective without id`);
        if (ids.has(o.id)) out.push(`${id}.${sid}: duplicate objective ${o.id}`);
        ids.add(o.id);
        if (!known.has(o.type)) out.push(`${id}.${sid}.${o.id}: unknown type ${o.type}`);
        if (!o.text) out.push(`${id}.${sid}.${o.id}: no text`);
      }
      const nexts = typeof s.next === 'string' ? [s.next] : isObj(s.next) ? Object.values(s.next) : [];
      for (const n of nexts) if (n && !q.stages[n]) out.push(`${id}.${sid}: next ${n} missing`);
      if (!s.end && s.next == null) out.push(`${id}.${sid}: no next and no end`);
    }
  }
  return out;
}

// ---------------------------------------------------------------- the book
export class QuestBook {
  constructor(defs = {}, codexDefs = {}) {
    this.defs = defs;
    this.codexDefs = codexDefs;
    this.reset();
  }
  reset() {
    this.q = {};            // id -> { s: 'active'|'done'|'failed', st: stage id, o: { objId: n | true | option }, ord: [objIds in order done], t0, t1 }
    this.flags = {};        // name -> true (quest flags; world flags come from the context)
    this.choices = {};      // choice id -> option
    this.codex = {};        // entry id -> { t, name?, kind? }
    this.npcDead = {};      // named person id -> true
    this.log = [];          // { q, k, a, t }
    this.tracked = null;
    this.t = 0;             // seconds of play on this planet and mode (log times)
    this.out = [];          // game effects waiting for the browser side: { type, ..., q }
    this.news = [];         // what just happened, for toasts: { kind, q, k?, a? }
    this.dirty = false;
    this.ctx = {};
    return this;
  }

  // ---- reading ----
  state(id) { const e = this.q[id]; return e ? e.s : 'none'; }
  stage(id) { const e = this.q[id]; return e && e.s === 'active' ? e.st : null; }
  def(id) { return this.defs[id] || null; }
  stageDef(id) { const e = this.q[id], d = this.defs[id]; return e && d ? d.stages[e.st] || null : null; }
  active() { return Object.keys(this.q).filter((id) => this.q[id].s === 'active' && this.defs[id]); }
  finished() { return Object.keys(this.q).filter((id) => this.q[id].s !== 'active' && this.defs[id]); }
  objDone(qid, o) {
    const e = this.q[qid];
    if (!e || !o) return false;
    const v = e.o[o.id];
    return isStateObjective(o) || o.type === 'choose' ? v !== undefined && v !== 0 && v !== false : (v || 0) >= need(o);
  }
  progress(qid, o) { const e = this.q[qid]; const v = e ? e.o[o.id] : 0; return typeof v === 'number' ? v : v ? need(o) : 0; }
  // The objectives still to do in a quest's current stage (optional ones too, flagged).
  current(qid) {
    const s = this.stageDef(qid);
    if (!s) return [];
    return (s.objectives || []).filter((o) => !this.objDone(qid, o) && (!o.when || checkCond(o.when, this.condCtx())));
  }
  // The context conditions see: the book's own state on top of the game's.
  condCtx(extra) {
    const c = extra || this.ctx || {};
    return {
      ...c,
      quest: (id) => this.state(id),
      stage: (id) => this.stage(id),
      flag: (n) => !!this.flags[n] || !!(c.flag && c.flag(n)),
      choice: (id) => this.choices[id],
      npcDead: (id) => !!this.npcDead[id] || !!(c.npcDead && c.npcDead(id)),
    };
  }

  // ---- logging ----
  note(q, k, a) {
    this.log.push({ q: q || null, k, a: a || null, t: Math.round(this.t) });
    if (this.log.length > LOG_MAX) this.log.splice(0, this.log.length - LOG_MAX);
    this.dirty = true;
  }

  // ---- starting, advancing, ending ----
  start(id) {
    const d = this.defs[id];
    if (!d || this.q[id]) return false;
    this.q[id] = { s: 'active', st: d.start, o: {}, ord: [], t0: Math.round(this.t), t1: null };
    this.dirty = true;
    this.note(id, d.startLog || `${id}.log.start`);
    this.news.push({ kind: 'started', q: id });
    if (!this.tracked || d.kind === 'main' || this.state(this.tracked) !== 'active') this.tracked = id;
    this._enter(id, d.start);
    return true;
  }
  _enter(id, sid) {
    const d = this.defs[id], e = this.q[id], s = d && d.stages[sid];
    if (!s || !e) return;
    e.st = sid; e.o = {}; e.ord = [];
    this.dirty = true;
    if (s.log) this.note(id, s.log);
    if (s.onEnter) this.run(s.onEnter, id);
    if (s.rewards) this.run(s.rewards, id);
    if (s.end === 'done') return this._finish(id, 'done');
    if (s.end === 'fail') return this._finish(id, 'failed');
    this.news.push({ kind: 'stage', q: id });
    this._checkStates(id);
    this._checkStage(id);
  }
  _finish(id, how) {
    const d = this.defs[id], e = this.q[id];
    if (!e || e.s !== 'active') return;
    e.s = how; e.t1 = Math.round(this.t);
    this.dirty = true;
    if (how === 'done') {
      this.note(id, d.doneLog || `${id}.log.done`);
      if (d.rewards) this.run(d.rewards, id);
      if (d.onDone) this.run(d.onDone, id);
      this.news.push({ kind: 'done', q: id });
    } else {
      this.note(id, d.failLog || `${id}.log.fail`);
      if (d.onFail) this.run(d.onFail, id);
      this.news.push({ kind: 'failed', q: id });
    }
    if (this.tracked === id) this.tracked = this._nextTracked();
  }
  _nextTracked() {
    const act = this.active();
    return act.find((id) => this.defs[id].kind === 'main') || act[0] || null;
  }
  fail(id, why) {
    if (this.state(id) !== 'active') return false;
    if (why) this.note(id, why);
    this._finish(id, 'failed');
    return true;
  }
  // which stage comes after `s` (branching by what finished it)
  _nextOf(id, s) {
    const n = s.next;
    if (typeof n === 'string' || n == null) return n || null;
    const e = this.q[id];
    for (const oid of e.ord) {
      const v = e.o[oid];
      if (typeof v === 'string' && n[`${oid}=${v}`]) return n[`${oid}=${v}`];
      if (n[oid]) return n[oid];
    }
    return n.default || null;
  }
  _stageDone(id) {
    const s = this.stageDef(id);
    if (!s || s.end) return false;
    const c = this.condCtx();
    const objs = (s.objectives || []).filter((o) => !o.optional && (!o.when || checkCond(o.when, c)));
    if (!objs.length) return false;
    const done = objs.filter((o) => this.objDone(id, o)).length;
    if (s.need === 'any') return done >= 1;
    if (Number.isFinite(s.need)) return done >= Math.min(s.need, objs.length);
    return done === objs.length;
  }
  _checkStage(id) {
    let guard = 0;
    while (this.state(id) === 'active' && this._stageDone(id) && guard++ < 16) {
      const s = this.stageDef(id);
      if (s.onDone) this.run(s.onDone, id);
      if (this.state(id) !== 'active') return;
      const nx = this._nextOf(id, s);
      if (nx && this.defs[id].stages[nx]) this._enter(id, nx);
      else this._finish(id, 'done');
    }
  }
  _mark(id, o, v) {
    const e = this.q[id];
    const was = this.objDone(id, o);
    e.o[o.id] = v;
    this.dirty = true;
    if (!was && this.objDone(id, o)) {
      e.ord.push(o.id);
      if (o.log) this.note(id, o.log);
      this.news.push({ kind: 'objective', q: id, o: o.id });
      if (o.onDone) this.run(o.onDone, id);
    }
  }

  // ---- events and states ----
  // ev: { type: 'talk'|'kill'|'craft'|'verse'|'dungeon'|'choose'|'event', ... }. Returns true if anything moved.
  event(ev) {
    if (!ev || typeof ev.type !== 'string') return false;
    if (ev.type === 'choose' && ev.id) { this.choices[ev.id] = ev.option; this.dirty = true; }
    if (ev.type === 'dungeon' && ev.ev === 'discovered' && ev.id) this.unlock(`dungeon:${ev.id}`, { name: ev.name, kind: ev.kind });
    if (ev.type === 'kill' && ev.npc) this.npcDied(ev.npc);
    let moved = false;
    for (const id of this.active()) {
      const s = this.stageDef(id);
      if (!s) continue;
      const c = this.condCtx();
      for (const o of s.objectives || []) {
        if (isStateObjective(o) || this.objDone(id, o)) continue;
        if (o.when && !checkCond(o.when, c)) continue;
        const n = matchEvent(o, ev);
        if (!n) continue;
        this._mark(id, o, o.type === 'choose' ? ev.option : Math.min(need(o), (this.q[id].o[o.id] || 0) + n));
        moved = true;
      }
      this._checkStage(id);
    }
    this._checkFails();
    return moved;
  }
  // State objectives and fail conditions against the game's context (a few times a second).
  tick(ctx, dt = 0) {
    if (ctx) this.ctx = ctx;
    if (Number.isFinite(dt) && dt > 0) this.t += dt;
    for (const id of this.active()) { this._checkStates(id); this._checkStage(id); }
    this._checkFails();
    this._autoStarts();
  }
  _checkStates(id) {
    const s = this.stageDef(id);
    if (!s) return;
    const c = this.condCtx();
    for (const o of s.objectives || []) {
      if (!isStateObjective(o) || this.objDone(id, o)) continue;
      if (o.when && !checkCond(o.when, c)) continue;
      if (stateMet(o, c)) this._mark(id, o, true);
    }
  }
  _checkFails() {
    const c = this.condCtx();
    for (const id of this.active()) {
      const d = this.defs[id], s = this.stageDef(id);
      const fails = [...(d.failIf || []), ...((s && s.failIf) || [])];
      for (const f of fails) if (checkCond(f.when || f, c)) { this.fail(id, f.log || null); break; }
    }
  }
  // quests that start themselves when their condition holds (autoStart: cond)
  _autoStarts() {
    const c = this.condCtx();
    for (const [id, d] of Object.entries(this.defs)) if (d.autoStart && !this.q[id] && checkCond(d.autoStart, c)) this.start(id);
  }
  npcDied(npc) {
    if (!npc || this.npcDead[npc]) return;
    this.npcDead[npc] = true; this.dirty = true;
    this._checkFails();
  }
  flag(name, v = true) {
    if (!name) return;
    if (v) this.flags[name] = true; else delete this.flags[name];
    this.dirty = true;
  }
  unlock(entry, info) {
    if (!entry || this.codex[entry]) return false;
    if (!this.codexDefs[entry] && !entry.startsWith('dungeon:')) return false;
    this.codex[entry] = { t: Math.round(this.t), ...(info && info.name ? { name: String(info.name).slice(0, 60) } : {}), ...(info && info.kind ? { kind: String(info.kind).slice(0, 24) } : {}) };
    this.dirty = true;
    this.news.push({ kind: 'codex', e: entry });
    return true;
  }
  track(id) { if (this.state(id) === 'active') { this.tracked = id; this.dirty = true; return true; } return false; }

  // ---- effects ----
  // One effect or a list. Book effects run here; game effects go to this.out.
  run(effects, q = null) {
    for (const ef of Array.isArray(effects) ? effects : [effects]) {
      if (!isObj(ef)) continue;
      if (ef.when && !checkCond(ef.when, this.condCtx())) continue;
      if (ef.start) this.start(ef.start);
      if (ef.flag) this.flag(ef.flag);
      if (ef.unflag) this.flag(ef.unflag, false);
      if (ef.codex) for (const c of [].concat(ef.codex)) this.unlock(c);
      if (ef.log) this.note(ef.q || q, ef.log, ef.a);
      if (ef.choose) this.event({ type: 'choose', id: ef.choose.id, option: ef.choose.option });
      if (ef.event) this.event(ef.event);
      if (ef.fail) this.fail(ef.fail, ef.failLog || null);
      if (ef.track) this.track(ef.track);
      for (const k of ['xp', 'item', 'gear', 'standing', 'word', 'take', 'toast', 'provoke']) {
        if (ef[k] !== undefined) { this.out.push({ type: k, v: ef[k], q: ef.q || q }); this.dirty = true; }
      }
    }
  }
  drainOut() { const o = this.out; this.out = []; return o; }
  drainNews() { const n = this.news; this.news = []; return n; }

  // ---- markers: places the tracked (and other active) quests point at ----
  // Returns [{ q, o, place, tracked }]; the browser side turns places into positions.
  markers(max = 4) {
    const out = [];
    const ids = this.active().sort((a, b) => (a === this.tracked ? -1 : b === this.tracked ? 1 : 0));
    for (const id of ids) {
      for (const o of this.current(id)) {
        const place = placeOf(o);
        if (!place || o.optional) continue;
        if (!out.some((m) => m.place === place)) out.push({ q: id, o: o.id, place, tracked: id === this.tracked });
        if (out.length >= max) return out;
      }
    }
    return out;
  }

  // ---- saving ----
  toJSON() {
    return {
      v: QUESTS_VERSION, q: this.q, flags: this.flags, choices: this.choices, codex: this.codex,
      npcDead: this.npcDead, log: this.log, tracked: this.tracked, t: Math.round(this.t),
    };
  }
  fromJSON(o) {
    const defs = this.defs, codexDefs = this.codexDefs;
    this.reset(); this.defs = defs; this.codexDefs = codexDefs;
    if (!isObj(o) || o.v !== QUESTS_VERSION) return this;
    if (isObj(o.q)) {
      for (const [id, e] of Object.entries(o.q)) {
        const d = defs[id];
        if (!d || !isObj(e) || !['active', 'done', 'failed'].includes(e.s)) continue;
        const st = typeof e.st === 'string' && d.stages[e.st] ? e.st : d.start;
        const objs = {};
        if (isObj(e.o)) {
          const ok = new Set(((d.stages[st] || {}).objectives || []).map((x) => x.id));
          for (const [k, v] of Object.entries(e.o)) if (ok.has(k) && (Number.isFinite(v) || v === true || typeof v === 'string')) objs[k] = typeof v === 'string' ? v.slice(0, 40) : v;
        }
        const ord = Array.isArray(e.ord) ? e.ord.filter((k) => objs[k] !== undefined).slice(0, 16) : [];
        this.q[id] = { s: e.s, st, o: objs, ord, t0: Number.isFinite(e.t0) ? e.t0 : 0, t1: Number.isFinite(e.t1) ? e.t1 : null };
      }
    }
    const strMap = (m, max = 200) => { const r = {}; if (isObj(m)) for (const [k, v] of Object.entries(m).slice(0, max)) if (typeof k === 'string') r[k] = v; return r; };
    for (const [k, v] of Object.entries(strMap(o.flags))) if (v === true) this.flags[k] = true;
    for (const [k, v] of Object.entries(strMap(o.choices))) if (typeof v === 'string') this.choices[k] = v.slice(0, 40);
    for (const [k, v] of Object.entries(strMap(o.npcDead))) if (v === true) this.npcDead[k] = true;
    for (const [k, v] of Object.entries(strMap(o.codex, 400))) {
      if (!codexDefs[k] && !k.startsWith('dungeon:')) continue;
      const t = isObj(v) && Number.isFinite(v.t) ? v.t : 0;
      this.codex[k] = { t, ...(isObj(v) && typeof v.name === 'string' ? { name: v.name.slice(0, 60) } : {}), ...(isObj(v) && typeof v.kind === 'string' ? { kind: v.kind.slice(0, 24) } : {}) };
    }
    if (Array.isArray(o.log)) {
      for (const l of o.log.slice(-LOG_MAX)) {
        if (!isObj(l) || typeof l.k !== 'string') continue;
        this.log.push({ q: typeof l.q === 'string' ? l.q : null, k: l.k.slice(0, 80), a: Array.isArray(l.a) ? l.a.slice(0, 4).map((x) => String(x).slice(0, 60)) : null, t: Number.isFinite(l.t) ? l.t : 0 });
      }
    }
    this.tracked = typeof o.tracked === 'string' && this.state(o.tracked) === 'active' ? o.tracked : this._nextTracked();
    this.t = Number.isFinite(o.t) && o.t >= 0 ? o.t : 0;
    this.dirty = false;
    return this;
  }
  load(storage, fp, mode) {
    this.fromJSON(null);
    if (!storage || !fp) return this;
    try { this.fromJSON(JSON.parse(storage.getItem(saveKey(fp, mode)) || 'null')); } catch { this.fromJSON(null); }
    return this;
  }
  save(storage, fp, mode) {
    if (!storage || !fp) return false;
    try { storage.setItem(saveKey(fp, mode), JSON.stringify(this.toJSON())); this.dirty = false; return true; } catch { return false; }
  }
}

// The place an objective points at (for the compass and the map), or null.
export function placeOf(o) {
  if (!o) return null;
  if (o.place) return o.place;
  if (o.type === 'go') return o.place || null;
  if (o.type === 'talk' && o.npc) return `npc:${o.npc}`;
  if (o.type === 'kill' && o.npc) return `npc:${o.npc}`;
  if (o.type === 'dungeon' && typeof o.dungeon === 'string') return `dungeon:${o.dungeon}`;
  return null;
}

// ---------------------------------------------------------------- dialogue (pure)
// A tree: { npc, start: [{ when?, node }] (first match wins), nodes: { id: { lines:
// [text keys], replies: [{ text, when?, effects?, next? (node id; null ends) }] } } }
export const MAX_REPLIES = 4;
export function openNode(tree, ctx) {
  if (!tree || !tree.nodes) return null;
  for (const s of tree.start || []) if (checkCond(s.when, ctx) && tree.nodes[s.node]) return s.node;
  return null;
}
export function repliesOf(tree, nodeId, ctx) {
  const n = tree && tree.nodes && tree.nodes[nodeId];
  if (!n) return [];
  return (n.replies || []).filter((r) => checkCond(r.when, ctx)).slice(0, MAX_REPLIES);
}
// Choose reply i in node: runs its effects on the book (and so the game, via book.out),
// returns the next node id or null (the conversation ends).
export function chooseReply(book, tree, nodeId, i, ctx) {
  const r = repliesOf(tree, nodeId, ctx)[i];
  if (!r) return null;
  if (r.effects) book.run(r.effects, null);
  const nx = r.next;
  return nx && tree.nodes[nx] ? nx : null;
}

// ---------------------------------------------------------------- text
// A text table: { key: { en, fr } }. Values may hold {0} {1}... for arguments.
export function fmt(s, args) {
  if (!args || !args.length) return s;
  return String(s).replace(/\{(\d)\}/g, (m, i) => (args[+i] !== undefined ? String(args[+i]) : m));
}
export function textOf(table, key, lang = 'en', args = null) {
  const e = table && table[key];
  if (!e) return key;
  const s = (lang && e[lang]) || e.en || key;
  return fmt(s, args);
}
