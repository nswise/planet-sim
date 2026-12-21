// BODIES (slice 4): procedural animation layers on the creatures' own skeletons.
// Pure maths on plain numbers (no three.js, no browser), tested in node
// (tests/s4bodies.test.mjs); figures.js applies the result to the bones.
//
// The 22 rigged models (assets/creatures, BODIES.md section 1) have only Idle,
// Walk and Run clips (raven: Fly, Glide; trout: Swim; the Choir Stalker: Idle,
// Walk). Everything else a fight needs is made here, as small rotations added on
// top of whatever the clips put on the bones this frame:
//   - attack: a wind-up and a lunge per body shape (a biped's swing, a troll's
//     overhead smash, a wolf's bite, a stag's antler butt, a spider's rearing
//     strike, a tentacle lash, a Mi-Go's pounce, a stalker's two-handed claw);
//   - flinch: the body bends away from the blow (its direction in the creature's
//     own frame) on a damped spring, the head whips further;
//   - stagger: a slow wobble with the head down and the arms out;
//   - death: knees and spine give, limbs go slack, a short settle (bounce) as
//     the body meets the ground (combat.js topples the whole body; this is the
//     body inside it);
//   - idle: breathing, a slow weight shift, the head turning toward a sound or
//     you, ears flicking and the tail swaying where the bones exist;
//   - gait: walk and run clips blended and played at the rate that matches the
//     ground speed (no foot sliding), and stepping when turning on the spot.
//
// Offsets are rotations about the creature's MODEL axes (+X its left, +Y up, +Z
// forward, as creatures.js lays the models out), given as Euler angles (x =
// pitch forward, y = yaw to the left, z = roll to the right) per logical
// channel; figures.js turns each into a rotation of the bone in its parent's
// current frame, so the same table works on every rig whatever its bone axes.

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;

// ---------- the logical channels ----------
export const CH = {
  root: 0, spine0: 1, spine1: 2, chest: 3, neck: 4, head: 5, armL: 6, armR: 7, foreL: 8, foreR: 9,
  thighL: 10, thighR: 11, calfL: 12, calfR: 13, tail0: 14, tail1: 15, tail2: 16, jaw: 17, earL: 18, earR: 19,
  wingL: 20, wingR: 21, tent: 22, clavL: 23, clavR: 24, legF: 25, legB: 26,
};
export const NCH = 27;
export const CH_NAMES = Object.keys(CH);

