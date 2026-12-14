# Weather on Earth: the list for the world engine

This is the companion to LANDFORMS.md. **Every phenomenon below must be able to happen in one seeded world.** The aim is for it to arise from the simulation itself: air that heats, rises, cools, carries water and meets other air. Only rare spectacles should be scripted as events.

Status:
- **Now**: the current engine already makes it.
- **Partial**: a rough form exists.
- **To do**: not yet.

What the engine already has:
- a sky map of humidity and temperature, 128 × 64 cells
- wind belts by latitude: trade winds, westerlies, polar easterlies
- clouds, rain and snow
- snow lying on the ground and melting
- storms where it is wet and warm, with lightning
- day and night swings in temperature
- seasons from the axis tilt
- eclipses behind the gas giant
- light from the gas giant at night

Most of the list needs two things it lacks: **air pressure** and **layers of air at several heights**.

### The new engine's weather (world.html, milestone 4)

The statuses below marked "new engine" are for world.html. Its weather is in `src/engine/`:
- `seasons.js`: the calendar (81 local days of 108 h; day 1 is the northern spring equinox, northern summer peaks on day 21), the sun's height through the year, temperature by latitude, season, land or sea, height, and sea ice.
- `weather.js`: the weather model of the whole moon, a 128 x 64 grid (about 250 km) with **air pressure** and **three layers of air** (low, middle about 5 km, high about 9.5 km). It steps one game hour at a time, spread over several frames. Nothing is scripted for a place: the seed's world map (land and sea, mountains, wet ground, the monsoon and typhoon belts) and the sun decide what happens where, and the same seed, day and hour always give the same weather.
- `clouds.js`: the three cloud layers as shells round the whole moon, seen from the ground and from orbit; typhoon spirals and storm commas.
- `precip.js`: rain, snow, lightning and thunder near the camera.
- `weatherhook.js`: the link to main.js (season tilt of the sun, cloud shadows, rain fog, the HUD line).
- Address options: `day=30` (1 to 81), `year=2`, `weather=off`.
- The low cloud layer sits about 1.3 km above the broad lie of the land, the middle one at 5 km (higher over the great ranges), the high one at 9.5 km. On a high mountain you can stand above the low clouds or inside the middle ones: the HUD then counts only the clouds over your head, says "clouds below", and rain falls only from layers above you.
- Known limits: the cloud shapes from orbit are soft; there is no thunder cloud drawn as a tall tower yet (thunderheads are dark low cloud with lightning); fog patches are only a thickening of the air near the camera.

## 1. The air itself
| Element | How it arises | Status |
|---|---|---|
| Temperature, daily and seasonal swings | Sunlight, ground and sea heating and cooling | Now (new engine: the season from the 26.7° tilt; land answers fast and strongly, the sea slowly; sea ice; day and night swings) |
| Air pressure: highs and lows | Warm air rising, cold air sinking | Now (new engine: pressure belts that follow the sun, warm continents make lows and cold ones highs, travelling lows and highs) |
| Humidity, dew point | Water evaporating from sea, lakes, plants and wet ground | Partial (new engine: water in three layers of air, from the sea and wet ground; no lakes, plants or dew point yet) |
| Global wind belts and jet stream | Planet's rotation and heat from the equator | Now (new engine: trade winds, westerlies and polar easterlies come from the pressure; the jet stream from warm and cold air side by side) |
| Weather fronts (warm, cold, occluded) | Air masses of different temperature meeting | Partial (new engine: the wind carries warm and cold air; warm air riding over cold makes wide cloud and rain; no separate cold-front squalls or occlusions yet) |
| Air masses (polar, tropical, maritime, continental) | Air sitting long over one kind of surface | Partial (new engine: air keeps its warmth and dampness as it travels, so warm and cold spells arrive with the wind) |
| Temperature inversion | Cold air trapped under warm air in valleys | To do |

