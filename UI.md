# Interface and front end (slice 1)

What the player sees around the world: the title screen, the menus, the intro, the
pause menu, the settings, the credits and the HUD. GAME.md section 7 is the design.

## Files
- `src/engine/ui/frontend.js`: the screens and their order, settings applied to the
  engine, the pause freeze, Escape, the intro camera, the Field kit (the old buttons).
- `src/engine/ui/hud.js`: the compass bar, the Heard bar, the held panel, the message stack.
- Pure, tested in node (`tests/frontend.test.mjs`): `menustate.js` (the menu state
  machine, saves, what Escape does), `settings.js`, `intro.js` (camera path, narration
  timeline, title shot), `intro.text.js` (every menu and narration line, English and
  French), `compass.js`, `credits.js` (CREDITS.md for the Credits screen), `hudmath.js`.
- `world.html`: the FRONT END block holds every colour, size, space, radius and shadow
  as a CSS custom property (`--iron-*`, `--parch*`, `--gold*`, `--founder*`, `--gloam*`,
  `--font-display`, `--font-text`, `--fs-*`, `--sp-*`, `--r-*`), then the restyle of
  every panel. New panels should use these tokens, not their own colours.

## The order of screens
Title (over Ithrax, the world streams in behind) -> New game -> Survival (the calling
picker, or "Begin again / Keep my run" when this world already has a run) or Creative
-> the intro (about 62 s, Esc or a click skips) -> play at the waystation. Continue goes
straight to play. Escape in play: lets a readied Verse go, frees the mouse in an open
drawer (pack, builder), closes it on the next press, otherwise pauses. Pause: Resume,
Settings, Save & quit to title, and the Field kit (every old top-left button).

While a menu covers the game the body's needs wait and nothing can hurt you. The pause
menu freezes the world (main.js returns early; the last picture stays).

## Settings
Saved in localStorage `talveno-settings-v1`: quality (Low / Medium / High: pixel ratio
cap, sun shadow map, pooled lights; High is the engine's own), field of view, mouse
sensitivity, invert Y, volumes (master, music, effects, ambience), text size, language
of the story text, and each HUD part on or off. There is no plant-density switch in the
engine yet.

## For the music module
The front end calls `window.__music.play(cue)` and `window.__music.setVolume(v)` when
they exist (cues: `title`, `intro`, `explore`, `pause`), and sends the same news as
window events `talveno:scene` (`detail.scene`) and `talveno:settings` (`detail` = the
settings, `vol.music` and `vol.master` included).

## Testing hooks
`#skipintro=1` starts straight in play (all the node smoke runs use it). In node,
`FE=1` with `tools/perf/smoke-main.mjs` walks the title, a Creative and a Survival new
game, the intro, the pause menu, settings and Continue. In the browser console:
`__frontEnd.perf()`, `__frontEnd.act('pause')`, `__frontEnd.skipIntro()`.

## Type
No font files are bundled and no font CDN is used: titles use Palatino Linotype (Book
Antiqua, Georgia as fallbacks), text uses Segoe UI or the system sans. Free (SIL OFL)
faces could replace them later by adding the files to the repo and an `@font-face` in
the FRONT END block.
