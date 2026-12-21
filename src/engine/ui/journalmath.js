// POLISH (slice 4): the journal's search, sort and unread marks (pure, tested
// in node: tests/polish.test.mjs). questui.js draws them.
//
//   - search: every word typed must be found (case and accents ignored) in a
//     quest's title, summary, step, objectives, giver or log, or a codex
//     entry's title and text;
//   - sort: by act (act 1, 2, 3; the main story before the rest), by region
//     (the province or place a task belongs to; those with none last), or by
//     the latest news first;
//   - unread: a quest is new to you when its step or log changed since you
//     last opened it in the journal; a codex entry, until you first open it.
//     The marks are kept in localStorage ('talveno-journal-seen-v1').

export const SEEN_KEY = 'talveno-journal-seen-v1';
export const SORTS = { act: { en: 'By act', fr: 'Par acte' }, region: { en: 'By region', fr: 'Par région' }, recent: { en: 'Latest first', fr: 'Récent d\u2019abord' } };

export function fold(s) {
  return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2019']/g, "'");
}
export function words(q) { return fold(q).split(/\s+/).filter(Boolean); }
function hay(q) {
  if (q.text != null) return fold(`${q.title} ${q.text}`);
  return fold([q.title, q.summary, q.stage, q.giver, q.region, ...(q.objectives || []).map((o) => o.text), ...(q.log || [])].join(' '));
}
export function matches(item, query) {
  const w = words(query);
  if (!w.length) return true;
  const h = hay(item);
  return w.every((x) => h.includes(x));
}
export function search(items, query) { return words(query).length ? items.filter((i) => matches(i, query)) : items.slice(); }

// quests: [{ id, title, kind, act, region, state, t (last news, a number) }]
// Returns [{ key, label, items }] groups in order.
export function sortQuests(quests, mode = 'act', lang = 'en') {
  const fr = lang === 'fr';
  const byKind = (a, b) => (a.kind === 'main' ? 0 : 1) - (b.kind === 'main' ? 0 : 1);
  if (mode === 'recent') return [{ key: 'recent', label: fr ? 'Récent d\u2019abord' : 'Latest first', items: quests.slice().sort((a, b) => (b.t || 0) - (a.t || 0)) }];
  if (mode === 'region') {
    const m = new Map();
    for (const q of quests) { const k = q.region || ''; if (!m.has(k)) m.set(k, []); m.get(k).push(q); }
    const keys = [...m.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)));
    return keys.map((k) => ({ key: 'r:' + k, label: k || (fr ? 'Ailleurs' : 'Elsewhere'), items: m.get(k).sort((a, b) => byKind(a, b) || (b.t || 0) - (a.t || 0)) }));
  }
  const m = new Map();
  for (const q of quests) { const k = Number.isFinite(q.act) ? q.act : 0; if (!m.has(k)) m.set(k, []); m.get(k).push(q); }
  const keys = [...m.keys()].sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b));
  return keys.map((k) => ({ key: 'a:' + k, label: k ? `${fr ? 'Acte' : 'Act'} ${['', 'I', 'II', 'III', 'IV', 'V'][k] || k}` : (fr ? 'Hors des actes' : 'Beyond the acts'), items: m.get(k).sort((a, b) => byKind(a, b) || (b.t || 0) - (a.t || 0)) }));
}

// the news signature of a quest: what has to change for it to be new again
export function questSig(q) { return `${q.state}|${q.stage || ''}|${(q.log || []).length}`; }
export function loadSeen(storage) {
  try { const o = JSON.parse((storage && storage.getItem(SEEN_KEY)) || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; }
}
export function saveSeen(storage, seen) {
  try {
    const keys = Object.keys(seen);
    if (keys.length > 600) for (const k of keys.slice(0, keys.length - 600)) delete seen[k];   // keep it small
    if (storage) storage.setItem(SEEN_KEY, JSON.stringify(seen));
    return true;
  } catch { return false; }
}
export function isUnreadQuest(seen, q) { return seen['q:' + q.id] !== questSig(q); }
export function isUnreadCodex(seen, e) { return !seen['c:' + e.id]; }
export function markQuestSeen(seen, q) { seen['q:' + q.id] = questSig(q); return seen; }
export function markCodexSeen(seen, e) { seen['c:' + e.id] = 1; return seen; }
export function unreadCount(seen, quests, codexEntries) {
  let n = 0;
  for (const q of quests || []) if (q.state === 'active' && isUnreadQuest(seen, q)) n++;
  for (const e of codexEntries || []) if (isUnreadCodex(seen, e)) n++;
  return n;
}
