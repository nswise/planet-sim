// FRONT END: small pure helpers for the HUD (tested in node).

// The Heard meter (heard.js) runs from 0 up; its stages begin at 10, 90, 300 and
// 900 (cant.js choirStage). The bar gives each stage its own stretch, so the
// first murmur moves it visibly and the Eye Turns fills it.
export const HEARD_STOPS = [[0, 0], [10, 0.12], [90, 0.38], [300, 0.66], [900, 0.9], [1800, 1]];
export function heardFill(total) {
  const v = Number.isFinite(total) ? Math.max(0, total) : 0;
  for (let i = 1; i < HEARD_STOPS.length; i++) {
    const [a, fa] = HEARD_STOPS[i - 1], [b, fb] = HEARD_STOPS[i];
    if (v <= b) return fa + (fb - fa) * ((v - a) / (b - a));
  }
  return 1;
}
// where the stage marks sit on the bar (0..1)
export const HEARD_MARKS = HEARD_STOPS.slice(1, 5).map(([, f]) => f);

// A short readable name for what is in the hand.
export function heldLabel(tool, weaponName) {
  if (weaponName) return weaponName;
  return tool && tool.name ? tool.name : 'Bare hands';
}
