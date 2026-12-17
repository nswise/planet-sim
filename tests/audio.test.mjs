import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAmbientMix, footstepParams } from '../src/engine/audiomath.js';

test('computeAmbientMix: scales wind/rain, silences snowfall, muffles inside caves & underwater', () => {
  const calm = computeAmbientMix({ windSpeed: 1, rainRate: 0, snowFrac: 0, alt: 10 });
  const storm = computeAmbientMix({ windSpeed: 24, gust: 1.3, rainRate: 12, snowFrac: 0, alt: 10 });
  const snow = computeAmbientMix({ windSpeed: 5, rainRate: 10, snowFrac: 1, alt: 10 });
  const cave = computeAmbientMix({ windSpeed: 20, rainRate: 10, snowFrac: 0, alt: 10, caveShade: 1 });
  const space = computeAmbientMix({ windSpeed: 20, rainRate: 10, snowFrac: 0, alt: 50000 });
  const uw = computeAmbientMix({ windSpeed: 20, rainRate: 10, underwater: true });

  assert.ok(storm.windGain > calm.windGain * 4, 'storm wind louder than calm');
  assert.ok(storm.rainGain > 0.15, 'rain produces audible patter');
  assert.equal(snow.rainGain, 0, 'snowfall makes no rain patter');
  assert.ok(cave.muffleHz < 600 && cave.windGain < storm.windGain, 'cave muffles exterior weather');
  assert.equal(space.windGain, 0, 'vacuum of space is silent');
  assert.ok(uw.muffleHz < 350 && uw.rainGain === 0, 'underwater muffles and stops rain');
});

test('footstepParams: returns distinct valid profiles for snow, mud, sand, rock, wood, soil', () => {
  for (const s of ['snow', 'mud', 'wet', 'sand', 'wood', 'rock', 'soil']) {
    const p = footstepParams(s);
    assert.ok(p.freq > 100 && p.dur > 0.03 && p.gain > 0.05, `invalid profile for ${s}`);
  }
  assert.equal(footstepParams('snow').crunch, true);
  assert.ok(footstepParams('rock').freq > footstepParams('wood').freq);
});
