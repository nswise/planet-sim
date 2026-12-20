// SPELL LOOKS: what every cast draws, with no three.js in it (cantvisual.js draws
// these arrays; tests/spellfx.test.mjs fires every kind and Voice at it in node).
//
// All of it lives in pools made once at start, so a cast never allocates GPU objects
// and nothing grows however much you cast:
//   glow    additive particles (sparks, embers, motes, streaks) + FLARES after them in
//           the same buffers (the hand, witchlight orbs, flying heads, blooms, the tear)
//   smoke   alpha-blended particles (dust, smoke, mist, rock chips, the Unnamed's dark)
//   marks   ground decals: glowing (shock rings, ripples, glyphs) and dark (scorch,
//           crack, frost), each fading in its own time
//   trails  eye-facing ribbons behind things that fly, and lightning
//   travels, orbs, domes: fixed slots
//   lights  three values the light pool's markers copy (flash, orb, hand): no new lights
// The kind of effect gives the shape (push: a shock ring and sparks thrown out; fire:
// embers, smoke and a scorch; storm: branching lightning ...), the Voice the colour,
// the glyph and the motion (spellstyle.js). Sizes scale with the radius the Verse
// really works at, so the look matches the ring the aim showed.
//
// Vectors in and out are anything with x, y, z (THREE.Vector3 fits), in metres from
// the moon's centre; the eye is at the scene origin (main.js).

import { ParticlePool, particleSpec, SPRITE_NO_NEAR_FADE } from './cantparticles.js';
import { DecalPool, TrailPool } from './spellpools.js';
import { cellOf } from './spellatlas.js';
import { VOICE_LOOK, VOICE_IDS, flashAt, CHOIR_HEX } from './spellstyle.js';
import { mixHex } from './cantaim.js';

export const CAPS = { glow: 2048, smoke: 1024, flares: 48, marksGlow: 48, marksDark: 24, trails: 12, trailPts: 32, travels: 6, orbs: 6, domes: 3, pathMax: 128 };
const HAND0 = 0, ORB0 = 3, HEAD0 = ORB0 + CAPS.orbs * 2, TIMED0 = HEAD0 + CAPS.travels * 2;

const C = {};
for (const n of ['spark', 'ember', 'mote', 'smoke', 'ring', 'rune', 'shard', 'eye', 'branch', 'ripple', 'seal', 'tear', 'scorch', 'crack', 'frost', 'glow']) C[n] = cellOf(n);

const rnd = (a, b) => a + Math.random() * (b - a);
const TRAIL_W = { ITHRAX: 0.05, OUMBRA: 0.11, SAAL: 0.18, UNNAMED: 0.09, FOUNDER: 0.07 };

export class SpellCore {
  constructor(g = 7.8) {
    this.g = g;
    this.glow = new ParticlePool(CAPS.glow, CAPS.flares);
    this.smoke = new ParticlePool(CAPS.smoke);
    this.marksGlow = new DecalPool(CAPS.marksGlow);
    this.marksDark = new DecalPool(CAPS.marksDark);
    this.trails = new TrailPool(CAPS.trails, CAPS.trailPts);
    this.S = particleSpec();
    // flares: fixed slots (0..2 the hand, then orbs, flying heads, then timed ones)
    const F = CAPS.flares;
    this.fOn = new Uint8Array(F); this.fEye = new Uint8Array(F);
    this.fP = new Float64Array(F * 3); this.fV = new Float32Array(F * 3);
    this.fSize = new Float32Array(F); this.fSize1 = new Float32Array(F); this.fSpr = new Float32Array(F);
    this.fRot = new Float32Array(F); this.fRotV = new Float32Array(F); this.fStretch = new Float32Array(F);
    this.fRGB = new Float32Array(F * 3); this.fA = new Float32Array(F); this.fAge = new Float32Array(F); this.fLife = new Float32Array(F);
    this.fFlick = new Float32Array(F); this.fT0 = new Float64Array(F);
    this.flareN = 0;
    // travels
    const T = CAPS.travels;
    this.tOn = new Uint8Array(T); this.tT = new Float32Array(T); this.tDur = new Float32Array(T);
    this.tA = new Float64Array(T * 3); this.tB = new Float64Array(T * 3); this.tHead = new Float64Array(T * 3);
    this.tPath = []; for (let i = 0; i < T; i++) this.tPath.push(new Float64Array(CAPS.pathMax * 3));
    this.tN = new Int32Array(T); this.tTrail = new Int32Array(T).fill(-1); this.tAcc = new Float32Array(T);
    this.tLook = new Array(T).fill(null); this.tBig = new Float32Array(T); this.tT0 = new Float64Array(T);
    // orbs (witchlights)
    const O = CAPS.orbs;
    this.oOn = new Uint8Array(O); this.oP = new Float64Array(O * 3); this.oAge = new Float32Array(O); this.oLife = new Float32Array(O);
    this.oHex = new Int32Array(O); this.oAcc = new Float32Array(O); this.oT0 = new Float64Array(O); this.oA = new Float32Array(O);
    // domes (wards, veils): cantvisual.js shows a mesh per live slot
    const D = CAPS.domes;
    this.dOn = new Uint8Array(D); this.dP = new Float64Array(D * 3); this.dU = new Float32Array(D * 3); this.dR = new Float32Array(D);
    this.dHex = new Int32Array(D); this.dAge = new Float32Array(D); this.dLife = new Float32Array(D); this.dVoice = new Uint8Array(D);
    this.dA = new Float32Array(D); this.dT0 = new Float64Array(D); this.dOp = new Float32Array(D);
    // the hand
    this.hOn = 0; this.hA = 0; this.hT = 0; this.hHex = 0xffffff; this.hVoice = 'SAAL'; this.hBoost = 0; this.hAcc = 0;
    this.handRel = { x: 0.3, y: -0.27, z: -0.62 };
    // lights for the pool's markers (eye-relative positions; i = intensity)
    this.lights = {
      flash: { x: 0, y: 0, z: 0, hex: 0xffffff, i: 0, range: 40 },
      orb: { x: 0, y: 0, z: 0, hex: 0xffffff, i: 0, range: 34 },
      hand: { x: 0, y: 0, z: 0, hex: 0xffffff, i: 0, range: 3.5 },
    };
    this.flashW = { x: 0, y: 0, z: 0, t: 0, dur: 0, i: 0 };
    // a whole-view tint for the biggest impacts (cantvisual.js draws it)
    this.screen = { k: 0, invert: false, hex: 0xffffff, t: 0, dur: 0.25, k0: 0 };
    this.eye = { x: 0, y: 0, z: 0 };
    this.clock = 0;
    // scratch
    this._ta = { x: 1, y: 0, z: 0 }; this._tb = { x: 0, y: 1, z: 0 };
    this._p = new Float64Array(3);
    this._bolt = new Float64Array(32 * 3);
    this.counts = { glow: 0, smoke: 0, marks: 0, trails: 0, flares: 0 };
  }

  // ---------------------------------------------------------------- small helpers
  _basis(U, dir) {
    const d = U.x * dir.x + U.y * dir.y + U.z * dir.z;
    let ax = dir.x - U.x * d, ay = dir.y - U.y * d, az = dir.z - U.z * d, l = Math.hypot(ax, ay, az);
    if (l < 1e-6) { ax = 1 - U.x * U.x; ay = -U.x * U.y; az = -U.x * U.z; l = Math.hypot(ax, ay, az) || 1; }
    const a = this._ta, b = this._tb;
    a.x = ax / l; a.y = ay / l; a.z = az / l;
    b.x = U.y * a.z - U.z * a.y; b.y = U.z * a.x - U.x * a.z; b.z = U.x * a.y - U.y * a.x;
  }
  // Put S at at + ta*x + tb*y + U*h.
  _at(at, U, x, y, h) {
    const a = this._ta, b = this._tb, S = this.S;
    S.x = at.x + a.x * x + b.x * y + U.x * h; S.y = at.y + a.y * x + b.y * y + U.y * h; S.z = at.z + a.z * x + b.z * y + U.z * h;
  }
  _reset(sprite, life, size, c0, c1 = -1, alpha = 1) {
    const S = this.S;
    S.vx = S.vy = S.vz = 0; S.life = life; S.size = size; S.size1 = -1; S.c0 = c0; S.c1 = c1; S.alpha = alpha;
    S.drag = 1.2; S.grav = 1; S.mode = 0; S.tx = S.ty = S.tz = 0; S.spin = 0; S.sprite = sprite; S.rot = Math.random() * 6.28; S.rotv = 0;
    S.stretch = 0; S.flicker = 0; S.fadeIn = 0.1;
    return S;
  }
  _vel(U, ox, oy, sp, up) {    // outward along the ground (ox, oy unit in the tangent plane) + up
    const a = this._ta, b = this._tb, S = this.S;
    S.vx = (a.x * ox + b.x * oy) * sp + U.x * up; S.vy = (a.y * ox + b.y * oy) * sp + U.y * up; S.vz = (a.z * ox + b.z * oy) * sp + U.z * up;
  }
  // a glowing particle, and (for the Unnamed) its split twin in the other colour
  _glowSpawn(look) {
    const ok = this.glow.spawn(this.S);
    const split = look && look.V.split;
    if (ok && split && Math.random() < 0.5) {
      const S = this.S, a = this._ta, c0 = S.c0;
      S.x += a.x * split; S.y += a.y * split; S.z += a.z * split; S.c0 = look.pal.accent; S.c1 = look.pal.deep;
      this.glow.spawn(S);
      S.c0 = c0;
    }
    return ok;
  }

