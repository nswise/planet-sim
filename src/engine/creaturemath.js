// Pure biome spawning, steering, and behaviour logic for the living world:
// wildlife, realistic adult humans, dark-fantasy races (Elves, Dwarves, Orcs, Goblins),
// monsters (Crag Trolls, Barrow Wights, Crypt Spiders), and Lovecraftian gas-giant horrors
// (Choir Stalkers, Star-Spawn of Ithrax, Ring-Drifter Mi-Go, Abyssal Shoggoths).
// Zero `three` imports so Node unit tests verify every rule directly.

export const CREATURE_SPECS = {
  // --- Wildlife ---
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

  // --- Realistic Adult Humans ---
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

  // FACTIONS (step 4, factionmath.js): the enemy cult who want the Nail pulled out.
  // Spawned by factions.js only (never by desiredPopulation); it wears the
  // wayfarer's model (model) in its own wine-dark robe (tint, robeEmissive).
  heard_cantor: {
    id: 'heard_cantor', name: 'Heard Cantor', kind: 'npc', faction: 'heard',
    walkSpeed: 1.5, runSpeed: 2.9, radius: 0.42,
    minDist: 60, maxDist: 100, despawnDist: 170,
    scaleMin: 0.97, scaleMax: 1.04,
    model: 'pilgrim', tint: 0x4a1830, robeEmissive: 0x1c0828,
  },

  // --- Dark-Fantasy Races ---
  elf: {
    id: 'elf', name: 'Pale Elf', kind: 'npc',
    walkSpeed: 1.85, runSpeed: 3.6, radius: 0.42,
    minDist: 22, maxDist: 96, despawnDist: 160,
    scaleMin: 0.97, scaleMax: 1.04,
  },
  dwarf: {
    id: 'dwarf', name: 'Ironhold Dwarf', kind: 'npc',
    walkSpeed: 1.35, runSpeed: 2.5, radius: 0.45,
    minDist: 20, maxDist: 92, despawnDist: 155,
    scaleMin: 0.96, scaleMax: 1.05,
  },

  // --- Monsters & Hostile Tribes ---
  orc: {
    id: 'orc', name: 'Ironjaw Orc', kind: 'monster',
    walkSpeed: 1.95, runSpeed: 4.4, radius: 0.58,
    minDist: 26, maxDist: 105, despawnDist: 170,
    scaleMin: 0.96, scaleMax: 1.08,
  },
  goblin: {
    id: 'goblin', name: 'Crag Goblin', kind: 'monster',
    walkSpeed: 2.15, runSpeed: 5.2, radius: 0.36,
    minDist: 22, maxDist: 95, despawnDist: 155,
    scaleMin: 0.92, scaleMax: 1.08,
  },
  troll: {
    id: 'troll', name: 'Crag Troll', kind: 'monster',
    walkSpeed: 1.75, runSpeed: 3.8, radius: 0.80,
    minDist: 30, maxDist: 115, despawnDist: 185,
    scaleMin: 0.96, scaleMax: 1.10,
  },
  wight: {
    id: 'wight', name: 'Barrow Wight', kind: 'monster',
    walkSpeed: 1.45, runSpeed: 3.2, radius: 0.46,
    minDist: 24, maxDist: 95, despawnDist: 160,
    scaleMin: 0.96, scaleMax: 1.04,
  },
  giant_spider: {
    id: 'giant_spider', name: 'Crypt Arachnid', kind: 'monster',
    walkSpeed: 2.40, runSpeed: 5.5, radius: 0.85,
    minDist: 24, maxDist: 95, despawnDist: 160,
    scaleMin: 0.88, scaleMax: 1.12,
  },

  // --- HP Lovecraft Gas-Giant Horrors ("Minions of Ithrax") ---
  choir_stalker: {
    id: 'choir_stalker', name: 'Choir Stalker', kind: 'horror',
    walkSpeed: 2.3, runSpeed: 4.8, radius: 0.55,
    minDist: 28, maxDist: 92, despawnDist: 165,
    scaleMin: 0.96, scaleMax: 1.12,
  },
  star_spawn: {
    id: 'star_spawn', name: 'Star-Spawn of Ithrax', kind: 'horror',
    walkSpeed: 1.9, runSpeed: 3.8, radius: 0.95,
    minDist: 34, maxDist: 110, despawnDist: 190,
    scaleMin: 0.95, scaleMax: 1.12,
  },
  mi_go: {
    id: 'mi_go', name: 'Ring-Drifter Mi-Go', kind: 'horror',
    walkSpeed: 3.2, runSpeed: 6.0, radius: 0.85,
    minDist: 26, maxDist: 105, despawnDist: 180,
    scaleMin: 0.94, scaleMax: 1.10,
  },
  shoggoth: {
    id: 'shoggoth', name: 'Abyssal Shoggoth', kind: 'horror',
    walkSpeed: 1.6, runSpeed: 3.4, radius: 1.15,
    minDist: 30, maxDist: 100, despawnDist: 180,
    scaleMin: 0.92, scaleMax: 1.14,
  },
};

