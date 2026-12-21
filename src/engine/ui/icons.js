// POLISH (slice 4): the interface's icons, drawn here as small SVG paths
// (original line work, no icon font, no download; tested in node:
// tests/polish.test.mjs). All on a 24 x 24 grid, stroked in currentColor, so
// they take the colour of the text around them.
//
//   icon('health', { size: 14, title: 'Health' })  -> '<svg ...>...</svg>'
//   iconUrl('health')                               -> 'url("data:image/svg+xml,...")' (CSS mask-image)
//   itemIcon(kind or slot)                          -> the icon name for an item
//
// polish.js puts every icon in CSS custom properties (--ic-health ...) so a
// stylesheet can show one with `mask-image: var(--ic-health)`.

const P = {
  // the body and the Choir
  health:  'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  warmth:  'M12 21c-3.3 0-5.5-2.3-5.5-5.3 0-3.7 3.5-5.2 3.5-9.2 2.6 1.6 4.4 4 4.4 6.4.9-.6 1.4-1.6 1.5-2.6 1.3 1.3 1.6 3 1.6 4.4C17.5 18.7 15.3 21 12 21z',
  wetness: 'M12 3.5c3 4 5.5 7.2 5.5 10.2a5.5 5.5 0 0 1-11 0c0-3 2.5-6.2 5.5-10.2zM9.5 14.5a2.6 2.6 0 0 0 2.5 2.6',
  fatigue: 'M15.5 3.8A8.5 8.5 0 1 0 20.2 15 6.8 6.8 0 0 1 15.5 3.8z',
  food:    'M5 12.5c0-3.6 3.1-6 7-6s7 2.4 7 6v3.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 16zM9 9.5l1 2M13 9l.5 2.2M16 10l-.6 2',
  heard:   'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z',
  gloam:   'M12 3v3M12 18v3M3 12h3M18 12h3M12 8.5a3.5 3.5 0 1 0 3.5 3.5M6.3 6.3l1.6 1.6M16.1 16.1l1.6 1.6',
  // items
  weapon:  'M5 19l3-3M7 21l-4-4M14.5 4.5H19.5V9.5L9 20 4 15z',
  tool:    'M4 20l9-9M9.5 4.5c3-1.5 7 .5 9.5 3.5-2.2-1-4.5-1.2-6.5-.2M12 7.5l4.5 4.5',
  armour:  'M12 3l7 3v5c0 5-3.2 8.5-7 10-3.8-1.5-7-5-7-10V6z',
  shield:  'M12 3l7 3v5c0 5-3.2 8.5-7 10-3.8-1.5-7-5-7-10V6zM12 3v18',
  cloak:   'M8 3.5h8L19 21H5zM12 3.5V8M9.5 8h5',
  ring:    'M12 9a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM9.5 3.5h5L12 9z',
  charm:   'M12 21V11M12 11l-4-6h8zM9 21h6',
  focus:   'M12 2.5l3 5-3 14-3-14zM9 7.5h6',
  material:'M4 9l8-5 8 5-8 5zM4 9v6l8 5 8-5V9M12 14v6',
  coin:    'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 7.5v9M9.5 9.5h4a1.5 1.5 0 0 1 0 3h-3a1.5 1.5 0 0 0 0 3h4',
  meal:    'M6 3v8a2 2 0 0 0 4 0V3M8 11v10M16 3c-2 2-2 6 0 8v10',
  // quests, the journal, the map
  main:    'M12 2.5l3 6.2 6.5 1-4.8 4.6 1.2 6.5L12 17.7l-5.9 3.1 1.2-6.5-4.8-4.6 6.5-1z',
  side:    'M12 3.5l7 8.5-7 8.5-7-8.5z',
  bounty:  'M6 4h12v16l-3-2-3 2-3-2-3 2zM9 8.5h6M9 12h6',
  codex:   'M5 4.5h6a2 2 0 0 1 2 2V20a2 2 0 0 0-2-2H5zM19 4.5h-6M19 4.5V18h-6',
  journal: 'M6 3h11a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6zM9 3v18M12 8h4M12 11.5h4',
  map:     'M3 6l6-2.5 6 2.5 6-2.5v14.5l-6 2.5-6-2.5-6 2.5zM9 3.5v14.5M15 6v14.5',
  pin:     'M12 21s-6-6.2-6-11a6 6 0 0 1 12 0c0 4.8-6 11-6 11zM12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  you:     'M12 3l6 17-6-4-6 4z',
  waystation: 'M5 20V10l7-6 7 6v10zM10 20v-5h4v5',
  dungeon: 'M4 20V9a8 8 0 0 1 16 0v11zM8 20v-7a4 4 0 0 1 8 0v7',
  // the interface
  close:   'M6 6l12 12M18 6L6 18',
  search:  'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L21 21',
  keys:    'M3 7h18v10H3zM6.5 10h1M10 10h1M13.5 10h1M17 10h.5M7 14h10',
  eye:     'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  hearth:  'M4 20h16M6 20l2-6h8l2 6M12 14c-2-1.5-1.8-3.6 0-5.5 1.8 1.9 2 4 0 5.5z',
  fallen:  'M4 18h16M7 18v-3.5a5 5 0 0 1 10 0V18M10 11.5l4-4M14 11.5l-4-4',
  plus:    'M12 5v14M5 12h14',
  minus:   'M5 12h14',
  target:  'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  unread:  'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
};
// these are filled rather than stroked
const FILLED = new Set(['unread', 'you']);

export const ICONS = Object.keys(P);

const escA = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function icon(name, o = {}) {
  const d = P[name] || P.side;
  const size = o.size || 16;
  const fill = FILLED.has(name);
  const t = o.title ? `<title>${escA(o.title)}</title>` : '';
  const cls = `tvIc tvIc-${escA(name)}${o.cls ? ' ' + escA(o.cls) : ''}`;
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" ${o.title ? 'role="img"' : 'aria-hidden="true"'} fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${o.weight || 1.7}" stroke-linecap="round" stroke-linejoin="round">${t}<path d="${d}"/></svg>`;
}

// for CSS: url("data:image/svg+xml,...") of the icon in black (used as a mask)
export function iconUrl(name) {
  const d = P[name] || P.side;
  const fill = FILLED.has(name);
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='${fill ? 'black' : 'none'}' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'><path d='${d}'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

// an item's icon from its slot or kind (gear.js slots, pack kinds)
const ITEM_MAP = {
  main: 'weapon', weapon: 'weapon', offhand: 'shield', shield: 'shield', head: 'armour', chest: 'armour', body: 'armour', hands: 'armour', legs: 'armour', feet: 'armour',
  armour: 'armour', cloak: 'cloak', back: 'cloak', ring: 'ring', ring1: 'ring', ring2: 'ring', neck: 'charm', charm: 'charm', amulet: 'charm', focus: 'focus',
  tool: 'tool', food: 'meal', meal: 'meal', currency: 'coin', coin: 'coin', material: 'material', ore: 'material', stone: 'material', wood: 'material',
};
export function itemIcon(kind) { return ITEM_MAP[String(kind || '').toLowerCase()] || 'material'; }
