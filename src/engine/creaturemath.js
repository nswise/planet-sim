// Pure biome spawning, steering, and behaviour logic for the living world
// (wildlife, fantasy human NPCs, and cosmic-horror Choir Stalkers).
// Zero `three` imports so Node unit tests verify every rule directly.

export const CREATURE_SPECS = {
  raven: {
    id: 'raven', name: 'Raven', kind: 'air',
    walkSpeed: 9.5, runSpeed: 13.5, radius: 0.55,
    minDist: 22, maxDist: 115, despawnDist: 210,
    scaleMin: 0.92, scaleMax: 1.18,
  },
  stag: {
    id: 'stag', name: 'Woodland Stag', kind: 'land',
    walkSpeed: 1.9, runSpeed: 8.2, radius: 0.65,
    minDist: 22, maxDist: 95, despawnDist: 155,
    scaleMin: 0.92, scaleMax: 1.12,
  },
  wolf: {
    id: 'wolf', name: 'Timber Wolf', kind: 'land',
    walkSpeed: 2.6, runSpeed: 7.4, radius: 0.48,
    minDist: 24, maxDist: 100, despawnDist: 160,
    scaleMin: 0.90, scaleMax: 1.12,
  },
  trout: {
    id: 'trout', name: 'River Trout', kind: 'water',
    walkSpeed: 1.2, runSpeed: 2.8, radius: 0.28,
    minDist: 8, maxDist: 55, despawnDist: 95,
    scaleMin: 0.85, scaleMax: 1.25,
  },
  pilgrim: {
    id: 'pilgrim', name: 'Hooded Wayfarer', kind: 'npc',
    walkSpeed: 1.55, runSpeed: 2.8, radius: 0.42,
    minDist: 18, maxDist: 85, despawnDist: 150,
    scaleMin: 0.96, scaleMax: 1.04,
  },
  warden: {
    id: 'warden', name: 'Watched Warden', kind: 'npc',
    walkSpeed: 1.45, runSpeed: 2.7, radius: 0.45,
    minDist: 20, maxDist: 90, despawnDist: 155,
    scaleMin: 0.98, scaleMax: 1.05,
  },
  traveller: {
    id: 'traveller', name: 'Pathfinder', kind: 'npc',
    walkSpeed: 1.70, runSpeed: 3.1, radius: 0.42,
    minDist: 18, maxDist: 88, despawnDist: 155,
    scaleMin: 0.96, scaleMax: 1.05,
  },
  villager: {
    id: 'villager', name: 'Homesteader', kind: 'npc',
    walkSpeed: 1.35, runSpeed: 2.4, radius: 0.42,
    minDist: 14, maxDist: 75, despawnDist: 145,
    scaleMin: 0.96, scaleMax: 1.04,
  },
  scribe: {
    id: 'scribe', name: 'Cant Scribe', kind: 'npc',
    walkSpeed: 1.40, runSpeed: 2.6, radius: 0.42,
    minDist: 20, maxDist: 90, despawnDist: 155,
    scaleMin: 0.96, scaleMax: 1.04,
  },
  scout: {
    id: 'scout', name: 'Frontier Scout', kind: 'npc',
    walkSpeed: 1.80, runSpeed: 3.4, radius: 0.40,
    minDist: 20, maxDist: 95, despawnDist: 160,
    scaleMin: 0.95, scaleMax: 1.04,
  },
  choir_stalker: {
    id: 'choir_stalker', name: 'Choir Stalker', kind: 'horror',
    walkSpeed: 2.3, runSpeed: 4.8, radius: 0.55,
    minDist: 28, maxDist: 92, despawnDist: 165,
    scaleMin: 0.96, scaleMax: 1.12,
  },
};

/**
 * Decide desired local population counts per species from climate, terrain, time,
 * nearby structures, and cosmic-horror conditions (Gloam / night / eclipse / Far Side).
 */
