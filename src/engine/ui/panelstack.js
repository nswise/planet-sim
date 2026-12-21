// POLISH (slice 4): which panel Escape closes (pure, tested in node:
// tests/polish.test.mjs).
//
// Every panel registers here with how to tell it is open and how to close it
// (polish.js registers the game's panels: the journal, a conversation, the
// road map and notices, the world map, the grimoire, the weather menu, the
// pack and the builder, the controls screen). Each frame polish.js tells the
// stack which are open (sync); a panel that has just opened goes on top.
// Escape closes the panel on top, the most recently opened one, and only
// when none is open does it go on to the pause menu. A panel can be marked
// `locked` (a journey on the road while walking, the death screen): Escape
// leaves it alone and stops there.

export class PanelStack {
  constructor() { this.defs = new Map(); this.order = []; this.seq = 0; }
  // def: { isOpen(): bool, close(): void, rank?: number (ties), locked?(): bool }
  register(id, def) { this.defs.set(id, { rank: 0, ...def }); return this; }
  unregister(id) { this.defs.delete(id); this.order = this.order.filter((o) => o.id !== id); }
  // open: a Set (or array) of open ids, or nothing to ask each panel
  sync(open = null) {
    const set = open ? (open instanceof Set ? open : new Set(open)) : null;
    const isOpen = (id) => (set ? set.has(id) : (() => { try { return !!this.defs.get(id).isOpen(); } catch { return false; } })());
    // drop the closed
    this.order = this.order.filter((o) => this.defs.has(o.id) && isOpen(o.id));
    // add the newly open, on top (in rank order when several opened at once)
    const fresh = [];
    for (const [id, d] of this.defs) if (isOpen(id) && !this.order.some((o) => o.id === id)) fresh.push({ id, rank: d.rank || 0 });
    fresh.sort((a, b) => a.rank - b.rank);
    for (const f of fresh) this.order.push({ id: f.id, at: ++this.seq });
    return this.order.length;
  }
  top() { return this.order.length ? this.order[this.order.length - 1].id : null; }
  ids() { return this.order.map((o) => o.id); }
  // Escape: returns { handled, closed } (closed: the id that was closed)
  escape() {
    const id = this.top();
    if (!id) return { handled: false, closed: null };
    const d = this.defs.get(id);
    try { if (d.locked && d.locked()) return { handled: true, closed: null }; } catch { /* treat as unlocked */ }
    try { d.close(); } catch { /* the panel's own problem */ }
    this.order.pop();
    return { handled: true, closed: id };
  }
}
