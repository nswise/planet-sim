// STORY PLACES: the fixed places of the main story (GAME.md), shared by the
// atlas, the roads and the acts. Nominal positions only, in the moon's frame:
// direction = (cos lat cos lon, sin lat, cos lat sin lon), so lat 0, lon 0 is the
// sub-Ithrax point (+X, the Eye overhead) and lat 0, lon 180 is the Far Side's
// centre. The game's default start is near lat 28, lon -16 (main.js startPlace).
// Each place is snapped to suitable land within `snapKm` by the module that builds
// it (acts.js for the Keystones and the Nailhead); other modules keep at least
// `clearKm` away from the nominal point so nothing else is generated on top.
export const STORY_PLACES = [
  // keystone_1 is placed by dungeons.js 6-12 km from the starting waystation
  // ACTS: Saal's Rift moved from lon 60 (open sea 400 km around in the default world 'Talveno') to a
  // low shore of the sub-Ithrax ocean (ground ~24 m over the sea), still on the equatorial tidal corridor under the Eye
  { id: 'keystone_2', name: "Saal's Rift", lat: -8, lon: 10, snapKm: 400, clearKm: 60, kind: 'keystone', voice: 'SAAL', theme: 'tidal rift: drowned halls, the bell, quakes' },
  // ACTS: Oumbra's Fall moved north from lat -12 (sea in the default world) to land on the same meridian (lat 2)
  { id: 'keystone_3', name: "Oumbra's Fall", lat: 2, lon: -74, snapKm: 400, clearKm: 60, kind: 'keystone', voice: 'OUMBRA', theme: 'ringfall basin: star-iron caverns, the Hollow Mother\'s brood' },
  { id: 'keystone_4', name: "Ithrax's Crown", lat: 82, lon: 40, snapKm: 400, clearKm: 60, kind: 'keystone', voice: 'ITHRAX', theme: 'north pole under the aurora lines: ice, sight, mirrors' },
  // ACTS: the Hollow Shelf moved west from lon 125 (sea within 400 km in 'Talveno') to the Far Side's southern limb
  { id: 'keystone_5', name: 'The Hollow Shelf', lat: -48, lon: 113, snapKm: 400, clearKm: 60, kind: 'keystone', voice: 'UNNAMED', theme: 'southern Far Side edge: the forbidden name, silence' },
  { id: 'nailhead', name: 'The Nailhead', lat: 0, lon: 180, snapKm: 250, clearKm: 120, kind: 'nailhead', voice: null, theme: 'the Far Side centre: the shaft where the Founders drove the nail' },
  // ACTS (slice 3): the Far Side's story settlements (acts.js snaps and builds them; others keep clearKm away)
  { id: 'archive', name: 'The Last Archive', lat: 13, lon: 175, snapKm: 80, clearKm: 25, kind: 'settlement', voice: null, theme: 'the last Scribe archive, ~820 km from the Nailhead: its dark pillar on the horizon' },
  { id: 'hermit', name: "Corwen's Hut", lat: -1, lon: 174, snapKm: 60, clearKm: 15, kind: 'settlement', voice: null, theme: 'a hermit who walked to the Nailhead once and came back' },
  // end ACTS
];
const D = Math.PI / 180;
export const dirOf = (lat, lon) => [Math.cos(lat * D) * Math.cos(lon * D), Math.sin(lat * D), Math.cos(lat * D) * Math.sin(lon * D)];
export const storyPlace = (id) => STORY_PLACES.find((p) => p.id === id) || null;
// great-circle distance in km between two unit directions, on the moon (R 3,390 km)
export const arcKm = (a, b) => 3390 * Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
