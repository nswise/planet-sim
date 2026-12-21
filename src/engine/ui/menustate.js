// FRONT END: the menu state machine (pure, tested in node: tests/frontend.test.mjs).
//
//   boot -> title (or play with #skipintro=1)
//   title:    new -> newgame · continue -> play (only with a save) · settings · credits
//   newgame:  survival -> calling (or confirm, when this world already has a
//             Survival run) · creative -> intro · back -> title
//   confirm:  restart -> restarting (the page reloads with a clean run) ·
//             keep -> play (the old run goes on) · back -> newgame
//   calling:  chosen -> intro · back -> newgame
//   intro:    done / skip -> play
//   play:     pause -> pause
//   pause:    resume -> play · settings · quit -> title
//   settings, credits: back -> where they were opened from
//   settings: controls -> controls (POLISH: the keys screen) · controls: back -> settings
//
// frontend.js owns the screens; this only decides which one is showing.

export const STATES = ['boot', 'title', 'newgame', 'confirm', 'calling', 'intro', 'play', 'pause', 'settings', 'credits', 'restarting', 'controls'];

export class MenuMachine {
  constructor() {
    this.state = 'boot';
    this.from = null;          // where settings or credits were opened from
    this.mode = null;          // 'survival' | 'creative' for a new game
    this.history = [];         // the last few states (for tests and the console)
  }

  // ctx: { hasSave, runExists, skipIntro }
  send(action, ctx = {}) {
    const s = this.state;
    const go = (n) => { this.history.push(s); if (this.history.length > 20) this.history.shift(); this.state = n; return n; };
    switch (s) {
      case 'boot':
        if (action === 'start') return go(ctx.skipIntro ? 'play' : 'title');
        if (action === 'newgame') { this.mode = ctx.mode === 'creative' ? 'creative' : 'survival'; return go(this.mode === 'survival' ? 'calling' : 'intro'); }
        break;
      case 'title':
        if (action === 'new') return go('newgame');
        if (action === 'continue' && ctx.hasSave) return go('play');
        if (action === 'settings' || action === 'credits') { this.from = 'title'; return go(action); }
        break;
      case 'newgame':
        if (action === 'survival') { this.mode = 'survival'; return go(ctx.runExists ? 'confirm' : 'calling'); }
        if (action === 'creative') { this.mode = 'creative'; return go('intro'); }
        if (action === 'back') return go('title');
        break;
      case 'confirm':
        if (action === 'restart') return go('restarting');
        if (action === 'keep') return go('play');
        if (action === 'back') return go('newgame');
        break;
      case 'calling':
        if (action === 'chosen') return go('intro');
        if (action === 'back') return go('newgame');
        break;
      case 'intro':
        if (action === 'done' || action === 'skip') return go('play');
        break;
      case 'play':
        if (action === 'pause') return go('pause');
        break;
      case 'pause':
        if (action === 'resume' || action === 'back') return go('play');
        if (action === 'settings') { this.from = 'pause'; return go('settings'); }
        if (action === 'quit') return go('title');
        break;
      case 'settings':
      case 'credits':
        if (s === 'settings' && action === 'controls') return go('controls');   // POLISH: keeps `from`
        if (action === 'back') { const f = this.from || 'title'; this.from = null; return go(f); }
        break;
      case 'controls':
        if (action === 'back') return go('settings');
        break;
      default: break;
    }
    return null;              // not allowed here: nothing changes
  }

  // Is the game world frozen behind this screen? (pause and settings opened from pause)
  frozen() { return this.state === 'pause' || ((this.state === 'settings' || this.state === 'controls') && this.from === 'pause'); }
  // Does a menu cover the game (input goes to the menu, not the world)?
  inMenu() { return this.state !== 'play' && this.state !== 'boot'; }
  // Is the scripted camera running (title shot or intro)?
  scripted() { return ['title', 'newgame', 'confirm', 'calling', 'intro', 'restarting'].includes(this.state) || (this.from === 'title' && (this.state === 'settings' || this.state === 'credits' || this.state === 'controls')); }
}