  // A mark on the ground. pool: marksGlow or marksDark.
  _mark(pool, at, U, lift, sprite, hex, alpha, life, s0, s1, opt) {
    const p = this._p;
    p[0] = at.x + U.x * lift; p[1] = at.y + U.y * lift; p[2] = at.z + U.z * lift;
    const c = this._mc || (this._mc = { x: 0, y: 0, z: 0 });
    c.x = p[0]; c.y = p[1]; c.z = p[2];
    return pool.add(c, this._ta, this._tb, sprite, hex, alpha, life, s0, s1, opt);
  }

  // ---------------------------------------------------------------- flares
  _flareSlot(i, x, y, z, eyeRel, sprite, size, hex, alpha) {
    this.fOn[i] = 1; this.fEye[i] = eyeRel ? 1 : 0;
    this.fP[i * 3] = x; this.fP[i * 3 + 1] = y; this.fP[i * 3 + 2] = z;
    this.fSpr[i] = sprite; this.fSize[i] = size; this.fA[i] = alpha; this.fStretch[i] = 0;
    this.fRGB[i * 3] = ((hex >> 16) & 255) / 255; this.fRGB[i * 3 + 1] = ((hex >> 8) & 255) / 255; this.fRGB[i * 3 + 2] = (hex & 255) / 255;
  }
  // A fire-and-forget flare: grows s0 -> s1 and fades over life.
  flare(x, y, z, sprite, hex, alpha, life, s0, s1, flick = 0, rotv = 0, vx = 0, vy = 0, vz = 0, stretch = 0) {
    let best = -1, bt = Infinity;
    for (let i = TIMED0; i < CAPS.flares; i++) { if (!this.fOn[i]) { best = i; break; } if (this.fT0[i] < bt) { bt = this.fT0[i]; best = i; } }
    const i = best;
    this._flareSlot(i, x, y, z, false, sprite, s0, hex, alpha);
    this.fOn[i] = 2; this.fSize1[i] = s1; this.fAge[i] = 0; this.fLife[i] = Math.max(0.03, life); this.fFlick[i] = flick;
    this.fRot[i] = Math.random() * 6.28; this.fRotV[i] = rotv; this.fT0[i] = this.clock;
    this.fV[i * 3] = vx; this.fV[i * 3 + 1] = vy; this.fV[i * 3 + 2] = vz; this.fStretch[i] = stretch;
    this.fT0[i] = this.clock + i * 1e-6;
    return i;
  }

  // ---------------------------------------------------------------- the hand
  setHand(on, hex, voice) { this.hOn = on ? 1 : 0; if (hex !== undefined) this.hHex = hex; if (voice && VOICE_LOOK[voice]) this.hVoice = voice; }
  pulseHand(k = 1) { this.hBoost = Math.max(this.hBoost, k); }
  handWorld(out) { out.x = this.handRel.x + this.eye.x; out.y = this.handRel.y + this.eye.y; out.z = this.handRel.z + this.eye.z; return out; }

  // ---------------------------------------------------------------- the cast leaving the hand
  releaseBurst(hand, dir, U, look) {
    const V = look.V, pal = look.pal, hot = V.inverted ? pal.main : pal.core;
    this._basis(U, dir);
    const n = Math.round(16 + look.count * 0.2);
    for (let i = 0; i < n; i++) {
      const S = this._reset(C[V.spark], rnd(0.18, 0.4), look.size * rnd(0.3, 0.7), hot, pal.main, look.opacity);
      S.x = hand.x; S.y = hand.y; S.z = hand.z;
      const sp = look.speed * rnd(0.4, 1.1);
      S.vx = dir.x * sp + rnd(-1.4, 1.4); S.vy = dir.y * sp + rnd(-1.4, 1.4); S.vz = dir.z * sp + rnd(-1.4, 1.4);
      S.drag = 3.5; S.grav = 0; S.stretch = 0.03 * V.stretch; S.flicker = V.flicker * 0.6;
      this._glowSpawn(look);
    }
    // the Voice's glyph bursts open from the fingers
    this.flare(hand.x, hand.y, hand.z, C[look.glyph], pal.main, 0.9 * look.opacity, 0.32, 0.05, 0.5, V.flicker, 4);
    this.flare(hand.x, hand.y, hand.z, C.glow, hot, 0.8 * look.opacity, 0.16, 0.1, 0.45);
    if (look.vulgar) for (let i = 0; i < 10; i++) {
      const S = this._reset(C.shard, rnd(0.3, 0.6), look.size, CHOIR_HEX, 0x2a0040, 0.9);
      S.x = hand.x; S.y = hand.y; S.z = hand.z; S.vx = rnd(-2, 2); S.vy = rnd(-2, 2); S.vz = rnd(-2, 2); S.drag = 3; S.grav = 0; S.flicker = 0.7;
      this.glow.spawn(S);
    }
    this.pulseHand(1.6);
    if (look.light > 0) this.flash(hand, look.lightHex, look.light * 0.35, 0.12);
  }

  // ---------------------------------------------------------------- something flying
  // a -> b over dur seconds; path: optional world points (a BOLT's arc), n of them.
  // big: a falling star. Returns the slot (for the sound to follow), -1 if none.
  travel(a, b, dur, look, path = null, n = 0, big = 0) {
    let s = -1, bt = Infinity;
    for (let i = 0; i < CAPS.travels; i++) { if (!this.tOn[i]) { s = i; break; } if (this.tT0[i] < bt) { bt = this.tT0[i]; s = i; } }
    if (this.tOn[s]) this._endTravel(s);
    this.tOn[s] = 1; this.tT[s] = 0; this.tDur[s] = Math.max(0.05, dur); this.tLook[s] = look; this.tBig[s] = big; this.tAcc[s] = 0; this.tT0[s] = this.clock + s * 1e-6;
    const A = this.tA, B = this.tB, i3 = s * 3;
    A[i3] = a.x; A[i3 + 1] = a.y; A[i3 + 2] = a.z; B[i3] = b.x; B[i3 + 1] = b.y; B[i3 + 2] = b.z;
    const m = path && n > 1 ? Math.min(n, CAPS.pathMax) : 0;
    if (m) {
      // resample the arc to at most pathMax points
      const P = this.tPath[s];
      for (let k = 0; k < m; k++) { const j = Math.min(n - 1, Math.round((k * (n - 1)) / (m - 1))); P[k * 3] = path[j * 3]; P[k * 3 + 1] = path[j * 3 + 1]; P[k * 3 + 2] = path[j * 3 + 2]; }
    }
    this.tN[s] = m;
    const V = look.V, w = (TRAIL_W[look.voice] || 0.08) * (big ? 6 : 1) * (look.wide ? 1.3 : 1);
    this.tTrail[s] = this.trails.start(V.inverted ? look.pal.main : look.pal.main, w, 0.85 * look.opacity, big ? 0.9 : 0.35 * V.lifeMul, big ? 1.5 : 0.18);
    this.trails.push(this.tTrail[s], a.x, a.y, a.z);
    this.tHead[i3] = a.x; this.tHead[i3 + 1] = a.y; this.tHead[i3 + 2] = a.z;
    return s;
  }
  travelPos(s, out) { if (s < 0 || !this.tOn[s]) return null; out.x = this.tHead[s * 3]; out.y = this.tHead[s * 3 + 1]; out.z = this.tHead[s * 3 + 2]; return out; }

