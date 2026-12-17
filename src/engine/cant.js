// The Cant of the Nail — 40-Word Lexicon, Clause Syntax Compiler,
// Coincidental vs. Vulgar Paradox Audibility Engine, and 15 Hidden True Idioms.
// Pure ES module (zero Three.js dependency, unit-tested in tests/cant.test.mjs).
// Canonical reference: CANT.md

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export const VOICES = {
  ITHRAX:  { id: 'ITHRAX',  name: 'Ithrax (The Eye)',          color: '#b48cff' },
  OUMBRA:  { id: 'OUMBRA',  name: 'Oumbra (Hollow Mother)',    color: '#f59e0b' },
  SAAL:    { id: 'SAAL',    name: 'Saal (Drowned Bell)',       color: '#d6b272' },
  UNNAMED: { id: 'UNNAMED', name: 'The Unnamed (Forbidden)',   color: '#e879f9' },
  FOUNDER: { id: 'FOUNDER', name: 'Founder Seal (Punctuation)',color: '#fbbf24' },
  NEUTRAL: { id: 'NEUTRAL', name: 'Syntax',                    color: '#cbd5e1' },
};

// Complete 40-word lexicon from CANT.md Section 7
export const LEXICON = {
  // Verbs (10)
  PULL:  { word: 'PULL',  role: 'verb', voice: 'NEUTRAL', gloam: 4,  aud: 2, starter: true,  desc: 'Draw inward, gather drops/fluids, pull wind or debris' },
  PUSH:  { word: 'PUSH',  role: 'verb', voice: 'NEUTRAL', gloam: 4,  aud: 2, starter: true,  desc: 'Outward impulse, knockback, hurl boulders, part fog/water' },
  WAKE:  { word: 'WAKE',  role: 'verb', voice: 'NEUTRAL', gloam: 5,  aud: 3, starter: true,  desc: 'Amplify active state: stoke fire, boost wind/light/tremors' },
  HUSH:  { word: 'HUSH',  role: 'verb', voice: 'NEUTRAL', gloam: 5,  aud: 1, starter: true,  desc: 'Dampen, cool, calm, mute sound, quench fire, soothe beasts' },
  SHAPE: { word: 'SHAPE', role: 'verb', voice: 'NEUTRAL', gloam: 8,  aud: 4, starter: false, desc: 'Sculpt matter: raise 0.5m voxels, freeze bridges, form mounds' },
  REND:  { word: 'REND',  role: 'verb', voice: 'NEUTRAL', gloam: 8,  aud: 5, starter: false, desc: 'Subtractive fracture: carve 0.5m voxels, fell trees, crack ore' },
  SEE:   { word: 'SEE',   role: 'verb', voice: 'NEUTRAL', gloam: 6,  aud: 2, starter: false, desc: 'Reveal hidden veins, pierce fog/Wink, trace paths & omens' },
  VEIL:  { word: 'VEIL',  role: 'verb', voice: 'NEUTRAL', gloam: 7,  aud: 1, starter: false, desc: 'Obscure glare, mask footprints, spoof Eye gaze & Stalkers' },
  BIND:  { word: 'BIND',  role: 'verb', voice: 'NEUTRAL', gloam: 9,  aud: 3, starter: false, desc: 'Tether, lock, seal, or bind an effect onto an object or creature' },
  SEVER: { word: 'SEVER', role: 'verb', voice: 'NEUTRAL', gloam: 10, aud: 4, starter: false, desc: 'Break wards, cut Choir tethers, dispel hazards, stagger horrors' },

  // Voice Nouns — Ithrax (4)
  LIGHT: { word: 'LIGHT', role: 'noun', voice: 'ITHRAX',  gloam: 3,  aud: 2, starter: true,  desc: 'Witchlight orbs, blinding flashes, shadows & giantshine glare' },
  VEIN:  { word: 'VEIN',  role: 'noun', voice: 'ITHRAX',  gloam: 6,  aud: 2, starter: false, desc: 'Buried ores, crystalline outcrops, metal gear & Gloam pools' },
  PATH:  { word: 'PATH',  role: 'noun', voice: 'ITHRAX',  gloam: 9,  aud: 4, starter: false, desc: 'Distance, sightlines, short blinks & extruded spans' },
  OMEN:  { word: 'OMEN',  role: 'noun', voice: 'ITHRAX',  gloam: 10, aud: 5, starter: false, desc: 'Foresight: Ringfall arcs, Wink countdown, Stalker routes' },

  // Voice Nouns — Oumbra (4)
  EMBER: { word: 'EMBER', role: 'noun', voice: 'OUMBRA',  gloam: 5,  aud: 3, starter: false, desc: 'Campfires, spreading wildfire, snowmelt & forge heat' },
  WIND:  { word: 'WIND',  role: 'noun', voice: 'OUMBRA',  gloam: 5,  aud: 2, starter: false, desc: 'Global wind/gusts, gliding lift & smoke drift' },
  STORM: { word: 'STORM', role: 'noun', voice: 'OUMBRA',  gloam: 11, aud: 6, starter: false, desc: 'Lightning, aurora charge, Ringfall sky pull & barometric pressure' },
  FORCE: { word: 'FORCE', role: 'noun', voice: 'OUMBRA',  gloam: 7,  aud: 4, starter: false, desc: 'Pure kinetic energy, boulder velocity & shockwaves' },

  // Voice Nouns — Saal (4)
  STONE:  { word: 'STONE',  role: 'noun', voice: 'SAAL', gloam: 5, aud: 2, starter: true,  desc: '0.5m voxels (soil, basalt, obsidian) & masonry' },
  WATER:  { word: 'WATER',  role: 'noun', voice: 'SAAL', gloam: 5, aud: 2, starter: false, desc: 'Rivers, rain puddles, snow cover, sea ice & tidal surge' },
  WEIGHT: { word: 'WEIGHT', role: 'noun', voice: 'SAAL', gloam: 8, aud: 4, starter: false, desc: 'Local gravity (0.8g override), mass & buoyancy' },
  BELL:   { word: 'BELL',   role: 'noun', voice: 'SAAL', gloam: 6, aud: 3, starter: false, desc: 'Soundscape, footsteps, acoustic echoes & tidal quakes' },

  // Voice Nouns — The Unnamed (4, Forbidden)
  FLESH:  { word: 'FLESH',  role: 'noun', voice: 'UNNAMED', gloam: 9,  aud: 6, starter: false, desc: 'Vitality, stamina, thermal endurance & physical mending' },
  DREAD:  { word: 'DREAD',  role: 'noun', voice: 'UNNAMED', gloam: 10, aud: 7, starter: false, desc: 'Fear, aggro, Stalker gaze lock & Choir attention' },
  BEAST:  { word: 'BEAST',  role: 'noun', voice: 'UNNAMED', gloam: 8,  aud: 5, starter: false, desc: 'Fauna AI (Ravens, Stags, Wolves, Trout) & sensory sharing' },
  HOLLOW: { word: 'HOLLOW', role: 'noun', voice: 'UNNAMED', gloam: 14, aud: 9, starter: false, desc: 'Void pockets, unmaking matter & harming Choir Stalkers' },

  // Vectors (6)
  SELF:   { word: 'SELF',   role: 'vector', voice: 'NEUTRAL', costMult: 1.0, audMult: 0.8, starter: true,  desc: 'Applies to caster, lantern or held tool' },
  TOUCH:  { word: 'TOUCH',  role: 'vector', voice: 'NEUTRAL', costMult: 1.0, audMult: 0.9, starter: true,  desc: 'Aimed voxel face, tree trunk, creature or door (<= 6.5m)' },
  BOLT:   { word: 'BOLT',   role: 'vector', voice: 'NEUTRAL', costMult: 1.3, audMult: 1.4, starter: false, desc: 'Ballistic projectile obeying gravity & wind drift' },
  RING:   { word: 'RING',   role: 'vector', voice: 'NEUTRAL', costMult: 1.5, audMult: 1.6, starter: false, desc: 'Instant radial pulse (4m base radius)' },
  FIELD:  { word: 'FIELD',  role: 'vector', voice: 'NEUTRAL', costMult: 1.8, audMult: 1.8, starter: false, desc: 'Persistent 3D zone (5m dome, 15s base)' },
  ANCHOR: { word: 'ANCHOR', role: 'vector', voice: 'FOUNDER', costMult: 2.0, audMult: 0.5, starter: false, desc: 'Etches a dormant ward onto an altar, wall or ground point' },

  // Marks (5)
  DEEP:  { word: 'DEEP',  role: 'mark', voice: 'NEUTRAL', costMult: 1.6, audMult: 1.5,  starter: false, desc: '+1 Power & Hardness tier (cracks basalt/obsidian)' },
  WIDE:  { word: 'WIDE',  role: 'mark', voice: 'NEUTRAL', costMult: 1.5, audMult: 1.4,  starter: false, desc: 'Doubles radius/brush width' },
  LONG:  { word: 'LONG',  role: 'mark', voice: 'NEUTRAL', costMult: 1.4, audMult: 1.2,  starter: false, desc: 'Triples duration of buffs, fields & shrouds' },
  SWIFT: { word: 'SWIFT', role: 'mark', voice: 'NEUTRAL', costMult: 1.3, audMult: 1.3,  starter: false, desc: 'Halves cast time & doubles Bolt speed' },
  SOFT:  { word: 'SOFT',  role: 'mark', voice: 'FOUNDER', costMult: 1.2, audMult: 0.45, starter: false, desc: 'Founder Seal: cuts Choir audibility by 55% (-35% power)' },

  // Links (3)
  AND:  { word: 'AND',  role: 'link', voice: 'NEUTRAL', costAdd: 4, audMult: 1.35, starter: false, desc: 'Executes Clause 1 & Clause 2 simultaneously' },
  THEN: { word: 'THEN', role: 'link', voice: 'NEUTRAL', costAdd: 3, audMult: 1.15, starter: false, desc: 'Triggers Clause 2 at Clause 1 target on impact' },
  WHEN: { word: 'WHEN', role: 'link', voice: 'FOUNDER', costAdd: 5, audMult: 0.70, starter: false, desc: 'Founder Seal: holds Clause 1 dormant until Clause 2 triggers' },
};