// ---------- the rigs: channel -> [[bone name, share], ...] ----------
const HUMANOID = {
  root: [['pelvis', 1]], spine0: [['spine_01', 1]], spine1: [['spine_02', 1]], chest: [['spine_03', 1]],
  neck: [['neck_01', 1]], head: [['head', 1]], clavL: [['clavicle_l', 1]], clavR: [['clavicle_r', 1]],
  armL: [['upperarm_l', 1]], armR: [['upperarm_r', 1]], foreL: [['lowerarm_l', 1]], foreR: [['lowerarm_r', 1]],
  thighL: [['thigh_l', 1]], thighR: [['thigh_r', 1]], calfL: [['calf_l', 1]], calfR: [['calf_r', 1]],
};
const QUAD = {
  root: [['Body', 1]], spine0: [['Back', 1]], spine1: [['Torso', 0.5], ['Torso2', 0.5]], chest: [['Torso3', 1]],
  neck: [['Neck1', 0.4], ['Neck2', 0.35], ['Neck3', 0.25]], head: [['Head', 1]],
  armL: [['FrontUpperLeg.L', 1]], armR: [['FrontUpperLeg.R', 1]], foreL: [['FrontLowerLeg.L', 1]], foreR: [['FrontLowerLeg.R', 1]],
  thighL: [['BackUpperLeg.L', 1]], thighR: [['BackUpperLeg.R', 1]], calfL: [['BackLowerLeg.L', 1]], calfR: [['BackLowerLeg.R', 1]],
  tail0: [['Tail1', 0.6], ['Tail2', 0.4]], tail1: [['Tail3', 0.5], ['Tail4', 0.5]], tail2: [['Tail5', 0.4], ['Tail6', 0.3], ['Tail7', 0.2], ['Tail8', 0.1]],
  earL: [['Ear1.L', 0.6], ['Ear2.L', 0.4]], earR: [['Ear1.R', 0.6], ['Ear2.R', 0.4]],
};
const legs = (seg, sides = ['l', 'r']) => ['a', 'b', 'c', 'd'].flatMap((k) => sides.map((s) => [`leg_${k}_${seg}_${s}`, 1]));
const SPIDER = {
  root: [['hips', 1]], spine0: [['spine_1', 1]], chest: [['spine_2', 1]], head: [['head', 1]],
  jaw: [['teeth_l', 1], ['teeth_r', 1]],
  armL: [['leg_a_1_l', 1]], armR: [['leg_a_1_r', 1]], foreL: [['leg_a_2_l', 1]], foreR: [['leg_a_2_r', 1]],
  legF: legs(1), legB: legs(2),
  tail0: [['tail_1', 1]], tail1: [['tail_2', 1]], tail2: [['tail_3', 1]],
};
const BIRD = {
  root: [['hips', 1]], spine0: [['spine_1', 1]], chest: [['spine_3', 1]], neck: [['spine_2', 0.5]], head: [['head', 1]],
  jaw: [['mouth_lower', 1]], wingL: [['wing_1_L', 1]], wingR: [['wing_1_R', 1]], tail0: [['tail_1', 1]], tail1: [['tail_2', 1]],
};
const FISH = { head: [['head', 1]], spine0: [['mid', 1]], tail0: [['tail', 1]] };
const STALKER = {
  root: [['hips', 1]], chest: [['chest', 1]], head: [['head', 1]], armL: [['arm_l', 1]], armR: [['arm_r', 1]],
  thighL: [['leg_l', 1]], thighR: [['leg_r', 1]],
};
const STARSPAWN = {
  root: [['pelvis', 1]], chest: [['spine', 1]], head: [['head', 1]], armL: [['arm_l', 1]], armR: [['arm_r', 1]],
  foreL: [['forearm_l', 1]], foreR: [['forearm_r', 1]], thighL: [['leg_l', 1]], thighR: [['leg_r', 1]], calfL: [['shin_l', 1]], calfR: [['shin_r', 1]],
  tent: [['tent_c', 1], ['tent_l', 1], ['tent_r', 1]], wingL: [['wing_l', 1]], wingR: [['wing_r', 1]],
};
const MIGO = { root: [['body', 1]], thighL: [['legs_l', 1]], thighR: [['legs_r', 1]], tail0: [['tail', 1]], wingL: [['wing_l', 1]], wingR: [['wing_r', 1]] };
const SHOGGOTH = { root: [['core', 1]], tent: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [`tent_${i}`, 1]) };

// family: the rig and the body's shape; gait: the clips' own ground speed at
// scale 1 (m/s, walk and run) - set from the species' walk and run speeds, which
// were tuned to the clips (creatures.js plays Run 1.25 times faster), and checked
// against stride lengths (a person's walk 1.4 m/s at ~0.75 m a step).
export const RIGS = { humanoid: HUMANOID, quad: QUAD, spider: SPIDER, bird: BIRD, fish: FISH, stalker: STALKER, starspawn: STARSPAWN, migo: MIGO, shoggoth: SHOGGOTH };
const HUMANOIDS = ['pilgrim', 'warden', 'traveller', 'villager', 'scribe', 'scout', 'elf', 'dwarf', 'orc', 'goblin', 'troll', 'wight', 'heard_cantor'];
export const SPECIES_BODY = {
  wolf: { rig: 'quad', attack: 'bite', ears: true, tail: 'wag' },
  stag: { rig: 'quad', attack: 'butt', ears: false, tail: 'flick' },
  giant_spider: { rig: 'spider', attack: 'strike', tail: 'still' },
  raven: { rig: 'bird', attack: null },
  trout: { rig: 'fish', attack: null },
  choir_stalker: { rig: 'stalker', attack: 'claw' },
  star_spawn: { rig: 'starspawn', attack: 'lash' },
  mi_go: { rig: 'migo', attack: 'pounce', tail: 'still' },
  shoggoth: { rig: 'shoggoth', attack: 'lash' },
};
for (const id of HUMANOIDS) SPECIES_BODY[id] = { rig: 'humanoid', attack: id === 'troll' ? 'smash' : 'swing' };
export const bodyOfSpecies = (id) => SPECIES_BODY[id] || { rig: 'humanoid', attack: 'swing' };
export const rigOf = (id) => RIGS[bodyOfSpecies(id).rig];