  // A star falling out of the rings onto b (Star-Call): from high above, fast.
  fallFrom(b, U, dur, look) {
    const a = this._fa || (this._fa = { x: 0, y: 0, z: 0 });
    const ox = rnd(-1, 1), oy = rnd(-1, 1), oz = rnd(-1, 1), ol = Math.hypot(ox, oy, oz) || 1;
    a.x = b.x + U.x * 180 + (ox / ol) * 40; a.y = b.y + U.y * 180 + (oy / ol) * 40; a.z = b.z + U.z * 180 + (oz / ol) * 40;
    return this.travel(a, b, dur, look, null, 0, 1);
  }

  _endTravel(s) {
    this.tOn[s] = 0; this.trails.release(this.tTrail[s]); this.tTrail[s] = -1;
    this.fOn[HEAD0 + s * 2] = 0; this.fOn[HEAD0 + s * 2 + 1] = 0; this.tLook[s] = null;
  }

  _stepTravel(s, dt) {
    const look = this.tLook[s], V = look.V, pal = look.pal, big = this.tBig[s];
    this.tT[s] += dt;
    const k = Math.min(1, this.tT[s] / this.tDur[s]), i3 = s * 3, H = this.tHead;
    const m = this.tN[s];
    if (m > 1) {
      const P = this.tPath[s], f = k * (m - 1), i = Math.min(m - 2, Math.floor(f)), t = f - i;
      H[i3] = P[i * 3] + (P[i * 3 + 3] - P[i * 3]) * t; H[i3 + 1] = P[i * 3 + 1] + (P[i * 3 + 4] - P[i * 3 + 1]) * t; H[i3 + 2] = P[i * 3 + 2] + (P[i * 3 + 5] - P[i * 3 + 2]) * t;
    } else {
      const A = this.tA, B = this.tB;
      // Saal's heavy streak eases in; the others go straight
      const kk = look.voice === 'SAAL' ? k * k * (3 - 2 * k) : k;
      H[i3] = A[i3] + (B[i3] - A[i3]) * kk; H[i3 + 1] = A[i3 + 1] + (B[i3 + 1] - A[i3 + 1]) * kk; H[i3 + 2] = A[i3 + 2] + (B[i3 + 2] - A[i3 + 2]) * kk;
    }
    let hx = H[i3], hy = H[i3 + 1], hz = H[i3 + 2];
    if (V.crawl > 0 && !big) {    // Oumbra's streak twitches like a spark looking for ground
      const j = 0.06 * V.crawl;
      hx += rnd(-j, j); hy += rnd(-j, j); hz += rnd(-j, j);
    }
    this.trails.push(this.tTrail[s], hx, hy, hz);
    // the head: a hot core in a halo
    const hot = V.inverted ? pal.accent : pal.core;
    this._flareSlot(HEAD0 + s * 2, hx, hy, hz, false, C.glow, (0.35 + look.size * 1.8) * (big ? 5 : 1), pal.main, look.opacity);
    this._flareSlot(HEAD0 + s * 2 + 1, hx, hy, hz, false, big ? C.ember : C[look.glyph], (0.12 + look.size * 0.6) * (big ? 4 : 1), hot, look.opacity);
    this.fRotV[HEAD0 + s * 2 + 1] = 0; this.fRot[HEAD0 + s * 2 + 1] = this.tT[s] * 6;
    if (V.flicker) this.fA[HEAD0 + s * 2] *= 1 - V.flicker * 0.4 * (Math.sin(this.clock * 70 + s) > 0 ? 1 : 0);
    // what it sheds
    this.tAcc[s] += dt * (big ? 260 : 50 + look.count * 0.4);
    while (this.tAcc[s] >= 1) {
      this.tAcc[s] -= 1;
      const S = this._reset(big ? C.ember : C[V.spark], rnd(0.2, 0.45) * V.lifeMul * (big ? 2 : 1), look.size * rnd(0.4, 0.8) * (big ? 2.5 : 1), hot, pal.main, look.opacity * 0.8);
      S.x = hx + rnd(-0.06, 0.06); S.y = hy + rnd(-0.06, 0.06); S.z = hz + rnd(-0.06, 0.06);
      S.vx = rnd(-0.5, 0.5); S.vy = rnd(-0.5, 0.5); S.vz = rnd(-0.5, 0.5); S.drag = 2; S.grav = look.voice === 'SAAL' ? 0.8 : 0;
      S.flicker = V.flicker * 0.7;
      if (big) { S.c0 = 0xffffff; S.c1 = 0xff6b35; S.vx *= 6; S.vy *= 6; S.vz *= 6; }
      this._glowSpawn(look);
      if (V.inverted && Math.random() < 0.4) {        // the Unnamed leaves a dark smear
        const D = this._reset(C.smoke, rnd(0.4, 0.8), look.size * 2, pal.dark, pal.deep, 0.5);
        D.x = hx; D.y = hy; D.z = hz; D.grav = 0; D.drag = 2;
        this.smoke.spawn(D);
      }
      if (look.vulgar && Math.random() < 0.15) {
        const D = this._reset(C.shard, 0.4, look.size, CHOIR_HEX, 0x2a0040, 0.8);
        D.x = hx; D.y = hy; D.z = hz; D.grav = 0; D.flicker = 0.7;
        this.glow.spawn(D);
      }
    }
    if (k >= 1) this._endTravel(s);
  }

  // ---------------------------------------------------------------- the witchlight orb
  orb(at, hex, life) {
    let s = -1, bt = Infinity;
    for (let i = 0; i < CAPS.orbs; i++) { if (!this.oOn[i]) { s = i; break; } if (this.oT0[i] < bt) { bt = this.oT0[i]; s = i; } }
    this.oOn[s] = 1; this.oP[s * 3] = at.x; this.oP[s * 3 + 1] = at.y; this.oP[s * 3 + 2] = at.z;
    this.oAge[s] = 0; this.oLife[s] = Math.max(1, life); this.oHex[s] = hex; this.oAcc[s] = 0; this.oT0[s] = this.clock + s * 1e-6;
    return { slot: s };
  }

  // ---------------------------------------------------------------- lights and the screen
  flash(at, hex, intensity, dur) {
    const f = this.flashW;
    f.x = at.x; f.y = at.y; f.z = at.z; f.t = 0; f.dur = dur; f.i = intensity * 20;
    this.lights.flash.hex = hex;
  }
  screenFlash(k, hex, invert, dur = 0.25) {
    const s = this.screen;
    if (k <= s.k) return;
    s.k = s.k0 = k; s.hex = hex; s.invert = !!invert; s.t = 0; s.dur = dur;
  }

  // ---------------------------------------------------------------- domes
  dome(at, U, r, hex, life, op, voice) {
    let s = -1, bt = Infinity;
    for (let i = 0; i < CAPS.domes; i++) { if (!this.dOn[i]) { s = i; break; } if (this.dT0[i] < bt) { bt = this.dT0[i]; s = i; } }
    this.dOn[s] = 1; this.dP[s * 3] = at.x; this.dP[s * 3 + 1] = at.y; this.dP[s * 3 + 2] = at.z;
    this.dU[s * 3] = U.x; this.dU[s * 3 + 1] = U.y; this.dU[s * 3 + 2] = U.z;
    this.dR[s] = r; this.dHex[s] = hex; this.dAge[s] = 0; this.dLife[s] = life; this.dOp[s] = op;
    this.dVoice[s] = Math.max(0, VOICE_IDS.indexOf(voice)); this.dT0[s] = this.clock + s * 1e-6;
    return s;
  }