// ---------- saves seen by the menu ----------
export const SAVE_MARK_KEY = 'talveno-save-v1';
export const PENDING_KEY = 'talveno-fe-pending';

// A save exists when our own marker is there, or (older players) any
// per-planet body or pack record.
export function hasSave(keys) {
  for (const k of keys) {
    if (k === SAVE_MARK_KEY || k.startsWith('planet-sim-body-') || k.startsWith('planet-sim-pack-')) return true;
  }
  return false;
}

// "Begin again" in Survival on this world: the records that make up a run,
// for the planet fingerprint fp. The world itself stays: buildings, felled
// trees, burnt ground, picked stones, ore outcrops, map pins and blueprints.
const RUN_EXACT = ['body', 'pack', 'firsthour', 'heard', 'factions', 'gloamstore', 'craft', 'receipts', 'carcass', 'cant', 'mode'];
export function runKeysToWipe(keys, fp) {
  if (!fp) return [];
  const exact = new Set(RUN_EXACT.map((k) => `planet-sim-${k}-${fp}`));
  exact.add(`planet-sim-items-${fp}-survival`);
  const out = [];
  for (const k of keys) {
    if (exact.has(k)) { out.push(k); continue; }
    // versioned per-mode records: planet-sim-prog-v<N>-<fp>-survival, planet-sim-calling-v<N>-<fp>-survival
    const m = /^planet-sim-(prog|calling)-v\d+-(.+)-survival$/.exec(k);
    if (m && m[2] === fp) out.push(k);
  }
  return out;
}

// Does this world have a Survival run already? (its body record says started)
export function runStarted(storage, fp) {
  try {
    const o = JSON.parse((storage && fp && storage.getItem('planet-sim-body-' + fp)) || 'null');
    return !!(o && o.started);
  } catch { return false; }
}

export function storageKeys(storage) {
  const out = [];
  if (!storage) return out;
  try {
    if (typeof storage.length === 'number' && typeof storage.key === 'function') {
      for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k != null) out.push(k); }
    } else if (storage._m instanceof Map) out.push(...storage._m.keys());   // the node stand-in (tools/perf/stubs.mjs)
  } catch { /* private mode */ }
  return out;
}

// ---------- what Escape does (pure; frontend.js asks) ----------
// via: 'key' (a keydown the page received) or 'unlock' (the browser freed the
// mouse, which it does on Escape without passing the key on, or on losing focus).
// st: { state, via, locked (pointer locked at the keydown), mapOpen, othersTake
// (grimoire, weather, calling picker open, or a Verse readied), drawers (pack or
// builder open), castRecent (a Verse was readied a moment ago: this Escape let it go) }
// Returns: 'skip' | 'resume' | 'back' | 'pass' (another module handles it) |
//          'close' (close the drawers) | 'cursor' (only free the mouse) | 'pause' | 'none'
export function escapeAction(st = {}) {
  const s = st.state;
  if (s === 'boot') return 'none';
  if (s !== 'play') {
    if (st.via !== 'key') return 'none';
    if (s === 'intro') return 'skip';
    if (s === 'pause') return 'resume';
    if (s === 'settings' || s === 'credits' || s === 'newgame' || s === 'confirm' || s === 'calling' || s === 'controls') return 'back';
    return 'none';
  }
  if (st.via === 'key') {
    if (st.locked) return 'none';                    // the unlock that follows decides: one path, not two
    if (st.mapOpen || st.othersTake) return 'pass';  // main.js closes the map or grimoire; cantcast.js lets the Verse go
    if (st.drawers) return 'close';
    return 'pause';
  }
  if (st.mapOpen || st.othersTake || st.drawers) return 'cursor';
  if (st.castRecent) return 'none';
  return 'pause';
}
