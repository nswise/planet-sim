// FRONT END: every line of text the title, menus and intro show, by language.
// English is the source; French is the owner's language. Add a language by
// adding a block with the same keys (missing keys fall back to English).
// The intro's narration is written from GAME.md (the pitch and act 1); the
// names (Ithrax, the Choir, the Founders, the Eye, the Cant, the Nailhead, the
// Wardens) are the world's own, from LORE.md.

export const TEXT = {
  en: {
    title: 'TALVENO',
    tagline: 'The nail is failing.',
    newGame: 'New game', continue: 'Continue', settings: 'Settings', credits: 'Credits',
    resume: 'Resume', saveQuit: 'Save & quit to title', fieldKit: 'Field kit', world: 'World',
    back: 'Back', loading: 'The moon is taking shape',
    chooseMode: 'How will you walk Talveno?',
    survival: 'Survival', survivalLine: 'Body, cold, hunger and the Choir. What you build, you carry.',
    creative: 'Creative', creativeLine: 'A free hand: build, dig and speak without cost.',
    confirmTitle: 'This world already has a run',
    confirmLine: 'Begin again forgets your pack, body, gear, skills, calling and first hour on this world. Your buildings and the land stay as they are.',
    restart: 'Begin again', keep: 'Keep my run',
    callingWait: 'Waking at the waystation',
    skip: 'Esc or click to skip',
    paused: 'Paused',
  },
  fr: {
    title: 'TALVENO',
    tagline: 'Le clou cède.',
    newGame: 'Nouvelle partie', continue: 'Continuer', settings: 'Réglages', credits: 'Crédits',
    resume: 'Reprendre', saveQuit: 'Sauvegarder et quitter', fieldKit: 'Équipement', world: 'Monde',
    back: 'Retour', loading: 'La lune prend forme',
    chooseMode: 'Comment marcherez-vous sur Talveno ?',
    survival: 'Survie', survivalLine: 'Le corps, le froid, la faim et le Chœur. Ce que vous bâtissez, vous le portez.',
    creative: 'Création', creativeLine: 'Les mains libres : bâtir, creuser et parler sans compter.',
    confirmTitle: 'Ce monde a déjà une partie',
    confirmLine: 'Recommencer oublie votre sac, votre corps, votre équipement, vos talents, votre vocation et votre première heure sur ce monde. Vos constructions et la terre restent telles quelles.',
    restart: 'Recommencer', keep: 'Garder ma partie',
    callingWait: 'Réveil au relais',
    skip: 'Échap ou clic pour passer',
    paused: 'Pause',
  },
};

// The intro's narration, one line per shot (intro.js gives the times).
export const INTRO_LINES = {
  en: [
    'Ithrax turns in the dark, and beneath its bands, something sings.',
    'The Founders heard it first. They forged a moon of iron and drove it into the sky like a nail, to pin the Choir down.',
    'They named the nail Talveno. Then they died, and left it to hold.',
    'On the Watched side, the Eye never sets. It has been looking for a very long time.',
    'Now the nail is failing. Every voice that speaks the Cant is being called to the far side, to the Nailhead.',
    'The Wardens kept the old roads once. Their waystations are cold.',
    'At one of them, a stranger is waking, with no memory of the road. The Choir already knows your voice.',
  ],
  fr: [
    "Ithrax tourne dans le noir, et sous ses bandes, quelque chose chante.",
    "Les Fondateurs l'ont entendu les premiers. Ils ont forgé une lune de fer et l'ont plantée dans le ciel comme un clou, pour clouer le Chœur.",
    "Ils ont nommé ce clou Talveno. Puis ils sont morts, et l'ont laissé tenir.",
    "Du côté Veillé, l'Œil ne se couche jamais. Il regarde depuis très longtemps.",
    "Aujourd'hui le clou cède. Chaque voix qui parle le Cant est appelée vers la face cachée, vers la Tête du Clou.",
    "Les Gardiens tenaient jadis les vieilles routes. Leurs relais sont froids.",
    "Dans l'un d'eux, un inconnu s'éveille, sans souvenir de la route. Le Chœur connaît déjà votre voix.",
  ],
};

export function text(lang) {
  const base = TEXT.en, t = TEXT[lang];
  return t ? { ...base, ...t } : base;
}
export function introLines(lang) {
  const l = INTRO_LINES[lang];
  return Array.isArray(l) && l.length === INTRO_LINES.en.length ? l : INTRO_LINES.en;
}
