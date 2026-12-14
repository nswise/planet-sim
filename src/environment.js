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
// Half the Earth's mass, 0.8 of its radius: rocky, about as dense as Earth.
// Big enough to hold air and water for billions of years and to keep a
// molten core and a magnetic field (Williams et al. 1997 put the minimum for
// a habitable moon near 0.12-0.23 Earth masses).
export const MOON_MASS_EARTHS = 0.5;
export const MOON_RADIUS_EARTHS = 0.8;
export const MOON_RADIUS_KM = 6371 * MOON_RADIUS_EARTHS;               // 5,097 km
// surface gravity g = G M / R^2 = 9.81 * 0.5 / 0.8^2
export const GRAVITY = 9.81 * MOON_MASS_EARTHS / MOON_RADIUS_EARTHS ** 2; // 7.66 m/s2 (0.78 of Earth)
// escape velocity 11.19 * sqrt(M / R) km/s = 8.85 km/s: keeps nitrogen,
// oxygen and water vapour. We assume a 1-bar nitrogen-oxygen air like ours.
export const ESCAPE_KMS = 11.19 * Math.sqrt(MOON_MASS_EARTHS / MOON_RADIUS_EARTHS);

// --- the giant and the orbit -------------------------------------------------
// Jupiter's mass and size. The moon orbits at 11 giant radii: beyond about 10
// radii, where tidal heating could boil a moon's oceans (Heller & Barnes,
// Astrobiology 2013), and far inside the giant's Hill sphere (about 10 million
// km at 1 AU), so the orbit is stable. Like every large moon it is tidally
// locked: one face always looks at the giant.
export const GIANT_RADIUS_KM = 71492;
export const GIANT_GM = 1.267e17;                       // m3/s2
export const ORBIT_GIANT_RADII = 11;
const a = ORBIT_GIANT_RADII * GIANT_RADIUS_KM * 1000;   // 786,000 km
// Locked, so one day is one orbit: T = 2 pi sqrt(a^3 / GM) = 108 hours.
export const DAY_HOURS = Math.round((2 * Math.PI * Math.sqrt(a ** 3 / GIANT_GM)) / 3600);
// The giant spans 2 asin(1/11) = 10.4 degrees of sky, 20 times the full Moon.
export const GIANT_SKY_DEG = (2 * Math.asin(1 / ORBIT_GIANT_RADII) * 180) / Math.PI;
// Eclipses: the moon crosses the giant's shadow at about 46,000 km/h; the
// shadow is 143,000 km wide, so the longest eclipse lasts about 3 hours. They
// happen only in the seasons around the equinoxes.
// Radiation: at 11 giant radii a Jupiter-like giant's radiation belts would
// be dangerous to an airless moon (Ganymede, at 15 radii, gets about
// 0.08 Sv a day). Our moon is assumed to have, like Ganymede, its own
// magnetic field, plus a thick atmosphere; together they shield the surface.
// The trapped particles light up auroras.

// --- the year and the seasons -----------------------------------------------
// The giant circles the star at 1 AU: a year of 365.25 Earth days.
export const YEAR_DAYS = (365.25 * 24) / DAY_HOURS;     // about 81 local days
// The moon orbits over the giant's equator and spins upright to its orbit, so
// its seasons come from the giant's own tilt. Saturn's is 26.7 degrees.
export const TILT_DEG = 26.7;

// --- climate ------------------------------------------------------------------
// Air cools with height roughly in step with gravity: Earth's average 6.5 C
// per km becomes 6.5 * 0.78 = 5.1 C per km here.
export const LAPSE_C_PER_KM = 6.5 * GRAVITY / 9.81;
export const CLIMATE_M_PER_BLOCK = 150;
// Slow spin (4.5 times slower than Earth) and a smaller globe weaken the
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
// 54 hours of sun then 54 of dark: much bigger swings between day and night
// than on Earth. Deserts here swing about 17 C either way, damp land 7 C,
// the sea about 1 C. The warmest hour comes about 9 hours after noon.
export const SWING_DRY = 17, SWING_WET = 7, SWING_SEA = 1;
export const SWING_LAG_HOURS = 9;
// Tides: the giant's pull is huge but, the moon being locked, it raises a
// fixed bulge rather than moving tides. The sun's tide is about half of the
// Earth's lunar tide. So the sea barely rises and falls.

// --- on foot ---------------------------------------------------------------------
export const METERS_PER_BLOCK = 2;
export const WALK_MS = 1.4;          // normal walking pace
export const RUN_MS = 4.5;           // a steady run
export const SWIM_MS = 0.9;
// A standing jump that rises 0.5 m on Earth leaves the ground at 3.1 m/s;
// here the same push lifts you 3.1^2 / (2 * 7.66) = 0.64 m.
export const JUMP_MS = 3.13;
export const STEP_UP_M = [0.3, 0.6, 0.9]; // stepping up, climbing onto a ledge

// in blocks, for the code that works in blocks
export const G_BLOCKS = GRAVITY / METERS_PER_BLOCK;
