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

### SKY + WEATHER handoff contract (the pack's Agent 05)

This is written before the code, as the pack asks. Other specialists may rely on everything here. Units: hours of game time (`t`, counted from year 1, day 1, 0:00), metres, °C, m/s, mm/h, lux. "pos" is a position from the moon's centre in metres (doubles), the same frame as `main.js`'s `pos`.

**Frame and orbit (`src/engine/sky.js`, pure functions, no three.js).**
- Moon frame: +Y is the spin axis (north). +X points at the giant (the Watched Hemisphere's centre, longitude 0). Longitude = atan2(z, x).
- The moon is tidally locked and orbits in its own equator plane, so the giant hangs fixed in every Watched sky. It never rises or sets, and it is never seen from the Far Side.
- Seasons (`TILT_DEG` 26.7, a declared departure) come from the giant's own lean against its path round the star, as with a ringed giant of our own system. The sun's declination swings ±26.7° over the 145-day year.
- One day is `DAY_HOURS` = 60.35 h. At hour h, the sun's hour angle puts it overhead at longitude 0 at h = DAY_HOURS / 2 (the same as `sunAt()` in main.js).
- `sunDir(t, out)`: a unit vector to the sun, season included.
- `giantDir(pos, out)`: a unit vector to the giant's centre, as seen from pos (topocentric).
- `giantAngRadius(pos)`: the giant's angular radius in radians (0.165 rad = 9.45°).
- `sunAngRadius`: 0.00466 rad.
- `giantPhase(t)`: the lit fraction of the giant's face seen from the moon, 0..1. It is full at Watched midnight and new at Watched noon.
- `eclipseAt(pos, t)`: the fraction of the sun's disc hidden by the giant, 0..1. This is the true overlap of two discs as seen from pos.
  - Eclipses fall at Watched-side local noon, when the giant stands between the sun and the moon (not at midnight).
  - Each lasts about 3.1 h, with smooth ingress and egress.
  - With the 26.7° tilt they only happen while the sun is within about 9.7° of the moon's equator plane: two "eclipse seasons" of about 17 days around each equinox, one eclipse per cycle. With `TILT_DEG = 0` there is one every cycle, as the pack says.
- `eclipseGlobal(t)`: the same, seen from the moon's centre. The weather model uses it.
- `ringState(t)`: `{ n: [x, y, z], open }`. The ring plane's normal, and its opening angle in radians (±12° once per orbit, `ORBIT_HOURS` = 59.94 h).
- `lightAt(pos, t)`: `{ sunLux, giantLux, sunUp, giantUp, watched }`.
  - `giantLux` is about 1,350 at full phase, overhead.
  - `watched` is 0..1: how high the giant stands in this sky.

**Weather and environment queries (`src/engine/weatherhook.js`).**
- `sampleLocalEnvironment(pos)` (also `window.__env(pos)`). It has no side effects and returns:
  ```
  { t, lat, lon,
    temperature,                 // °C, air near the ground at that height
    wind: { u, v, speed, gust, fromDeg },   // m/s, u east, v north
    precip: { type: 'none'|'rain'|'snow'|'sleet'|'ash', rate },   // mm/h; ash in mm/h of fall
    visibility,                  // m
    cloud: { low, cumulus, mid, high },     // 0..1
    pressure,                    // hPa
    waveHeight,                  // m, significant wave height on open water (0 on land)
    tideLevel,                   // m, water level offset from mean sea level: tide + storm surge
    aurora,                      // 0..1
    eclipse,                     // 0..1 of the sun hidden
    giantPhase, watched, sunLux, giantLux,
    eclipseCoolingC,             // °C an eclipse takes off the air here now (lagged; 0 outside eclipses)
    geothermalWm2, geothermalC,  // tidal heat from below (W/m2) and the warming it gives (°C)
    giantHeatWm2, giantHeatC }   // the giant's infrared + absorbed giantlight (W/m2, 0 on the Far Side), and °C
  ```
- `onEnvironmentEvent(type, fn)` returns an unsubscribe function. Each `fn(ev)` gets `{ type, phase, t, lat, lon, ... }`:
  - `'eclipse'`: phases `start`, `total`, `end`;
  - `'cyclone'`: phases `born`, `landfall`, `died`, with `name` and `v` (m/s);
  - `'seismic'`: phase `quake`, with magnitude `mag`;
  - `'volcanic'`: phases `erupt` and `end`, with `vei`, and ash while it erupts.
  - Events are driven by the seed's map (quake and volcano belts) and the clock. The same seed and time give the same events.

**Tides (`src/engine/tides.js`).**
- `class Tides(map, R)`: built once per world map (about 0.3 s, in slices).
- `tides.level(x, y, z, t)`: metres, at a unit direction. It is the open-ocean tide times the local amplification, with its phase lag.
  - Open ocean: ±1.5 m (3 m range). The giant's fixed bulge breathes once per orbit (the orbit is slightly eccentric) and rocks east-west.
  - Amplification: shoaling over the shelf (Green's law), funnelling in bays, and quarter-wave resonance of each gulf, from its length and depth.
- `tides.surge(x, y, z, weather)`: storm surge in metres. It is the inverse barometer (1 cm per hPa) plus wind set-up across the shelf from the onshore wind.
- **For the voxel specialist's water displacement hook:** call `waterOffset(x, y, z)` (exported from weatherhook.js). It gives tide + surge in metres, for a unit direction, at the current game time. It returns 0 before the map is ready.

**Drawing (sky.js, giant.js, aurora.js, clouds.js, precip.js).**
- All of these are camera-centred domes or shells. Nothing in float32 lies more than 100 km from the camera, except the cloud shells, which are positioned relative to the camera like the terrain.
- Render orders:
  - sky dome (look's) −1000;
  - stars −999.5 (starfield.js, additive, no depth test);
  - giant −999 (opaque pass, blended, no depth test: terrain covers it);
  - aurora 10 (transparent pass, depth-tested against terrain near the ground);
  - ringfall meteor streaks 11 (ringfall.js, depth-tested);
  - clouds 20–22;
  - rain and snow after.
- Exposure: the look specialist owns it (`atmosphere.d[0]`). The giant and aurora domes apply the same grade as the sky dome. Their light levels are physical, on the "sun = 3.0" scale.
- The giant's look (the Eye of Ithrax, churning bands, deep lightning, the bone rings, the Wink, stars, ringfall), its lore links, its quality knob and its cost: see **GIANT.md**.
- The look block in main.js already lights the giant and the eclipse from `sunDir` near +X. That matches this geometry to within 0.6° of parallax. For the exact disc overlap, read `window.__sky().eclipse`.

### Heat from outside the sun (`src/engine/heat.js`)

Three small heat terms on top of the sunshine. They are pure functions in `heat.js` (no three.js; node tests in `tests/weather-heat.test.mjs`). The global grid (`weather.js`) applies them per cell. The local sampler (`WeatherModel.local`, and so `sampleLocalEnvironment`) recomputes them exactly at the place, with the topocentric `eclipseAt`.

1. **Blood-eclipse cooling.** While the giant hides the sun, the ground under the shadow loses its sunshine. The response lags: R(t) = ∫ eclipse(t−s)·e^(−s/τ) ds/τ, with τ = 0.75 h for land and 2.5 h for the sea.
   - At full darkness, with the sun overhead, it takes off 8 °C on dry land, 3 °C on damp land and 1 °C at sea. Cloud reduces it by up to 60%, and it scales with √(sine of the sun's height).
   - A 3.1 h eclipse cools dry land by about 5–6 °C at its end. The land recovers within about 2 h, the sea over about 8 h.
   - The chilled air raises the pressure (+0.35 hPa per °C) and makes gusts (`eclipseGust`).
2. **The giant's glow.** This applies only on the Watched Hemisphere. It is weighted by the sine of the giant's height times the part of its disc above the horizon, and it is 0 on the Far Side.
   - Infrared: 1.5 W/m² with the giant overhead, steady.
   - Reflected giantlight: 1,350 lux × the phase law ÷ 100 lm/W × 0.7 absorbed. That is about 9.5 W/m² at full phase, which comes at Watched midnight, and near 0 at Watched noon.
   - The warming is 0.2 °C per W/m². The reflected part is damped over the sea like the daily swing. Watched nights at the sub-giant point are about 2 °C warmer than Far Side nights.
3. **Tidal heat from below.** The heat flux is read from the map's `tidal` layer (W/m²) when the map has one; `tidalHeat` or `heat` are also accepted. Without one, an analytic proxy is used:
   - e^(−|lat|/16°) + e^(−θ₊ₓ/32°) + e^(−θ₋ₓ/32°), where θ is the angle from each bulge, scaled to an area mean of exactly 2.0 W/m² (`TIDAL_HEAT_W_M2`).
   - That gives about 8 W/m² at the bulges, 4.5 on the equator between them, and 0.5 at the poles.
   - The air warms by 0.25 °C per W/m² above the 2.0 mean, which is already part of the base climate. That is about 1.5 °C at the bulges. A `vent` layer (0..1), if the map has one, adds up to 3 °C.
   - Hot ground and vents also make steam fog (`steamFog`, strongest in cold, calm air) and let less snow lie (`snowKeep`).

**Gloam, the winds of magic** (`src/engine/gloam.js`, `gloamfx.js`, GLOAM.md). A field of its own on top of the weather: strongest on the Watched Hemisphere, under the aurora near the poles, over the tidal corridors and vents, and in the Wink (the blood-eclipse); it flows down the giant's tilted dipole field lines (wobbling every 12.8 h), plus the plasma's drift and the ordinary wind here (`weatherState().here.u, v`). Read it with `gloamAt(pos, t)`.

**The spin.** The moon turns once per orbit, so its sidereal period is `ORBIT_HOURS` = 59.9 h (not the 60.35 h solar day, and not Earth's 24 h). This gives Ω = 2π/(59.9 h) = 2.91×10⁻⁵ s⁻¹, and f = 2Ω sin(lat) is 0.40 of Earth's (`coriolisF`).
- The low wind's angle across the isobars is now atan(r/|f|). The friction rates r are Earth-calibrated: 20° at sea and 35° on land at 45° on Earth. Here the angle is about 42° at sea and 60° on land at 45°, and the wind blows straight down the gradient at the equator. Before this change, the angles were fixed latitude ramps tuned to Earth.
- Wind speeds stay as tuned, because the pressure belts are set in hPa for Earth-like winds.
- The typhoon code, the thermal-wind latitudes (14–32°) and the typhoon birth belt (6–24°) are unchanged. On a 60 h spin, cyclogenesis would physically need roughly |lat| > 12°.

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
| Puddles, flooding, flash floods | Rain faster than the ground drinks | Partial: puddles yes (puddles.js, puddlemath.js): within 24 m of you the real hollows of the ground, dug pits included, are found on a 1 m grid by depression filling and fill with rain and their catchment's runoff to the rim and no higher (the rest spills on); they drain by infiltration by soil (Rawls et al. 1982 saturated conductivity: clay 0.6 mm/h, silt loam 6.8, sand 210, gravel ~500) and evaporation (~0.03 + 0.012·T mm/h, sun and wind raise it: 3-6 mm on a warm sunny day). Beyond 24 m the noise puddles stay. No flooding or flash floods yet |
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
| Wildfire weather | Heat, drought, wind | Yes, near you (fire.js, firemath.js): K lights plants or ground; dry lightning in thunderstorms (~0.1 cloud-to-ground flashes per km² a minute under a storm, a fire in dry fuel from ~1 in 7 strikes, almost never in rain). Spread cell to cell by Rothermel (1972) with Anderson's (1982) fuel models: grass ~0.1 km/h in still air, 2-10 km/h before a 10-15 m/s wind; litter under trees 15-200 m/h; grass under open trees 0.2-1 km/h; crown fire ~1 km/h at 10 m/s; faster upslope; fuel moisture from temperature and humidity (Simard 1968), ground wetness and rain, with each fuel's moisture of extinction (grass 12%, litter 25-30%); rain puts it out. Burnt trees stay as charred snags, burnt ground dark (kept per planet). Within 250 m of you; no regrowth yet |

## 7. Light and sky effects
| Element | How it arises | Status |
|---|---|---|
| Blue sky, red sunrise and sunset, twilight | Sunlight scattering in the air | Now |
| Rainbow, double rainbow | Sun behind you, rain in front | To do |
| Halo, sun dogs | Sunlight through ice crystals in cirrus | To do |
| Crepuscular rays (sunbeams through clouds) | Light and shadow in hazy air | To do |
| Aurora | The star's wind meeting the magnetic field near the poles. The gas giant's huge magnetic field would make this moon's aurorae strong and frequent | To do |
| Fog bow, glory | Light in fog droplets | To do |
| Eclipse darkness behind the giant | Our moon passing into the giant's shadow | Now (only here, not on Earth): the Wink, a thick red-amber limb, stars out, the land in deep red dimness (GIANT.md) |
| Stars | The night sky; they turn once per sidereal rotation (59.9 h) | Now (GIANT.md) |
| Meteors (ringfall) | Debris from the rings; showers in the Wink and aurora storms | Now, as streaks with an event hook; no impacts yet (GIANT.md) |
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