// attack timings (s): the whole move; the blow lands at HIT of it
export const ATTACK = {
  swing: { dur: 0.75, hit: 0.58 }, smash: { dur: 1.0, hit: 0.62 }, bite: { dur: 0.55, hit: 0.5 }, butt: { dur: 0.8, hit: 0.55 },
  strike: { dur: 0.7, hit: 0.55 }, claw: { dur: 0.8, hit: 0.58 }, lash: { dur: 0.9, hit: 0.6 }, pounce: { dur: 0.8, hit: 0.55 },
};

// ---------- small quaternion helpers ([x, y, z, w] in flat arrays) ----------
export function qFromEuler(x, y, z, out, o = 0) {
  // order XYZ (as three.js's default Euler)
  const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
  out[o] = s1 * c2 * c3 + c1 * s2 * s3;
  out[o + 1] = c1 * s2 * c3 - s1 * c2 * s3;
  out[o + 2] = c1 * c2 * s3 + s1 * s2 * c3;
  out[o + 3] = c1 * c2 * c3 - s1 * s2 * s3;
  return out;
}
export function qMul(a, ao, b, bo, out, o = 0) {
  const ax = a[ao], ay = a[ao + 1], az = a[ao + 2], aw = a[ao + 3];
  const bx = b[bo], by = b[bo + 1], bz = b[bo + 2], bw = b[bo + 3];
  out[o] = ax * bw + aw * bx + ay * bz - az * by;
  out[o + 1] = ay * bw + aw * by + az * bx - ax * bz;
  out[o + 2] = az * bw + aw * bz + ax * by - ay * bx;
  out[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}
// q' = P^-1 * R * P : a model-frame rotation R as seen in the frame P
export function qConjugateBy(P, po, Rq, ro, out, o = 0) {
  const ix = -P[po], iy = -P[po + 1], iz = -P[po + 2], iw = P[po + 3];
  const inv = _inv;
  inv[0] = ix; inv[1] = iy; inv[2] = iz; inv[3] = iw;
  const t2 = _t2;
  qMul(inv, 0, Rq, ro, t2, 0);
  return qMul(t2, 0, P, po, out, o);
}
const _t2 = new Float64Array(4), _inv = new Float64Array(4);
export function qRotate(q, qo, v, out) {
  // v' = q v q^-1
  const x = v[0], y = v[1], z = v[2], qx = q[qo], qy = q[qo + 1], qz = q[qo + 2], qw = q[qo + 3];
  const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
  out[0] = ix * qw + iw * -qx + iy * -qz - iz * -qy;
  out[1] = iy * qw + iw * -qy + iz * -qx - ix * -qz;
  out[2] = iz * qw + iw * -qz + ix * -qy - iy * -qx;
  return out;
}

// ---------- gait: which clips, how much of each, how fast ----------
// v: ground speed (m/s); turn: yaw rate (rad/s); spec: CREATURE_SPECS entry;
// scale: the individual's size; clips: { walk: s, run: s } durations (0 if missing).
// out: { idle, walk, run, tsWalk, tsRun }. A clip covers its natural speed x scale.
export function gaitBlend(v, turn, spec, scale, clips, out) {
  const ws = Math.max(0.2, spec.walkSpeed || 1.4) * scale;
  const rs = Math.max(ws * 1.2, ((spec.runSpeed || ws * 2.5) / 1.25) * scale);   // creatures.js ran Run 1.25x: the clip's own pace is runSpeed / 1.25
  // stepping on the spot when turning (a body turning 1 rad/s shuffles at ~a third of its walk)
  const shuffle = clamp(Math.abs(turn) * 0.35, 0, 0.45) * ws;
  const ve = Math.max(v, v < ws * 0.25 ? shuffle : 0);
  const hasRun = clips.run > 0, hasWalk = clips.walk > 0;
  let walk = 0, run = 0;
  const go = sstep(0.04 * ws, 0.32 * ws, ve);
  if (hasRun && hasWalk) {
    const k = sstep(ws * 1.1, rs * 0.85, ve);
    walk = go * (1 - k); run = go * k;
  } else if (hasWalk) walk = go;
  else if (hasRun) run = go;
  out.idle = 1 - go; out.walk = walk; out.run = run;
  // playback rates: one shared phase, the blended stride matching the ground speed
  const dw = clips.walk || 1, dr = clips.run || dw;
  const Sw = ws * dw, Sr = rs * dr;                               // stride (one loop of the clip) at this scale
  const wSum = walk + run;
  const S = wSum > 1e-4 ? (Sw * walk + Sr * run) / wSum : Sw;
  const D = ve > 0.02 ? clamp(S / ve, 0.25, 6) : dw;               // seconds per loop at this speed
  out.tsWalk = clamp(dw / D, 0.2, 3);
  out.tsRun = clamp(dr / D, 0.2, 3);
  out.v = ve;
  return out;
}
// The foot slip that remains (m/s) for a clip played at rate ts for ground speed v.
export function footSlip(v, ts, clipSpeed, scale) { return Math.abs(v - ts * clipSpeed * scale); }

// ---------- damped follow (critically damped spring, for head turns) ----------
const _fo = new Float64Array(2);
export function follow(cur, vel, target, dt, w = 8, out = _fo) {
  // out = [pos, vel]; x'' = w^2 (t - x) - 2 w x' (semi-implicit Euler, stable for w dt < 1)
  const h = Math.min(dt, 0.9 / w);
  const a = w * w * (target - cur) - 2 * w * vel;
  const nv = vel + a * h;
  out[0] = cur + nv * h; out[1] = nv;
  return out;
}

// ---------- the layers ----------
// st: the per-creature animation state, made by newAnimState(); out: Float32Array(NCH * 3).
export function newAnimState(seed = 0) {
  return {
    t: (seed % 97) * 0.37, seed,
    look: { yaw: 0, pitch: 0, vy: 0, vp: 0, ty: 0, tp: 0, w: 0 },
    atk: { shape: null, t: -1, dur: 1, anticip: 0 },
    fl: { t: 99, lx: 0, lz: 0, amp: 0 },
    stagger: 0, death: -1, dlx: 1, dlz: 0, alert: 0, moving: 0, speed: 0,
    ear: { t: 0, next: 2 + (seed % 5), side: 1 },
  };
}

// Start an attack (shape from SPECIES_BODY). from: phase to start at (0 = the wind-up,
// the HIT share = straight into the blow, for a bite that lands this frame).
export function startAttack(st, shape, from = 0) {
  const A = ATTACK[shape];
  if (!A) return;
  st.atk.shape = shape; st.atk.dur = A.dur; st.atk.t = from * A.dur;
}
// The blow's direction in the creature's frame (lx: toward its left, lz: forward), amp 0..1.
export function startFlinch(st, lx, lz, amp) {
  const l = Math.hypot(lx, lz) || 1;
  st.fl.t = 0; st.fl.lx = lx / l; st.fl.lz = lz / l; st.fl.amp = clamp(amp, 0.15, 1);
}
// The damped spring of a flinch: 0 at the blow, peaks in ~0.09 s, settles in ~0.6 s.
export function flinchCurve(t) {
  if (t < 0 || t > 1.2) return 0;
  return Math.exp(-6 * t) * Math.sin(Math.min(t * 17, Math.PI * 0.5 + (t * 17 - Math.PI * 0.5) * 0.7));
}
// attack weights at phase p (0..1) of a move whose blow lands at h
export function attackCurves(p, h) {
  const wind = sstep(0, h * 0.92, p) * (1 - sstep(h, h + 0.12, p));
  const blow = sstep(h - 0.08, h + 0.04, p) * (1 - sstep(h + 0.14, 1, p));
  return { wind, blow };
}
// death: the body gives (0..1) and a settle that rings out as it meets the ground
export function deathCurves(t) {
  if (t < 0) return { give: 0, settle: 0 };
  const give = sstep(0, 0.7, t);
  const s = t > 0.55 ? Math.exp(-5 * (t - 0.55)) * Math.sin((t - 0.55) * 16) : 0;
  return { give, settle: s };
}

const add = (o, ch, x, y, z) => { const i = ch * 3; o[i] += x; o[i + 1] += y; o[i + 2] += z; };

// One frame of every layer. ctx: { dt, rig ('humanoid', ...), attack shape, tail mode, ears,
// staggering (bool), dead (bool), deathT, dlx, dlz, lookYaw, lookPitch, lookW (0..1 how much
// it looks), alert (0..1), speed (m/s), idle (0..1 weight of standing) }.
export function evalLayers(st, ctx, out) {
  out.fill(0);
  const dt = ctx.dt || 0;
  st.t += dt;
  const t = st.t, rig = ctx.rig;
  const H = rig === 'humanoid' || rig === 'stalker' || rig === 'starspawn';
  // ---- idle: breathing and a slow weight shift
  const breathHz = ctx.alert > 0.5 ? 0.42 : 0.27;
  const b = Math.sin(t * TAU * breathHz + st.seed);
  const idle = ctx.idle === undefined ? 1 : ctx.idle;
  if (!ctx.dead) {
    add(out, CH.chest, -0.022 * b, 0, 0);
    add(out, CH.spine1, -0.01 * b, 0, 0);
    if (H) { add(out, CH.clavL, 0, 0, 0.012 * b); add(out, CH.clavR, 0, 0, -0.012 * b); }
    if (idle > 0.01 && H) {
      const sh = Math.sin(t * 0.37 + st.seed * 1.7) * 0.035 * idle;
      add(out, CH.root, 0, 0, sh); add(out, CH.chest, 0, 0, -sh * 0.6);
      add(out, CH.head, 0, Math.sin(t * 0.23 + st.seed) * 0.08 * idle * (1 - (ctx.lookW || 0)), 0);
    }
  }
  // ---- head turns (toward a sound, a stone, you)
  const L = st.look;
  const ty = clamp(ctx.lookYaw || 0, -1.15, 1.15), tp = clamp(ctx.lookPitch || 0, -0.45, 0.5), lw = ctx.dead ? 0 : clamp(ctx.lookW || 0, 0, 1);
  let r = follow(L.yaw, L.vy, ty * lw, dt, 7); L.yaw = r[0]; L.vy = r[1];
  r = follow(L.pitch, L.vp, tp * lw, dt, 7); L.pitch = r[0]; L.vp = r[1];
  if (Math.abs(L.yaw) + Math.abs(L.pitch) > 1e-4) {
    if (rig === 'quad' || rig === 'bird') { add(out, CH.neck, -L.pitch * 0.5, L.yaw * 0.55, 0); add(out, CH.head, -L.pitch * 0.5, L.yaw * 0.45, 0); }
    else if (rig === 'humanoid' || rig === 'starspawn') { add(out, CH.chest, 0, L.yaw * 0.2, 0); add(out, CH.neck, -L.pitch * 0.4, L.yaw * 0.35, 0); add(out, CH.head, -L.pitch * 0.6, L.yaw * 0.45, 0); }
    else add(out, CH.head, -L.pitch, L.yaw, 0);
  }
  // ---- ears and tail
  if (ctx.ears && !ctx.dead) {
    const E = st.ear;
    E.t += dt;
    if (E.t > E.next) { E.t = 0; E.next = 1.2 + ((st.seed * 7 + t * 13) % 4); E.side = -E.side; }
    const f = E.t < 0.25 ? Math.sin((E.t / 0.25) * Math.PI) : 0;
    const back = ctx.alert > 0.6 && ctx.attacking ? 0.5 : 0;   // ears pinned back to bite
    add(out, E.side > 0 ? CH.earL : CH.earR, -0.35 * f, 0, 0.25 * f * E.side);
    add(out, CH.earL, back, 0, 0); add(out, CH.earR, back, 0, 0);
    if (ctx.alert > 0.3 && !back) { add(out, CH.earL, -0.15 * ctx.alert, 0, 0); add(out, CH.earR, -0.15 * ctx.alert, 0, 0); }
  }
  if (ctx.tail && !ctx.dead) {
    const sp = ctx.tail === 'wag' ? (ctx.alert > 0.5 ? 1.2 : 2.2) : 1.4;
    const amp = ctx.tail === 'wag' ? (ctx.alert > 0.5 ? 0.06 : 0.16) : ctx.tail === 'flick' ? 0.12 : 0.04;
    const fl = ctx.tail === 'flick' ? Math.max(0, Math.sin(t * 0.9 + st.seed)) ** 8 : 1;
    for (let k = 0; k < 3; k++) add(out, CH.tail0 + k, 0, Math.sin(t * sp * TAU * 0.5 - k * 0.7) * amp * fl, 0);
    if (ctx.tail === 'wag') add(out, CH.tail0, ctx.alert > 0.5 ? -0.25 * ctx.alert : 0.05, 0, 0);   // a wolf's tail rises when it means it
  }
  // ---- wings at rest (raven on the ground does nothing here), tentacles writhe
  if (rig === 'shoggoth' || rig === 'starspawn') {
    const w = ctx.dead ? 0.1 : 1;
    add(out, CH.tent, Math.sin(t * 1.7 + st.seed) * 0.12 * w, Math.sin(t * 1.1) * 0.1 * w, Math.cos(t * 1.3) * 0.08 * w);
  }
  // ---- the attack
  const A = st.atk;
  if (A.shape && A.t >= 0) {
    A.t += dt;
    const p = A.t / A.dur;
    if (p >= 1) { A.shape = null; A.t = -1; }
    else attackPose(out, A.shape, attackCurves(p, ATTACK[A.shape].hit));
  } else if (ctx.anticip > 0.01 && ctx.attackShape) {
    attackPose(out, ctx.attackShape, { wind: clamp(ctx.anticip, 0, 1) * 0.7, blow: 0 });   // closing in: already gathering
  }
  // ---- flinch
  const F = st.fl;
  if (F.t < 1.2) {
    F.t += dt;
    const k = flinchCurve(F.t) * F.amp;
    const pitch = F.lz * 0.32 * k, roll = -F.lx * 0.28 * k;
    add(out, CH.spine0, pitch * 0.4, 0, roll * 0.4); add(out, CH.chest, pitch * 0.6, 0, roll * 0.6);
    add(out, CH.neck, pitch * 0.5, 0, roll * 0.4); add(out, CH.head, pitch * 0.9, -F.lx * 0.3 * k, roll * 0.6);
    if (rig === 'quad') add(out, CH.root, pitch * 0.4, 0, roll * 0.5);
    if (H) { add(out, CH.armL, -0.3 * k, 0, 0.25 * k); add(out, CH.armR, -0.3 * k, 0, -0.25 * k); }
  }
  // ---- stagger
  if (ctx.staggering && !ctx.dead) {
    const w = Math.sin(t * TAU * 1.3), w2 = Math.sin(t * TAU * 0.9 + 1);
    add(out, CH.spine1, 0.12 + 0.05 * w2, 0, 0.1 * w); add(out, CH.head, 0.3, 0, 0.12 * w2);
    if (H) { add(out, CH.armL, -0.2, 0, 0.35 + 0.1 * w); add(out, CH.armR, -0.2, 0, -0.35 - 0.1 * w); add(out, CH.calfL, 0.25, 0, 0); add(out, CH.calfR, 0.2, 0, 0); }
    else if (rig === 'quad') { add(out, CH.neck, 0.35, 0, 0.1 * w); add(out, CH.root, 0, 0, 0.08 * w); }
  }
  // ---- death
  if (ctx.dead) deathPose(out, rig, deathCurves(ctx.deathT || 0), st.seed);
  return out;
}

function attackPose(out, shape, c) {
  const w = c.wind, h = c.blow;
  switch (shape) {
    case 'swing':   // right-handed: draw back and up, twist away, then cut across and down
      add(out, CH.chest, -0.1 * w + 0.22 * h, 0.45 * w - 0.55 * h, 0);
      add(out, CH.spine1, 0.05 * h, 0.15 * w - 0.2 * h, 0);
      add(out, CH.clavR, 0, 0, -0.25 * w);
      add(out, CH.armR, 1.4 * w - 1.1 * h, -0.3 * w + 0.4 * h, -0.9 * w + 0.5 * h);
      add(out, CH.foreR, -0.9 * w + 0.3 * h, 0, 0);
      add(out, CH.armL, -0.4 * h, 0, 0.3 * w);
      add(out, CH.head, 0.05 * h, -0.2 * w, 0);
      break;
    case 'smash':   // both arms overhead, then down with the whole back
      add(out, CH.spine0, -0.15 * w + 0.35 * h, 0, 0); add(out, CH.chest, -0.2 * w + 0.4 * h, 0, 0);
      add(out, CH.armL, -2.4 * w + 2.0 * h, 0, 0.2 * w); add(out, CH.armR, -2.4 * w + 2.0 * h, 0, -0.2 * w);
      add(out, CH.foreL, -0.6 * w, 0, 0); add(out, CH.foreR, -0.6 * w, 0, 0);
      add(out, CH.calfL, 0.3 * h, 0, 0); add(out, CH.calfR, 0.3 * h, 0, 0);
      break;
    case 'claw':    // a stalker: both arms raised wide, then raking in
      add(out, CH.chest, -0.25 * w + 0.35 * h, 0, 0);
      add(out, CH.armL, -1.6 * w + 1.4 * h, 0.4 * w - 0.6 * h, 0.5 * w); add(out, CH.armR, -1.6 * w + 1.4 * h, -0.4 * w + 0.6 * h, -0.5 * w);
      add(out, CH.head, -0.2 * w + 0.35 * h, 0, 0);
      break;
    case 'bite':    // crouch, head low and ears back, then a lunge with the head up and forward
      add(out, CH.root, 0.12 * w - 0.18 * h, 0, 0); add(out, CH.chest, 0.1 * w - 0.1 * h, 0, 0);
      add(out, CH.neck, 0.35 * w - 0.45 * h, 0, 0); add(out, CH.head, 0.25 * w - 0.35 * h, 0, 0.15 * h);
      add(out, CH.armL, -0.3 * h, 0, 0); add(out, CH.armR, -0.3 * h, 0, 0);
      add(out, CH.thighL, 0.25 * w - 0.3 * h, 0, 0); add(out, CH.thighR, 0.25 * w - 0.3 * h, 0, 0);
      add(out, CH.calfL, -0.35 * w, 0, 0); add(out, CH.calfR, -0.35 * w, 0, 0);
      break;
    case 'butt':    // antlers lowered, then driven up and forward
      add(out, CH.neck, 0.55 * w - 0.3 * h, 0, 0); add(out, CH.head, 0.45 * w - 0.6 * h, 0, 0);
      add(out, CH.root, 0.08 * w - 0.12 * h, 0, 0);
      add(out, CH.thighL, -0.2 * h, 0, 0); add(out, CH.thighR, -0.2 * h, 0, 0);
      break;
    case 'strike':  // rear up, front legs high, fangs open; then slam down
      add(out, CH.root, -0.4 * w + 0.25 * h, 0, 0); add(out, CH.chest, -0.2 * w + 0.15 * h, 0, 0);
      add(out, CH.armL, -1.0 * w + 1.3 * h, 0, 0.3 * w); add(out, CH.armR, -1.0 * w + 1.3 * h, 0, -0.3 * w);
      add(out, CH.foreL, -0.5 * w + 0.4 * h, 0, 0); add(out, CH.foreR, -0.5 * w + 0.4 * h, 0, 0);
      add(out, CH.jaw, 0, 0.5 * w - 0.3 * h, 0);
      add(out, CH.head, -0.3 * w + 0.3 * h, 0, 0);
      break;
    case 'lash':    // tentacles drawn back, then whipped forward; the body leans in
      add(out, CH.tent, -0.9 * w + 1.4 * h, 0, 0); add(out, CH.root, -0.12 * w + 0.15 * h, 0, 0);
      add(out, CH.armR, 1.0 * w - 1.2 * h, 0, -0.5 * w); add(out, CH.chest, -0.15 * w + 0.3 * h, 0.3 * w - 0.4 * h, 0);
      add(out, CH.head, -0.2 * w + 0.2 * h, 0, 0);
      break;
    case 'pounce':  // wings flared, body pitched back, then a dive
      add(out, CH.root, -0.35 * w + 0.5 * h, 0, 0);
      add(out, CH.wingL, 0, 0, -0.7 * w + 0.4 * h); add(out, CH.wingR, 0, 0, 0.7 * w - 0.4 * h);
      add(out, CH.thighL, -0.6 * h, 0, 0); add(out, CH.thighR, -0.6 * h, 0, 0);
      add(out, CH.tail0, 0.4 * w, 0, 0);
      break;
    default: break;
  }
}

function deathPose(out, rig, c, seed) {
  const g = c.give, s = c.settle;
  const side = seed % 2 ? 1 : -1;
  if (rig === 'humanoid' || rig === 'starspawn' || rig === 'stalker') {
    add(out, CH.thighL, -0.45 * g, 0, 0.1 * g); add(out, CH.thighR, -0.35 * g, 0, -0.15 * g);
    add(out, CH.calfL, 0.9 * g, 0, 0); add(out, CH.calfR, 0.7 * g, 0, 0);
    add(out, CH.spine0, 0.18 * g + 0.06 * s, 0, 0); add(out, CH.spine1, 0.16 * g, 0, 0.05 * side * g); add(out, CH.chest, 0.12 * g + 0.08 * s, 0, 0);
    add(out, CH.neck, 0.2 * g, 0, 0.25 * side * g); add(out, CH.head, 0.25 * g + 0.15 * s, 0.25 * side * g, 0.35 * side * g);
    add(out, CH.clavL, 0, 0, 0.15 * g); add(out, CH.clavR, 0, 0, -0.15 * g);
    add(out, CH.armL, -0.3 * g + 0.1 * s, 0, 0.6 * g); add(out, CH.armR, -0.15 * g + 0.1 * s, 0, -0.75 * g);
    add(out, CH.foreL, -0.5 * g, 0, 0); add(out, CH.foreR, -0.25 * g, 0, 0);
  } else if (rig === 'quad') {
    add(out, CH.armL, -0.5 * g, 0, 0); add(out, CH.armR, -0.2 * g, 0, 0); add(out, CH.foreL, 0.9 * g, 0, 0); add(out, CH.foreR, 0.5 * g, 0, 0);
    add(out, CH.thighL, 0.5 * g, 0, 0); add(out, CH.thighR, 0.3 * g, 0, 0); add(out, CH.calfL, -0.6 * g, 0, 0); add(out, CH.calfR, -0.4 * g, 0, 0);
    add(out, CH.neck, 0.35 * g + 0.1 * s, 0, 0.2 * side * g); add(out, CH.head, 0.3 * g + 0.2 * s, 0, 0.4 * side * g);
    add(out, CH.tail0, 0.4 * g, 0, 0); add(out, CH.tail1, 0.2 * g, 0, 0);
    add(out, CH.earL, 0.4 * g, 0, 0); add(out, CH.earR, 0.4 * g, 0, 0);
  } else if (rig === 'spider') {
    // the legs curl in under the body, as a dead spider's do (the hydraulics fail)
    add(out, CH.legF, -0.7 * g, 0, 0); add(out, CH.legB, 1.1 * g + 0.1 * s, 0, 0);
    add(out, CH.armL, -0.6 * g, 0, 0); add(out, CH.armR, -0.6 * g, 0, 0);
    add(out, CH.jaw, 0, 0.3 * g, 0); add(out, CH.head, 0.2 * g, 0, 0);
  } else if (rig === 'bird') {
    add(out, CH.wingL, 0, 0, 0.5 * g); add(out, CH.wingR, 0, 0, -0.5 * g); add(out, CH.head, 0.6 * g, 0, 0.5 * g);
  } else if (rig === 'migo') {
    add(out, CH.wingL, 0, 0, 0.8 * g + 0.2 * s); add(out, CH.wingR, 0, 0, -0.8 * g - 0.2 * s);
    add(out, CH.thighL, 0.6 * g, 0, 0); add(out, CH.thighR, 0.6 * g, 0, 0);
  } else if (rig === 'shoggoth') {
    add(out, CH.tent, 0.6 * g + 0.15 * s, 0, 0);
  }
}

// ---------- head-look target in the creature's frame ----------
// d: the target minus the creature's head (world), X: its left, U: its up, Hd: its
// forward (unit vectors). Returns [yaw, pitch] (yaw + to its left, pitch + up).
export function lookAngles(d, X, U, Hd, out = [0, 0]) {
  const lx = d[0] * X[0] + d[1] * X[1] + d[2] * X[2];
  const ly = d[0] * U[0] + d[1] * U[1] + d[2] * U[2];
  const lz = d[0] * Hd[0] + d[1] * Hd[1] + d[2] * Hd[2];
  out[0] = Math.atan2(lx, lz);
  out[1] = Math.atan2(ly, Math.hypot(lx, lz));
  return out;
}
// How much a creature turns its head toward a thing: by its awareness, not behind it.
export function lookWeight(yaw, aware) {
  const behind = sstep(1.9, 2.5, Math.abs(yaw));
  return clamp(aware, 0, 1) * (1 - behind);
}
