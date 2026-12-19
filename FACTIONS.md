# Factions: the Wardens, the Scribes, the Heard and the folk

Step 4 of the design roadmap. People on Talveno remember what you do. Anyone with a
voice can use the Cant; what sets the factions apart is how they use it and what they
want. The Founders are dead; there are no demigods. The giant's creatures are the
Choir's voice, and the Choir itself never casts.

Code: `src/engine/factionmath.js` (pure rules and every number, tested in
`tests/factions.test.mjs`), `src/engine/factions.js` (the browser side), and
`src/engine/factions.text.js` (every line people say, in one place). The cult's
species `heard_cantor` is in `creaturemath.js`; its health, blow and loot are in
`weaponmath.js`. No new key.

## The factions

**The Wardens** (species `warden`) keep the Nail and the waystations. They are mortal
speakers who use only the Founder Seals: quiet binding and warding, the SOFT mark,
HUSH, binding words. They protect ordinary people and turn on loud Gloam users. A
Warden who hears a Vulgar or very loud Verse within a third of its hearing radius
turns on you (Survival) instead of fleeing, and a Warden fighting you can **bind your
voice** with a Founder Seal: for 25 s no Verse can be spoken (X and the grimoire's
Cast button say why). They fight with their weapon as weapons.js already makes armed
people do.

**The Scribes** (species `scribe`) study the Cant and use the Gloam carefully.
Scholars and traders of words. They do not fight; at worst they run and tell. A Scribe
who trusts you will teach you one ordinary Cant word you lack for half a kilogram of
ore, worked metal or food (one lesson per Scribe per in-game day). They never teach
the forbidden words.

