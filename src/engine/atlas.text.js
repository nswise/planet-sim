// ATLAS (slice 3): every word of the atlas, English and French. atlasmath.js
// builds the names from these tables (syllables per region, land words and
// adjectives per biome); atlas.js shows the rest (the banner, the map, the
// settlement panel). All names are made here for this setting: none is taken
// from another game.

// ---------- syllables of the four regions (GAME.md 3; LORE.md) ----------
// The Watched side speaks the folk's soft old tongue; the tidal corridors are
// harsh and smoky; the poles are cold and clipped; the Far Side keeps older,
// stranger sounds from before the Founders' roads.
export const SYL = {
  watched: {
    on: ['Ael', 'Bry', 'Cael', 'Dor', 'Ess', 'Fen', 'Hal', 'Ith', 'Lor', 'Mer', 'Nev', 'Or', 'Pell', 'Ros', 'Sel', 'Tav', 'Vel', 'Wen', 'Har', 'Ash', 'Cor', 'Gam', 'Lin', 'Brem'],
    mid: ['a', 'e', 'i', 'o', 'ar', 'en', 'il', 'or', 'an', 'ow'],
    end: ['mere', 'wick', 'ford', 'holm', 'ley', 'stead', 'dale', 'wyn', 'thorn', 'by', 'ham', 'ton', 'well', 'brook', 'combe', 'hurst'],
  },
  corridor: {
    on: ['Kar', 'Brak', 'Drav', 'Gor', 'Hask', 'Krom', 'Rask', 'Skor', 'Thrak', 'Vor', 'Zar', 'Tor', 'Mag', 'Dur', 'Grak', 'Hul'],
    mid: ['a', 'u', 'o', 'ag', 'ur', 'ok', 'ra', 'ul'],
    end: ['ash', 'grim', 'rek', 'mund', 'gar', 'hold', 'scar', 'vent', 'rath', 'dun', 'kiln', 'forge', 'slag', 'brand'],
  },
  pole: {
    on: ['Ys', 'Hjal', 'Nor', 'Frey', 'Skal', 'Ul', 'Isk', 'Vald', 'Kjel', 'Rim', 'Aur', 'Tha', 'Sval', 'Hrim', 'Bjar', 'Eld'],
    mid: ['a', 'i', 'e', 've', 'ri', 'ja', 'lo'],
    end: ['heim', 'fjell', 'vik', 'mark', 'is', 'rime', 'dal', 'stad', 'brekk', 'nes', 'jok', 'vang'],
  },
  far: {
    on: ['Oum', 'Sael', 'Xen', 'Quor', 'Ny', 'Yth', 'Ulm', 'Zhae', 'Vhor', 'Mhe', 'Thul', 'Ekh', 'Ilth', 'Nhal', 'Shu', 'Ghe'],
    mid: ['a', 'u', 'ae', 'ou', 'i', 'y', 'ae', 'o'],
    end: ['eth', 'ul', 'oth', 'ys', 'ar', 'um', 'iel', 'esh', 'aun', 'ith', 'oor', 'yx', 'ael', 'un'],
  },
};

