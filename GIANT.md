# GIANT: how Ithrax looks

The ringed giant in the Watched sky, its rings, the Wink (blood-eclipse), the stars
and ringfall. The story is in LORE.md (sections 2, 3 and 5); the sky's clockwork
(orbit, phases, eclipses, ring rocking) is in WEATHER.md, "SKY + WEATHER handoff
contract", and is unchanged.

Files:
- `src/engine/giant.js`: the giant dome's shader, `Giant` (also owns the stars and
  ringfall), and `winkGround()` for main.js.
- `src/engine/giantlook.js`: plain numbers, no three.js, tested in node
  (`tests/giant.test.mjs`): the Eye's place, the Wink's lids, the pupil, the flow
  clocks, the deep shapes, the Wink's ground light, ringfall, the star catalogue.
- `src/engine/starfield.js`: the stars. `src/engine/ringfall.js`: meteor streaks and
  the ringfall event hook.
- main.js: two marked lines (`// GIANT hook`), an import and one call after the
  look block sets `giantLight` and `hemi`.

No keys. No textures: everything is procedural.

## The look

Art direction: no calm beige bands. Bruised charcoal, deep ochre, abyssal indigo.
Blood-red only in the Eye and at the eclipse limb.

**Bands.** Dark, turbulent bands: the cloud field is domain-warped (a first fractal
noise warps the coordinates of a second), so the bands fold into curls; the troughs
of the field are deeply shadowed, the crests dull ochre. Indigo-black storm cores.

**Churn.** The jets shear the cloud along latitude. Sampled at one time, after days of
game time that shear smears any texture into pixel noise (by my arithmetic the old
shader did this already at the default start, day 30: at t = 1,750 h the longitude
shift changed by about 5 radians from one pixel row to the next). So the field is drawn
twice, as two flow layers each advected for at most 30 game minutes and cross-faded
(each fades out before it restarts with a new seed; the blend keeps its contrast).
Storm spin is bounded the same way. Speed: 0.02 rad of the giant's longitude per game
minute for a jet of unit strength (`CHURN`), so the churn reads within minutes in
real time. That is a stylised speed, about 125 times Jupiter's fastest jets (about
150 m/s), which from 355,000 km would not move visibly in an hour. Everything runs on
game time, so time acceleration speeds it up with the rest of the sky.

**Storms.** Five large storm eyes (0.07-0.11 giant radii) drifting in longitude, and
two chains of 20 small shadowed vortices (von Karman streets: alternately a little
north and south, turning in turn) along the dark belts at about +19 and -30 degrees.

**The Eye of Ithrax** (LORE.md section 2). One storm, larger and blacker: radius 0.17
giant radii (about 20,000 km across, 3.2 degrees of sky; Jupiter's Great Red Spot is
16,000 km long today and was about 40,000 km in the 1880s). From outside in: the bands
wound into a slow spiral round it, a shadowed collar, a deep red-ochre iris of churning
cloud in rings with radial fibres (25% of the band colour shows through, so it reads
as a storm first), and a black pupil with a ragged cloud edge. The pupil breathes over
a few minutes, now and then dilates for about a minute, and in the two hours before a
Wink opens wide (24-50% of the Eye's radius). On the night side a dull ember glows deep
in the iris.
- It faces the moon most of the time: its longitude is the sub-moon meridian plus a
  wander (`eyeOffset`): within 25 degrees about 80% of the time (median
  6 degrees), now and then out to about 60 degrees for a couple of weeks, always back.
  It sits at 11 degrees south, so as the rings rock (12 degrees) it rides a little
  above and below the disc's centre.
- `eyeGaze(t)` (0..1, how squarely it faces the moon) is a hook for gameplay: the lore
  says tides, quakes and Gloam rise when it does. Nothing uses it yet.

**Deep lightning** (Oumbra, LORE.md section 3). Three clusters at a time (two on low
quality), each living 9 s of real time: flashes on a 7 Hz beat at a random latitude,
crawling along the band at about 0.011 rad/s, each lighting a glow some 5,000 km wide
round a bright core, brighter where the cloud is thick. Bright on the night side,
faint (about a fifth) by day. The old faint flicker over the whole night side stays.

**The deep.** Now and then (`deepShapeVisibility`, roughly a sixth of the time, in spells of hours) huge
dark shapes move under the upper haze: a deeper layer (a sphere at 0.975 radii, so it
sits slightly offset from the cloud tops) with large, slow noise moving round a 6-hour
circle. They show where the upper cloud is thin and, on the night side, as
silhouettes against the deep glow and the lightning. Only hinted.

**Night side.** A faint sickly olive glow from the deep, breathing slowly, plus the
lightning and the Eye's ember.

**Rings: Ossuar's bones** (LORE.md section 5). About 120 ringlets, each with its own
thickness and an ash-to-bone tint; five gaps with sharp edges (the great gap and four
narrow ones); clumps in each ringlet, turning rigidly at a Kepler-like rate (inner
ringlets faster), so they never smear; dark radial spokes in the middle rings that
turn with the giant's field (10.5 h, like Saturn's 10.6 h) and come and go over a
few hours of game time. A faint dusty glow of the giant's own light, stronger near the
giant, and sunlight scattered forward by the dust when you look near the sun: in the
Wink, with the sun behind the giant, the rings glow round the black disc.