/**
 * Decide desired local population counts per species from climate, terrain, time,
 * nearby structures, and cosmic-horror conditions (Gloam / night / eclipse / Far Side).
 * Keeps total active rigged agents lean (~8-12 nearby) so GPU stays silky-smooth 60 FPS!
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

  const out = {};
  for (const k of Object.keys(CREATURE_SPECS)) out[k] = 0;
  if (alt > 130) return out;

  const onLand = groundH > 0.5;
  const night = sunDot < -0.04;
  const twilight = sunDot < 0.14;

  // 1. Wildlife
  if (tempC > -14) out.raven = onLand ? (twilight ? 4 : 3) : 2;
  if (onLand && groundH < 1850 && tempC > -6 && tempC < 29 && moisture > 0.20) {
    out.stag = moisture > 0.42 ? 3 : 2;
  }
  if (onLand && groundH > 10 && groundH < 2400 && tempC > -22 && tempC < 24) {
    out.wolf = (twilight || tempC < 10) ? 2 : 1;
  }
  if (hasWaterNear && tempC > -2) out.trout = 4;

  // 2. Realistic Humans & Fantasy Races (Elves in deep woods, Dwarves in rocky highlands)
  if (onLand && groundH < 1800 && tempC > -10 && tempC < 34) {
    if (nearBuildings > 0) {
      out.villager = Math.min(2, nearBuildings);
      out.pilgrim = Math.min(2, 1 + Math.floor(nearBuildings / 2));
      out.warden = farSide ? 0 : 1;
      out.traveller = 1;
      out.scribe = (farSide || gloam > 0.35) ? 1 : 0;
    } else {
      out.pilgrim = 1;
      out.traveller = groundH < 1200 ? 1 : 0;
      out.scout = groundH >= 350 ? 1 : 0;
      out.warden = (!farSide && groundH < 900) ? 1 : 0;
      out.scribe = (farSide || gloam > 0.38) ? 1 : 0;
      // Elves range verdant temperate woodlands; Dwarves patrol rocky mountain heights
      out.elf = (moisture > 0.48 && tempC > 2 && groundH < 1100) ? 1 : 0;
      out.dwarf = (groundH >= 480 && groundH < 1750) ? 1 : 0;
    }
  }

  // 3. Regular Dark-Fantasy Monsters (wilderness highlands, dusk/night, away from bright settlements)
  if (onLand && nearBuildings === 0) {
    if (groundH >= 380 && groundH < 2000 && tempC > -14) {
      out.orc = (twilight || groundH > 700) ? 1 : 0;
      out.goblin = (twilight || moisture < 0.45) ? 1 : 0;
    }
    if (groundH >= 900 && groundH < 2300 && tempC < 14) {
      out.troll = 1;
    }
    if (night && groundH < 1600) {
      out.wight = 1;
      out.giant_spider = moisture > 0.38 ? 1 : 0;
    }
  }

  // 4. HP Lovecraft Gas-Giant Horrors ("Minions of Ithrax"):
  // Emerge under Blood Eclipses (the Wink), high Gloam, Far Side nights, or when the Choir hears Vulgar Cant magic!
  const horrorTrigger = (eclipseRed > 0.25) || (heard > 0.25) || (night && (gloam > 0.48 || farSide));
  if (onLand && horrorTrigger) {
    out.choir_stalker = (eclipseRed > 0.4 || heard > 0.6) ? 2 : 1;
    if (eclipseRed > 0.35 || heard > 0.45 || (farSide && gloam > 0.55)) {
      out.mi_go = 1;
    }
    if (eclipseRed > 0.50 || heard > 0.65) {
      out.star_spawn = 1;
      out.shoggoth = 1;
    }
  }

  return out;
}

/**
 * Pure finite-state behaviour step for one living agent.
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
    if (distToPlayer < spookR) return { state: 'flee', speed: spec.runSpeed, turnBias: 0, clip: 'Run' };
    if (agent.state === 'flee' && distToPlayer < 28) return { state: 'flee', speed: spec.runSpeed * 0.85, turnBias: 0, clip: 'Run' };
    const nextIdle = timerExpired ? (rand < 0.45) : (agent.state === 'idle');
    return { state: nextIdle ? 'idle' : 'wander', speed: nextIdle ? 0 : spec.walkSpeed, turnBias: nextIdle ? 0 : (agent.wanderTurn || 0), clip: nextIdle ? 'Idle' : 'Walk' };
  }

  if (agent.id === 'wolf') {
    if (nearFireDist < 10) return { state: 'flee_fire', speed: spec.runSpeed * 0.72, turnBias: 0, clip: 'Run' };
    if (distToPlayer < 8.5) return { state: 'flee', speed: spec.runSpeed * 0.85, turnBias: 0, clip: 'Run' };
    if (distToPlayer < 24) return { state: 'circle', speed: spec.walkSpeed * 1.15, turnBias: agent.circleDir * 0.6, clip: 'Walk' };
    const nextIdle = timerExpired ? (rand < 0.25) : (agent.state === 'idle');
    return { state: nextIdle ? 'idle' : 'wander', speed: nextIdle ? 0 : spec.walkSpeed, turnBias: nextIdle ? 0 : (agent.wanderTurn || 0), clip: nextIdle ? 'Idle' : 'Walk' };
  }

  if (spec.kind === 'npc') {
    if (distToPlayer < 5.5) return { state: 'greet', speed: 0, turnBias: 0, clip: 'Idle' };
    const idleChance = (agent.id === 'villager' || agent.id === 'scribe' || agent.id === 'dwarf') ? 0.45 : 0.35;
    const nextIdle = timerExpired ? (rand < idleChance) : (agent.state === 'idle');
    return { state: nextIdle ? 'idle' : 'wander', speed: nextIdle ? 0 : spec.walkSpeed, turnBias: nextIdle ? 0 : (agent.wanderTurn || 0), clip: nextIdle ? 'Idle' : 'Walk' };
  }

  if (spec.kind === 'monster') {
    // Goblins & spiders shy away from campfires; Orcs/Trolls/Wights circle & stalk warily when you intrude
    if ((agent.id === 'goblin' || agent.id === 'giant_spider') && nearFireDist < 11) {
      return { state: 'flee_fire', speed: spec.runSpeed * 0.75, turnBias: 0, clip: 'Run' };
    }
    if (distToPlayer < 7.5) {
      return { state: 'circle', speed: spec.walkSpeed * 1.1, turnBias: agent.circleDir * 0.85, clip: 'Walk' };
    }
    if (distToPlayer < 28) {
      return { state: 'stalk', speed: spec.walkSpeed, turnBias: 0, clip: 'Walk' };
    }
    const nextIdle = timerExpired ? (rand < 0.32) : (agent.state === 'idle');
    return { state: nextIdle ? 'idle' : 'wander', speed: nextIdle ? 0 : spec.walkSpeed, turnBias: nextIdle ? 0 : (agent.wanderTurn || 0), clip: nextIdle ? 'Idle' : 'Walk' };
  }

  if (spec.kind === 'horror') {
    // Choir Stalkers freeze like weeping angels when watched; Star-Spawn, Mi-Go & Shoggoths loom relentlessly!
    if (agent.id === 'choir_stalker') {
      if (sunDot > 0.22) return { state: 'flee', speed: spec.walkSpeed * 1.3, turnBias: 0, clip: 'Walk' };
      if (playerLookingAt && distToPlayer < 45) return { state: 'freeze', speed: 0, turnBias: 0, clip: 'Idle' };
      if (distToPlayer > 14 && distToPlayer < 65) return { state: 'stalk', speed: spec.walkSpeed, turnBias: 0, clip: 'Walk' };
      return { state: 'idle', speed: 0, turnBias: 0, clip: 'Idle' };
    }
    if (agent.id === 'mi_go') {
      // Hovering Ring-Drifter circles overhead/nearby with alien curiosity
      if (distToPlayer < 26) return { state: 'circle', speed: spec.walkSpeed, turnBias: agent.circleDir * 0.55, clip: 'Walk' };
      return { state: 'wander', speed: spec.walkSpeed * 0.85, turnBias: agent.wanderTurn || 0.15, clip: 'Walk' };
    }
    // Star-Spawn of Ithrax & Abyssal Shoggoth: slow inexorable dread advance
    if (distToPlayer > 11 && distToPlayer < 68) {
      return { state: 'stalk', speed: spec.walkSpeed, turnBias: 0, clip: 'Walk' };
    }
    if (distToPlayer <= 11) {
      return { state: 'greet', speed: 0, turnBias: 0, clip: 'Idle' };
    }
    return { state: 'idle', speed: 0, turnBias: 0, clip: 'Idle' };
  }

  return { state: 'idle', speed: 0, turnBias: 0, clip: 'Idle' };
}
