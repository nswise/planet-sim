// POLISH (slice 4): every word the polish part shows, in English and French
// (tests/polish.test.mjs checks that both languages have every key).
// The language is the settings' "language of the story text" (settings.lang).

export const PTEXT = {
  en: {
    close: 'Close', back: 'Back', reset: 'Reset', resetAll: 'Reset all keys', swap: 'Swap', clear: 'No key', cancel: 'Cancel',
    // settings: accessibility
    access: 'Accessibility', controls: 'Controls', openControls: 'Keys and controls',
    reduceMotion: 'Reduce motion', reduceMotionNote: 'Less head bob, sway, camera shake and flashes; panels appear without sliding.',
    highContrast: 'High contrast interface', cbSafe: 'Colour-blind-safe markers', cbSafeNote: 'Every kind of mark has its own shape; with this on, the colours also avoid red against green.',
    captions: 'Subtitles for spoken lines', soundCaptions: 'Captions for important sounds', captionScale: 'Subtitle size',
    mouseSmooth: 'Mouse smoothing', holdTitle: 'Hold or toggle', hold: 'Hold', toggle: 'Toggle',
    holdSprint: 'Run', holdCrouch: 'Crouch / sink', holdAim: 'Guard and bow draw (mouse)',
    textScaleNote: 'Text size applies to every panel, the HUD and the subtitles.',
    // the controls screen
    ctrlTitle: 'Keys and controls', ctrlNote: 'Click a key, then press the new one. Esc cancels. A key used twice is marked; Swap gives the other action this one\u2019s old key.',
    ctrlPress: 'Press a key\u2026', ctrlClash: 'also on this key', ctrlFixed: 'Fixed', ctrlMoved: 'changed', ctrlReserved: 'That key is kept for the menus.',
    ctrlClashes: (n) => `${n} key${n === 1 ? '' : 's'} used twice`, ctrlHoldNote: (m) => `${m} (see Accessibility)`,
    // loading
    loadingWorld: 'The moon is taking shape', loadingStream: 'The ground streams in',
    lore: [
      'Talveno is a nail. The Founders drove it into the sky to pin the Choir inside Ithrax.',
      'Where the Eye never sets, the Wardens kept their hearths lit for a thousand years. Most are cold now.',
      'The Cant has forty words. Every one of them is heard.',
      'Rest by a fire or a hearth: you wake there if you fall.',
      'Gloam pools in the low places, thickest in the Watched country, thin on the Far Side.',
      'The Founder Roads run half the moon. A lit waystation is a door you can come back through.',
      'Rain soaks, wind bites, the night on the Far Side kills. Dress for the road.',
      'The Heard sing what the Choir wants. They are men and women, and they bleed.',
      'Five Keystones hold the nail in its socket. One is already breached.',
      'Scribes keep the margins of every book. Some of what is written there was never meant to be read aloud.',
      'Ithrax has no surface, only weather all the way down.',
      'A Verse spoken under the open sky carries further than one spoken under a roof.',
    ],
    // the death screen
    youFell: 'You fell', fellBy: (what) => `${what}`, fellAt: (where) => `${where}`,
    causeHurt: 'Something struck you down', causeCold: 'The cold took you', causeHunger: 'Hunger took you', causeFall: 'The fall', causeEye: 'The Eye turned on you', causeFire: 'The fire', causeUnknown: 'Your body gave out',
    lostHalf: 'Half of what you carried lies where you fell. It is marked on your map and compass.', lostNone: 'You carried nothing worth losing.',
    wakeHearth: 'Wake by the last fire', wakeHearthLine: 'Where you last rested.',
    wakeStart: 'Wake at the waystation', wakeStartLine: 'Where your road began.',
    deathStats: (h, w, f) => `Health ${h} · warmth ${w} · food ${f}`,
    // the map
    mapLegend: 'Legend', mapFilters: 'Show', mapZoomIn: 'Zoom in', mapZoomOut: 'Zoom out', mapCentre: 'Centre on you', mapReset: 'Whole moon',
    mapHelp: 'Wheel zooms · drag pans · click pins · Shift+click travels', mapHeading: (deg, dir) => `Heading ${deg}° ${dir}`,
    // the journal
    jSearch: 'Search the journal', jSort: 'Sort', jNew: 'new', jNoMatch: 'Nothing matches.', jUnread: (n) => `${n} new`,
    // the HUD captions
    capSpeech: 'Subtitles',
  },
  fr: {
    close: 'Fermer', back: 'Retour', reset: 'Rétablir', resetAll: 'Rétablir toutes les touches', swap: 'Échanger', clear: 'Aucune touche', cancel: 'Annuler',
    access: 'Accessibilité', controls: 'Commandes', openControls: 'Touches et commandes',
    reduceMotion: 'Réduire les mouvements', reduceMotionNote: 'Moins de balancement, de secousses et d\u2019éclairs ; les panneaux apparaissent sans glisser.',
    highContrast: 'Interface à fort contraste', cbSafe: 'Repères adaptés aux daltoniens', cbSafeNote: 'Chaque sorte de repère a sa forme ; avec cette option, les couleurs évitent aussi le rouge contre le vert.',
    captions: 'Sous-titres des paroles', soundCaptions: 'Légendes des sons importants', captionScale: 'Taille des sous-titres',
    mouseSmooth: 'Lissage de la souris', holdTitle: 'Maintenir ou basculer', hold: 'Maintenir', toggle: 'Basculer',
    holdSprint: 'Courir', holdCrouch: 'S\u2019accroupir / descendre', holdAim: 'Parade et arc bandé (souris)',
    textScaleNote: 'La taille du texte s\u2019applique à tous les panneaux, à l\u2019interface et aux sous-titres.',
    ctrlTitle: 'Touches et commandes', ctrlNote: 'Cliquez une touche, puis appuyez sur la nouvelle. Échap annule. Une touche utilisée deux fois est signalée ; Échanger donne à l\u2019autre action l\u2019ancienne touche de celle-ci.',
    ctrlPress: 'Appuyez sur une touche\u2026', ctrlClash: 'aussi sur cette touche', ctrlFixed: 'Fixe', ctrlMoved: 'modifiée', ctrlReserved: 'Cette touche est réservée aux menus.',
    ctrlClashes: (n) => `${n} touche${n === 1 ? '' : 's'} utilisée${n === 1 ? '' : 's'} deux fois`, ctrlHoldNote: (m) => `${m} (voir Accessibilité)`,
    loadingWorld: 'La lune prend forme', loadingStream: 'Le sol arrive',
    lore: [
      'Talveno est un clou. Les Fondateurs l\u2019ont planté dans le ciel pour tenir le Chœur captif d\u2019Ithrax.',
      'Là où l\u2019Œil ne se couche jamais, les Gardiens ont tenu leurs foyers allumés mille ans. La plupart sont froids.',
      'Le Cant a quarante mots. Chacun d\u2019eux est entendu.',
      'Reposez-vous près d\u2019un feu ou d\u2019un foyer : c\u2019est là que vous vous réveillez si vous tombez.',
      'La Pénombre s\u2019amasse dans les creux, épaisse au pays de l\u2019Œil, mince sur la Face cachée.',
      'Les Routes des Fondateurs courent sur la moitié de la lune. Un relais allumé est une porte par où revenir.',
      'La pluie trempe, le vent mord, la nuit de la Face cachée tue. Habillez-vous pour la route.',
      'Les Entendus chantent ce que veut le Chœur. Ce sont des hommes et des femmes, et ils saignent.',
      'Cinq Clefs de voûte tiennent le clou dans son logement. L\u2019une est déjà brisée.',
      'Les Scribes tiennent les marges de chaque livre. Certaines choses qui y sont écrites ne devaient pas être lues à voix haute.',
      'Ithrax n\u2019a pas de sol, seulement du temps qu\u2019il fait, jusqu\u2019au fond.',
      'Un Verset dit sous le ciel ouvert porte plus loin qu\u2019un Verset dit sous un toit.',
    ],
    youFell: 'Vous êtes tombé', fellBy: (what) => `${what}`, fellAt: (where) => `${where}`,
    causeHurt: 'Quelque chose vous a abattu', causeCold: 'Le froid vous a pris', causeHunger: 'La faim vous a pris', causeFall: 'La chute', causeEye: 'L\u2019Œil s\u2019est tourné vers vous', causeFire: 'Le feu', causeUnknown: 'Votre corps a lâché',
    lostHalf: 'La moitié de ce que vous portiez gît là où vous êtes tombé. C\u2019est marqué sur la carte et la boussole.', lostNone: 'Vous ne portiez rien qui vaille d\u2019être perdu.',
    wakeHearth: 'Se réveiller près du dernier feu', wakeHearthLine: 'Là où vous vous êtes reposé en dernier.',
    wakeStart: 'Se réveiller au relais', wakeStartLine: 'Là où votre route a commencé.',
    deathStats: (h, w, f) => `Santé ${h} · chaleur ${w} · faim ${f}`,
    mapLegend: 'Légende', mapFilters: 'Afficher', mapZoomIn: 'Zoomer', mapZoomOut: 'Dézoomer', mapCentre: 'Centrer sur vous', mapReset: 'Toute la lune',
    mapHelp: 'Molette : zoom · glisser : déplacer · clic : repère · Maj+clic : voyager', mapHeading: (deg, dir) => `Cap ${deg}° ${dir}`,
    jSearch: 'Chercher dans le journal', jSort: 'Trier', jNew: 'nouveau', jNoMatch: 'Rien ne correspond.', jUnread: (n) => `${n} nouveau${n > 1 ? 'x' : ''}`,
    capSpeech: 'Sous-titres',
  },
};

export function ptext(lang) { return PTEXT[lang] || PTEXT.en; }
// a lore line for the loading screen: a different one every few seconds, never the same twice running
export function loreLine(lang, i) { const L = ptext(lang).lore; return L[((i % L.length) + L.length) % L.length]; }
export function nextLore(prev, n, rnd = Math.random) { if (n <= 1) return 0; let i = Math.floor(rnd() * n); if (i === prev) i = (i + 1) % n; return i; }