**The Wink** (blood-eclipse, LORE.md section 2).
- A thick red-amber limb: amber at the edge, blood-red further out (nearly twice as wide
  as before, with a longer outer tail), broken by clouds in the limb.
- The Eye closes: cloud lids slide over it from north and south during the first 25
  minutes of the eclipse and open over its last 25 (`winkLid`; shorter ramps in a
  short, grazing eclipse); a thin crease of cloud marks the lids' edge.
- On the ground (main.js GIANT hook, `winkGround`): giantshine and sky light fall to a
  deep red dimness, about 0.003 + 0.004 on the "sun = 3.0" scale (some 230 lux in all,
  a thousandth of daylight). The Moon in a total lunar eclipse gets roughly 1e-4 to
  1e-5 of sunlight; we keep a little more so the land stays readable once the eye has
  adapted (main.js lets exposure rise up to 14 times under the giant). The look
  code's own eclipse red sky and grade are unchanged.
- The stars come out.
- Ringfall: a shower of meteors.

**Stars** (`starfield.js`). 5,000 stars over the whole sky, magnitudes drawn so that
N(brighter than m) grows as 10^(0.48 m): about 20 brighter than magnitude 1 (the real
sky: about 22). They turn once per sidereal rotation (59.9 h, ORBIT_HOURS), in the same
sense as the sun. Not by day; out in the Wink and in space; best on the Far Side;
dimmed under a full giant (giantshine like a bright moonlit night); fainter and
twinkling near the horizon; hidden under water, behind the giant and its rings and
below the ground. A slight blue-to-orange tint per star.

**Ringfall** (`ringfall.js`). Meteors streak across the sky away from a point on the
rings (their radiant), 0.4-1.6 s each, 4-20 degrees long. Rates (`ringfallRate`): 6 an
hour as background (a dark sky on Earth shows some 5-10 sporadic meteors an hour), up
to 4 a minute in the Wink, up to 1.5 a minute more in strong aurora storms. Mostly
iron-orange; about one in eight is "wrong": duller, red-violet. At most 16 at once.

## The hook for real ringfall impacts

```js
import { onRingfall, ringfallRecent } from './ringfall.js';
const stop = onRingfall((ev) => { /* ev.reachesGround, ev.impact = { lat, lon }, ev.massKg */ });
```
Every meteor fires an event as it starts: `{ type: 'ringfall', t (game hours), realT (s),
radiant: [x, y, z] (moon frame, unit, from the observer), reachesGround, impact, massKg,
odd }`. About 6% reach the ground: they carry an impact place on the Watched Hemisphere
within 35 degrees of the equator (the ring plane) and a mass from a power law
(dN/dm ~ m^-2, 0.05-80 kg; median about 0.1 kg). `ringfallRecent` (and
`window.__ringfall()`) keep the last 30. Meteors are deterministic per real second and
seed (`meteorAt`). Nothing makes craters or star-iron yet; the impact places are
global, not near the player.

## Cost

Main thread: `Giant.update()` (the giant's uniforms, the Eye, the stars and ringfall)
measured in node over 20,000 frames of a Wink with ringfall: 0.003 ms a frame on
average. `window.__giantCost()` gives the last frame's time in the browser.

GPU, per pixel of the giant's disc (value noise `vn` = 8 hashes):

| Quality | Octaves | Disc pixel | Eye pixel (extra) | Ring pixel |
|---|---|---|---|---|
| 2 high (default) | 5 | 18 vn (two layers of a 4- and a 5-octave fbm) + 2 vn deep + ~30 hashes lightning | 8 vn | 2 vn + 4 hashes |
| 1 medium | 4 | 14 vn + 2 + ~30 hashes | 6 vn | same |
| 0 low | 3 | 10 vn + 2 + ~20 hashes (two lightning clusters) | 4 vn | same |

For comparison the old shader used about 10 vn per disc pixel. At 1080p with the 65
degree camera the disc covers about 77,000 pixels and the rings about 50,000 more (when
they are open), so about 200 hashes x 77,000 pixels at high quality: a small fraction
of a millisecond on the target RTX 4060 Ti by arithmetic. Not measured on a GPU (no
browser here). Everything outside the giant and its rings is discarded after one dot
product.

Quality knob: `#giantq=0`, `1` or `2` in the address, or `window.__giantQuality(q)`.

## Not seen on screen

This was written without a browser or a GPU: the shaders have not been compiled or
looked at. The GLSL was checked by hand and by a script (braces, declarations), the
JavaScript by the node tests, the module check and the bundle build. Things to look at
first: that the shader compiles (WebGL2); the Eye's size and darkness against the
bands; whether the iris reads as a storm first; the churn speed at time scale 1; the
lightning's brightness on the night side; the lids in a Wink (`#day=` near an
equinox, or wait for the HUD's "next blood-eclipse"); the stars' brightness on the Far
Side and in the Wink; the meteors' width and brightness.