export const STARTER_WORDS = Object.values(LEXICON).filter((w) => w.starter).map((w) => w.word);

export const FOCUSES = {
  none:           { id: 'none',           name: 'Bare Hand',      audMult: 1.0,  deepBonus: 0, extraLink: 0, unnamedMult: 1.0, farSideBattery: false, desc: 'No metallic focus' },
  orichalcum:     { id: 'orichalcum',     name: 'Orichalcum',     audMult: 0.50, deepBonus: 0, extraLink: 0, unnamedMult: 1.0, farSideBattery: false, desc: 'Founder Blood: silences Choir audibility by 50%' },
  star_iron:      { id: 'star_iron',      name: 'Star-Iron',      audMult: 1.05, deepBonus: 1, extraLink: 0, unnamedMult: 1.0, farSideBattery: false, desc: 'Shattered Ossuar: +1 Deep tier & harms Choir horrors' },
  gloamstone:     { id: 'gloamstone',     name: 'Gloamstone',     audMult: 1.0,  deepBonus: 0, extraLink: 0, unnamedMult: 1.0, farSideBattery: true,  desc: 'Battery: sustains full Gloam casting even on the Far Side' },
  blood_amber:    { id: 'blood_amber',    name: 'Blood Amber',    audMult: 1.15, deepBonus: 0, extraLink: 1, unnamedMult: 1.0, farSideBattery: false, desc: 'Catalyst: +1 extra linked clause without a Ritual Altar' },
  drowned_silver: { id: 'drowned_silver', name: 'Drowned Silver', audMult: 0.85, deepBonus: 0, extraLink: 0, unnamedMult: 0.35,farSideBattery: false, desc: 'Stabilizer: blunts Unnamed vulgarity & Choir backlash' },
};

