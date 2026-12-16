// The world's physical setting, in one place. Every other module takes its
// numbers from here.
//
// THE SETTING
// Our world is a rocky moon, about the size of Mars-to-Earth, circling a gas
// giant like Jupiter. The giant in turn circles a sun-like star at the same
// distance as the Earth from the Sun, inside the zone where water stays liquid.
//
// SCALE MODEL
// A real moon this size is about 5,100 km in radius. The voxel globe is only
// 58 blocks in radius, so it is a scale model, like a globe on a desk:
// - things you do on foot (walking, jumping, digging) use 1 block = 2 m;
// - the climate reads the land's height as if 1 block were 150 m, so a
//   mountain of 20 blocks is a 3,000 m mountain, with snow on it.
// Everything else (gravity, day, year, temperatures) is the real moon's value.

// --- the moon --------------------------------------------------------------
// LOCKED by the design pack (PACK.md): a Mars-sized moon, 3,390 km radius,
// with a heavy 7.8 m/s2 pull (0.8 g). That needs a dense iron-rich body of
// about 8.2 g/cm3, a deliberate fantasy liberty: heavy, grounded movement
// beside towering cliffs and giant trees.
export const MOON_RADIUS_KM = 3390;
export const MOON_RADIUS_EARTHS = MOON_RADIUS_KM / 6371;              // 0.53
export const GRAVITY = 7.8;                                           // m/s2
export const MOON_MASS_EARTHS = (GRAVITY / 9.81) * MOON_RADIUS_EARTHS ** 2; // 0.225
export const DENSITY_G_CM3 = 8.2;
// escape velocity sqrt(2 g R) = 7.3 km/s: keeps nitrogen, oxygen and water
// vapour. We assume a 1-bar nitrogen-oxygen air like ours.
export const ESCAPE_KMS = Math.sqrt(2 * GRAVITY * MOON_RADIUS_KM * 1000) / 1000;

// --- the giant and the orbit -------------------------------------------------
// A ringed gas giant of Saturn's mass (not Saturn), orbiting its star at 1 AU.
// The moon circles it at 355,000 km and is tidally locked: one face, the
// Watched Hemisphere (centred on +X in planet coordinates), always looks at
// the giant; the Far Side never sees it.
export const GIANT_RADIUS_KM = 58232;
export const GIANT_GM = 3.7931e16;                      // m3/s2
export const ORBIT_KM = 355000;
export const ORBIT_GIANT_RADII = ORBIT_KM / GIANT_RADIUS_KM;   // 6.1
const a = ORBIT_KM * 1000;
// one orbit (sidereal) T = 2 pi sqrt(a^3 / GM) = 59.9 h; the solar day is a
// little longer because the giant moves round the star meanwhile:
export const ORBIT_HOURS = (2 * Math.PI * Math.sqrt(a ** 3 / GIANT_GM)) / 3600;
export const DAY_HOURS = Math.round(1 / (1 / ORBIT_HOURS - 1 / (365.25 * 24)) * 100) / 100; // 60.35 h = 2.515 Earth days
// The giant spans 2 asin(R/a) = 18.9 degrees of sky and never rises or sets
// on the Watched Hemisphere. Its rings (about 136,000 km out, 42 degrees
// across) lie 12 degrees off the moon's orbit, so they rock open and shut by
// +-12 degrees each cycle.
export const GIANT_SKY_DEG = (2 * Math.asin(GIANT_RADIUS_KM / ORBIT_KM) * 180) / Math.PI;
export const RING_OUTER_KM = 136000, RING_INNER_KM = 74500, RING_TILT_DEG = 12;
// Eclipses: the moon's orbit lies in the giant's own orbital plane, so it
// crosses the giant's shadow (116,000 km wide) every cycle at 37,000 km/h:
// about 3.2 h of blood-red twilight around local NOON at the centre of the
// Watched Hemisphere, when the sun passes behind the giant overhead.
export const ECLIPSE_HOURS = (2 * GIANT_RADIUS_KM * 1000) / ((2 * Math.PI * a) / (ORBIT_HOURS * 3600)) / 3600;
// Tidal heating: about 2 W/m2 on average, strongest along the equator and the
// sub-giant bulge corridors: volcanic chains, earthquakes, deep-sea vents.
export const TIDAL_HEAT_W_M2 = 2.0;
// Open-ocean tide about 3 m; big walkable-then-drowned tides come from bays
// and shelves that resonate, not from a larger orbit eccentricity.
export const TIDE_OCEAN_M = 3;
// Lit by the giant at full phase, Watched nights reach about 1,350 lux; the
// Far Side's nights are pitch black.
export const GIANTLIGHT_LUX = 1350;

// --- the year and the seasons -----------------------------------------------
// The giant circles the star at 1 AU: a year of 365.25 Earth days.
export const YEAR_DAYS = (365.25 * 24) / DAY_HOURS;     // about 145 local days
// Seasons: a declared liberty beyond the pack. The moon's spin axis leans
// against its orbit, so the sun climbs north and south over the year and the
// monsoons and typhoon seasons the user asked for exist. Set to 0 for a world
// without seasons (the pack's strict reading).
export const TILT_DEG = 26.7;
// --- climate ------------------------------------------------------------------
// Air cools with height roughly in step with gravity: Earth's average 6.5 C
// per km becomes 6.5 * 0.78 = 5.1 C per km here.
export const LAPSE_C_PER_KM = 6.5 * GRAVITY / 9.81;
export const CLIMATE_M_PER_BLOCK = 150;
// Slow spin (2.5 times slower than Earth) and a smaller globe weaken the
// Coriolis force, so the tropical (Hadley) circulation reaches further from the
// equator: in climate models of slowly rotating worlds the dry subtropical
// belts move from about 30 degrees toward 40-45 degrees, there are fewer wind
// belts, and heat spreads more easily toward the poles (milder poles, slightly
// cooler equator). We put the edge of the tropics at 42 degrees and the
// stormy wet belt at 64 degrees (Earth: 30 and 60).
export const TROPIC_EDGE_DEG = 42;
export const STORM_BELT_DEG = 64;
// Daily mean temperature: equator 28 C, poles -20 C (Earth: about 30 and -25).
export const T_POLE = -20, T_SPAN = 48;
// 30 hours of sun then 30 of dark: bigger swings between day and night
// than on Earth. Deserts here swing about 14 C either way, damp land 6 C,
// the sea about 1 C. The warmest hour comes about 9 hours after noon.
export const SWING_DRY = 14, SWING_WET = 6, SWING_SEA = 1;
export const SWING_LAG_HOURS = 5;
// Tides: see TIDE_OCEAN_M above (a slightly eccentric orbit makes the giant's
// fixed bulge breathe each cycle).

// --- on foot ---------------------------------------------------------------------
export const METERS_PER_BLOCK = 2;
export const WALK_MS = 1.4;          // normal walking pace
export const RUN_MS = 4.5;           // a steady run
export const SWIM_MS = 0.9;
// LOCKED (master context): take-off at 4.0 m/s, which lifts you
// 4.0^2 / (2 * 7.8) = 1.03 m under the moon's heavier pull.
export const JUMP_MS = 4.0;
export const STEP_UP_M = [0.3, 0.6, 0.9]; // stepping up, climbing onto a ledge

// in blocks, for the code that works in blocks
export const G_BLOCKS = GRAVITY / METERS_PER_BLOCK;
