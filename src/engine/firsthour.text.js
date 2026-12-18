// FIRST HOUR: every line of text the Warden waystation shows, in one place so it
// is easy to change (FIRSTHOUR.md). Plain data: no code depends on the wording.
//
// Keep it short and plain. The pages are a dead Warden's and a Scribe's: they
// teach, in the world's own voice, the rules the first hour needs (the cold and
// the long night, eating and resting at a fire, the Wink and staying under
// cover, speaking softly because the Choir hears). LORE.md is the reference.

export const SITE_NAME = 'the Warden waystation';

// The pages (E). ids match firsthourmath.js INTERACTABLES (kind 'note').
export const NOTES = {
  cold: {
    title: "A Warden's journal, the last page",
    prompt: 'E: read the page pinned to the wall',
    text: 'The cold here does not wait for dark, and the dark lasts thirty hours. Keep the hearth fed. '
      + 'Eat before the hunger takes you, sleep beside the fire, and you will wake beside it. I let mine go out.',
  },
  wink: {
    title: "A Warden's journal, a torn page",
    prompt: 'E: read the page nailed to the pillar',
    text: 'When the sun goes behind Ithrax the sky bleeds and the Eye closes. They call it the Wink. '
      + 'Do not stand under it. Get a roof over your head and stay there until the light comes back white, '
      + 'because that is when the things that answer the Choir walk.',
  },
  soft: {
    title: "A Scribe's page, held by a nail",
    prompt: 'E: read the page on the arch',
    text: 'Every word of the Cant is borrowed from the Choir, and it hears what it lends. '
      + 'Speak a Verse aloud and it turns to look. The Founders left a quieter word on the stone here. '
      + 'Read it, and speak softly.',
  },
};

export const SEAL = {
  title: 'The Founder Seal',
  prompt: 'E: read the Founder Seal',
  text: 'Under a disc of red-gold metal, warm to the touch, one word is cut in the Founders\' hand, '
    + 'worn smooth by every palm that touched it for luck. You say it under your breath, and it stays.',
  again: 'The word on the seal is yours already. The red-gold is still warm.',
};

export const CACHE = {
  title: "A Warden's cache",
  prompt: 'E: open the Warden\'s cache',
  text: 'Oilcloth under the lid, still dry. A trail ration, split dry wood and a handful of knapping flint, '
    + 'left for whoever came next.',
  empty: 'The cache is empty: you took what the Warden left.',
  creative: 'A Warden\'s cache, sealed with wax. It opens in Survival.',
};

export const HEARTH = {
  prompt: (kg) => `E: relight the cold hearth (${kg} kg of dry wood)`,
  promptCreative: 'E: relight the cold hearth',
  noWood: 'The hearth needs dry wood to take: the Warden\'s cache has some, or gather dead wood under trees (E).',
  lit: 'The hearth takes. Warmth, and a little light the Eye cannot see into. If you fall, you will wake here.',
  litCreative: 'The hearth takes.',
};

// The checklist (Survival only). ids match firsthourmath.js OBJECTIVE_IDS.
export const CHECKLIST_TITLE = 'The first hour';
export const CHECKLIST_HIDE = 'hide';
export const OBJECTIVES = {
  hearth: { label: 'Light the hearth', done: 'Done: the hearth is lit' },
  eat: { label: 'Eat something', done: 'Done: you have eaten' },
  axe: { label: 'Craft a stone axe', done: 'Done: a stone axe' },
  seal: { label: 'Read the Founder Seal', done: 'Done: a word from the Founder Seal' },
  wink: { label: 'Shelter from the Wink, or sleep by a fire', done: 'Done: you kept out of the Eye\'s sight', doneRest: 'Done: a night by the fire' },
};
export const FINISHED = 'The first hour is over. The rest of the valley is yours to learn.';
export const WAY_LINE = (dist, dirWord) => `The waystation: ${dist} ${dirWord}`;

// The first Wink (journal pages and objective point at it; no new threats are added).
export const WINK_START = 'The Wink: the sky bleeds and the Eye closes. Get under a roof.';
export const WINK_EXPOSED = (where) => `You are out under the Wink. The Warden said: a roof, and stay there${where ? ` (the waystation is ${where})` : ''}.`;
export const WINK_SHELTERED = 'You keep under cover while the Eye is shut.';

// Build mode: the waystation is not yours to take down.
export const NOT_YOURS = 'That belongs to the waystation; it cannot be taken down.';