// ---------- land words per biome (EN plural noun; FR noun, gender, plural) ----------
const W = (en, fr, g, pl) => ({ en, fr, g, pl });
export const LAND = {
  ice: [W('Icefields', 'Glaces', 'f', true), W('Rimelands', 'Frimas', 'm', true), W('Shelf', 'Banquise', 'f', false)],
  tundra: [W('Barrens', 'Landes', 'f', true), W('Wastes', 'Étendues', 'f', true), W('Moorlands', 'Toundras', 'f', true)],
  steppe: [W('Steppes', 'Steppes', 'f', true), W('Plains', 'Plaines', 'f', true), W('Wold', 'Plateau', 'm', false)],
  desert: [W('Sands', 'Sables', 'm', true), W('Waste', 'Désert', 'm', false), W('Flats', 'Salines', 'f', true)],
  forest: [W('Weald', 'Sylve', 'f', false), W('Woods', 'Bois', 'm', true), W('Holt', 'Futaie', 'f', false)],
  wetland: [W('Mire', 'Marais', 'm', false), W('Fens', 'Fagnes', 'f', true), W('Marsh', 'Tourbières', 'f', true)],
  highland: [W('Heights', 'Hauteurs', 'f', true), W('Crags', 'Escarpements', 'm', true), W('Fells', 'Monts', 'm', true)],
  volcanic: [W('Cinderlands', 'Cendrières', 'f', true), W('Scorch', 'Brûlis', 'm', false), W('Smokes', 'Fumerolles', 'f', true)],
  downs: [W('Downs', 'Coteaux', 'm', true), W('Vales', 'Vaux', 'm', true), W('Marches', 'Marches', 'f', true)],
  sea: [W('Deep', 'Abysse', 'm', false), W('Sound', 'Détroit', 'm', false), W('Gulf', 'Golfe', 'm', false), W('Reach', 'Mer', 'f', false)],
  coast: [W('Shore', 'Rivage', 'm', false), W('Strand', 'Grève', 'f', false), W('Coast', 'Côte', 'f', false)],
};
// adjectives (FR: masc. sing., fem. sing., masc. pl., fem. pl.) and the biomes they suit
const A = (en, fr, fit) => ({ en, fr, fit });
export const ADJ = [
  A('Brine', ['Saumâtre', 'Saumâtre', 'Saumâtres', 'Saumâtres'], ['coast', 'sea', 'desert', 'wetland']),
  A('Ashen', ['Cendré', 'Cendrée', 'Cendrés', 'Cendrées'], ['volcanic', 'steppe', 'desert', 'tundra']),
  A('Hollow', ['Creux', 'Creuse', 'Creux', 'Creuses'], ['highland', 'forest', 'downs', 'sea']),
  A('Grey', ['Gris', 'Grise', 'Gris', 'Grises'], ['tundra', 'steppe', 'sea', 'coast', 'highland']),
  A('Weeping', ['Pleureur', 'Pleureuse', 'Pleureurs', 'Pleureuses'], ['wetland', 'forest', 'coast']),
  A('Silent', ['Muet', 'Muette', 'Muets', 'Muettes'], ['ice', 'forest', 'desert', 'sea']),
  A('Broken', ['Brisé', 'Brisée', 'Brisés', 'Brisées'], ['highland', 'volcanic', 'coast', 'downs']),
  A('Red', ['Rouge', 'Rouge', 'Rouges', 'Rouges'], ['desert', 'volcanic', 'steppe']),
  A('Pale', ['Pâle', 'Pâle', 'Pâles', 'Pâles'], ['ice', 'tundra', 'sea', 'steppe']),
  A('Low', ['Bas', 'Basse', 'Bas', 'Basses'], ['wetland', 'downs', 'coast']),
  A('Bitter', ['Amer', 'Amère', 'Amers', 'Amères'], ['desert', 'wetland', 'sea', 'tundra']),
  A('Drowned', ['Noyé', 'Noyée', 'Noyés', 'Noyées'], ['wetland', 'coast', 'sea']),
  A('Watching', ['Veilleur', 'Veilleuse', 'Veilleurs', 'Veilleuses'], ['downs', 'steppe', 'highland', 'forest']),
  A('Cold', ['Froid', 'Froide', 'Froids', 'Froides'], ['ice', 'tundra', 'highland', 'sea']),
  A('Blind', ['Aveugle', 'Aveugle', 'Aveugles', 'Aveugles'], ['forest', 'wetland', 'desert', 'ice']),
  A('Smouldering', ['Fumant', 'Fumante', 'Fumants', 'Fumantes'], ['volcanic']),
  A('Starfallen', ['Foudroyé', 'Foudroyée', 'Foudroyés', 'Foudroyées'], ['steppe', 'desert', 'downs', 'highland', 'volcanic']),
  A('Sleepless', ['Sans-Sommeil', 'Sans-Sommeil', 'Sans-Sommeil', 'Sans-Sommeil'], ['downs', 'forest', 'steppe', 'tundra']),
  A('Rime', ['Givré', 'Givrée', 'Givrés', 'Givrées'], ['ice', 'tundra']),
  A('Long', ['Long', 'Longue', 'Longs', 'Longues'], ['steppe', 'downs', 'coast', 'sea']),
];
export const frAdj = (a, w) => a.fr[(w.pl ? 2 : 0) + (w.g === 'f' ? 1 : 0)];
const VOWEL = /^[AEIOUYÉÈaeiouyéè]/;
export const frDe = (root) => (VOWEL.test(root) ? `d'${root}` : `de ${root}`);
export const frArt = (w) => (w.pl ? 'les' : VOWEL.test(w.fr) ? "l'" : w.g === 'f' ? 'la' : 'le');
const frWithArt = (w, rest) => { const a = frArt(w); return a.endsWith("'") ? `${a}${rest}` : `${a} ${rest}`; };
// province names: "the Brine Steppes" / "les Steppes Saumâtres", or "Vashmere Fells" / "les Monts de Vashmere"
export const provinceName = (form, w, a, root) => (form === 'adj'
  ? { en: `the ${a.en} ${w.en}`, fr: frWithArt(w, `${w.fr} ${frAdj(a, w)}`) }
  : { en: `${root} ${w.en}`, fr: frWithArt(w, `${w.fr} ${frDe(root)}`) });