export function desiredPopulation(env = {}) {
  const {
    tempC = 14,
    moisture = 0.5,
    groundH = 120,
    hasWaterNear = false,
    sunDot = 0.4,
    eclipseRed = 0,
    gloam = 0.2,
    heard = 0,
    farSide = false,
    nearBuildings = 0,
    alt = 2,
  } = env;

  const out = {
    raven: 0, stag: 0, wolf: 0, trout: 0,
    pilgrim: 0, warden: 0, traveller: 0, villager: 0, scribe: 0, scout: 0,
    choir_stalker: 0,
  };
  if (alt > 130) return out; // high flight: pause local ground wildlife spawning

  const onLand = groundH > 0.5;
  const night = sunDot < -0.04;
  const twilight = sunDot < 0.14;

  // 1. Ravens: soar overhead across temperate, boreal & coastal skies
  if (tempC > -14) {
    out.raven = onLand ? (twilight ? 5 : 4) : 2;
  }

  // 2. Woodland Stags: graze temperate / cool valleys, meadows & forests
  if (onLand && groundH < 1850 && tempC > -6 && tempC < 29 && moisture > 0.20) {
    out.stag = moisture > 0.42 ? 3 : 2;
  }

  // 3. Timber Wolves: boreal forests, highlands, ridges, more active at dusk/night
  if (onLand && groundH > 10 && groundH < 2400 && tempC > -22 && tempC < 24) {
    out.wolf = (twilight || tempC < 10) ? 2 : 1;
  }

  // 4. River & Coastal Trout: dart beneath nearby rivers/lakes/shallows
  if (hasWaterNear && tempC > -2) {
    out.trout = 4;
  }

  // 5. Realistic Dark-Fantasy Human NPCs (6 archetypes matched to region, Gloam & settlements)
  if (onLand && groundH < 1800 && tempC > -10 && tempC < 34) {
    if (nearBuildings > 0) {
      out.villager = Math.min(2, nearBuildings);
      out.pilgrim = Math.min(2, 1 + Math.floor(nearBuildings / 2));
      out.warden = farSide ? 0 : 1;
      out.traveller = 1;
      out.scribe = (farSide || gloam > 0.35) ? 1 : 0;
    } else {
      // Wilderness encounters: varied human travellers across valleys, highlands & Far Side
      out.pilgrim = 1;
      out.traveller = groundH < 1200 ? 1 : 0;
      out.scout = groundH >= 350 ? 1 : 0;
      out.warden = (!farSide && groundH < 900) ? 1 : 0;
      out.scribe = (farSide || gloam > 0.38) ? 1 : 0;
    }
  }

  // 6. Choir Stalkers (cosmic horror): emerge at night, blood eclipse, high Gloam, or when Choir hears magic
  const horrorTrigger = (eclipseRed > 0.25) || (heard > 0.25) || (night && (gloam > 0.48 || farSide));
  if (onLand && horrorTrigger) {
    out.choir_stalker = (eclipseRed > 0.4 || heard > 0.6) ? 2 : 1;
  }

  return out;
}

/**
 * Pure finite-state behaviour step for one living agent.
 * Returns { state, speed, turnBias, clip } without mutating Three.js objects.
 */