  // ---------------------------------------------------------------- impacts: one shape per kind
  // at: world point; U: local up there; dir: the cast's direction; look: spellstyle.js
  // lookFor(); radius: the radius the Verse really works at (m).
  // opts: { line: {from}, toward, orbAt, domeLife }
  impact(at, U, dir, look, radius, opts = {}) {
    const r = Math.max(0.6, radius), V = look.V, K = look.K, pal = look.pal, op = look.opacity;
    const hot = V.inverted ? pal.main : pal.core;
    const n = look.count, nd = look.dust, sz = look.size, sp = look.speed, L = look.life;
    const G = this.marksGlow, Dk = this.marksDark;
    this._basis(U, dir);
    const disk = (rr) => { const a = Math.random() * 6.2832, d = Math.sqrt(Math.random()) * rr; this._dx = Math.cos(a) * d; this._dy = Math.sin(a) * d; this._da = a; };
    switch (look.kind) {
      case 'push': {
        this._mark(G, at, U, 0.08, C.ring, pal.main, op, L * 0.6, 0.3, r * look.ring * 1.1, { ease: 3 });
        this._mark(G, at, U, 0.09, C.ring, pal.accent, op * 0.6, L * 0.8, 0.2, r * look.ring * 0.7, { ease: 3, delay: 0.06 });
        this.flare(at.x + U.x * 0.6, at.y + U.y * 0.6, at.z + U.z * 0.6, C.glow, hot, op, 0.2, r * 0.6, r * 1.6);
        for (let i = 0; i < n; i++) {
          disk(r * 0.3); this._reset(C[V.spark], L * rnd(0.4, 1), sz * rnd(0.4, 0.9), hot, pal.main, op);
          this._at(at, U, this._dx, this._dy, 0.3);
          const s = sp * rnd(0.5, 1.2), ox = Math.cos(this._da), oy = Math.sin(this._da);
          this._vel(U, ox, oy, s, s * rnd(0.1, 0.45));
          const S = this.S; S.vx += dir.x * s * 0.4; S.vy += dir.y * s * 0.4; S.vz += dir.z * s * 0.4;
          S.drag = 2.2; S.grav = 0.6; S.stretch = 0.05 * V.stretch; S.flicker = V.flicker * 0.5;
          this._glowSpawn(look);
        }
        this._dust(at, U, look, nd, r * 0.7, sp * 0.3, 0.12);
        if (opts.line) this._dustAlong(opts.line.from, at, U, look);
        break;
      }
      case 'pull': {
        const tg = opts.toward || at;
        this._mark(G, at, U, 0.08, C.ring, pal.main, op * 0.8, L * 0.9, r * look.ring * 1.7, 0.2, { ease: 1.6, fadeIn: 0.2, fadeOut: 0.7 });
        for (let i = 0; i < n; i++) {
          disk(r); this._reset(C[V.spark], L * rnd(0.6, 1), sz * rnd(0.5, 1), pal.main, hot, op);
          this._at(at, U, this._dx * 1.4, this._dy * 1.4, rnd(0.2, 2.2));
          const S = this.S; S.mode = 1; S.tx = tg.x; S.ty = tg.y; S.tz = tg.z; S.drag = 0; S.grav = 0; S.stretch = 0.07 * V.stretch; S.fadeIn = 0.3;
          this._glowSpawn(look);
        }
        for (let i = 0; i < nd; i++) {
          disk(r); const S = this._reset(C.smoke, rnd(0.8, 1.4), rnd(0.3, 0.6), K.dust, -1, 0.3 * op);
          this._at(at, U, this._dx, this._dy, 0.1); S.mode = 1; S.tx = tg.x; S.ty = tg.y; S.tz = tg.z; S.drag = 0; S.grav = 0;
          this.smoke.spawn(S);
        }
        break;
      }
      case 'fire': {
        const E = K.embers;
        for (let i = 0; i < n; i++) {
          disk(r); const violet = (look.voice === 'OUMBRA' && Math.random() < 0.3) || Math.random() < 0.12;
          this._reset(C.ember, L * rnd(0.5, 1), sz * rnd(0.4, 1), violet ? pal.core : E[0], violet ? pal.main : E[2], op);
          this._at(at, U, this._dx, this._dy, 0.05);
          const S = this.S, s = sp * rnd(0.5, 1.2);
          S.vx = U.x * s + rnd(-0.7, 0.7); S.vy = U.y * s + rnd(-0.7, 0.7); S.vz = U.z * s + rnd(-0.7, 0.7);
          S.drag = 0.9; S.grav = -0.12; S.size1 = S.size * 0.3; S.flicker = 0.3; S.stretch = 0.02;
          this.glow.spawn(S);
        }
        for (let i = 0; i < 14; i++) {          // flame tongues: big soft licks, fast and short
          disk(r * 0.6); const S = this._reset(C.smoke, rnd(0.35, 0.6), rnd(0.4, 0.8) * Math.max(1, r * 0.5), E[1], E[3], 0.55 * op);
          this._at(at, U, this._dx, this._dy, 0.2); S.vx = U.x * 3.5; S.vy = U.y * 3.5; S.vz = U.z * 3.5; S.grav = -0.3; S.drag = 1; S.size1 = S.size * 0.4; S.fadeIn = 0.25;
          this.glow.spawn(S);
        }
        this._smokeColumn(at, U, look, nd, r * 0.6, K.dust, 0.38);
        for (let i = 0; i < 12; i++) {         // heat shimmer: big pale, nearly clear puffs
          disk(r * 0.8); const S = this._reset(C.smoke, rnd(1, 1.8), rnd(0.8, 1.4), 0xfff3e0, -1, 0.06 * op);
          this._at(at, U, this._dx, this._dy, 0.3); S.vx = U.x * 1.5; S.vy = U.y * 1.5; S.vz = U.z * 1.5; S.grav = -0.08; S.drag = 0.6; S.size1 = S.size * 2;
          this.smoke.spawn(S);
        }
        this._mark(Dk, at, U, 0.04, C.scorch, 0x140c08, 0.8, look.markLife, r * 0.5, r * 1.2, { ease: 4, fadeIn: 0.01, fadeOut: 0.8, rot: Math.random() * 6.28 });
        this._mark(G, at, U, 0.06, C.ring, E[1], op * 0.5, 0.5, 0.3, r * 1.5, { ease: 3 });
        break;
      }
      case 'quench': {
        for (let i = 0; i < nd; i++) {          // a low cold mist that spreads
          disk(r * 0.4); const S = this._reset(C.smoke, L * rnd(0.6, 1.2), rnd(0.6, 1.2), K.dust, mixHex(K.dust, pal.main, 0.3), 0.3 * op);
          this._at(at, U, this._dx, this._dy, 0.2); this._vel(U, Math.cos(this._da), Math.sin(this._da), rnd(0.6, 2.4), 0.25);
          S.drag = 0.9; S.grav = -0.01; S.size1 = S.size * 2.6; S.fadeIn = 0.2;
          this.smoke.spawn(S);
        }
        for (let i = 0; i < n; i++) {           // steam rising
          disk(r); const S = this._reset(C.mote, rnd(0.8, 1.6), sz, pal.core, pal.main, 0.3 * op);
          this._at(at, U, this._dx, this._dy, 0.1); S.vx = U.x * rnd(1, 3); S.vy = U.y * rnd(1, 3); S.vz = U.z * rnd(1, 3); S.grav = -0.2; S.drag = 1;
          this._glowSpawn(look);
        }
        this._mark(Dk, at, U, 0.04, C.frost, 0xe8f2ff, 0.7, look.markLife, r * 0.4, r * 1.1, { ease: 3, rot: Math.random() * 6.28 });
        this._mark(G, at, U, 0.07, C.ring, pal.main, op * 0.5, 1.2, 0.3, r * look.ring, { ease: 2 });
        break;
      }
      case 'light': {
        const o = opts.orbAt || at;
        this.flare(o.x, o.y, o.z, C.glow, pal.main, 0.8 * op, 0.8, 1.5, 3 + r);
        this.flare(o.x, o.y, o.z, C[look.glyph], hot, 0.7 * op, 1.0, 0.3, 1.6, V.flicker, 1.5);
        for (let i = 0; i < n; i++) {
          const S = this._reset(C.mote, L * rnd(0.6, 1.2), sz * rnd(0.5, 1), hot, pal.main, op);
          S.x = o.x + rnd(-0.6, 0.6); S.y = o.y + rnd(-0.6, 0.6); S.z = o.z + rnd(-0.6, 0.6);
          S.mode = 2; S.tx = o.x; S.ty = o.y; S.tz = o.z; S.spin = sp * 1.4; S.drag = 1.2; S.grav = -0.05;
          this._glowSpawn(look);
        }
        this._mark(G, at, U, 0.06, C.eye, pal.main, op * 0.35, 1.6, r * 0.3, r * 1.2, { ease: 2, rot: Math.random() * 6.28 });
        break;
      }
      case 'veil': {
        for (let i = 0; i < n; i++) {
          const a = Math.random() * 6.2832, d = r * rnd(0.4, 1); this._reset(0, 0, 0, 0);
          this._at(at, U, Math.cos(a) * d, Math.sin(a) * d, rnd(0, 1.6));
          const dark = i % 2 === 0, S = this.S;
          S.sprite = dark ? C.smoke : C.mote; S.life = L * rnd(0.6, 1); S.size = sz * (dark ? 3 : 1) * rnd(0.6, 1.2);
          S.c0 = dark ? 0x140c24 : pal.main; S.c1 = dark ? 0x050208 : pal.deep; S.alpha = dark ? 0.5 * op : 0.8 * op;
          S.vx = U.x * sp * 0.3; S.vy = U.y * sp * 0.3; S.vz = U.z * sp * 0.3; S.mode = 2; S.tx = at.x; S.ty = at.y; S.tz = at.z; S.spin = -sp * 1.3; S.drag = 0.4; S.grav = 0;
          if (dark) this.smoke.spawn(S); else this._glowSpawn(look);
        }
        this._mark(G, at, U, 0.07, C.ring, pal.main, op * 0.5, L * 0.8, r * look.ring * 1.4, r * 0.4, { ease: 1.5 });
        break;
      }
      case 'stone': {
        const RK = K.rock;
        this._mark(G, at, U, 0.08, C.ring, pal.main, op * 0.5, 0.5, 0.3, r * look.ring, { ease: 3 });
        for (let i = 0; i < Math.round(nd * 0.5); i++) {       // chips of rock: thrown, spinning, falling back
          disk(r * 0.6); const S = this._reset(C.shard, rnd(0.9, 1.8), rnd(0.06, 0.22) * (look.wide ? 1.3 : 1), RK[i % 3], -1, 0.95);
          this._at(at, U, this._dx, this._dy, 0.2); const s = sp * rnd(0.3, 1);
          this._vel(U, Math.cos(this._da), Math.sin(this._da), s * 0.6, s);
          S.drag = 0.3; S.grav = 1; S.rotv = rnd(-14, 14); S.fadeIn = 0.02;
          this.smoke.spawn(S);
        }
        this._dust(at, U, look, Math.round(nd * 0.6), r * 0.6, sp * 0.4, 0.1);
        for (let i = 0; i < Math.round(n * 0.6); i++) {
          disk(r * 0.4); this._reset(C[V.spark], rnd(0.25, 0.5), sz, hot, pal.main, op);
          this._at(at, U, this._dx, this._dy, 0.1); const S = this.S;
          S.vx = rnd(-3, 3) + U.x * 3; S.vy = rnd(-3, 3) + U.y * 3; S.vz = rnd(-3, 3) + U.z * 3; S.grav = 1; S.stretch = 0.04;
          this._glowSpawn(look);
        }
        this._mark(Dk, at, U, 0.04, C.crack, 0x140e0a, 0.85, look.markLife, r * 0.9, r * 1.25, { ease: 6, fadeIn: 0.01, fadeOut: 0.75, rot: Math.random() * 6.28 });
        break;
      }
      case 'water': {
        const ice = mixHex(0xdff3ff, pal.core, 0.4);
        this._mark(G, at, U, 0.08, C.ring, pal.main, op, 0.8, 0.3, r * look.ring, { ease: 2.5 });
        for (let i = 0; i < n; i++) {
          disk(r * 0.5); this._reset(C.shard, L * rnd(0.5, 1), sz * rnd(0.6, 1.3), ice, pal.main, op);
          this._at(at, U, this._dx, this._dy, 0.1); const s = sp * rnd(0.3, 1);
          this._vel(U, Math.cos(this._da), Math.sin(this._da), s, s); const S = this.S; S.drag = 0.6; S.grav = 1; S.rotv = rnd(-10, 10);
          this._glowSpawn(look);
        }
        for (let i = 0; i < nd; i++) {
          disk(r); const S = this._reset(C.smoke, rnd(1, 2), rnd(0.4, 0.8), K.dust, -1, 0.3);
          this._at(at, U, this._dx, this._dy, 0.1); S.vx = U.x * 0.4; S.vy = U.y * 0.4; S.vz = U.z * 0.4; S.drag = 1; S.grav = -0.02; S.size1 = S.size * 2;
          this.smoke.spawn(S);
        }
        this._mark(Dk, at, U, 0.04, C.frost, 0xeef6ff, 0.65, look.markLife, r * 0.5, r * 1.1, { ease: 3, rot: Math.random() * 6.28 });
        break;
      }
      case 'wind': {
        for (let i = 0; i < n; i++) {
          const a = Math.random() * 6.2832, d = r * rnd(0.4, 1); this._reset(C.spark, L * rnd(0.6, 1), sz * rnd(0.6, 1.2), mixHex(0xf1f5f9, pal.core, 0.5), pal.main, 0.8 * op);
          this._at(at, U, Math.cos(a) * d, Math.sin(a) * d, rnd(0, 1.4)); const S = this.S;
          S.vx = U.x * sp * 0.4; S.vy = U.y * sp * 0.4; S.vz = U.z * sp * 0.4; S.mode = 2; S.tx = at.x; S.ty = at.y; S.tz = at.z; S.spin = sp * 1.3; S.drag = 0.4; S.grav = -0.2; S.stretch = 0.06;
          this._glowSpawn(look);
        }
        this._dust(at, U, look, nd, r, 1.5, -0.05);
        this._mark(G, at, U, 0.07, C.ring, pal.main, op * 0.4, L * 0.7, 0.3, r * look.ring, { ease: 2 });
        break;
      }
      case 'bell': {
        const nr = look.rings, slow = V.ringSlow;
        for (let k = 0; k < nr; k++) {
          this._mark(G, at, U, 0.08 + 0.005 * k, k === 0 ? C.ripple : C.ring, k % 2 ? pal.accent : pal.main, op * (1 - 0.18 * k), (1.0 + k * 0.3) / slow, 0.4, r * look.ring * (0.7 + 0.35 * k), { ease: 1.8, delay: (k * 0.22) / slow });
        }
        for (let i = 0; i < nd; i++) {          // dust jumping off the ground and falling back
          disk(r); const S = this._reset(C.smoke, rnd(0.8, 1.6), rnd(0.3, 0.7), K.dust, -1, 0.4 * op);
          this._at(at, U, this._dx, this._dy, 0.05); const s = rnd(1, 3); S.vx = U.x * s; S.vy = U.y * s; S.vz = U.z * s; S.drag = 2; S.grav = 0.6;
          this.smoke.spawn(S);
        }
        for (let i = 0; i < n; i++) {
          disk(r * 0.4); this._reset(C.ember, rnd(0.5, 1), sz, hot, pal.accent, op * 0.7);
          this._at(at, U, this._dx, this._dy, 0.2); const S = this.S; S.vx = rnd(-1, 1); S.vy = rnd(-1, 1); S.vz = rnd(-1, 1); S.grav = 0;
          this._glowSpawn(look);
        }
        this._mark(Dk, at, U, 0.04, C.crack, 0x140e0a, 0.5, look.markLife, r * 0.5, r * 0.7, { ease: 5, rot: Math.random() * 6.28 });
        break;
      }
      case 'sight': {
        this._mark(G, at, U, 0.09, C.eye, pal.main, op * 0.9, L, r * 0.2, r * look.ring * 1.1, { ease: 2, rot: Math.random() * 6.28 });
        this._mark(G, at, U, 0.08, C.ring, pal.core, op * 0.5, L * 1.2, 0.3, r * look.ring * 0.8, { ease: 2, delay: 0.15 });
        for (let i = 0; i < n; i++) {
          disk(r); this._reset(C.mote, L * rnd(0.6, 1.2), sz, hot, pal.main, op * 0.8);
          this._at(at, U, this._dx, this._dy, 0.1); const S = this.S; S.vx = U.x * sp; S.vy = U.y * sp; S.vz = U.z * sp; S.drag = 0.5; S.grav = -0.05; S.fadeIn = 0.4;
          this._glowSpawn(look);
        }
        break;
      }
      case 'storm': {
        this._lightning(at, U, look);
        this._mark(G, at, U, 0.08, C.ring, pal.core, op, L * 0.6, 0.3, r * look.ring * 1.2, { ease: 3 });
        this._mark(Dk, at, U, 0.04, C.scorch, 0x0e0a10, 0.75, look.markLife, r * 0.4, r * 0.9, { ease: 5, rot: Math.random() * 6.28 });
        for (let i = 0; i < n; i++) {
          disk(r * 0.3); this._reset(C.spark, L * rnd(0.4, 1), sz * rnd(0.4, 0.9), 0xffffff, pal.main, op);
          this._at(at, U, this._dx, this._dy, 0.2); const s = sp * rnd(0.5, 1.2);
          this._vel(U, Math.cos(this._da), Math.sin(this._da), s, s * 0.6); const S = this.S; S.drag = 2.2; S.grav = 0.6; S.stretch = 0.06;
          this._glowSpawn(look);
        }
        this._dust(at, U, look, nd, r * 0.7, sp * 0.3, 0.12);
        break;
      }
      case 'ward': {
        for (let i = 0; i < n; i++) {
          disk(r); this._reset(C.spark, L * rnd(0.5, 1), sz * rnd(0.5, 1), pal.core, pal.deep, op);
          this._at(at, U, this._dx, this._dy, 0.1); const s = sp * rnd(0.4, 1.1), S = this.S;
          S.vx = U.x * s + rnd(-0.6, 0.6); S.vy = U.y * s + rnd(-0.6, 0.6); S.vz = U.z * s + rnd(-0.6, 0.6); S.drag = 1.2; S.grav = 0.4; S.stretch = 0.06;
          this._glowSpawn(look);
        }
        this._mark(G, at, U, 0.07, C.seal, pal.main, op * 0.95, look.markLife, r * 0.5, r * 0.85, { ease: 6, spin: 0.25, fadeIn: 0.08, fadeOut: 0.7 });
        this._mark(G, at, U, 0.075, C.rune, pal.accent, op * 0.6, look.markLife * 0.8, r * 0.3, r * 0.5, { ease: 6, spin: -0.5 });
        this._mark(G, at, U, 0.08, C.ring, pal.core, op * 0.7, 0.9, 0.3, r, { ease: 3 });
        break;
      }
      case 'beast': {
        const tx = at.x + U.x, ty = at.y + U.y, tz = at.z + U.z;
        for (let i = 0; i < n; i++) {
          disk(r); this._reset(C.shard, L * rnd(0.6, 1), sz * rnd(0.5, 1), pal.main, pal.deep, op * 0.9);
          this._at(at, U, this._dx, this._dy, rnd(0, 1.8)); const S = this.S;
          S.mode = 1; S.tx = tx; S.ty = ty; S.tz = tz; S.drag = 0; S.grav = 0; S.stretch = 0.08; S.flicker = 0.8; S.fadeIn = 0.3;
          this._glowSpawn(look);
        }
        for (let i = 0; i < nd; i++) {
          disk(r * 0.6); const S = this._reset(C.smoke, rnd(1.4, 2.6), rnd(0.6, 1.2), pal.dark, K.dust, 0.55 * op);
          this._at(at, U, this._dx, this._dy, 0.2); S.vx = U.x * rnd(0.4, 1.4); S.vy = U.y * rnd(0.4, 1.4); S.vz = U.z * rnd(0.4, 1.4); S.drag = 0.8; S.grav = -0.05; S.size1 = S.size * 2;
          this.smoke.spawn(S);
        }
        this._mark(Dk, at, U, 0.04, C.scorch, 0x12001a, 0.6, look.markLife, r * 0.3, r * 0.8, { ease: 3 });
        this._mark(G, at, U, 0.07, C.ring, pal.main, op * 0.6, L * 0.6, r * look.ring * 1.3, 0.3, { ease: 2 });
        if (!look.tear) this._tear(at, U, pal.main, 0.7);
        break;
      }
      case 'star': {
        const E = K.embers;
        this._mark(G, at, U, 0.08, C.ring, 0xffffff, op, L * 0.6, 0.5, r * look.ring * 1.3, { ease: 3 });
        this._mark(G, at, U, 0.09, C.ring, E[2], op * 0.7, L, 0.5, r * look.ring * 2.6, { ease: 3, delay: 0.08 });
        this._mark(Dk, at, U, 0.03, C.crack, 0x0e0a08, 0.9, look.markLife, r * 1.3, r * 1.6, { ease: 8, rot: Math.random() * 6.28 });
        this._mark(Dk, at, U, 0.035, C.scorch, 0x100a06, 0.7, look.markLife, r * 1.6, r * 2.2, { ease: 6, rot: Math.random() * 6.28 });
        this.flare(at.x + U.x, at.y + U.y, at.z + U.z, C.glow, 0xffffff, op, 0.35, r, r * 5);
        for (let i = 0; i < n; i++) {
          disk(r * 0.3); this._reset(i % 3 ? C.ember : C.spark, L * rnd(0.4, 1), sz * rnd(0.4, 1), E[0], E[2], op);
          this._at(at, U, this._dx, this._dy, 0.3); const s = sp * rnd(0.4, 1.1);
          this._vel(U, Math.cos(this._da), Math.sin(this._da), s, s * rnd(0.3, 0.9)); const S = this.S; S.drag = 1.4; S.grav = 0.8; S.stretch = 0.05; S.size1 = S.size * 0.3;
          this.glow.spawn(S);
        }
        this._smokeColumn(at, U, look, nd, r, K.dust, 0.5);
        break;
      }
      default:
        this._mark(G, at, U, 0.08, C.ring, pal.main, op, 0.8, 0.3, r, { ease: 3 });
    }
    // the Voice signs every Verse it speaks (wards are already the Founders', the beast the Unnamed's)
    if (!(look.kind === 'ward' && look.voice === 'FOUNDER') && !(look.kind === 'beast' && look.voice === 'UNNAMED')) this._voiceMark(at, U, look, r);
    if (look.dome) this.dome(at, U, look.kind === 'veil' ? Math.max(2.2, r) : r, look.kind === 'veil' ? pal.deep : pal.main, opts.domeLife || 3, op, look.voice);
    if (look.seal && look.kind !== 'ward') this._mark(G, at, U, 0.07, C.seal, look.soft ? 0xfbbf24 : pal.main, op * 0.9, 4, Math.max(1.2, r * 0.6), Math.max(1.2, r * 0.8), { ease: 6, spin: 0.3 });
    if (look.tear) this._tear(at, U, look.choir || pal.main, look.vulgar ? 1 : 0.7);
    if (look.light > 0) this.flash({ x: at.x + U.x * 1.2, y: at.y + U.y * 1.2, z: at.z + U.z * 1.2 }, look.lightHex, look.light, look.kind === 'storm' ? 0.35 : 0.25);
    const dist = Math.hypot(at.x - this.eye.x, at.y - this.eye.y, at.z - this.eye.z);
    const sf = flashAt(look.kind, look.voice, dist, look.vulgar);
    if (sf) this.screenFlash(sf.k, sf.invert ? 0xffffff : look.lightHex, sf.invert, sf.invert ? 0.18 : 0.3);
  }