// ---------- place names ----------
// each kind has a few patterns; r = a generated root, p = a person's name
const N = (en, fr) => ({ en, fr });
export const PLACE_PATTERNS = {
  waystation: [N((r) => `${r} Waystation`, (r) => `le Relais ${frDe(r)}`)],
  village: [N((r) => r, (r) => r)],
  archive: [N((r) => `the Archive of ${r}`, (r) => `l'Archive ${frDe(r)}`), N((r) => `the ${r} Scriptorium`, (r) => `le Scriptorium ${frDe(r)}`)],
  shrine: [N((r) => `the Listening Cairn of ${r}`, (r) => `le Cairn d'Écoute ${frDe(r)}`), N((r) => `the Shrine of the Hum at ${r}`, (r) => `le Sanctuaire du Bourdon à ${r}`), N((r) => `the Open Ear of ${r}`, (r) => `l'Oreille Ouverte ${frDe(r)}`)],
  camp: [N((r) => `${r} Hunters' Camp`, (r) => `le Camp des Chasseurs ${frDe(r)}`), N((r, p) => `${p}'s Camp`, (r, p) => `le Camp ${frDe(p)}`)],
  monolith: [N((r) => `the ${r} Monolith`, (r) => `le Monolithe ${frDe(r)}`)],
  spire: [N((r) => `the Spire of ${r}`, (r) => `la Flèche ${frDe(r)}`)],
  ringfall_crater: [N((r) => `${r} Crater`, (r) => `le Cratère ${frDe(r)}`)],
  giant_bones: [N((r) => `the Bones of ${r}`, (r) => `les Ossements ${frDe(r)}`)],
  drowned_ruin: [N((r) => `Drowned ${r}`, (r) => `${r}-la-Noyée`)],
  petrified_forest: [N((r) => `the Stone Wood of ${r}`, (r) => `le Bois de Pierre ${frDe(r)}`)],
  vent: [N((r) => `the ${r} Vents`, (r) => `les Évents ${frDe(r)}`)],
  barrow: [N((r) => `${r} Barrow`, (r) => `le Tertre ${frDe(r)}`)],
  founder_vault: [N((r) => `the Vault of ${r}`, (r) => `le Caveau ${frDe(r)}`)],
  ringfall_pit: [N((r) => `the ${r} Pit`, (r) => `la Fosse ${frDe(r)}`)],
  heard_catacomb: [N((r) => `the Catacombs of ${r}`, (r) => `les Catacombes ${frDe(r)}`)],
  lava_tube: [N((r) => `the ${r} Tube`, (r) => `le Tunnel de Lave ${frDe(r)}`)],
  tidal_rift: [N((r) => `the ${r} Rift`, (r) => `la Faille ${frDe(r)}`)],
};
// first names of the folk, by region
export const PEOPLE = {
  watched: ['Aldo', 'Bren', 'Cass', 'Dunna', 'Edric', 'Fenna', 'Garet', 'Hesk', 'Ilse', 'Jory', 'Kell', 'Lisbet', 'Marro', 'Nell', 'Osric', 'Perrin', 'Quill', 'Rook', 'Sabe', 'Tamsin', 'Ulla', 'Vern', 'Wenna', 'Yarrow', 'Brannoc', 'Elsa', 'Hob', 'Ida'],
  corridor: ['Brakka', 'Dagny', 'Gorm', 'Hulda', 'Kettil', 'Rask', 'Sigra', 'Torvi', 'Ulfa', 'Varg', 'Ashka', 'Durren', 'Morna', 'Skarde'],
  pole: ['Aud', 'Brynja', 'Eir', 'Hakon', 'Ingrid', 'Kari', 'Liv', 'Sten', 'Tove', 'Yrsa', 'Halvar', 'Sunniva'],
  far: ['Ashe', 'Corvin', 'Ione', 'Lune', 'Mire', 'Nim', 'Orrin', 'Sable', 'Thessaly', 'Vey', 'Quiet', 'Ember', 'Hollis'],
};

