# MUSIC: the score of Talveno

An original score, composed as data and synthesised live in the browser with
WebAudio. No recordings and no samples, so it is licence-free (CREDITS.md).
It plays under the soundscape's master gain, so **U** mutes it with everything
else. No new key.

## Files

| File | What it does | Browser? |
|---|---|---|
| `src/engine/musictheory.js` | Modes (Aeolian, Phrygian, Locrian), degree to pitch, the Nail theme, the phrase notation, a seeded random generator | no (tested) |
| `src/engine/musicscore.js` | Every cue written as data, and the passage builder that turns a cue into timed notes | no (tested) |
| `src/engine/musicsched.js` | Look-ahead scheduler (`Sequencer`), cue choice from game state (`chooseCue`, `CueDirector`), equal-power crossfades, the voice cap | no (tested) |
| `src/engine/musicdsp.js` | Sample-level pieces made once: the reverb's impulse response, Karplus-Strong strings, bell partials, vowel formants | no (tested) |
| `src/engine/musicsynth.js` | The instruments and the mixing graph in WebAudio | yes |
| `src/engine/music.js` | Owns the cues, decks and crossfades, reads the game, the public API, `installMusic` | yes (tested with a stand-in AudioContext) |
| `tests/music.test.mjs` | 22 tests: scheduler timing, phrase and theme data in their modes, cue choice, crossfade curves, the engine end to end | |

## What plays when