  // The Voice's own signature, added to any kind.
  _voiceMark(at, U, look, r) {
    const V = look.V, pal = look.pal, op = look.opacity, G = this.marksGlow;
    switch (look.voice) {
      case 'ITHRAX':        // the Eye opens on the ground and a thin ring runs out
        this._mark(G, at, U, 0.1, C.eye, pal.main, op * 0.55, 1.4, r * 0.4, r * 1.1, { ease: 3, rot: Math.random() * 6.28, fadeOut: 0.4 });
        this._mark(G, at, U, 0.11, C.ring, pal.core, op * 0.5, 0.9, 0.2, r * 1.8, { ease: 2.5, delay: 0.05 });
        break;
      case 'OUMBRA': {      // branching fire on the ground, and motes crawling outward from it
        this._mark(G, at, U, 0.1, C.branch, pal.main, op * 0.75, 0.7, r * 0.5, r * 1.3, { ease: 5, rot: Math.random() * 6.28, fadeOut: 0.3 });
        const m = Math.round(14 + look.count * 0.15);
        for (let i = 0; i < m; i++) {
          const a = Math.random() * 6.2832, d = r * Math.sqrt(Math.random()) * 0.8;
          this._reset(C.mote, rnd(0.8, 1.6), look.size * 0.6, i % 3 ? pal.main : pal.accent, pal.deep, op);
          this._at(at, U, Math.cos(a) * d, Math.sin(a) * d, 0.15);
          const S = this.S; S.mode = 2; S.tx = at.x; S.ty = at.y; S.tz = at.z; S.spin = rnd(-3, 3); S.drag = 0.8; S.grav = 0.05; S.flicker = 0.4;
          this._vel(U, Math.cos(a), Math.sin(a), rnd(0.6, 1.8), 0.2);
          this.glow.spawn(S);
        }
        break;
      }
      case 'SAAL':          // slow rings rolling out through the ground
        if (look.kind !== 'bell') for (let k = 0; k < 2; k++) this._mark(G, at, U, 0.1 + 0.005 * k, k ? C.ring : C.ripple, k ? pal.accent : pal.main, op * 0.6, 1.6 / V.ringSlow * 0.6, 0.4, r * (1.3 + 0.5 * k), { ease: 1.6, delay: 0.12 + k * 0.3 });
        break;
      case 'UNNAMED': {     // a dark knot that should not be there
        for (let i = 0; i < 16; i++) {
          const S = this._reset(C.smoke, rnd(0.6, 1.2), look.size * 3, pal.dark, pal.deep, 0.7 * op);
          this._at(at, U, rnd(-0.4, 0.4), rnd(-0.4, 0.4), rnd(0.4, 1.4)); S.grav = 0; S.drag = 2; S.size1 = S.size * 0.2; S.flicker = 0.6;
          this.smoke.spawn(S);
        }
        this._mark(G, at, U, 0.1, C.tear, pal.accent, op * 0.5, 0.6, r * 0.4, r * 0.9, { ease: 3, rot: Math.random() * 6.28 });
        break;
      }
      case 'FOUNDER':       // a crisp seal pressed into the ground
        this._mark(G, at, U, 0.1, C.seal, pal.main, op * 0.7, 2.2, r * 0.6, r * 0.7, { ease: 8, spin: 0.4, fadeOut: 0.5 });
        break;
    }
  }

