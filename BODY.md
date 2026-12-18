# BODY: the body in Survival, and the one Heard meter

Step 1 of the roadmap. Code: `src/engine/heard.js` (the meter, pure),
`src/engine/bodymath.js` (the body's rules, pure), `src/engine/body.js` (the
browser side). Tests: `tests/heard.test.mjs`, `tests/body.test.mjs`.

## Heard: the Choir's attention (both modes)

One number, saved per planet (`localStorage planet-sim-heard-<fp>`), fed by:
- **the Cant**: each Verse adds its compiled Audibility (cantfx.js writes
  `gloamFx.heard`, now an alias of the meter; the Verse's Gloam cost is drawn
  quietly so it is not counted twice);
- **the Gloam rites**: each unit drawn from the well adds 1 (`GloamWell.attention`
  is an alias too). The old `planet-sim-gloam-<fp>` attention is migrated once
  and still written, so older builds read something sensible.

| Rule | Number |
| --- | --- |
| Fade towards the floor (0), real time | half-life 6 h in the open, 3 h under a roof or in a cave, 1.5 h within 6 m of a fire pit/hearth or under the Hearth-Ward idiom |
| The Wink (blood-eclipse redness, or the Gloam's Wink surge), open sky only | +120 at once (eases in over ~10 min, out over ~30 min), +20 kept per hour, x0.5..1 by the Eye's gaze (0 under the Blind Pupil) |
| Hemisphere | x2.0 Watched, x0.15 Far Side (CANT.md) |
| The fade never takes away what the Wink adds now | total = kept + Wink |

Stages are `cant.js choirStage` everywhere (gloam.js `attentionWord` now uses it):
Unheard < 10 <= A Murmur < 90 <= The Hum < 300 <= Heard < 900 <= The Eye Turns.

| Stage | Effects (`heard.js STAGE_EFFECTS`) |
| --- | --- |
| A Murmur | quiet whispers every 45-90 s (Soundscape, obeys mute); compass needle drifts towards the Eye |
| The Hum | whispers every 25-55 s, darker vignette with a faint violet fringe (gloamfx screen pass), rest gives 55 % |
| Heard | the Eye turns to track you (giantlook `setGazeBias` 0.6, eased over ~20 s); the horrors may spawn near you (gloamFx.last.heard 0.5-0.6, creaturemath's > 0.25 / > 0.45 gates); rest gives 35 % |
| The Eye Turns | all of it stronger (gaze 0.92, vignette 0.7, whispers every 7-16 s), rest gives 15 %; in Survival -8 Warmth and -4 Health per game hour while it lasts |

## The body (Survival only; Creative shows and costs nothing)

Five bars, 0-100: **Health**, **Warmth** (core temperature 35-37 C), **Wet**
(clothing), **Fatigue**, **Hunger** (100 = fed). Stepped in game time
(`dt * timeScale`, x1440 while resting); frozen while flying.

- **Heat balance** (W): metabolism + shivering + a fire's radiant heat - dry
  loss through clothing and the air film - breathing - evaporation from wet
  clothes; in water, loss through the body's tissue straight to the water.
  75 kg, 1.9 m2, 260 kJ per K of core. Clothing 1.8 clo, wet keeps 40 %.
  Air film: convection 8.3 v^0.6 (ASHRAE) + radiation 4.7 W/m2K. Water: tissue
  0.10 m2K/W still, 0.05 swimming (~2.5 C/h in 10 C water). Shivering up to
  330 W from a core of 36.6 C, less when working hard, tired or hungry; it
  tires you. Surplus heat is sweated away (no overheating yet).
- **Air** from the weather here (`weatherState().here`: T, rain mm/h, snow,
  wind); caves pull towards the yearly mean; shelter (roof or cave) cuts wind
  and rain; wind at body height = 0.65 x the 10 m wind. Fallback before the
  weather is ready: yearly mean by latitude + season + lapse rate + day/night.
- **Wind chill** for the HUD and the numb-hands warning: the 2001 JAG/TI index.
- **Wet**: rain 0.15 per h per mm/h under the open sky (snow x0.3); swimming
  soaks you in seconds. Dries 0.12/h x (1 + wind/3) x warmth, not in the rain;
  a fire adds 3 x q/300 per h (a fire pit at 1.5 m: q = 212 W/m2, dry in ~30 min).
- **Fire**: placed fire pits/hearths/forges radiate 6 kW (20 kW fire, 30 %
  radiant), wildfire cells 25 kW, as P/(4 pi d^2), 0.6 m2 facing; standing in a
  pit or within 1.4 m of a burning cell burns 12 Health/s.
- **Metabolism**: walking Pandolf (1977) with the pack's mass as load, speed and
  grade scaled by g/9.81; running ACSM; swimming 7 met, digging 6, felling 6.3,
  standing 1.3, sleeping 0.95 (Compendium of Physical Activities).
- **Fatigue** (per h) = (M - 150 W)/20; -2/h more when below 150 W; resting
  -12.5/h x the stage's restMul (8 h restores all). Walking unloaded ~9/h,
  with 35 kg ~15/h, running ~50/h.
- **Hunger**: 100 points = 8,000 kcal; it burns the resting rate plus half the
  extra work: ~30 points per Earth day at rest. Below 10 it hurts (up to 1/h).
- **Foods** (pack kind 'food', Eat buttons under the pack list, I): trail
  ration 3,600 kcal/kg (0.5 kg portions; two at the Survival start), wild
  berries 570, mushrooms 300 (raw counts half), roast mushrooms 360 (crafting
  by a fire), hazelnuts 6,300.
- **Health**: falls 100 x ((v - 12)/10)^1.4 for landings faster than 12 m/s
  (a 9 m drop on the moon), 100 at 22 m/s; none into water, after flying, or
  for 4 s after a load, wake or teleport. Hypothermia 10/h per K under 35 C;
  burning; severe hunger; the Eye Turns. Back +2/h when warm (> 36.5 C), fed
  (> 30) and rested (< 70 fatigue), +6/h resting by a fire.
- **Warnings** (toasts, once each with hysteresis): soaked, numb hands,
  shivering, the cold in your bones, hungry, starving, worn out, burning, badly hurt.

## The Cant costs the body (CANT.md "Costs and Discovery")

Each spoken Verse in Survival takes heat out of the core and adds Fatigue
(`cantcost.js verseBodyCost / payVerseCost`, paid through `cant.bodyCost`, set
by body.js): units = Gloam cost x (1 + ln(1 + loudness)); 0.25 kJ of core heat
and 1.1 kJ of work (72 kJ per Fatigue point) per unit. A starter verse -0.013 C
and +0.2 Fatigue; Star-Call -0.38 C and +6. The Cant never takes the core below
35.0 C nor Fatigue past 100; what the body cannot pay weakens the Verse (down to
a quarter), with a toast. Creative costs nothing.

## E: pile, rest, forage (after doors and stone pickup; no new key)

`survival.pickup` is wrapped: a door (main.js) first, then a stone you look at,
then (Survival only):
1. **a dropped pile** within 2.5 m: you gather it back;
2. **a fire pit or hearth** within 3.5 m: **rest**. 8 game hours pass in ~20 s
   (main.js adds `body.timeSkip` to the clock only while resting; the engine's
   real-time default is unchanged). Ends when you move, press E, are hurt, or
   after 8 h. Sets where you wake. Restless at The Hum and up;
3. **forage** (~25 m spots, 3 finds each, one grows back per local day): dead
   wood under trees (0.8-1.4 kg timber), berries in the warm season, mushrooms
   under trees in damp weather, hazelnuts under oak/beech/maple/birch/willow.

## Collapse (no permadeath)

At 0 Health the screen fades; you wake at the last fire you rested by (or where
you began Survival on this planet) with 35 Health. Half of every material in the
pack (not focuses or gear) lies in a pile where you fell, marked by an amber
cone and beam, its distance shown on the panel; up to 4 piles are kept, saved
per planet (`planet-sim-body-<fp>`).

## The kit

- **Survival**: bare hands and the Stone Pickaxe (+ two trail rations, once per
  planet). Tools crafted in Survival stay in the Survival kit.
- **Creative**: the full kit as before; `#kit=all` still works in both modes.
- New recipes (crafting.js): Stone Axe (1.5 kg stone + 0.8 kg timber, cold
  work, 15 min; fells and bucks at x0.35), Wooden Spade (2.5 kg timber, fire-
  hardened by a fire, 20 min; digs loose ground at x0.55 of the iron shovel,
  no rock), Earth Rite (0.5 kg stone + 50 g blood amber), Roast mushrooms.
  Keys 2 and 4 take the spade and stone axe when the iron ones are not owned.
  The iron axe and shovel stay as before (iron from the bloomery).

## Hooks

- body.js `CANT COSTS hook`: sets `cant.bodyCost` (Survival only).
- main.js (4 lines marked `BODY hook`): the import; `installBody(...)` after
  the Survival install; `hour += body.timeSkip(dt, timeScale)` after the clock
  step; `body.update({...})` after `cant.update`.
- world.html: one marked block of CSS and four divs (`bodyHud`, `bodyToast`,
  `bodyPrompt`, `bodyFade`), hidden with the HUD (H) by `#panel.hudHidden ~`.
- gloam.js (`GloamWell` reads/writes the meter, `attentionWord` = choirStage),
  gloamfx.js (`heard` alias, `last.heard`, drift and vignette by stage),
  cantfx.js (the quiet draw), giantlook.js (`setGazeBias`), digrates.js /
  harvestmath.js / digging2.js (the basic tools), crafting.js (recipes).
- Debug: `__body` (state, run, eat(id), toast).

## Cost

`body.update`: ~0.004 ms a frame in node (30 placed objects; includes the 4 Hz
scan of fire pits and burning cells). Not measured in a browser.
