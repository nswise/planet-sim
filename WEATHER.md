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

## 1. The air itself
| Element | How it arises | Status |
|---|---|---|
| Temperature, daily and seasonal swings | Sunlight, ground and sea heating and cooling | Now |
| Air pressure: highs and lows | Warm air rising, cold air sinking | To do (needed by most of this list) |
| Humidity, dew point | Water evaporating from sea, lakes, plants and wet ground | Partial (no plants, lakes or dew point) |
| Global wind belts and jet stream | Planet's rotation and heat from the equator | Partial (fixed belts, no jet stream) |
| Weather fronts (warm, cold, occluded) | Air masses of different temperature meeting | To do |
| Air masses (polar, tropical, maritime, continental) | Air sitting long over one kind of surface | To do |
| Temperature inversion | Cold air trapped under warm air in valleys | To do |

## 2. Wind
| Element | How it arises | Status |
|---|---|---|
| Breeze, gusts, gales | Pressure differences | Partial (gusts animate the trees) |
| Sea and land breezes | Land heating faster than the sea in the day, cooling faster at night | To do |
| Mountain and valley winds | Slopes heating and cooling | To do |
| Föhn / chinook (warm dry wind down a mountain) | Air losing its rain going up, warming coming down | To do |
| Katabatic wind (cold air falling off ice caps) | Dense cold air sliding downhill | To do |
| Monsoon (seasonal wind reversal) | Continents heating in summer | Partial: where they belong is on the new engine's map (tropical and subtropical land with a big continent behind it and ocean towards the equator); the seasonal rains themselves come with the weather model |
| Dust devil | Very hot ground, rising air | To do |
| Tornado, waterspout | Supercell thunderstorms | To do |
| Rain shadow (dry side of mountains) | Air dropping its rain on the windward side | Partial |

## 3. Clouds
| Element | How it arises | Status |
|---|---|---|
| Cumulus (fair-weather puffy clouds) | Warm bubbles of air rising | Partial (one cloud layer) |
| Stratus, overcast grey sheets | Moist air cooled slowly over a wide area | Partial |
| Cumulonimbus (thunderhead, anvil) | Strong rising air in a warm wet place | Partial (storms, no towering shape) |
| Cirrus, high ice clouds | Very high cold moist air, ahead of fronts | To do |
| Altocumulus, altostratus (middle clouds) | Moist air at middle heights | To do |
| Lenticular clouds over mountains | Wind flowing in waves over peaks | To do |
| Orographic clouds on peaks, cloud banks | Air forced up a slope | Partial |
| Contrail-like or volcanic ash clouds | Volcano eruptions | To do |

## 4. Falling water and ice
| Element | How it arises | Status |
|---|---|---|
| Drizzle, rain, downpour | Clouds holding more than they can | Now (one intensity range) |
| Showers (short, heavy, then sun) | Cumulus clouds passing | To do |
| Snow, flurries, blizzard | Precipitation below freezing; blizzard with strong wind | Partial (no blizzards) |
| Sleet, freezing rain, ice storm | Rain falling through a cold layer near the ground | To do (needs air layers) |
| Hail | Strong storm updrafts lifting drops again and again | To do |
| Graupel (soft hail) | Snow riming in cold showers | To do |
| Virga (rain that evaporates before landing) | Dry air under a cloud | To do |

## 5. Water at ground level
| Element | How it arises | Status |
|---|---|---|
| Fog: radiation fog in valleys | Clear calm nights, ground cooling | To do |
| Fog: sea fog, advection fog | Moist air over cold water | To do |
| Mist, haze | Damp air, dust, smoke | Partial (haze) |
| Dew | Night cooling below the dew point | To do |
| Frost, hoar frost, rime | Dew below freezing, fog freezing on surfaces | To do |
| Puddles, flooding, flash floods | Rain faster than the ground drinks | Partial (rain fills hollows) |
| Drought | Long spells without rain | To do |
| Snowpack, avalanches | Snow building up on slopes | Partial (snow, no avalanches) |

## 6. Storms and extremes
| Element | How it arises | Status |
|---|---|---|
| Thunderstorm, lightning, thunder | Charge building in cumulonimbus | Partial (lightning, no thunder sound) |
| Supercell | A rotating thunderstorm | To do |
| Squall line | Storms along a cold front | To do |
| Tropical cyclone / hurricane / typhoon | Warm sea water above about 26 °C, spinning from the rotation | Partial: born over wide warm oceans at 6-24° and tracking onto coasts up to about 40°; the belt is on the new engine's map, the storms themselves come with the weather model |
| Mid-latitude storm, depression | Fronts wrapping around a low | To do |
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
| Seasons | Axis tilt | Now |
| Wet and dry seasons in the tropics | Rain belt following the sun | Partial |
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