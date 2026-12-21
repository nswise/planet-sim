// POLISH (slice 4): every key of the game in one table, and rebinding (pure,
// tested in node: tests/polish.test.mjs).
//
// How rebinding works without touching the modules that read keys: each
// module listens for its own KeyboardEvent.code (main.js 'KeyB', bodiesview.js
// 'KeyT' ...). A row here is one such "logical" key, with everything it does.
// The player moves a row to another physical key; polish.js puts one capturing
// listener in front of every other key listener and rewrites the code of each
// key event from the physical key to the logical one (remapTable). A logical
// key whose row was moved away and that no other row took is swallowed, so the
// old key stops working. Rows that share a logical key move together (E opens
// doors and turns a piece in the builder: one row).
//
// Other parts add their keys in the marked block in CONTROLS (or, at run time,
// window.__controls.add({ code, group, en, fr })): the controls screen lists
// them and they can be rebound like the rest.
//
// A binding record (settings.bindings) only holds the rows the player moved:
// { logicalCode: physicalCode }, '' = no key.

export const GROUPS = {
  move:   { en: 'Moving', fr: 'Se déplacer' },
  act:    { en: 'Doing', fr: 'Agir' },
  fight:  { en: 'Fighting and the Cant', fr: 'Combat et Cant' },
  panels: { en: 'Panels', fr: 'Panneaux' },
  ui:     { en: 'Interface', fr: 'Interface' },
};

// fixed: listed, not rebindable (Escape, the mouse, modifiers with another key)
export const CONTROLS = [
  { code: 'KeyW', group: 'move', en: 'Forward', fr: 'Avancer' },
  { code: 'KeyS', group: 'move', en: 'Back', fr: 'Reculer' },
  { code: 'KeyA', group: 'move', en: 'Left', fr: 'Gauche' },
  { code: 'KeyD', group: 'move', en: 'Right', fr: 'Droite' },
  { code: 'Space', group: 'move', en: 'Jump · rise when flying · swim up', fr: 'Sauter · monter en vol · remonter à la nage' },
  { code: 'ShiftLeft', group: 'move', en: 'Run · faster flight', fr: 'Courir · voler plus vite', hold: 'sprint' },
  { code: 'ControlLeft', group: 'move', en: 'Sink when flying (crouch)', fr: 'Descendre en vol (s\u2019accroupir)', hold: 'crouch' },
  { code: 'KeyG', group: 'move', en: 'Walk or fly', fr: 'Marcher ou voler' },
  { code: 'KeyE', group: 'act', en: 'Use: doors, talk, take, rest, boards · turn a piece right (builder)', fr: 'Utiliser : portes, parler, prendre, se reposer, panneaux · tourner une pièce à droite (bâtir)' },
  { code: 'KeyF', group: 'act', en: 'Dig or fell (hold) · place a piece (builder)', fr: 'Creuser ou abattre (maintenir) · poser une pièce (bâtir)' },
  { code: 'KeyR', group: 'act', en: 'Pack earth (hold) · snap on or off (builder)', fr: 'Tasser la terre (maintenir) · aimanter (bâtir)' },
  { code: 'KeyQ', group: 'act', en: 'Turn a piece left (builder)', fr: 'Tourner une pièce à gauche (bâtir)' },
  { code: 'KeyT', group: 'act', en: 'Throw a stone (hold to throw harder)', fr: 'Lancer une pierre (maintenir pour plus de force)' },
  { code: 'KeyP', group: 'act', en: 'Drop a boulder', fr: 'Lâcher un rocher' },
  { code: 'KeyK', group: 'act', en: 'Light a fire', fr: 'Allumer un feu' },
  { code: 'KeyL', group: 'act', en: 'Lantern', fr: 'Lanterne' },
  { code: 'Digit1', group: 'fight', en: 'Take up your weapon', fr: 'Prendre votre arme' },
  { code: 'Digit2', group: 'act', en: 'Tool 2', fr: 'Outil 2' },
  { code: 'Digit3', group: 'act', en: 'Tool 3', fr: 'Outil 3' },
  { code: 'Digit4', group: 'act', en: 'Tool 4', fr: 'Outil 4' },
  { code: 'Digit5', group: 'act', en: 'Earth Rite', fr: 'Rite de la Terre' },
  { code: 'KeyX', group: 'fight', en: 'Ready a Verse, speak it · remove a piece (builder)', fr: 'Préparer un Verset, le dire · retirer une pièce (bâtir)' },
  { code: 'KeyC', group: 'panels', en: 'Grimoire (walking) · sink (flying)', fr: 'Grimoire (à pied) · descendre (en vol)' },
  { code: 'KeyI', group: 'panels', en: 'Pack, gear and character', fr: 'Sac, équipement et personnage' },
  { code: 'KeyB', group: 'panels', en: 'Builder', fr: 'Bâtir' },
  { code: 'KeyV', group: 'panels', en: 'Dig mode', fr: 'Mode creuser' },
  { code: 'Tab', group: 'panels', en: 'World map', fr: 'Carte du monde' },
  { code: 'KeyM', group: 'panels', en: 'Minimap on or off', fr: 'Mini-carte' },
  { code: 'KeyO', group: 'panels', en: 'Weather (test menu)', fr: 'Météo (menu de test)' },
  { code: 'KeyU', group: 'ui', en: 'Sound on or off', fr: 'Son' },
  { code: 'KeyH', group: 'ui', en: 'Hide the interface', fr: 'Masquer l\u2019interface' },
  { code: 'F3', group: 'ui', en: 'Details and timings', fr: 'Détails et temps' },
  // ---- other parts add their keys below this line, one row each (LOOK, BODIES, SOUND) ----
  // ---- end of other parts' keys ----
];

