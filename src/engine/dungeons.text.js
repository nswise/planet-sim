// DUNGEONS: every line of text the dungeons show, in English (the source) and
// French (the owner's language), picked by the front end's "language of the
// story text" setting (ui/settings.js, talveno-settings-v1 .lang). Plain data:
// no code depends on the wording. LORE.md and GAME.md are the reference: the
// Founders (dead) cut the Keystones to hold the Nail in its socket; the Heard
// (the cult) want it drawn; the Choir's things walk where the Gloam runs thick.

const EN = {
  names: {
    keystone_1: 'The First Keystone',
    keystoneLong: 'the First Keystone, the Vault of the Still Lamp',
    barrowFirst: ['Hollin', 'Maeve', 'Osric', 'Tamsin', 'Bram', 'Eda', 'Corrin', 'Wenna', 'Aldo', 'Sefa', 'Lusk', 'Ines'],
    barrowPlace: ['Barrow', 'Howe', 'Grave-mound', 'Long Barrow', 'Cairn', 'Low'],
    barrow: (first, place) => `${first}'s ${place}`,
  },
  bosses: {
    turnedWarden: 'Warden-Captain Ysolde Marr, the Turned Lamp',
    barrowLord: 'the Barrow-Lord',
    // ATLAS bosses (atlasmath.js dungeons)
    vaultWarden: 'the Vault-Keeper', catacombCantor: 'the Cantor of the Nave', pitBrood: 'the Brood-Mother of the Pit', tubeTroll: 'the Old Troll of the Tube', riftTroll: 'the Rift Troll',
  },
  toast: {
    discovered: (name) => `You have found ${name}.`,
    entered: (name) => `You go down into ${name}. The air is still and old.`,
    left: (name) => `You climb out of ${name} into the open air.`,
    spire: 'A Founder spire stands against the sky, a faint light at its tip: the First Keystone.',
    keyTaken: (n) => `You take the iron key (${n}).`,
    doorOpened: 'The stone door grinds down into the floor.',
    sealOpened: 'The seal answers your Verse: its runes burn red-gold and the slab sinks away.',
    bossDoor: 'Somewhere deeper, a great door sighs open.',
    chestCreative: 'The chest is open. (Creative: chests give nothing.)',
    chestEmpty: 'Empty: you have taken what it held.',
    chestLoot: (n) => `The chest gives up ${n} thing${n === 1 ? '' : 's'}, laid at your feet (E to take).`,
    plate: 'A stone shifts under your foot: the ceiling cracks.',
    plateHit: (hp) => `Falling stone strikes you (-${hp} Health)`,
    pit: (hp) => `The floor gives way: you fall onto stakes (-${hp} Health). Jump and climb out.`,
    vent: 'A crack breathes the Gloam: the Choir leans closer while you stand in it.',
    bossPhase: (name) => `${name} cries out in a voice that is not only theirs: the Choir answers.`,
    bossSummon: 'The dead of the vault rise to the call.',
    bossKilled: (name) => `${name} falls. Something above you loosens its grip.`,
    relit: 'You set the ward-lever. The Keystone wakes: gold light runs up into the dark and the Nail holds a little tighter.',
    taken: 'You tear the heart out of the mechanism. The light dies to embers; far off, many voices draw in a breath.',
    already: 'The Keystone has made its choice through you already.',
    liftUp: 'The counterweight drops; the cage rattles upward through the rock.',
    liftDown: 'You ride the cage down into the Keystone.',
    liftLocked: 'The hatch is barred from below.',
  },
  prompt: {
    door: 'E: try the stone door',
    doorKey: 'E: unlock the stone door',
    seal: 'E: read the Founder seal',
    key: 'E: take the iron key',
    chest: 'E: open the chest',
    chestOpen: 'E: look in the chest',
    inscription: 'E: read the inscription',
    lever: 'E: relight the Keystone',
    heart: "E: take the Keystone's heart",
    liftUp: 'E: ride the lift up',
    liftDown: 'E: ride the lift down',
    hatch: 'E: open the hatch',
  },
  note: {
    lockedTitle: 'A shut stone door',
    locked: 'A slab of dark stone fills the doorway, an iron keyhole at its heart. Somewhere in here is the key that turns it.',
    sealTitle: 'A Founder seal',
    sealKnown: (w) => `A red-gold disc set in the slab, cut with one word in the Founders' hand: ${w}. Speak a Verse with that word near it.`,
    sealUnknown: 'A red-gold disc set in the slab. The word cut into it does not open to you: you do not know it yet. The Founders left their words on these walls.',
    sealHush: 'A red-gold disc, rubbed smooth. Under it the folk scratched a sleeping face: speak a Verse of HUSH near it and it lets the dead lie.',
    inscriptionTitle: 'A Founder inscription',
    inscription: (w, desc) => `Cut deep into the dark stone, in the Founders' hand, under a picture of a nail held fast by chains: ${w}. ${desc}`,
    inscriptionAgain: (w) => `The word on the wall is yours already: ${w}.`,
    inscriptionHush: 'Scratched over the lintel by the folk who built this: HUSH, and a sleeping face.',
    keystoneTitle: 'The First Keystone',
    keystone: 'A wheel of dark stone and red-gold metal as tall as three people, turning so slowly you cannot see it move. At its heart a coal of light. A ward-lever stands at one side. The Heard have pried at the heart with iron.',
    relitAfter: 'The Keystone turns, gold and steady. The Wardens of Stillwater will want to hear of it.',
    takenAfter: 'The mechanism stands dark and still. The heart is heavy and warm in your pack, and it hums.',
  },
  wayOut: 'Way out',
};

