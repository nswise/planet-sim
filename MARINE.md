# The sea: landscapes, depths and life

This is the third checklist, after LANDFORMS.md and WEATHER.md. **Everything here must be able to appear in one seeded world.**

Status:
- **Now**: the new engine (world.html) already makes it.
- **To do**: not yet.

## 1. The depth profile, from the beach outwards (Earth averages)

| Zone | Depth | Width / slope | Status |
|---|---|---|---|
| Beach and surf zone | 0 to 10 m | tens to hundreds of metres | Now (sand at the waterline) |
| Continental shelf | down to about 130 m at its edge (range 20 to 550 m) | typically 50 to 80 km wide, up to 1,500 km (Siberia); very gentle slope, about 0.1° | Now |
| Shelf break | about 130 to 200 m | sharp change of slope | Now |
| Continental slope | 200 to about 3,000 m | 20 to 100 km wide, steeper, about 3 to 6° | Now |
| Continental rise | 3,000 to 4,000 m | sediment piled at the foot of the slope | Now |
| Abyssal plain | 4,000 to 6,000 m | the flattest places on the planet; covers about half of Earth | Now |
| Abyssal hills | rise 100 to 1,000 m from the plain | the commonest landform on Earth | Now |
| Mid-ocean ridge | crest about 2,500 m deep | 1,000 to 4,000 km wide, a 65,000 km chain around Earth, with a rift valley in its middle | Now (rough; plates in milestone 2) |
| Ocean trench | 6,000 to 11,000 m (Mariana: 10,935 m) | narrow, along some continent and island-arc edges | Now (rough; plates in milestone 2) |
| Seamount | rises at least 1,000 m from the floor | extinct underwater volcano | To do |
| Guyot | flat-topped seamount | worn flat by waves, then sunk | To do |
| Submarine canyon | cut into the shelf and slope | up to several km deep (like the Monterey Canyon) | To do |
| Hydrothermal vents, black smokers | on ridges | hot mineral springs | To do |
| Cold seeps, brine pools | on slopes | lakes at the bottom of the sea | To do |
| Fjord | drowned glacial valley | deep and steep-sided | To do (LANDFORMS) |
| Lagoon, atoll, barrier reef | 0 to 50 m | built by coral | To do |

The sea is deep and wide. On Earth it covers 71% of the surface and averages about 3,700 m deep. The new engine's moon follows the same profile.

## 2. Light and water by depth

| Zone | Depth | What it is like | Use in the game |
|---|---|---|---|
| Sunlit (epipelagic) | 0 to 200 m | Light enough for plants; warm on top | Colours fade: red goes first, then orange, then yellow |
| Twilight (mesopelagic) | 200 to 1,000 m | Faint blue light, no plants | Dim blue fog |
| Midnight (bathypelagic) | 1,000 to 4,000 m | No sunlight; animals make their own light | Black, with points of light |
| Abyss (abyssopelagic) | 4,000 to 6,000 m | About 2 °C, crushing pressure | Black and cold |
| Trenches (hadal) | below 6,000 m | Extreme pressure | Black |

- **Pressure:** +1 atmosphere for every 10 m on Earth. On our moon it is about 12.8 m, because gravity is 0.78 g.
- **Temperature:** surface water is warm in the tropics and near freezing at the poles. Below about 1,000 m it is 0 to 4 °C everywhere.
- **Sea ice** forms on the surface where the sea is below about -1.9 °C.

## 3. Marine plant life and habitats

| Habitat | Where it grows | Status |
|---|---|---|
| Seagrass meadows | Sandy or muddy bottoms 0 to about 50 m, warm and temperate seas, calm water | Now (0.5 to 15 m deep, where the sea is above about 6 °C) |
| Kelp forests (giant brown algae, up to 30 to 45 m tall) | Cold, nutrient-rich coasts (water under about 20 °C) on rocky bottoms 5 to 40 m deep | Now (4 to 26 m deep, reaching up to the surface; any bottom for now) |
| Other seaweed: red, green and brown algae on rocks | Shore and shallow rocky bottoms; red algae go deepest, past 200 m in clear water | To do |
| Coral reefs (built by animals living with algae) | Warm (about 20 to 29 °C), clear, shallow water 0 to about 50 m, tropics only | To do |
| Mangroves | Tropical muddy shores, between tides | Now (warm wet coasts, from 1.4 m deep to just above the tide line) |
| Salt marshes | Temperate muddy shores, between tides | To do |
| Phytoplankton (floating microscopic algae) | Sunlit water. It colours the sea green where it is rich: cold upwelling coasts and polar summer seas. Clear blue where it is poor: the middle of the tropical oceans | To do (as water colour) |
| Seaweed rafts (floating sargassum) | Warm open sea | To do |
| Deep sea, no plants | Life lives on falling food and vent chemistry: vent tube-worm fields, sponge and cold-water coral gardens | To do |

## What this means for the engine

1. **Sea floor.**
   - The new height formula follows the Earth profile: shelf, slope, rise, plain, ridges, trenches.
   - The plate stage (milestone 2) will put ridges and trenches where plates meet, instead of using noise.
   - Seamounts, canyons and vents follow.
2. **Underwater rendering.**
   - Fog and colour change with depth (red fades first).
   - Darkness below 200 m.
   - Caustics (light patterns) in the shallows.
3. **Sea life** joins the plant system in milestone 4:
   - Seagrass and kelp swaying in the currents with the same wind shader as the trees. **Now** (src/engine/placement.js and plants.js).
   - Coral as rigid models.
   - Water colour from plankton.


## Fresh water

Rivers, lakes and wetlands, with their plants and landscapes, are in FRESHWATER.md. They are built together with the sea flora.
