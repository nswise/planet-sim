// Pure deterministic helpers for dynamic footprints & falling/tumbling tree physics (no Three.js dependency).

const M_SOIL = 1, M_SAND = 2, M_GRAVEL = 3, M_CLAY = 4, M_PEAT = 16, M_ICE = 17, M_SALT = 21;
const G = 7.8;

// Decide what kind of footprint (if any) forms on the current surface.
// Returns 'snow' | 'mud' | 'sand' | 'soil' | 'wet' | null
export function footprintKind({
  mineral = M_SOIL,
  surfaceSnow = 0,
  surfaceWet = 0,
  surfacePuddle = 0,
  climateSnow = 0,
  onStructure = false,
  wetShoes = 0,
  nearWater = false,
}) {
  if (surfaceSnow > 0.14 || (!onStructure && climateSnow > 0.28)) return 'snow';
  if (onStructure) return wetShoes > 0 ? 'wet' : null;
  if (mineral === M_SAND || mineral === M_SALT) return 'sand';
  if (mineral === M_PEAT || mineral === M_CLAY) return 'mud';
  if (mineral === M_SOIL || mineral === M_GRAVEL) {
    if (surfaceWet > 0.22 || surfacePuddle > 0.12 || nearWater) return 'mud';
    return 'soil';
  }
  if (mineral === M_ICE) return surfaceSnow > 0.08 ? 'snow' : null;
  return wetShoes > 0 ? 'wet' : null;
}

// Pure angular-acceleration physics step for a rigid tumbling tree under planet gravity (7.8 m/s^2).
export function stepTreeFall(state, dt) {
  if (state.settled) return state;
  const h = Math.max(2.5, state.height || 10);
  const acc = (1.5 * G / h) * Math.sin(Math.max(0.08, state.angle));
  state.angVel += acc * dt;
  state.angle += state.angVel * dt;
  if (state.dropOffset > state.dropTarget) {
    state.dropVel = (state.dropVel || 0) - G * dt;
    state.dropOffset += state.dropVel * dt;
    if (state.dropOffset < state.dropTarget) {
      state.dropOffset = state.dropTarget;
      state.dropVel = -state.dropVel * 0.2;
    }
  }
  const target = state.targetAngle || Math.PI * 0.49;
  if (state.angle >= target) {
    state.angle = target;
    if (Math.abs(state.angVel) > 0.35 && (state.bounces || 0) < 2) {
      state.angVel = -state.angVel * 0.24;
      state.bounces = (state.bounces || 0) + 1;
      state.justHit = true;
    } else {
      state.angVel = 0;
      state.settled = true;
      state.justHit = true;
    }
  } else {
    state.justHit = false;
  }
  return state;
}