const FR = {
  names: {
    keystone_1: 'La Première Clef de voûte',
    keystoneLong: 'la Première Clef de voûte, le Caveau de la Lampe immobile',
    barrowFirst: EN.names.barrowFirst,
    barrowPlace: ['Tertre', 'Tumulus', 'Butte funéraire', 'Long Tertre', 'Cairn', 'Tombe'],
    barrow: (first, place) => `${place} de ${first}`,
  },
  bosses: {
    turnedWarden: 'Ysolde Marr, capitaine des Gardiens, la Lampe retournée',
    barrowLord: 'le Seigneur du Tertre',
    // ATLAS bosses (atlasmath.js dungeons)
    vaultWarden: 'le Gardien du Caveau', catacombCantor: 'le Chantre de la Nef', pitBrood: 'la Mère-Couvée de la Fosse', tubeTroll: 'le Vieux Troll du Tunnel', riftTroll: 'le Troll de la Faille',
  },
  toast: {
    discovered: (name) => `Vous avez trouvé ${name}.`,
    entered: (name) => `Vous descendez dans ${name}. L'air est immobile et ancien.`,
    left: (name) => `Vous remontez de ${name} à l'air libre.`,
    spire: 'Une flèche des Fondateurs se dresse contre le ciel, une faible lueur à sa pointe : la Première Clef de voûte.',
    keyTaken: (n) => `Vous prenez la clef de fer (${n}).`,
    doorOpened: 'La porte de pierre s\'enfonce dans le sol en grinçant.',
    sealOpened: 'Le sceau répond à votre Verset : ses runes brûlent d\'or rouge et la dalle s\'efface.',
    bossDoor: 'Plus bas, une grande porte s\'ouvre dans un soupir.',
    chestCreative: 'Le coffre est ouvert. (Créatif : les coffres ne donnent rien.)',
    chestEmpty: 'Vide : vous avez pris ce qu\'il contenait.',
    chestLoot: (n) => `Le coffre livre ${n} objet${n === 1 ? '' : 's'}, posé${n === 1 ? '' : 's'} à vos pieds (E pour prendre).`,
    plate: 'Une pierre bouge sous votre pied : le plafond se fend.',
    plateHit: (hp) => `Une pierre tombe sur vous (-${hp} Santé)`,
    pit: (hp) => `Le sol se dérobe : vous tombez sur des pieux (-${hp} Santé). Sautez pour sortir.`,
    vent: 'Une fissure exhale le Gloam : le Chœur se penche plus près tant que vous y restez.',
    bossPhase: (name) => `${name} hurle d'une voix qui n'est plus seulement la sienne : le Chœur répond.`,
    bossSummon: 'Les morts du caveau se lèvent à l\'appel.',
    bossKilled: (name) => `${name} tombe. Quelque chose au-dessus de vous relâche son étreinte.`,
    relit: 'Vous abaissez le levier de garde. La Clef de voûte s\'éveille : une lumière d\'or monte dans le noir et le Clou tient un peu mieux.',
    taken: 'Vous arrachez le cœur du mécanisme. La lumière tombe en braises ; au loin, mille voix retiennent leur souffle.',
    already: 'La Clef de voûte a déjà fait son choix à travers vous.',
    liftUp: 'Le contrepoids tombe ; la cage remonte à travers la roche en cliquetant.',
    liftDown: 'La cage vous descend dans la Clef de voûte.',
    liftLocked: 'La trappe est barrée par en dessous.',
  },
  prompt: {
    door: 'E : essayer la porte de pierre',
    doorKey: 'E : déverrouiller la porte de pierre',
    seal: 'E : lire le sceau des Fondateurs',
    key: 'E : prendre la clef de fer',
    chest: 'E : ouvrir le coffre',
    chestOpen: 'E : regarder dans le coffre',
    inscription: 'E : lire l\'inscription',
    lever: 'E : rallumer la Clef de voûte',
    heart: 'E : prendre le cœur de la Clef de voûte',
    liftUp: 'E : remonter par l\'ascenseur',
    liftDown: 'E : descendre par l\'ascenseur',
    hatch: 'E : ouvrir la trappe',
  },
  note: {
    lockedTitle: 'Une porte de pierre fermée',
    locked: 'Une dalle de pierre sombre bouche le passage, une serrure de fer en son cœur. Quelque part ici se trouve la clef qui la tourne.',
    sealTitle: 'Un sceau des Fondateurs',
    sealKnown: (w) => `Un disque d'or rouge serti dans la dalle, gravé d'un seul mot de la main des Fondateurs : ${w}. Prononcez près de lui un Verset qui contient ce mot.`,
    sealUnknown: 'Un disque d\'or rouge serti dans la dalle. Le mot gravé ne s\'ouvre pas à vous : vous ne le connaissez pas encore. Les Fondateurs ont laissé leurs mots sur ces murs.',
    sealHush: 'Un disque d\'or rouge, poli par les mains. Dessous, le peuple a gratté un visage endormi : prononcez près de lui un Verset avec HUSH et il laisse dormir les morts.',
    inscriptionTitle: 'Une inscription des Fondateurs',
    inscription: (w, desc) => `Gravé profondément dans la pierre sombre, de la main des Fondateurs, sous l'image d'un clou tenu par des chaînes : ${w}. ${desc}`,
    inscriptionAgain: (w) => `Le mot du mur est déjà à vous : ${w}.`,
    inscriptionHush: 'Gratté au-dessus du linteau par ceux qui ont bâti ceci : HUSH, et un visage endormi.',
    keystoneTitle: 'La Première Clef de voûte',
    keystone: 'Une roue de pierre sombre et de métal d\'or rouge, haute comme trois hommes, qui tourne si lentement qu\'on ne la voit pas bouger. En son cœur, une braise de lumière. Un levier de garde se dresse d\'un côté. Les Entendus ont forcé le cœur avec du fer.',
    relitAfter: 'La Clef de voûte tourne, dorée et régulière. Les Gardiens de Stillwater voudront l\'apprendre.',
    takenAfter: 'Le mécanisme est sombre et immobile. Le cœur est lourd et chaud dans votre sac, et il bourdonne.',
  },
  wayOut: 'Sortie',
};