// The 15 Hidden True Idioms (CANT.md Section 8)
export const HIDDEN_IDIOMS = [
  {
    id: 'quarry_blast', name: 'Quarry Blast',
    match: (cs) => cs.length >= 2 && cs[0].verb === 'REND' && cs[0].noun === 'STONE' && cs[0].vector === 'TOUCH' && cs[1].link === 'THEN' && cs[1].verb === 'PUSH' && cs[1].noun === 'FORCE',
    desc: 'Fractures a 3m voxel face and fires excavated rock as live rolling boulders.',
  },
  {
    id: 'founders_span', name: "Founder's Span",
    match: (cs) => cs.length >= 2 && cs[0].verb === 'SHAPE' && cs[0].noun === 'STONE' && cs[0].vector === 'TOUCH' && cs[1].link === 'AND' && cs[1].verb === 'WAKE' && cs[1].noun === 'PATH' && hasMark(cs, 'LONG'),
    desc: 'Extrudes a walkable 0.5m-voxel stone causeway ahead of your stride.',
  },
  {
    id: 'root_fell', name: 'Root-Fell',
    match: (cs) => cs.length >= 2 && cs[0].verb === 'WAKE' && cs[0].noun === 'WEIGHT' && cs[0].vector === 'TOUCH' && cs[1].link === 'THEN' && cs[1].verb === 'REND' && cs[1].noun === 'STONE',
    desc: 'Snaps a standing tree cleanly across your facing line into a walkable bridge log.',
  },
  {
    id: 'dry_well_siphon', name: 'Dry-Well Siphon',
    match: (cs) => cs.length >= 2 && cs[0].verb === 'PULL' && cs[0].noun === 'WATER' && cs[0].vector === 'RING' && hasMark([cs[0]], 'WIDE') && cs[1].link === 'THEN' && cs[1].verb === 'SHAPE' && cs[1].noun === 'STONE',
    desc: 'Vacuums rain puddles & mud dry and bakes the basin into firm stone.',
  },
  {
    id: 'hearth_ward', name: 'Hearth-Ward',
    match: (cs) => cs.length >= 1 && cs[0].verb === 'WAKE' && cs[0].noun === 'EMBER' && cs[0].vector === 'RING' && hasMark([cs[0]], 'SOFT'),
    desc: 'Projects a warm non-violet microclimate melting snow and holding wolves at bay.',
  },
  {
    id: 'glacier_step', name: 'Glacier-Step',
    match: (cs) => cs.length >= 1 && cs[0].verb === 'HUSH' && cs[0].noun === 'WATER' && cs[0].vector === 'TOUCH' && hasMark([cs[0]], 'SWIFT'),
    desc: 'Flash-freezes water or puddles ahead into a buoyant ice stepping plate.',
  },
  {
    id: 'gale_sled', name: 'Gale-Sled',
    match: (cs) => cs.length >= 2 && cs[0].verb === 'HUSH' && cs[0].noun === 'WEIGHT' && cs[0].vector === 'SELF' && cs[1].link === 'AND' && cs[1].verb === 'WAKE' && cs[1].noun === 'WIND',
    desc: 'Drops gravity to 0.2g and couples you to the live global wind for cliff-gliding.',
  },
  {
    id: 'ash_quench', name: 'Ash-Quench',
    match: (cs) => cs.length >= 2 && cs[0].verb === 'PULL' && cs[0].noun === 'WATER' && cs[0].vector === 'FIELD' && cs[1].link === 'THEN' && cs[1].verb === 'HUSH' && cs[1].noun === 'EMBER',
    desc: 'Draws moisture into a dense mist bank extinguishing wildfires & cloaking from Ithrax.',
  },
  {
    id: 'star_call', name: 'Star-Call',
    match: (cs) => cs.length >= 2 && cs[0].verb === 'PULL' && cs[0].noun === 'VEIN' && cs[0].vector === 'FIELD' && hasMark([cs[0]], 'DEEP') && cs[1].link === 'AND' && cs[1].verb === 'WAKE' && cs[1].noun === 'STORM',
    desc: 'Drags a real Star-Iron meteor fragment from Ossuar’s rings into a smoking crater.',
  },
  {
    id: 'founders_ear', name: "Founder's Ear",
    match: (cs) => cs.length >= 2 && cs[0].verb === 'WAKE' && cs[0].noun === 'BELL' && cs[0].vector === 'TOUCH' && cs[1].link === 'THEN' && cs[1].verb === 'SEE' && cs[1].noun === 'VEIN' && hasMark(cs, 'WIDE'),
    desc: 'Sends a seismic Saal ping multiplying ore & cave detection radius by 4x.',
  },
  {
    id: 'cold_forge', name: 'Cold-Forge',
    match: (cs) => cs.length >= 2 && cs[0].verb === 'WAKE' && cs[0].noun === 'EMBER' && cs[0].vector === 'TOUCH' && cs[1].link === 'AND' && cs[1].verb === 'SHAPE' && cs[1].noun === 'VEIN',
    desc: 'Flameless magnetic eddy-heat smelting raw ore into refined metal on the road.',
  },
  {
    id: 'dead_air_shroud', name: 'Dead-Air Shroud',
    match: (cs) => cs.length >= 1 && cs[0].verb === 'HUSH' && cs[0].noun === 'BELL' && cs[0].vector === 'SELF' && hasMark([cs[0]], 'LONG'),
    desc: 'Zeroes your soundscape output & footprints so Stalkers and Wolves cannot hear you.',
  },
  {
    id: 'blind_the_pupil', name: 'Blind the Pupil',
    match: (cs) => cs.length >= 2 && cs[0].verb === 'VEIL' && cs[0].noun === 'LIGHT' && cs[0].vector === 'SELF' && cs[1].link === 'AND' && cs[1].verb === 'HUSH' && cs[1].noun === 'DREAD',
    desc: 'Refracts giantshine and masks your Choir aura for 20s to slip past Choir Stalkers.',
  },
  {
    id: 'nail_drive', name: 'Nail-Drive',
    match: (cs) => cs.length >= 2 && cs[0].verb === 'BIND' && cs[0].noun === 'HOLLOW' && cs[0].vector === 'ANCHOR' && hasMark([cs[0]], 'DEEP') && cs[1].link === 'WHEN' && cs[1].verb === 'SEE' && cs[1].noun === 'DREAD',
    desc: 'Etches a dormant red-gold Founder Ward that pins & severs Choir Stalkers on entry.',
  },
  {
    id: 'borrowed_eyes', name: 'Borrowed Eyes',
    match: (cs) => cs.length >= 2 && cs[0].verb === 'BIND' && cs[0].noun === 'BEAST' && cs[0].vector === 'BOLT' && cs[1].link === 'AND' && cs[1].verb === 'SEE' && cs[1].noun === 'OMEN' && hasMark(cs, 'LONG'),
    desc: 'Transfers your camera into the nearest soaring Raven for 15s of aerial foresight.',
  },
];