export function chooseBehavior(agent, ctx) {
  const spec = CREATURE_SPECS[agent.id] || CREATURE_SPECS.stag;
  const {
    distToPlayer = 50,
    playerLookingAt = false,
    playerRunning = false,
    sunDot = 0.4,
    nearFireDist = 999,
    timerExpired = false,
    rand = 0.5,
  } = ctx;

  if (spec.kind === 'air') {
    const glide = Math.sin(agent.phase * 0.45) > 0.25;
    return {
      state: glide ? 'glide' : 'soar',
      speed: glide ? spec.walkSpeed * 0.92 : spec.walkSpeed,
      turnBias: agent.circleDir * (0.14 + 0.08 * Math.sin(agent.phase * 0.3)),
      clip: glide ? 'Glide' : 'Fly',
    };
  }

  if (spec.kind === 'water') {
    const dart = distToPlayer < 9;
    return {
      state: dart ? 'flee' : 'swim',
      speed: dart ? spec.runSpeed : spec.walkSpeed,
      turnBias: dart ? 0 : Math.sin(agent.phase * 0.7) * 0.45,
      clip: 'Swim',
    };
  }

  if (agent.id === 'stag') {
    const spookR = playerRunning ? 19 : 13;
    if (distToPlayer < spookR) {
      return { state: 'flee', speed: spec.runSpeed, turnBias: 0, clip: 'Run' };
    }
    if (agent.state === 'flee' && distToPlayer < 28) {
      return { state: 'flee', speed: spec.runSpeed * 0.85, turnBias: 0, clip: 'Run' };
    }
    const nextIdle = timerExpired ? (rand < 0.45) : (agent.state === 'idle');
    return {
      state: nextIdle ? 'idle' : 'wander',
      speed: nextIdle ? 0 : spec.walkSpeed,
      turnBias: nextIdle ? 0 : (agent.wanderTurn || 0),
      clip: nextIdle ? 'Idle' : 'Walk',
    };
  }

  if (agent.id === 'wolf') {
    // Wolves shy away from active campfires/hearths and circle cautiously near the player
    if (nearFireDist < 10) {
      return { state: 'flee_fire', speed: spec.runSpeed * 0.72, turnBias: 0, clip: 'Run' };
    }
    if (distToPlayer < 8.5) {
      return { state: 'flee', speed: spec.runSpeed * 0.85, turnBias: 0, clip: 'Run' };
    }
    if (distToPlayer < 24) {
      return { state: 'circle', speed: spec.walkSpeed * 1.15, turnBias: agent.circleDir * 0.6, clip: 'Walk' };
    }
    const nextIdle = timerExpired ? (rand < 0.25) : (agent.state === 'idle');
    return {
      state: nextIdle ? 'idle' : 'wander',
      speed: nextIdle ? 0 : spec.walkSpeed,
      turnBias: nextIdle ? 0 : (agent.wanderTurn || 0),
      clip: nextIdle ? 'Idle' : 'Walk',
    };
  }

  if (spec.kind === 'npc') {
    // Human NPCs: pause calmly and face the player when approached
    if (distToPlayer < 5.5) {
      return { state: 'greet', speed: 0, turnBias: 0, clip: 'Idle' };
    }
    const idleChance = (agent.id === 'villager' || agent.id === 'scribe') ? 0.45 : 0.35;
    const nextIdle = timerExpired ? (rand < idleChance) : (agent.state === 'idle');
    return {
      state: nextIdle ? 'idle' : 'wander',
      speed: nextIdle ? 0 : spec.walkSpeed,
      turnBias: nextIdle ? 0 : (agent.wanderTurn || 0),
      clip: nextIdle ? 'Idle' : 'Walk',
    };
  }

  if (agent.id === 'choir_stalker') {
    // Uncanny cosmic-horror stalker: retreats in bright midday; freezes when watched; stalks when unwatched!
    if (sunDot > 0.22) {
      return { state: 'flee', speed: spec.walkSpeed * 1.3, turnBias: 0, clip: 'Walk' };
    }
    if (playerLookingAt && distToPlayer < 45) {
      return { state: 'freeze', speed: 0, turnBias: 0, clip: 'Idle' };
    }
    if (distToPlayer > 14 && distToPlayer < 65) {
      return { state: 'stalk', speed: spec.walkSpeed, turnBias: 0, clip: 'Walk' };
    }
    return { state: 'idle', speed: 0, turnBias: 0, clip: 'Idle' };
  }

  return { state: 'idle', speed: 0, turnBias: 0, clip: 'Idle' };
}