| Cue | When | Mode, key, tempo | Character |
|---|---|---|---|
| `title` | the title screen (front end calls it) | D Aeolian, 56 bpm, 150 s, loops | Saal's bell under a drone; the Nail theme on the glass lead; the Choir in Phrygian; the theme high with soft drums; coda on a lone string |
| `intro` | the intro (front end) | D Aeolian, 60 s, once | bell and drone, the theme bowed, the Choir rising; ends in silence |
| `explore` | the Watched side by day | D Aeolian, 60 bpm | slow open pads, string and glass phrases, long rests |
| `night` | the Watched side at night, under giantshine | A Aeolian, 50 bpm | high glass and bells, longer rests |
| `farside` | the Far Side (out of Ithrax's sight) | C Phrygian, 44 bpm | sparse and low, no Choir (it cannot see you there) |
| `dungeon` | caves and dungeons (`caveShade`) | E Phrygian, 48 bpm | low drone, drips of string and bell |
| `wink` | the Wink, the blood eclipse | D Locrian, 54 bpm | dread swell: diminished pads growing through each passage, the Choir always singing, a heartbeat drum, the theme with its tritone |
| `combat` | hostile creatures near and fighting | E Phrygian, 96 bpm | low string ostinato; taiko-like drums on their own layer that rise over 1.5 s and fall over 9 s after the last hostile creature |
| `victory` | a sting (front end or a quest calls it) | D Aeolian, ~10 s, once | the theme lifted to the octave on a major chord, then whatever played before comes back |

**The Nail theme** (`NAIL_THEME`, degrees `0 2 1 4 -7`): up a third, a step
back, up to the fifth, then driven down an octave, like a nail struck home.
It returns in every cue, recoloured by the cue's mode: in Phrygian the step is
a flat second, in Locrian the fifth becomes the tritone, which is how the
Choir hears it. Beds state it at least every 1 to 4 passages (`theme.maxGap`).

**Silence matters.** Explore beds play a passage of 32 to 44 s, then usually
rest 8 to 45 s (`rest`, `restProb`); about a third of the time is silence. Combat
never rests.

**The Heard meter** adds Choir voices as it rises (heard.js `choirStage`
tier 0 to 4): none when Unheard, a held fifth at A Murmur, full triads from The
Hum, and from Heard on a flattened fifth (the tritone) under every chord,
whatever the cue's mode. The Far Side has no Choir; the Wink always has it.

### Cue choice (automatic)

Read four times a second, each guarded: the up vector (Watched share,
heard.js `watchedShare`), the sun's height (`sunDot`), the Wink's red
(`eclipseRed`), all from `livingWorld.update`'s arguments; `caveShade` from
`soundscape.update`; hostile creatures within 60 m whose weapons state says
hostile (`a.wpn.hostileUntil`) or whose mind is attacking; the Heard meter.

Priority: combat > the Wink (not seen from a cave) > dungeon > Far Side >
night > day. Thresholds have hysteresis (entering and leaving differ) so an
edge does not flap; a new bed must be wanted for 3 s and the old one must have
played 8 s; combat comes within 0.4 s, the Wink within 1.5 s. Crossfades are
equal-power (cos/sin): 1.5 s into combat, 3 s into the Wink, 5 s out of
combat, 6 s between beds.

## API (front end, quests, console)

```js
import { music } from './music.js';   // or window.__music
music.play('title');     // pin a cue: title, intro, night, farside, dungeon, wink, combat
music.play('explore');   // hand the choice back to the game ('auto' does the same)
music.play('victory');   // a sting: plays once, then what was playing comes back
music.play(null);        // fade to silence
music.setVolume(0.6);    // 0..1, the music's own level under the master (saved in localStorage)
music.duck(0.5, 3);      // lower the music by half for 3 s (narration, a big sound)
music.state();           // { cue, passage, mode, voices, voicesPeak, ms, ... }
```

Calls made before the first click or key (when the browser keeps audio
locked) are remembered and take effect when the soundscape unlocks.

## Instruments

All in `musicsynth.js`, all into a generated stereo hall (3.6 s impulse
response, RT60 3.2 s, early reflections, highs dying first):

- **pad**: two detuned saws and a triangle an octave down through a low-pass
  that opens and closes slowly over each chord.
- **sub**: a sine under the pad.
- **lead**: FM glass/bowed tone (1:1 carrier and modulator; the index swells
  like a bow and settles), shared 4.8 Hz vibrato.
- **bell**: muted bell for Saal: hum, prime, minor-third tierce, nominal.
- **pluck**: Karplus-Strong strings made once at four pitches and re-pitched.
- **choir**: two saws through three vowel formants that drift between "ah"
  and "aw" every ~20 s, slow wide vibrato.
- **drum / drumhi**: taiko-like: a falling sine for the head and a burst of
  filtered noise for the skin.

## Cost

- Main thread: one `music.frame(dt)` per frame, run inside `soundscape.update`
  (so F3 counts it under **sound**; `__music.state().ms` gives the music's own
  average). Per frame it updates the cue director and asks each playing deck
  for the notes inside the next 0.25 s; WebAudio nodes are made only when a
  note is due (a few per second). No per-frame allocation in the director or
  scheduler. Measured in node with a stand-in AudioContext over 120 s of play:
  0.003 ms per frame in combat (about 29 new nodes a second), 0.001 ms per
  frame exploring (about 3 nodes a second); peak 20 notes at once. In Chrome
  the extra cost is creating those nodes (microseconds each), still far under
  0.3 ms a frame. One-off: about 40 ms at the first click to make the reverb's
  impulse response and the string tones.
- Notes sounding at once: capped at **32** (`MAX_VOICES`); a note over the cap
  is skipped. Each note is 2 to 8 short-lived nodes that stop and are released
  when it ends (pad: 5, lead: 5, bell: 8, pluck: 2, choir: 3, drum: 5).
  Persistent nodes: about 40 (buses, reverb, compressor, 3 decks with their
  formant banks, 2 vibrato LFOs).
- Audio thread: one convolver (3.6 s stereo) for all music.
- Timing never uses setTimeout for notes: start times are on the audio clock,
  scheduled with a look-ahead (0.25 s, growing to 2 s when frames come rarely,
  as in a background tab). When frames stop, a 50 ms interval keeps it going.
  After a long stall it skips ahead instead of playing a burst of late notes.

## Hooks (outside the music files)

- `src/engine/main.js`: one import line and one `installMusic({ soundscape, livingWorld })`
  line, both marked `MUSIC hook`. It wraps `soundscape.update` and
  `livingWorld.update`; no frame line, no key.
- `src/engine/audio.js`: two lines marked `MUSIC hook` after the soundscape's
  context is built: `this.onReady(ctx, this.master)`, so the score joins the
  same context and master gain.

## How to add a cue

1. Add it to `CUE_IDS` and `CUES` in `musicscore.js`.
   - A **composed** cue (`kind: 'composed'`): `sections`, each with `chords`
     (one chord root degree per 4-beat bar), a `pad`, and `layers` of
     `phrase` (absolute degrees), `arp`, `chord` or `drums` (16 steps a bar).
     Every phrase must fill its section's bars exactly (a test checks).
   - A **bed** (`kind: 'bed'`): `progressions`, `pad`, optional `sub`, `voices`
     with `prob` and `motifs` (degrees from the chord they start on), `theme`
     (who plays the Nail theme, `maxGap`), `choir` (`tierProb` per Heard tier),
     `rest` and `restProb`.
2. Phrase notation: `"degree:beats[:velocity]"`, `r:beats` for a rest, a `+`
   or `-` after the degree for a sharp or flat: the Nail theme is
   `"0:1.5 2:0.5 1:1 4:1 -7:4"`. A typo throws, so the tests catch it.
3. If the game should choose it, add it to `chooseCue` in `musicsched.js`
   (and a fade time in `fadeSeconds`); otherwise call `music.play('yourcue')`.
4. Run `node --test tests/music.test.mjs`: every phrase must stay in its mode
   (only the victory sting's raised third and the Choir's tritone may leave it).

## Not seen or heard here

There is no browser or sound card in the build environment: the score was
checked by its tests (timing, modes, cue choice, fades) and a stand-in
AudioContext, never listened to. Levels (`INST_LEVEL`) are set by reckoning,
not by ear, and need a listen on a real PC.