## 2. Wind
| Element | How it arises | Status |
|---|---|---|
| Breeze, gusts, gales | Pressure differences | Now (new engine: wind speed and direction in the HUD with gusts and the Beaufort name) |
| Sea and land breezes | Land heating faster than the sea in the day, cooling faster at night | To do |
| Mountain and valley winds | Slopes heating and cooling | To do |
| Föhn / chinook (warm dry wind down a mountain) | Air losing its rain going up, warming coming down | Now (new engine: air coming down a range warms by up to 8 °C and dries) |
| Katabatic wind (cold air falling off ice caps) | Dense cold air sliding downhill | To do |
| Monsoon (seasonal wind reversal) | Continents heating in summer | Now (new engine: where the world map puts them, the warm continent draws in wet sea air for months of rain while the sun is high on that side, then the wind turns and it is dry; in a test year, about 7 mm a day in the rains and 1-2 mm in the dry season) |
| Dust devil | Very hot ground, rising air | To do |
| Tornado, waterspout | Supercell thunderstorms | To do |
| Rain shadow (dry side of mountains) | Air dropping its rain on the windward side | Now (new engine: wind pushed up a slope rains, wind going down it dries) |

## 3. Clouds
| Element | How it arises | Status |
|---|---|---|
| Cumulus (fair-weather puffy clouds) | Warm bubbles of air rising | Now (new engine: in the low cloud layer, where warm damp air sits under cooler air; strongest in the afternoon) |
| Stratus, overcast grey sheets | Moist air cooled slowly over a wide area | Now (new engine: low sheets with dark undersides; the sun dims under them) |
| Cumulonimbus (thunderhead, anvil) | Strong rising air in a warm wet place | Partial (new engine: dark thunderheads with lightning and cirrus spreading from their tops; no towering 3D shape) |
| Cirrus, high ice clouds | Very high cold moist air, ahead of fronts | Now (new engine: high layer at 9.5 km, drawn out in streaks along the jet stream) |
| Altocumulus, altostratus (middle clouds) | Moist air at middle heights | Now (new engine: middle layer at 5 km) |
| Lenticular clouds over mountains | Wind flowing in waves over peaks | To do |
| Orographic clouds on peaks, cloud banks | Air forced up a slope | Partial (new engine: rising air on windward slopes makes cloud and rain; the low layer follows the land's broad shape, so high peaks stand above it) |
| Contrail-like or volcanic ash clouds | Volcano eruptions | To do |

## 4. Falling water and ice
| Element | How it arises | Status |
|---|---|---|
| Drizzle, rain, downpour | Clouds holding more than they can | Now (new engine: drizzle to downpour in mm/h; drops fall only under the clouds you see) |
| Showers (short, heavy, then sun) | Cumulus clouds passing | Now (new engine: shower rain falls only under cumulus heaps, which drift with the wind) |
| Snow, flurries, blizzard | Precipitation below freezing; blizzard with strong wind | Now (new engine: flakes drift with the wind; blizzard with strong wind) |
| Sleet, freezing rain, ice storm | Rain falling through a cold layer near the ground | Partial (new engine: sleet around 0-2 °C; no freezing rain from a warm layer aloft yet) |
| Hail | Strong storm updrafts lifting drops again and again | To do |
| Graupel (soft hail) | Snow riming in cold showers | To do |
| Virga (rain that evaporates before landing) | Dry air under a cloud | Partial (new engine: rain falling into dry air partly evaporates, so less reaches the ground; not drawn as streaks) |

## 5. Water at ground level
| Element | How it arises | Status |
|---|---|---|
| Fog: radiation fog in valleys | Clear calm nights, ground cooling | Partial (new engine: fog where the low air is saturated and calm, and when you stand inside a cloud; not yet sorted by valleys) |
| Fog: sea fog, advection fog | Moist air over cold water | Partial (new engine: saturated calm air over the sea gives fog; no cold currents yet) |
| Mist, haze | Damp air, dust, smoke | Partial (haze) |
| Dew | Night cooling below the dew point | To do |
| Frost, hoar frost, rime | Dew below freezing, fog freezing on surfaces | To do |
| Puddles, flooding, flash floods | Rain faster than the ground drinks | Partial (rain fills hollows) |
| Drought | Long spells without rain | To do |
| Snowpack, avalanches | Snow building up on slopes | Partial (snow, no avalanches) |

## 6. Storms and extremes
| Element | How it arises | Status |
|---|---|---|
| Thunderstorm, lightning, thunder | Charge building in cumulonimbus | Now (new engine: flashes light the sky; thunder rolls in after the flash at the speed of sound, after a click on the page; from orbit, storms flicker at night) |
| Supercell | A rotating thunderstorm | To do |
| Squall line | Storms along a cold front | To do |
| Tropical cyclone / hurricane / typhoon | Warm sea water above about 26 °C, spinning from the rotation | Now (new engine: born over the warmest open sea of the map's typhoon belt in the warm season, steered west by the trade winds, curving poleward and east into the westerlies, where they become ordinary storms; strengthen over warm water, die over land or cool sea or in strong wind shear; named; seen from orbit as a spiral with an eye; winds up to about 280 km/h) |
| Mid-latitude storm, depression | Fronts wrapping around a low | Now (new engine: lows form where warm and cold air meet most sharply, travel east with the middle wind, deepen and fill over 3-7 Earth days; seen from orbit as cloud commas) |
| Polar low | Cold air over open sea | To do |
| Sandstorm, dust storm | Strong wind over dry ground | To do |
| Heat wave, cold snap | Air masses stuck in place | To do |
| Wildfire weather | Heat, drought, wind | Partial (fire spreads when dry) |

## 7. Light and sky effects
| Element | How it arises | Status |
|---|---|---|
| Blue sky, red sunrise and sunset, twilight | Sunlight scattering in the air | Now |
| Rainbow, double rainbow | Sun behind you, rain in front | To do |
| Halo, sun dogs | Sunlight through ice crystals in cirrus | To do |
| Crepuscular rays (sunbeams through clouds) | Light and shadow in hazy air | To do |
| Aurora | The star's wind meeting the magnetic field near the poles. The gas giant's huge magnetic field would make this moon's aurorae strong and frequent | To do |
| Fog bow, glory | Light in fog droplets | To do |
| Eclipse darkness behind the giant | Our moon passing into the giant's shadow | Now (only here, not on Earth) |
| Giantshine at night | Light reflected by the giant | Now (only here) |

## 8. Climate over years
| Element | How it arises | Status |
|---|---|---|
| Seasons | Axis tilt | Now (new engine too: a date in the HUD, `#day=` in the address, the sun moves north and south) |
| Wet and dry seasons in the tropics | Rain belt following the sun | Now (new engine: the rain belt and the monsoons follow the sun) |
| Climate zones (Köppen types) | All of the above, averaged | Partial (biomes from temperature and moisture) |
| Ocean currents, warm and cold coasts | Wind and rotation driving the sea | To do |
| Cycles like El Niño | Ocean and air swinging together over years | To do |
| Ice ages and warm periods | Slow changes in orbit and tilt | To do (the "Ages" speed could show it) |

## What this means for the engine review

1. **Air columns.** Give the sky model pressure and three layers: near the ground, middle, high. With that, fronts, highs and lows, cyclones, föhn, sleet, hail, inversions and the cloud types can all arise from the physics instead of being painted on.
2. **Mixed scales.**
   - The coarse global map stays for the whole planet.
   - A finer local simulation runs around the player, for fog in valleys, sea breezes, gusts, showers and dust devils.
   - The local one hands its edges to the global one, the same way the terrain will be streamed (LANDFORMS.md).
3. **Shared ground.** The surface feeds the weather: sea temperature, lakes, plants, snow, deserts and mountains. The weather writes back to the surface: wetness, puddles, frost, snowpack, drought and fire risk.
4. **Sound and effects.** Add thunder that arrives after the flash at the speed of sound, rain sounds by intensity, wind sounds, rainbows, halos and aurorae.


## Ground hazards (the world map, src/engine/tectonics.js)

These come from the plates, not the air, but they belong with the dangers of a place:

| Hazard | Where | Status |
|---|---|---|
| Earthquakes | Every plate edge. Strongest where plates collide or one dives under another, reaching hundreds of km inland. Moderate along rifts and where plates slide past each other. | Placed on the map, and shown in the HUD. The shaking itself comes with physics (milestone 3). |
| Volcanoes | Arcs about 200 km behind ocean trenches, rifts and mid-ocean ridges, and 3 to 7 hotspots per world. | Placed on the map. The cones, craters and eruptions are still to do. |
| Tsunamis | Coasts and low ground (below 60 m) facing an ocean trench. | Placed on the map. The waves are still to do. |