export const FIXED = [
  { key: 'Esc', group: 'ui', en: 'Let a readied Verse go · close the top panel · pause', fr: 'Relâcher un Verset · fermer le panneau du dessus · pause' },
  { key: 'Mouse', group: 'move', en: 'Look around (click the world to take the mouse)', fr: 'Regarder (cliquez le monde pour prendre la souris)' },
  { key: 'Left button', group: 'fight', en: 'Strike, draw a bow (hold), speak a readied Verse · dig (dig mode) · place (builder)', fr: 'Frapper, bander un arc (maintenir), dire un Verset · creuser · poser' },
  { key: 'Right button', group: 'fight', en: 'Guard with a shield, let a draw down, cancel a Verse · pack earth · remove a piece', fr: 'Parer, relâcher l\u2019arc, annuler un Verset · tasser · retirer', hold: 'aim' },
  { key: 'Wheel', group: 'move', en: 'Flight speed · turn a piece (builder)', fr: 'Vitesse de vol · tourner une pièce' },
  { key: '1 to 4', group: 'act', en: 'Answer in a conversation', fr: 'Répondre dans une conversation' },
  { key: 'Arrows', group: 'move', en: 'Move (always, beside the movement keys)', fr: 'Se déplacer (toujours, en plus des touches)' },
  { key: 'Shift + Q / E', group: 'act', en: 'Turn a piece by 45° (builder)', fr: 'Tourner une pièce de 45° (bâtir)' },
  { key: 'Ctrl + Z', group: 'act', en: 'Undo (builder)', fr: 'Annuler (bâtir)' },
];

// keys that cannot be given to a row (the browser or the menus need them)
export const RESERVED = new Set(['Escape', 'MetaLeft', 'MetaRight', 'ContextMenu', 'PrintScreen', 'F5', 'F11', 'F12', 'Unidentified', '']);

// rows from the table plus any added at run time
export function allControls(extra) {
  const out = CONTROLS.slice();
  if (Array.isArray(extra)) for (const r of extra) if (r && typeof r.code === 'string' && !out.some((o) => o.code === r.code)) out.push({ group: 'act', en: r.code, ...r });
  return out;
}

// The physical key of a row (its own code unless the player moved it).
export function physicalOf(bindings, code) {
  return bindings && Object.prototype.hasOwnProperty.call(bindings, code) ? bindings[code] : code;
}

// Clean a stored record: only known rows, only real codes, no reserved keys,
// and nothing that merely repeats the default.
export function sanitizeBindings(raw, rows = CONTROLS) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  const known = new Set(rows.map((r) => r.code));
  for (const [k, v] of Object.entries(raw)) {
    if (!known.has(k) || typeof v !== 'string') continue;
    if (v !== '' && (RESERVED.has(v) || !/^[A-Za-z][A-Za-z0-9]{1,24}$/.test(v))) continue;
    if (v === k) continue;
    out[k] = v;
  }
  return out;
}