// ---------- descriptions ----------
const T = (en, fr) => ({ en, fr });
export const BIOME_WORD = {
  ice: T('ice', 'glaces'), tundra: T('tundra', 'toundra'), steppe: T('steppe', 'steppe'), desert: T('desert', 'désert'),
  forest: T('forest', 'forêt'), wetland: T('wetland', 'marais'), highland: T('highland', 'hautes terres'),
  volcanic: T('volcanic', 'volcanique'), downs: T('downs', 'collines'), sea: T('sea', 'mer'),
};
export const DESC_BIOME = {
  ice: T('Wind-scoured ice under the aurora lines.', "Des glaces raclées par le vent, sous les lignes de l'aurore."),
  tundra: T('Thin moss over frozen ground; little grows, less stays.', 'Une mousse maigre sur un sol gelé ; peu y pousse, moins encore y reste.'),
  steppe: T('Long grass and longer distances; the wind never stops.', 'Herbes hautes et distances plus longues encore ; le vent ne cesse jamais.'),
  desert: T('Salt flats and red sand, dry since the Founders.', 'Salines et sable rouge, secs depuis les Fondateurs.'),
  forest: T('Old woods, dark at noon; the trees are older than the roads.', 'De vieux bois, sombres à midi ; les arbres sont plus vieux que les routes.'),
  wetland: T('Reed and black water; the ground breathes underfoot.', 'Roseaux et eau noire ; le sol respire sous les pas.'),
  highland: T('High rock and cold passes, where the roads give up.', 'Roche haute et cols glacés, là où les routes renoncent.'),
  volcanic: T('Warm ground and cinder fields over the tide-fire.', 'Sol tiède et champs de cendres sur le feu des marées.'),
  downs: T('Rolling hills, hedged fields and quiet folk.', 'Collines douces, champs bordés de haies et gens discrets.'),
  sea: T("Open water; Ithrax's tide pulls hard here.", "Eau libre ; la marée d'Ithrax tire fort ici."),
};
export const DESC_REGION = {
  watched: T('The Eye never leaves the sky.', "L'Œil ne quitte jamais le ciel."),
  corridor: T('The tide-heat runs under it.', 'La chaleur des marées court dessous.'),
  pole: T('The aurora walks low.', "L'aurore marche bas."),
  far: T('Ithrax is never seen here; the stars are.', "On n'y voit jamais Ithrax ; on y voit les étoiles."),
};
export const DESC_TIER = [
  T('Safe enough, by day.', 'Assez sûr, de jour.'),
  T('Wardens still ride through, sometimes.', 'Des Gardiens y passent encore, parfois.'),
  T('Travel armed.', 'Voyagez armé.'),
  T('Few come back the same.', 'Peu en reviennent inchangés.'),
  T('The Choir is loud here.', 'Le Chœur est bruyant ici.'),
];