**The Heard** (species `heard_cantor`, the Heard Cantors) are an enemy cult who want
the Nail pulled out. They are drawn to people the Choir hears: they walk towards your
loudest recent Verse, and once your Heard meter reaches The Hum one comes to you and
makes its offer. Refuse, or strike them, and they fight: they keep 7 to 20 m away and
speak a shove (6 m/s and 3 to 6 Health) or a kindling Verse (a real fire through the
fire system's own `ignite`, where the ground will burn) every 6 to 10 s. Their casting
is heard too: within 30 m it raises your Heard meter (3 for a shove, 4 for kindling)
and horrors within 70 m walk to the Cantor's voice. A dead Cantor carries a written
scrap 60 % of the time: searching the body teaches the first forbidden word you lack
(`cant.discoverWord(word, 'heard_scrap')`). Their look: the pilgrim's model in a
wine-dark robe (`spec.model` and `spec.tint`).

**The folk** are everyone else with a voice: pilgrims, travellers, villagers,
scouts, elves and dwarves share one standing, so murder still costs you with ordinary
people. Armed folk (scouts, elves, dwarves) fight a hunted murderer; the rest run.

## Standing and tiers

Each faction has a standing from -100 to 100, saved per planet
(`localStorage` key `planet-sim-factions-<fp>`, versioned, defensive load: anything
missing or bad falls back to 0). It drifts back towards 0 by 5 points per in-game day
(one of Talveno's 60.35 h solar days), except at hunted and below: murder is
remembered.

| Tier | Standing | Wardens | Scribes | Folk | The Heard |
|---|---|---|---|---|---|
| hunted | <= -60 | attack on sight | flee | armed attack, others flee | attack |
| hostile | <= -25 | warn first; come within 6 m after 8 s and they attack | refuse | refuse | attack |
| wary | < 0 | refuse service (attack if you took the Heard's word) | refuse | wary | at The Hum: recruit |
| neutral | 0 to 25 | neutral (warn a loud caster) | neutral | neutral | at The Hum: recruit |
| trusted | >= 25 | friendly; a ration or arrows once a day | teach a word for ore or food | friendly | friendly |
| sworn | >= 60 | friendly | friendly | friendly | friendly |

The Wardens never attack an unarmed, quiet, non-Heard player at neutral or better. In
**Creative**, standings still change, but nobody attacks, binds or casts at you
(`attack` becomes `warn`), the same rule weapons.js uses.

## The event table (game numbers, all in `EVENTS`)

| Event | Reason shown | Changes |
|---|---|---|
| kill_warden | you killed a Warden | wardens -45, scribes -12, folk -15, heard +6 |
| kill_scribe | you killed a Scribe | scribes -45, wardens -15, folk -15, heard +4 |
| kill_folk | you killed one of the folk | folk -35, wardens -15, scribes -10 |
| kill_heard | you killed a Heard Cantor | heard -30, wardens +12, scribes +8, folk +3 |
| hurt_warden / scribe / folk / heard | you struck one | -12 / -12 / -10 / -8 with them, a little with others |
| verse_loud | a Warden heard you speak a loud Verse | wardens -6 (and heard +2, carried by the Choir, no witness needed) |
| verse_loud_scribe | a Scribe heard you speak a loud Verse | scribes -2 |
| verse_seal | a Warden saw you speak softly, with a Founder Seal | wardens +2 |
| stage_hum | the Choir hums with you: the cult notices | heard +4 |
| stage_heard | the Choir has heard you: the cult wants you | heard +8, wardens -3 |
| gift | you shared food | +6 with their faction, +2 folk (the cult takes no gifts) |
| trade | you traded fairly with a Scribe | scribes +4 |
| recruit_accept | you took the Heard's word | heard +25, wardens -20, scribes -10 |
| recruit_refuse | you turned the Heard away | heard -10, wardens +1 |

"Loud" is a Vulgar Verse or any Verse of Audibility 30 or more; "sealed" is a
non-loud Verse with SOFT, ANCHOR or WHEN (`verseClass`). Striking someone is one act
per person per 30 s, and striking someone who is already fighting you is self-defence
and does not count; killing always counts. The stage events fire once per rise: falling
back to Unheard resets them.

## Witnesses

An act counts only if someone saw or heard it: a living person within 60 m in the
open (x0.6 at night, x0.5 in the Wink, never under 25 m: a fight is heard). The one
you strike is a witness too, if it lives. Forest cover is not modelled yet (no line of
sight test). The news needs 60 s to reach safety: a witness killed in that time takes
it with them ("No one lived to tell of it."); one who lives (or simply walks out of
range) tells. Then the act lands on the factions that witness talks to: a Warden tells
the Wardens and the folk, a Scribe the Scribes and the folk, the folk tell everyone
but the cult, a Cantor only the cult. Pending news is saved with the standing.

Kills, blows and Verses are witnessed; the Choir stages, trades, gifts and the
recruitment are known at once (the faction itself was there).

## Recruitment (one exchange)

At The Hum (Heard meter 90) or above, a Cantor within 70 m that you have not struck
walks to you and stops within 4.5 m with its offer on the HUD. **E accepts**: you learn
the first forbidden word you lack (FLESH, DREAD, BEAST, HOLLOW), the cult gains and
the Wardens and Scribes lose; the Wardens then attack you at wary or worse. **Walking
away** (more than 12 m) or 30 s without an answer is a refusal: a loss with the cult,
and 6 s later that Cantor turns on you. Striking it at any time turns it at once (and
every Cantor within 60 m). There is no dialogue tree. E on an open offer comes before
every other E use, so foraging cannot swallow it.

## Talking and trade

E on a living person within 3 m of your feet comes after doors, pickup, gathering
your dropped things, rest, the waystation, butchering and searching the dead, but
before foraging (body.js asks `body.beforeForage`, which factions.js sets), so you
can talk to someone standing among trees. One short
line, chosen by faction, tier, time of day and your Heard stage (`lineKey`,
`factions.text.js LINES`). Then:

- a trusted Scribe offers a word for 0.5 kg of ore or worked metal (else food); E again
  within 12 s to trade;
- a trusted Warden gives six flint arrows (if you own a bow) or a trail ration, once
  per in-game day;
- anyone else at neutral or better may take a share of food (E again; once each);
- a hostile Warden warns you; a hunting one attacks.

The Warden waystation (FIRSTHOUR.md) refuses its cache and its hearth to one the
Wardens hunt, with a line saying why. A new player starts neutral, so the first hour
is unchanged.

## What each hook does

- `cant.onVerseHeard`: loud Verses near Wardens and Scribes become witnessed acts;
  Wardens within a third of the radius turn hostile instead of fleeing (Survival);
  sealed Verses near Wardens are a small gain; idle Cantors are `drawn`; the loudest
  recent Verse (10 min) is where the cult walks.
- `livingWorld.onCreatureAlert`: a person who notices you meets you by their tier
  (attack, back off, threaten after a warning).
- `livingWorld.onCreatureHurt` / `onCreatureKilled`: blows and kills by you become
  witnessed acts; a struck Cantor and its fellows turn hostile; a dead Cantor may
  carry a scrap.
- weapons.js `W.sidesWith(o, src)`: a cry for help brings only those who side with the
  one struck (their own faction; the Wardens for the folk and the Scribes; the cult
  only for its own).
- `cant.castActive`: refused while your voice is bound.
- `survival.pickup` (E), `body.extraPrompt`: the offer, the waystation refusal, a
  Cantor's scrap, talking.
- `dig.renderDrawer` (after weapons.js): one line in the pack drawer: each faction's
  tier, whether you took the Heard's word, a bound voice.
- `livingWorld.update`: its frame (before weapons.js): the stage events, the news
  queue, drift, the cult's spawns (one check every 20 s), every person's tier and
  every Cantor's state at 4 Hz.
- main.js: one import and one install line, marked "FACTIONS hook". The shove reuses
  the Cant's `applyBoost` through `boost: (dir, spd) => cantCtx().applyBoost(dir, spd)`.

The cult spawns only through factions.js (never `desiredPopulation`): on the Watched
side (Watched share >= 0.5), at a chance per 20 s check of 2 / 6 / 12 / 20 % by Choir
tier at night, a quarter of that by day, three times that in the Wink; at most 1 / 2 /
3 / 3 alive; none while Unheard.

`window.__factions` (debug): `standing()`, `apply(event, to)`, `witnessed(event, pos)`,
`isBound()`, `perf()`, and `S` (the Standing).

## Adding a faction or an event

- **An event**: add a line to `EVENTS` in factionmath.js (`reason` in plain words,
  `deltas` per faction id) and to the table above. Apply it with `FX.apply(id)` (known
  at once) or `FX.witnessed(id, pos)` (only if someone sees it). Add a test.
- **A faction**: add it to `FACTIONS` with its species ids, to `TELLS` (who its
  witnesses talk to), to `decide()` (how its members meet you, per tier), to
  `sidesWith` and to `ONE` (for its kill and hurt events). Give it lines in
  `factions.text.js` (`LINES[id]`, at least `day`, and `NOTES[id]`), and kill/hurt
  events in `EVENTS`. The Standing picks up the new id; old saves load it as 0.

## Costs

Measured in node (tests/factions.test.mjs and a stubbed run of factions.js with 30
people alive): the pure parts each frame cost about 13 µs; factions.js on its own
averages about 2 µs a frame and peaks at about 40 µs on its 4 Hz tick. Far under the
1 ms budget. In the browser `window.__factions.perf().ms` reports its own share.

## Not done / limits

- Not seen on screen (no browser here): the tinted robe, the HUD lines, the shove,
  the kindling fire, the Seal's gold ring.
- No line of sight: witnesses are by distance only (no forest or walls).
- Scribes' "one lesson a day" is remembered for the session only (people are not
  persistent between sessions); the Wardens' daily gift is saved.
- One gift per person per session; people respawn as strangers.
- Wardens cannot bind your voice in Creative (they do not fight there).