// Rows that share a physical key: [{ key, codes: [logical, ...] }]
export function conflicts(bindings, rows = CONTROLS) {
  const by = new Map();
  for (const r of rows) {
    const p = physicalOf(bindings, r.code);
    if (!p) continue;
    if (!by.has(p)) by.set(p, []);
    by.get(p).push(r.code);
  }
  const out = [];
  for (const [key, codes] of by) if (codes.length > 1) out.push({ key, codes });
  return out;
}

// Give row `code` the physical key `key`. Returns { bindings, displaced } where
// displaced are the rows that had that key (they keep it too: the screen warns;
// with swap = true they take this row's old key instead).
export function rebind(bindings, code, key, rows = CONTROLS, swap = false) {
  const b = { ...(bindings || {}) };
  if (RESERVED.has(key) && key !== '') return { bindings: b, displaced: [], refused: true };
  const old = physicalOf(b, code);
  const displaced = rows.filter((r) => r.code !== code && physicalOf(b, r.code) === key).map((r) => r.code);
  b[code] = key;
  if (b[code] === code) delete b[code];
  if (swap) for (const c of displaced) { b[c] = old; if (b[c] === c) delete b[c]; }
  return { bindings: b, displaced };
}

export function resetBinding(bindings, code) { const b = { ...(bindings || {}) }; delete b[code]; return b; }

// physical code -> logical code for the key listener; null = swallow (an old
// key that no row has any more). Keys not in the map pass unchanged.
// When two rows share a physical key the first row in the table wins (the
// screen shows the conflict so the player can fix it).
export function remapTable(bindings, rows = CONTROLS) {
  const m = new Map();
  if (!bindings || !Object.keys(bindings).length) return m;
  for (const r of rows) {
    const p = physicalOf(bindings, r.code);
    if (p && p !== r.code && !m.has(p)) m.set(p, r.code);
  }
  // a row that moved away: its old key does nothing now, unless another row took it (set above)
  for (const r of rows) if (physicalOf(bindings, r.code) !== r.code && !m.has(r.code)) m.set(r.code, null);
  return m;
}

// What a key code reads as on the screen.
const NAMED = {
  Space: 'Space', Tab: 'Tab', Enter: 'Enter', Backspace: 'Backspace', Escape: 'Esc', CapsLock: 'Caps Lock',
  ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', AltRight: 'Right Alt',
  ArrowUp: '\u2191', ArrowDown: '\u2193', ArrowLeft: '\u2190', ArrowRight: '\u2192', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Insert: 'Ins', Delete: 'Del', Home: 'Home', End: 'End', PageUp: 'Pg Up', PageDown: 'Pg Down',
  IntlBackslash: '<',
};
export function keyLabel(code, lang = 'en') {
  if (!code) return lang === 'fr' ? '(aucune)' : '(none)';
  if (NAMED[code]) return lang === 'fr' && code === 'Space' ? 'Espace' : NAMED[code];
  let m = /^Key([A-Z])$/.exec(code); if (m) return m[1];
  m = /^Digit([0-9])$/.exec(code); if (m) return m[1];
  m = /^Numpad(.+)$/.exec(code); if (m) return 'Num ' + m[1];
  return code;
}

// The controls screen's model: groups of rows with their key, a conflict
// flag and whether it was moved.
export function controlsModel(bindings, lang = 'en', extra = null) {
  const rows = allControls(extra);
  const clash = new Set();
  for (const c of conflicts(bindings, rows)) for (const k of c.codes) clash.add(k);
  const L = (o) => (o && (o[lang] || o.en)) || '';
  return Object.keys(GROUPS).map((g) => ({
    group: g, label: L(GROUPS[g]),
    rows: rows.filter((r) => r.group === g).map((r) => ({ code: r.code, label: L(r), key: physicalOf(bindings, r.code), keyLabel: keyLabel(physicalOf(bindings, r.code), lang), moved: physicalOf(bindings, r.code) !== r.code, clash: clash.has(r.code), hold: r.hold || null })),
    fixed: FIXED.filter((f) => f.group === g).map((f) => ({ key: f.key, label: L(f), hold: f.hold || null })),
  }));
}
