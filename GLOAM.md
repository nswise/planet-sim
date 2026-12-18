# GLOAM: the winds of magic

Gloam is the Choir's breath (LORE.md section 6). It leaks out of the ringed giant
Ithrax along its magnetic field, which the moon orbits inside, and comes down on
the ground as slow winds. This file describes the model (`src/engine/gloam.js`,
pure, node-tested in `tests/gloam.test.mjs`), its look (`src/engine/gloamfx.js`)
and the hooks into the rest of the engine.

## 1. Strength: 0..1 at any place and time

`gloamAt(pos, t, env)` returns `{ strength, dir, speed, surge, storm, field, pool, parts }`
(pos in metres from the moon's centre, t in game hours, as weatherhook's clock).
It sums these sources, multiplies by slow drifting noise and saturates softly
(`strength = 1 - exp(-1.3 x raw)`):

| Source | Weight | From |
|---|---|---|
| Base (everywhere, stale) | 0.10 | |
| Watched Hemisphere | 0.40 | smoothstep on the angle to +X (the sub-planetary point) |
| Under the Eye | 0.18 | Gaussian, about 20 degrees round +X |
| Trailing hemisphere (+Z) | 0.07 | corotating plasma overtakes the moon there, as on Io and Europa, whose trailing sides are darkened by it |
| Poles and aurora | 0.34 | an oval at 70 +- 9 degrees latitude where the field lines and aurora meet the ground, and the caps inside it; times (0.45 + 0.55 x the aurora's activity, `aurora.js activity()`) |
| Tidal corridors | 0.22 | `heat.js tidalProxy` (or the map's tidal heat from the weather), from 2.5 to 7 W/m2 |
| Geothermal vents | 0.35 | the map's vent layer and the dry-thermal vents (`geysermath.js findThermalVents`), falling off over about 320 m |
| Caves | 0.15 | Gloam pools in hollows; the effects pass `caveShade` from main.js |
| Aurora storms | +0.25 | when the activity passes 0.55 |
| The Wink | +0.45 (+0.25 on the Watched side) | `sky.js eclipseAt`: the blood-eclipse now, 60 % of it half an hour ago, 30 % an hour ago, so it lingers about an hour after the giant uncovers the sun |

Drifting noise: broad rivers about 500 km across that move over about 11 hours,
and pockets about 30 km across that slide past in under an hour (x0.45 to x1.6).
The same seed, place and time always give the same Gloam (`setGloamSeed`).

Typical values (seed Talveno, quiet sky): Far Side mid-latitudes 0.10-0.15,
Watched mid-latitudes 0.45-0.57, under the Eye on the equatorial corridor about
0.7, polar oval 0.3 (Far Side) to 0.6 (Watched), the Wink under the Eye 0.92.
"Pools" (`pool`, from 0.55 to 0.8) is where flames burn violet and compasses turn.

## 2. The Gloam wind

Gloam slides down the giant's field lines.

- **The field.** A dipole, B proportional to 3(m.r)r - m over r^3, centred on the
  giant at +X, 355,000 km away. Its moment points north (as Jupiter's and
  Saturn's do), tilted 9.6 degrees (Jupiter's tilt in Connerney's O6 model; the 2018 Juno
  model JRM09 gives about 10.3; Saturn's is under 0.06 degrees, which would make
  a dull wind), turning with
  the giant's day of 10 h 33 min (Saturn's, Mankovich et al. 2019 ring
  seismology). Seen from the locked moon it wobbles once per synodic period,
  1 / (1/10.55 h - 1/59.9 h) = 12.8 h (Io sees 13 h). With Saturn's equatorial
  surface field, 21,000 nT (Cassini), it is about 90-100 nT at the moon.
- **Its flow on the ground** (`fieldFlow`): the horizontal part of the field
  line, signed to run down the line, scaled by tanh(dip / 0.25). It runs away
  from the magnetic poles and fades out along the magnetic equator, which lies
  over the tidal corridors and wobbles with the tilt: the Gloam gathers there.
- **The plasma's drift.** The giant's corotating plasma overtakes the moon, so a
  steady drift runs along the ground towards -Z (the leading side), weight 0.35.
- **The ordinary wind** (`weatherState().here.u, v`) is added at 1/8 per m/s.
- **Speed**: 0.7 + 3 x strength + 0.3 x wind + 1.5 x surge m/s: slow ribbons,
  faster in a strong blow and in the Wink.

## 3. The look (`gloamfx.js`)

- **Palette**: pale bruised violet (0.64, 0.50, 0.95) and deep violet (0.40, 0.20,
  0.78), shading to sickly green-gold (0.80, 0.88, 0.36) where it runs thick.
- **Motes**: up to 3,000 additive glowing points in a thick disc about 30 m round
  the eye (a 64 m box that wraps and drifts with the Gloam wind; each mote has
  its own slow swirl and twinkle). How many show follows the strength.
- **Ribbons**: up to 24 translucent streamers, 24-64 m long and 0.7-3 m wide,
  from the ground to treetop height, sliding along the wind in slow meanders,
  twisting, with thin-film bands like oil on water held to the Gloam palette.
- **Screen**: above strength 0.6 a faint violet vignette, with a slight violet /
  green-gold fringe at the rim, breathing faster in the Wink (one vec4 uniform).
- **Brightness** (`gloamVisibility`): 15 % by day, full at night, in caves and in
  the Wink; it fades out between 150 m and 1.5 km above the ground.
- **Flames** (`fire.js`): where Gloam pools, wildfire flames go pale lilac at the
  root, violet, then a sickly green-gold as they die, and their light turns violet.
- **Compass** (`minimap.js`): a violet needle on the minimap's rim points north
  and drifts towards the Eye (the sub-planetary point) where Gloam pools,
  trembling in the Wink.
- The **Gloam effects** button in the panel hides motes, ribbons and tint (saved).

## 4. Using it: the Earth Rite, drawing, attention

- **Earth Rite** (key 5): its dig and fell multiplier is `riteMultiplier(s) =
  10 + 50 s`: x10-16 in thin Far Side Gloam, about x35 on the Watched Hemisphere,
  up to x56-60 in a Wink surge under the Eye (`digrates.js setRiteMultiplier`).
- **Drawing**: `drawGloam(amount)` (gloamfx.js), `window.__gloam.draw(amount)`,
  returns what was really drawn from a local pool: 30 units at strength 1,
  refilled in 45 s, smaller where Gloam is thin. The Earth Rite draws 0.25 units
  a second while it works; a drained pool weakens it to half the local strength.
- **Attention**: every unit drawn is heard by the Choir. The count is kept per
  planet (`localStorage planet-sim-gloam-<fp>`): unheard (< 10), a murmur, the
  hum, heard, the Eye turns (> 900). BODY: this is now the one Heard meter
  (heard.js, saved as `planet-sim-heard-<fp>`, the old key migrated) that the
  Cant feeds too; stages are cant.js choirStage (90 / 300 for the Hum and Heard).
  Its fade and effects: BODY.md.
- **HUD**: the violet Gloam meter under the dig bar shows the local strength,
  the pool (thin line), the Rite's multiplier and the attention.

## 5. Costs (measured in node)

- `gloamAt`: about 4 us a call (three eclipse look-ups and two noise samples).
- `GloamFx.update`, all of it (field every other frame, well, rite, flames,
  needle, uniforms; motes and ribbons move on the GPU): 7 us a frame on the
  main thread. GPU: 3,000 points and up to 2,300 triangles, all additive.

## 6. Not done yet

- Not seen in a browser: the shaders were checked only by reading them and the
  bundle builds.
- Still water does not show lagging reflections; the fog gets no violet cast.
- Gloam does not yet respond to terrain shape (it does not pour down valleys)
  or to the moon's own induced field (field lines draping round the moon).
- Other spells (speed, levitation, fire, wards) can call `drawGloam` but none exist.