// ---------- the interface ----------
export const UI = {
  en: {
    entering: (name, tier) => `Entering ${name} · danger ${tier}`,
    found: (name) => `Found: ${name}`,
    kinds: { waystation: 'Waystation', village: 'Village', archive: 'Scribe archive', shrine: 'Heard shrine', camp: "Hunters' camp", landmark: 'Landmark', dungeon: 'Dungeon' },
    board: 'Notice board', boardEmpty: 'Nothing pinned here yet. Come back when the roads are busier.',
    trader: 'Trader', trade: 'Trade', talk: 'Talk', close: 'Close', rest: 'Rest by the fire (E)',
    tradeNone: '"Nothing you carry interests me yet."', tradeDone: 'A fair weight, written down and handed over.',
    offers: [
      { give: 'hide', kg: 1, get: 'ration', label: '1 kg of hide for a trail ration' },
      { give: 'ore', kg: 1, get: 'arrows', label: '1 kg of ore for six flint arrows' },
      { give: 'timber', kg: 2, get: 'ration', label: '2 kg of timber for a trail ration' },
    ],
    hearthPrompt: 'E · relight the ward-hearth', hearthCold: 'The ward-hearth is cold. It wants 0.5 kg of dry wood.',
    hearthLit: 'The ward-hearth takes. This waystation will know you.', hearthNoWood: 'You need 0.5 kg of dry wood to relight the hearth.',
    boardPrompt: 'E · read the notice board', traderPrompt: (n) => `E · trade with ${n}`, folkPrompt: (n) => `E · talk to ${n}`,
    greet: { village: ['"Roads are bad this season."', '"Stay by the fire if you like. Nobody minds."', '"We keep the old hours here, Eye or no Eye."'],
      archive: ['"Mind the shelves. Some of those words bite."', '"The Scribes write what the Founders forgot to hide."'],
      shrine: ['"Listen. Can you hear it under the wind?"', '"The Hum is kind to those who stop talking."'],
      camp: ['"Game is thin. Something else is hunting it."', '"Sit, warm your hands. Keep your knife near."'],
      waystation: ['"A cold hearth is a closed road."'] },
    legend: 'Known places', provinces: 'Provinces',
  },
  fr: {
    entering: (name, tier) => `Vous entrez dans ${name} · danger ${tier}`,
    found: (name) => `Découvert : ${name}`,
    kinds: { waystation: 'Relais', village: 'Village', archive: 'Archive des Scribes', shrine: 'Sanctuaire des Entendus', camp: 'Camp de chasseurs', landmark: 'Repère', dungeon: 'Donjon' },
    board: "Tableau d'annonces", boardEmpty: "Rien d'épinglé ici pour l'instant. Revenez quand les routes seront plus fréquentées.",
    trader: 'Marchand', trade: 'Commercer', talk: 'Parler', close: 'Fermer', rest: 'Se reposer au feu (E)',
    tradeNone: '« Rien de ce que vous portez ne m\'intéresse encore. »', tradeDone: 'Un poids honnête, noté et remis.',
    offers: [
      { give: 'hide', kg: 1, get: 'ration', label: '1 kg de peau contre une ration de route' },
      { give: 'ore', kg: 1, get: 'arrows', label: '1 kg de minerai contre six flèches de silex' },
      { give: 'timber', kg: 2, get: 'ration', label: '2 kg de bois contre une ration de route' },
    ],
    hearthPrompt: "E · rallumer l'âtre de garde", hearthCold: "L'âtre de garde est froid. Il faut 0,5 kg de bois sec.",
    hearthLit: "L'âtre de garde prend. Ce relais vous connaîtra.", hearthNoWood: "Il vous faut 0,5 kg de bois sec pour rallumer l'âtre.",
    boardPrompt: "E · lire le tableau d'annonces", traderPrompt: (n) => `E · commercer avec ${n}`, folkPrompt: (n) => `E · parler à ${n}`,
    greet: { village: ['« Les routes sont mauvaises cette saison. »', '« Restez au feu si vous voulez. Personne ne dira rien. »', '« On garde les vieilles heures ici, Œil ou pas. »'],
      archive: ['« Attention aux rayonnages. Certains mots mordent. »', '« Les Scribes écrivent ce que les Fondateurs ont oublié de cacher. »'],
      shrine: ['« Écoutez. Vous l\'entendez, sous le vent ? »', '« Le Bourdon est doux pour ceux qui se taisent. »'],
      camp: ['« Le gibier se fait rare. Autre chose le chasse. »', '« Asseyez-vous, réchauffez-vous les mains. Gardez votre couteau près de vous. »'],
      waystation: ['« Un âtre froid, c\'est une route fermée. »'] },
    legend: 'Lieux connus', provinces: 'Provinces',
  },
};
export const ui = (lang) => UI[lang === 'fr' ? 'fr' : 'en'];
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
