// The kinds of block the planet is made of.
// hardness: how long digging takes (higher = slower). Infinity = cannot dig.
// falls: drops when nothing is under it. slides: also rolls down slopes.

export const AIR = 0, STONE = 1, DIRT = 2, SAND = 3, GRAVEL = 4, WATER = 5, CORE = 6;

export const MATS = [
  { name: 'Air', color: 0x000000, hardness: 0 },
  { name: 'Stone', color: 0x7f7b74, hardness: 5 },
  { name: 'Soil', color: 0x6e4b2e, hardness: 1.5, falls: true },
  { name: 'Sand', color: 0xd9c690, hardness: 1, falls: true, slides: true },
  { name: 'Gravel', color: 0x8d8680, hardness: 2, falls: true, slides: true },
  { name: 'Water', color: 0x1f5a92, hardness: 0.2 },
  { name: 'Molten core', color: 0xc2410f, hardness: Infinity },
];

// Materials the Raise tool can place.
export const PLACEABLE = [DIRT, SAND, GRAVEL, STONE, WATER];