// ---------- ACTS (slice 3): Keystones 2-5 (keystonemath.js; ACTS.md is the story) ----------
Object.assign(EN.names, {
  keystone_2: "Saal's Rift", keystone_3: "Oumbra's Fall", keystone_4: "Ithrax's Crown", keystone_5: 'The Hollow Shelf',
});
Object.assign(EN.bosses, {
  tollmass: 'the Tollmass, that rings where the bell hung',
  broodMother: 'the Brood-Mother',
  unblinking: 'the Unblinking',
  unnamed: 'the one without a name',
});
EN.acts = {
  title: { keystone_1: 'The First Keystone', keystone_2: "The Keystone of Saal's Rift", keystone_3: "The Keystone of Oumbra's Fall", keystone_4: "The Keystone of Ithrax's Crown", keystone_5: 'The Keystone of the Hollow Shelf' },
  heart: { keystone_2: "Heart of Saal's Rift", keystone_3: "Heart of Oumbra's Fall", keystone_4: "Heart of Ithrax's Crown", keystone_5: 'Heart of the Hollow Shelf' },
  spire: (name) => `A Founder spire stands against the sky, a light at its tip: ${name}.`,
  tollWarn: 'The Tollmass draws itself up and the floor starts to hum. Get your feet off the stone, or get away from it.',
  toll: 'The Tollmass rings. The whole hall rings with it.',
  tollHit: (hp) => `The toll goes up through your feet and into your teeth (-${hp} Health)`,
  brood: 'The Brood-Mother splits along her belly and her young spill out.',
  blink: 'The Unblinking is not where it was. It is beside you.',
  gaze: 'Its eye opens. The Choir looks at you through it.',
  fed: 'Your words go out into the dark, and something drinks them.',
  hushed: 'HUSH falls on the hall. For a breath the thing has no voice, and no guard: strike now.',
  named: 'You spoke the nearest word the Cant has to its name. It remembers itself, and is whole again.',
  sealWords: (ws, known) => `A red-gold disc set in the slab, cut with ${ws.length} words in the Founders' hand, each on its own ring: ${ws.map((w) => (known(w) ? w : '?')).join(' and ')}. ${ws.every(known) ? 'Speak one Verse holding all of them near it.' : 'Each word is cut into a wall somewhere above this door.'}`,
  sealQuiet: ' Around the rim, smaller: SPEAK SOFTLY. A loud Verse will not open it.',
  sealLoud: 'The seal stays dark: it will not open to a loud Verse.',
  relic: (name) => `Among the reliquary's things lies something older: ${name}.`,
  glare: 'The ice throws your lamp back at you a hundred times over, and the cut words drown in the glare. Put the light out, and look again.',
};
Object.assign(FR.names, {
  keystone_2: 'La Faille de Saal', keystone_3: "La Chute d'Oumbra", keystone_4: "La Couronne d'Ithrax", keystone_5: 'La Corniche Creuse',
});
Object.assign(FR.bosses, {
  tollmass: 'le Glas, qui sonne là où pendait la cloche',
  broodMother: 'la Mère de la Couvée',
  unblinking: "l'Insomnieux",
  unnamed: "celui qui n'a pas de nom",
});
FR.acts = {
  title: { keystone_1: 'La Première Clef de voûte', keystone_2: 'La Clef de la Faille de Saal', keystone_3: "La Clef de la Chute d'Oumbra", keystone_4: "La Clef de la Couronne d'Ithrax", keystone_5: 'La Clef de la Corniche Creuse' },
  heart: { keystone_2: 'Cœur de la Faille de Saal', keystone_3: "Cœur de la Chute d'Oumbra", keystone_4: "Cœur de la Couronne d'Ithrax", keystone_5: 'Cœur de la Corniche Creuse' },
  spire: (name) => `Une flèche des Fondateurs se dresse contre le ciel, une lumière à sa pointe : ${name}.`,
  tollWarn: 'Le Glas se ramasse sur lui-même et le sol se met à bourdonner. Décollez les pieds de la pierre, ou éloignez-vous.',
  toll: 'Le Glas sonne. Toute la salle sonne avec lui.',
  tollHit: (hp) => `Le glas vous monte par les pieds jusque dans les dents (-${hp} Santé)`,
  brood: 'La Mère de la Couvée se fend le long du ventre et ses petits se répandent.',
  blink: "L'Insomnieux n'est plus où il était. Il est à côté de vous.",
  gaze: "Son œil s'ouvre. Le Chœur vous regarde à travers lui.",
  fed: 'Vos mots partent dans le noir, et quelque chose les boit.',
  hushed: 'SILENCE tombe sur la salle. Le temps d\'un souffle, la chose n\'a plus de voix, ni de garde : frappez.',
  named: 'Vous avez dit le mot du Chant le plus proche de son nom. Elle se souvient d\'elle-même, et redevient entière.',
  sealWords: (ws, known) => `Un disque d'or rouge serti dans la dalle, gravé de ${ws.length} mots de la main des Fondateurs, chacun sur son anneau : ${ws.map((w) => (known(w) ? w : '?')).join(' et ')}. ${ws.every(known) ? 'Prononcez près de lui un seul Verset qui les contient tous.' : 'Chaque mot est gravé sur un mur, quelque part au-dessus de cette porte.'}`,
  sealQuiet: ' Sur le bord, plus petit : PARLEZ BAS. Un Verset bruyant ne l\'ouvrira pas.',
  sealLoud: 'Le sceau reste sombre : il ne s\'ouvre pas à un Verset bruyant.',
  relic: (name) => `Parmi les choses du reliquaire, une plus ancienne : ${name}.`,
  glare: 'La glace vous renvoie votre lampe cent fois, et les mots gravés se noient dans l\'éclat. Éteignez la lumière, et regardez encore.',
};
// ---------- end ACTS ----------

export const TEXT = { en: EN, fr: FR };
export function text(lang) { return TEXT[lang] || EN; }
// A dungeon's shown name.
export function dungeonName(t, site, parts = null) {
  if (site.kind === 'keystone' || (typeof site.kind === 'string' && site.kind.startsWith('keystone_'))) return t.names[site.id] || t.names.keystone_1;   // ACTS: Keystones 2-5 too
  const [a, b] = parts || [0, 0];
  return t.names.barrow(t.names.barrowFirst[a % t.names.barrowFirst.length], t.names.barrowPlace[b % t.names.barrowPlace.length]);
}