function hasMark(clauses, m) {
  return clauses.some((c) => Array.isArray(c.marks) && c.marks.includes(m));
}

export function detectIdiom(clauses) {
  if (!Array.isArray(clauses) || !clauses.length) return null;
  for (const id of HIDDEN_IDIOMS) {
    if (id.match(clauses)) return id;
  }
  return null;
}

export function choirStage(heard = 0) {
  if (heard >= 900) return { id: 'eye_turns', label: 'The Eye Turns', tier: 4 };
  if (heard >= 300) return { id: 'heard',     label: 'Heard',         tier: 3 };
  if (heard >= 90)  return { id: 'hum',       label: 'The Hum',       tier: 2 };
  if (heard >= 10)  return { id: 'murmur',    label: 'A Murmur',      tier: 1 };
  return                   { id: 'unheard',   label: 'Unheard',       tier: 0 };
}

/**
 * Compile a structured Verse against current environmental context & metallic focus.
 * Pure function returning exact Gloam cost, Vulgarity classification, Audibility delta,
 * detected Hidden True Idiom, power multipliers, and executable simulation hooks.
 */
export function compileVerse(verse, env = {}) {
  const clauses = (verse && Array.isArray(verse.clauses) ? verse.clauses : []).filter((c) => c && c.verb && c.noun);
  const focus = FOCUSES[verse && verse.focus] || FOCUSES.none;
  if (!clauses.length) {
    return { valid: false, reason: 'Add at least one Verb + Noun clause.' };
  }

  const {
    watched = 1,          // 0 = Far Side, 1 = Watched Hemisphere
    sheltered = false,    // indoors / cave / heavy storm cover
    inWink = false,       // total blood-eclipse (3x power, zero coincidental cover!)
    nearFire = false,
    nearWater = false,
    snowy = false,
    highWind = false,
    holdingTool = false,
    nearAltar = false,
  } = env;

  const maxClauses = nearAltar ? 5 : (2 + focus.extraLink);
  if (clauses.length > maxClauses) {
    return { valid: false, reason: `Spoken limit is ${maxClauses} clauses (use Blood Amber or stand by a Ritual Altar for more).` };
  }

  const idiom = detectIdiom(clauses);
  let gloamCost = 0;
  let baseAud = 0;
  let hasUnnamed = false;
  let hasSoft = false;
  let powerMult = inWink ? 3.0 : 1.0;
  let deepTier = 1 + focus.deepBonus;
  const voicesUsed = new Set();

  for (let i = 0; i < clauses.length; i++) {
    const c = clauses[i];
    const vW = LEXICON[c.verb];
    const nW = LEXICON[c.noun];
    const vecW = LEXICON[c.vector || (i > 0 ? clauses[0].vector : 'TOUCH')] || LEXICON.TOUCH;
    if (!vW || !nW) return { valid: false, reason: `Unknown word in clause ${i + 1}.` };

    voicesUsed.add(nW.voice);
    if (nW.voice === 'UNNAMED') hasUnnamed = true;

    let cCost = (vW.gloam + nW.gloam) * vecW.costMult;
    let cAud = (vW.aud + nW.aud) * vecW.audMult;

    if (i > 0 && c.link && LEXICON[c.link]) {
      const lW = LEXICON[c.link];
      cCost += lW.costAdd || 0;
      cAud *= lW.audMult || 1;
    }

    for (const mk of (c.marks || [])) {
      const mW = LEXICON[mk];
      if (!mW) continue;
      cCost *= mW.costMult || 1;
      cAud *= mW.audMult || 1;
      if (mk === 'DEEP') deepTier++;
      if (mk === 'SOFT') { hasSoft = true; powerMult *= 0.65; }
    }

    gloamCost += cCost;
    baseAud += cAud;
  }

  // Coincidental vs. Borderline vs. Vulgar classification (CANT.md Section 3)
  const c0 = clauses[0];
  let vulgarity = 'BORDERLINE';
  let vulgMult = 1.0;

  const isCoincidental = !inWink && !hasUnnamed && (
    (c0.noun === 'EMBER' && nearFire && (c0.verb === 'WAKE' || c0.verb === 'HUSH' || c0.verb === 'PUSH')) ||
    (c0.noun === 'STONE' && holdingTool && (c0.verb === 'REND' || c0.verb === 'PUSH')) ||
    (c0.noun === 'WATER' && (nearWater || snowy) && (c0.verb === 'PULL' || c0.verb === 'HUSH')) ||
    (c0.noun === 'WIND' && highWind && (c0.verb === 'PULL' || c0.verb === 'WAKE')) ||
    (c0.noun === 'LIGHT' && (c0.verb === 'WAKE' || c0.verb === 'HUSH' || c0.verb === 'VEIL')) ||
    (c0.noun === 'BELL' && c0.verb === 'HUSH') ||
    (c0.vector === 'ANCHOR')
  );

  const isVulgar = inWink || hasUnnamed ||
    (idiom && (idiom.id === 'star_call' || idiom.id === 'founders_span' || idiom.id === 'borrowed_eyes')) ||
    (c0.noun === 'STORM') ||
    (c0.noun === 'WEIGHT' && c0.verb === 'HUSH' && !highWind) ||
    (c0.noun === 'STONE' && c0.verb === 'SHAPE' && !sheltered) ||
    (c0.noun === 'EMBER' && c0.verb === 'WAKE' && !nearFire && !hasSoft);

  if (isVulgar) {
    vulgarity = 'VULGAR';
    vulgMult = hasUnnamed ? 4.5 : (idiom && idiom.id === 'star_call' ? 6.0 : 3.2);
    if (hasUnnamed && focus.unnamedMult < 1) vulgMult *= focus.unnamedMult;
  } else if (isCoincidental) {
    vulgarity = 'COINCIDENTAL';
    vulgMult = 0.25;
  }

  // Environmental Exposure Multiplier (CANT.md Section 3)
  let exposureMult = 1.0;
  if (watched < 0.15) exposureMult = 0.15;         // Far Side refuge
  else if (sheltered) exposureMult = 0.50;         // Cave / roofed shelter / heavy storm
  else exposureMult = 1.0 + watched;               // Up to 2.0x under open Watched Giantshine
  if (inWink) exposureMult = Math.max(exposureMult, 2.0);

  // Material damping (Orichalcum / Drowned Silver / Dormant Anchor)
  const dormant = c0.vector === 'ANCHOR' && clauses.some((c) => c.link === 'WHEN');
  const materialDamp = focus.audMult * (dormant ? 0.1 : 1.0);

  const audibilityDelta = +(baseAud * vulgMult * exposureMult * materialDamp).toFixed(2);
  const roundedCost = Math.max(2, Math.round(gloamCost));
  const primaryVoice = hasUnnamed ? 'UNNAMED' : (LEXICON[c0.noun]?.voice || 'SAAL');

  return {
    valid: true,
    name: verse.name || (idiom ? idiom.name : `${c0.verb} ${c0.noun}`),
    focus: focus.id,
    clauses,
    idiom: idiom ? { id: idiom.id, name: idiom.name, desc: idiom.desc } : null,
    gloamCost: roundedCost,
    vulgarity,
    audibilityDelta,
    exposureMult: +exposureMult.toFixed(2),
    powerMult: +powerMult.toFixed(2),
    deepTier,
    hasSoft,
    hasUnnamed,
    primaryVoice,
    voicesUsed: [...voicesUsed],
  };
}