  _dust(at, U, look, count, rr, sp, grav) {
    const K = look.K;
    if (!K.dust) return;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.2832, d = Math.sqrt(Math.random()) * rr;
      const S = this._reset(C.smoke, rnd(1.2, 2.4), rnd(0.5, 1.1), K.dust, -1, 0.45 * look.opacity);
      this._at(at, U, Math.cos(a) * d, Math.sin(a) * d, 0.1);
      this._vel(U, Math.cos(a), Math.sin(a), sp * rnd(0.5, 1.5), rnd(0.5, 2.5));
      S.drag = 2.6; S.grav = grav; S.size1 = S.size * 2.2; S.fadeIn = 0.15;
      this.smoke.spawn(S);
    }
  }
  _smokeColumn(at, U, look, count, rr, hex, alpha) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.2832, d = Math.sqrt(Math.random()) * rr;
      const S = this._reset(C.smoke, rnd(1.8, 3.2), rnd(0.6, 1.2), hex, -1, alpha);
      this._at(at, U, Math.cos(a) * d, Math.sin(a) * d, 0.4);
      const s = rnd(0.8, 1.8); S.vx = U.x * s; S.vy = U.y * s; S.vz = U.z * s; S.drag = 0.7; S.grav = -0.1; S.size1 = S.size * 3; S.fadeIn = 0.15;
      this.smoke.spawn(S);
    }
  }
  _dustAlong(from, to, U, look) {
    const n = Math.min(40, Math.round(look.dust * 0.5)), K = look.K;
    if (!K.dust) return;
    for (let i = 0; i < n; i++) {
      const k = Math.random(), drop = 1.6 * (1 - k);
      const S = this._reset(C.smoke, rnd(0.8, 1.6), rnd(0.4, 0.9), K.dust, -1, 0.35 * look.opacity);
      S.x = from.x + (to.x - from.x) * k - U.x * drop; S.y = from.y + (to.y - from.y) * k - U.y * drop; S.z = from.z + (to.z - from.z) * k - U.z * drop;
      const s = rnd(0.5, 2); S.vx = U.x * s; S.vy = U.y * s; S.vz = U.z * s; S.drag = 2.4; S.grav = 0.1; S.size1 = S.size * 2;
      this.smoke.spawn(S);
    }
  }
  // The Choir's tear: a flickering rip in the air, leaking sparks.
  _tear(at, U, hex, op) {
    this.flare(at.x + U.x * 1.6, at.y + U.y * 1.6, at.z + U.z * 1.6, C.tear, hex, op, 1.4, 0.5, 0.9, 0.7, 0, U.x, U.y, U.z, 2.4);
    for (let i = 0; i < 26; i++) {
      const h = rnd(0.4, 2.8), S = this._reset(C.shard, rnd(0.6, 1.3), 0.12, hex, 0x2a0040, 0.9);
      S.x = at.x + U.x * h; S.y = at.y + U.y * h; S.z = at.z + U.z * h;
      S.vx = rnd(-1.2, 1.2); S.vy = rnd(-1.2, 1.2); S.vz = rnd(-1.2, 1.2); S.drag = 1.6; S.grav = -0.05; S.flicker = 0.7;
      this.glow.spawn(S);
    }
  }
  // Branching lightning from the sky to at: three static trails.
  _lightning(at, U, look) {
    const B = this._bolt, N = 24, pal = look.pal;
    this._basis(U, this._ta);
    const ox = rnd(-12, 12), oy = rnd(-12, 12);
    const top = this._tp || (this._tp = { x: 0, y: 0, z: 0 });
    top.x = at.x + U.x * 70 + this._ta.x * ox + this._tb.x * oy; top.y = at.y + U.y * 70 + this._ta.y * ox + this._tb.y * oy; top.z = at.z + U.z * 70 + this._ta.z * ox + this._tb.z * oy;
    for (let i = 0; i < N; i++) {
      const k = i / (N - 1), j = i === 0 || i === N - 1 ? 0 : 2.4 * Math.sin(k * Math.PI) + 0.4;
      B[i * 3] = top.x + (at.x - top.x) * k + rnd(-j, j); B[i * 3 + 1] = top.y + (at.y - top.y) * k + rnd(-j, j); B[i * 3 + 2] = top.z + (at.z - top.z) * k + rnd(-j, j);
    }
    this.trails.setStatic(pal.core === 0x14001c ? pal.main : 0xffffff, 0.45, 1, 0.42, B, N, 0.6);
    this.trails.setStatic(pal.main, 1.4, 0.35, 0.42, B, N, 0.6);           // its glow
    for (let br = 0; br < 2; br++) {                                         // two branches
      const s0 = 6 + Math.floor(Math.random() * 10), M = 10;
      const bx = B[s0 * 3], by = B[s0 * 3 + 1], bz = B[s0 * 3 + 2];
      const dx = rnd(-1, 1) * 2.5, dy = rnd(-1, 1) * 2.5, dz = rnd(-1, 1) * 2.5;
      const P = this._br || (this._br = new Float64Array(12 * 3));
      for (let i = 0; i < M; i++) {
        P[i * 3] = bx + (dx - U.x * 1.8) * i + rnd(-0.8, 0.8); P[i * 3 + 1] = by + (dy - U.y * 1.8) * i + rnd(-0.8, 0.8); P[i * 3 + 2] = bz + (dz - U.z * 1.8) * i + rnd(-0.8, 0.8);
      }
      this.trails.setStatic(pal.main, 0.2, 0.8, 0.3, P, M, 0.7);
    }
  }

  // ---------------------------------------------------------------- each frame
  // eye: the player's position (world); U, F, Rt: the view's frame. Writes every array
  // the GPU reads. No allocation.
  step(dt, eye, U, F, Rt) {
    this.clock += dt;
    this.eye.x = eye.x; this.eye.y = eye.y; this.eye.z = eye.z;
    // travels first (they shed particles and push trail points)
    for (let s = 0; s < CAPS.travels; s++) if (this.tOn[s]) this._stepTravel(s, dt);
    // orbs
    let newest = -1, nt = -1;
    for (let s = 0; s < CAPS.orbs; s++) {
      const fi = ORB0 + s * 2;
      if (!this.oOn[s]) { this.fOn[fi] = this.fOn[fi + 1] = 0; continue; }
      this.oAge[s] += dt;
      const life = this.oLife[s], k = this.oAge[s] / life;
      if (k >= 1) { this.oOn[s] = 0; this.fOn[fi] = this.fOn[fi + 1] = 0; continue; }
      const a = 0.85 * (k > 1 - 3 / life ? ((1 - k) * life) / 3 : Math.min(1, k * life * 2));
      this.oA[s] = a;
      const bob = Math.sin(this.oAge[s] * 2.6) * 0.14, i3 = s * 3;
      const x = this.oP[i3] + U.x * bob, y = this.oP[i3 + 1] + U.y * bob, z = this.oP[i3 + 2] + U.z * bob;
      const pulse = 1 + 0.06 * Math.sin(this.oAge[s] * 7.3);
      this._flareSlot(fi, x, y, z, false, C.glow, 1.3 * pulse, this.oHex[s], a);
      this._flareSlot(fi + 1, x, y, z, false, C.ember, 0.4, 0xffffff, a);
      this.oAcc[s] += dt * 5;
      while (this.oAcc[s] >= 1) {
        this.oAcc[s] -= 1;
        const S = this._reset(C.mote, rnd(1, 2), 0.05, 0xffffff, this.oHex[s], 0.8 * a);
        S.x = x + rnd(-0.3, 0.3); S.y = y + rnd(-0.3, 0.3); S.z = z + rnd(-0.3, 0.3);
        S.mode = 2; S.tx = x; S.ty = y; S.tz = z; S.spin = 2; S.grav = 0.02; S.drag = 1;
        this.glow.spawn(S);
      }
      if (this.oT0[s] > nt) { nt = this.oT0[s]; newest = s; }
    }
    // the hand
    this.hT += dt;
    this.hA += (this.hOn - this.hA) * Math.min(1, dt * 10);
    this.hBoost = Math.max(0, this.hBoost - dt * 3);
    const ha = this.hA, hb = this.hBoost;
    const HL = this.lights.hand;
    if (ha > 0.01 || hb > 0.01) {
      const h = this.handRel, dn = -0.27 - 0.08 * (1 - ha);
      h.x = Rt.x * 0.3 + F.x * 0.62 + U.x * dn; h.y = Rt.y * 0.3 + F.y * 0.62 + U.y * dn; h.z = Rt.z * 0.3 + F.z * 0.62 + U.z * dn;
      const V = VOICE_LOOK[this.hVoice], pulse = 0.9 + 0.1 * Math.sin(this.hT * 6);
      const flick = V.flicker ? 1 - V.flicker * 0.35 * (Math.sin(this.hT * 41) > 0.3 ? 1 : 0) : 1;
      this._flareSlot(HAND0, h.x, h.y, h.z, true, C.glow + SPRITE_NO_NEAR_FADE, (0.15 + 0.1 * hb) * pulse, this.hHex, Math.min(1, 0.8 * ha + hb * 0.5) * flick);
      this._flareSlot(HAND0 + 1, h.x, h.y, h.z, true, C.rune + SPRITE_NO_NEAR_FADE, 0.12 + 0.04 * hb, this.hHex, Math.min(1, 0.9 * ha + hb * 0.3));
      this.fRot[HAND0 + 1] = this.hT * 1.4;
      this._flareSlot(HAND0 + 2, h.x, h.y, h.z, true, C[V.glyph] + SPRITE_NO_NEAR_FADE, 0.07 + 0.03 * hb, V.inverted ? V.accent : V.core, Math.min(1, 0.85 * ha) * flick);
      this.fRot[HAND0 + 2] = -this.hT * 2.3;
      // a few motes curling off the fingers while the Verse waits
      this.hAcc += dt * 30 * (ha > 0.5 ? 1 : 0);
      while (this.hAcc >= 1) {
        this.hAcc -= 1;
        const S = this._reset(C.mote, rnd(0.3, 0.6), 0.02, V.inverted ? V.accent : V.core, this.hHex, 0.8);
        S.x = h.x + eye.x; S.y = h.y + eye.y; S.z = h.z + eye.z;
        S.vx = U.x * 0.4 + rnd(-0.1, 0.1); S.vy = U.y * 0.4 + rnd(-0.1, 0.1); S.vz = U.z * 0.4 + rnd(-0.1, 0.1);
        S.grav = 0; S.drag = 1; S.sprite = C.mote + SPRITE_NO_NEAR_FADE; S.flicker = V.flicker * 0.5;
        this.glow.spawn(S);
      }
      HL.x = h.x; HL.y = h.y; HL.z = h.z; HL.hex = this.hHex; HL.i = 1.5 * ha + 4 * hb;
    } else { this.fOn[HAND0] = this.fOn[HAND0 + 1] = this.fOn[HAND0 + 2] = 0; HL.i = 0; }
    // timed flares
    for (let i = TIMED0; i < CAPS.flares; i++) {
      if (this.fOn[i] !== 2) continue;
      this.fAge[i] += dt;
      if (this.fAge[i] >= this.fLife[i]) { this.fOn[i] = 0; continue; }
      this.fRot[i] += this.fRotV[i] * dt;
    }
    // particles and marks
    const n1 = this.glow.step(dt, this.g, eye), n2 = this.smoke.step(dt, this.g, eye);
    this.marksGlow.step(dt, eye); this.marksDark.step(dt, eye);
    this.trails.step(dt, eye);
    // flares go into the glow buffers after the particles
    this.flareN = this._writeFlares(n1, eye);
    // domes
    for (let s = 0; s < CAPS.domes; s++) {
      if (!this.dOn[s]) continue;
      this.dAge[s] += dt;
      const k = this.dAge[s] / this.dLife[s];
      if (k >= 1) { this.dOn[s] = 0; this.dA[s] = 0; continue; }
      this.dA[s] = this.dOp[s] * 0.55 * (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85);
    }
    // lights
    const f = this.flashW, FL = this.lights.flash;
    if (f.t < f.dur) {
      f.t += dt;
      const k = Math.min(1, f.t / f.dur);
      FL.x = f.x - eye.x; FL.y = f.y - eye.y; FL.z = f.z - eye.z; FL.i = f.i * (1 - k) * (1 - k);
    } else FL.i = 0;
    const OL = this.lights.orb;
    if (newest >= 0) {
      const fi = ORB0 + newest * 2;
      OL.x = this.fP[fi * 3] - eye.x; OL.y = this.fP[fi * 3 + 1] - eye.y; OL.z = this.fP[fi * 3 + 2] - eye.z;
      OL.hex = this.oHex[newest]; OL.i = 13 * this.oA[newest];
    } else OL.i = 0;
    // the screen tint
    const sc = this.screen;
    if (sc.k > 0) { sc.t += dt; sc.k = sc.t >= sc.dur ? 0 : sc.k0 * (1 - sc.t / sc.dur) * (1 - sc.t / sc.dur); }
    const c = this.counts;
    c.glow = n1; c.smoke = n2; c.marks = this.marksGlow.n + this.marksDark.n; c.flares = this.flareN; c.trails = this.trails.drawCount;
  }

  _writeFlares(base, eye) {
    const P = this.glow, pos = P.pos, vel = P.vel, col = P.col, misc = P.misc;
    let m = 0;
    for (let i = 0; i < CAPS.flares; i++) {
      const on = this.fOn[i];
      if (!on) continue;
      const j = base + m, j3 = j * 3, j4 = j * 4, i3 = i * 3;
      let a = this.fA[i], size = this.fSize[i];
      if (on === 2) {
        const k = this.fAge[i] / this.fLife[i];
        size = this.fSize[i] + (this.fSize1[i] - this.fSize[i]) * (1 - (1 - k) * (1 - k));
        a *= k < 0.1 ? k / 0.1 : 1 - (k - 0.1) / 0.9;
        if (this.fFlick[i] > 0) a *= 1 - this.fFlick[i] * 0.5 * (1 + Math.sin(this.fAge[i] * 61 + i * 3.1) * Math.sin(this.fAge[i] * 23));
      }
      if (this.fEye[i]) { pos[j3] = this.fP[i3]; pos[j3 + 1] = this.fP[i3 + 1]; pos[j3 + 2] = this.fP[i3 + 2]; }
      else { pos[j3] = this.fP[i3] - eye.x; pos[j3 + 1] = this.fP[i3 + 1] - eye.y; pos[j3 + 2] = this.fP[i3 + 2] - eye.z; }
      vel[j3] = this.fV[i3]; vel[j3 + 1] = this.fV[i3 + 1]; vel[j3 + 2] = this.fV[i3 + 2];
      col[j4] = this.fRGB[i3]; col[j4 + 1] = this.fRGB[i3 + 1]; col[j4 + 2] = this.fRGB[i3 + 2]; col[j4 + 3] = a;
      misc[j4] = size; misc[j4 + 1] = this.fSpr[i]; misc[j4 + 2] = this.fRot[i]; misc[j4 + 3] = this.fStretch[i];
      m++;
    }
    return m;
  }

  // How much is alive (for the F3 line and the tests).
  live() { return this.glow.n + this.smoke.n + this.flareN + this.marksGlow.n + this.marksDark.n; }
}