// Built-in starter & example verses (the player can edit or invent any combination!)
export const PRESET_VERSES = [
  {
    name: "Quarryman's Whisper",
    focus: 'none',
    clauses: [
      { verb: 'REND', noun: 'STONE', vector: 'TOUCH', marks: ['DEEP'] },
    ],
  },
  {
    name: 'Witchlight Orb',
    focus: 'none',
    clauses: [
      { verb: 'WAKE', noun: 'LIGHT', vector: 'SELF', marks: ['LONG'] },
    ],
  },
  {
    name: 'Quarry Blast (Idiom)',
    focus: 'star_iron',
    clauses: [
      { verb: 'REND', noun: 'STONE', vector: 'TOUCH', marks: [] },
      { link: 'THEN', verb: 'PUSH', noun: 'FORCE', vector: 'TOUCH', marks: [] },
    ],
  },
  {
    name: 'Gale-Sled (Idiom)',
    focus: 'none',
    clauses: [
      { verb: 'HUSH', noun: 'WEIGHT', vector: 'SELF', marks: ['LONG'] },
      { link: 'AND', verb: 'WAKE', noun: 'WIND', vector: 'SELF', marks: [] },
    ],
  },
  {
    name: 'Hearth-Ward (Idiom)',
    focus: 'orichalcum',
    clauses: [
      { verb: 'WAKE', noun: 'EMBER', vector: 'RING', marks: ['SOFT', 'LONG'] },
    ],
  },
  {
    name: 'Star-Call (Idiom)',
    focus: 'star_iron',
    clauses: [
      { verb: 'PULL', noun: 'VEIN', vector: 'FIELD', marks: ['DEEP'] },
      { link: 'AND', verb: 'WAKE', noun: 'STORM', vector: 'FIELD', marks: [] },
    ],
  },
  {
    name: "Founder's Ear (Idiom)",
    focus: 'orichalcum',
    clauses: [
      { verb: 'WAKE', noun: 'BELL', vector: 'TOUCH', marks: [] },
      { link: 'THEN', verb: 'SEE', noun: 'VEIN', vector: 'RING', marks: ['WIDE'] },
    ],
  },
  {
    name: 'Borrowed Eyes (Idiom)',
    focus: 'drowned_silver',
    clauses: [
      { verb: 'BIND', noun: 'BEAST', vector: 'BOLT', marks: [] },
      { link: 'AND', verb: 'SEE', noun: 'OMEN', vector: 'SELF', marks: ['LONG'] },
    ],
  },
];
