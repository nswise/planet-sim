// CAST FEEL: aiming and releasing a Verse (CANT.md "How casting feels now").
//
// The flow, with the keys the Cant already had (no new key):
//   X            readies the active Verse: a crosshair, "Verse ready: <name>", the hand
//                glows with its Voice and the aim preview shows where it will land;
//   X again, or  releases it there (left click no longer digs, builds or locks the
//   left click   pointer while a Verse is readied);
//   right click  lets it go unspoken (Escape too, and opening the grimoire or build mode).
//   The grimoire's Cast button readies the Verse instead of firing it blind.
//
// The aim: the view ray against the ground (a cheap ray-march of the height function
// every frame, cantaim.js marchHeight, checked against the real chunk meshes and
// buildings every second frame, the way digging2.js aims), clamped to the Verse's
// range. Area Verses show a ring that follows the ground at the real radius (red and
// refused when out of range), pushes and pulls a cone from the hand, fire and felling
// a line to the point or tree, SELF Verses a ring at your feet, BOLT its real arc.
// On release cantfx.js pays the Verse at once and changes the world when the effect
// arrives (a streak from the hand, a BOLT's ballistic flight, Star-Call's falling star);
// cantvisual.js and cantsound.js give each kind its own shape and each Voice its own
// colour, glyph and timbre (spellstyle.js: SPELL LOOKS), a short camera
// kick marks big pushes and quakes, and the HUD says what the Verse did ("Push: the
// boulder rolls 6 m"), or why it fizzled.
//
// main.js: one install line, the X key and the grimoire's Cast button call into here;
// this wraps cant.update (no frame line of its own).

import * as THREE from 'three';
import { R } from './planet.js';
import { NEAR_LEVEL } from './lod.js';
import { compileVerse } from './cant.js';
import { aimSpec, clampAim, aimRefusal, marchHeight, boltPath, verseLoudness, kickFor, BOLT, quenchFire } from './cantaim.js';
import { lookFor, voiceSound, styleHex, styleVoice, travelTime } from './spellstyle.js';
import { CantVisuals } from './cantvisual.js';
import { CantSound } from './cantsound.js';

const RING_N = 40;               // ground ring points (each one height sample when the ring moves)
const MESH_EVERY = 2;            // frames between mesh raycasts (the ray-march runs every frame)
const LOOK_FAR = 80;             // how far the aim looks for ground (to say how far "too far" is)
const LOOK_MIN = 40;

const hexCss = (h) => '#' + h.toString(16).padStart(6, '0');
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function installCastFeel(d) {
  const f = new CastFeel(d);
  if (typeof window !== 'undefined') window.__castFeel = f;
  return f;
}

class CastFeel {
  constructor(d) {
    this.d = d;
    this.cant = d.cant;
    this.vis = new CantVisuals(d.scene, { camera: d.camera, renderer: d.renderer });   // compiles its shaders now
    this.snd = new CantSound(d.soundscape);
    this.state = 'idle';
    this.comp = null; this.spec = null; this.look = null; this.sp = null; this.hex = 0xffffff; this.voice = 'SAAL'; this.strength = 1;
    this.recompT = 0;
    this.pending = [];             // effects on their way: { t, apply, comp, ... }
    this.tracks = [];              // pushed bodies whose roll is reported when they stop
    this.kickAmp = 0; this.kickT = 0;
    this.frame = 0;
    // the aim, refreshed each frame while readied
    this.aim = { ok: false, why: 'nothing', dist: -1, hitDist: -1, point: new THREE.Vector3(), tree: null, fromMesh: false };
    this.meshDist = -1; this.meshFrame = -99; this.treeT = 0;
    this.ray = new THREE.Raycaster();
    this.GW = [0, 0];
    this.heightAt = (ux, uy, uz) => { d.terrain.groundWater(ux, uy, uz, this.GW); return Math.max(this.GW[0], this.GW[1]); };
    this.ringPts = new Float64Array(RING_N * 3);
    this.ringKey = { x: 0, y: 0, z: 0, r: -1, flat: false };
    this.arcPts = new Float64Array(Math.ceil(BOLT.MAX_T / BOLT.DT + 4) * 3);
    this.arcRel = new Float32Array(72 * 3);
    this.arcRes = null; this.arcFrame = -99;
    this.lineRel = new Float32Array(2 * 3);
    this.ms = 0; this.msAvg = 0;
    this._v = new THREE.Vector3(); this._w = new THREE.Vector3(); this._Rt = new THREE.Vector3();
    this.last = null;
    this._tp = { x: 0, y: 0, z: 0 };
    this._travelPos = (slot) => this.vis.travelPos(slot, this._tp);   // a flight's sound follows it

    // witchlight orbs share the one pooled light (cantvisual.js)
    this.cant.orbHook = (p, hex, life) => this.vis.orb(p, hex, life);
    // the old Verses call fire.extinguishNear: give them the quench they expected
    if (d.fire && typeof d.fire.extinguishNear !== 'function') d.fire.extinguishNear = (p, r) => quenchFire(d.fire, p, r);

    this._dom();
    this._input();
    // run after the Cant's own update (main.js calls cant.update every frame, after the camera is set)
    const up0 = this.cant.update.bind(this.cant);
    this.cant.update = (o) => { up0(o); try { this.update(o); } catch (e) { console.warn('cast feel', e); } };
  }

  // ---------------------------------------------------------------- input
  pressX(e) {
    if (e && e.repeat) return;
    if (this.state === 'ready') this.release();
    else this.ready();
  }

  ready() {
    if (this.d.isBlocked && this.d.isBlocked()) return false;
    const comp = this._compile();
    if (!comp.valid) {
      this.cant._toast(`The Verse falls apart: ${comp.reason}`);
      this.snd.fizzle();
      return false;
    }
    this.state = 'ready';
    this.meshFrame = -99; this.ringKey.r = -1; this.arcFrame = -99;
    this.vis.setHand(true, this.hex, this.voice);
    this.snd.ready(this.sp);
    this._showDom(true);
    return true;
  }

  cancel(say = false) {
    if (this.state !== 'ready') return;
    this._stopReady();
    if (say) { this.cant._toast('The Verse is let go unspoken'); this.snd.fizzle(); }
  }

  _stopReady() {
    this.state = 'idle';
    this.vis.setHand(false);
    this.vis.hidePreview();
    this.snd.unready();
    this._showDom(false);
  }

  release() {
    if (this.state !== 'ready') return;
    if (this.d.isBlocked && this.d.isBlocked()) { this.cancel(false); return; }
    const spec = this.spec, a = this.aim;
    if (!a.ok && spec.shape !== 'self' && spec.shape !== 'cone') {
      const msg = spec.shape === 'arc' ? `Out of range: the bolt would not come down within ${Math.round(spec.range)} m of flight`
        : spec.tree && a.why === 'nothing' ? `Aim at a tree trunk or the ground: this Verse reaches ${spec.range.toFixed(0)} m`
        : aimRefusal(spec, a.why, a.hitDist);
      this.cant._toast(msg);
      this.snd.fizzle();
      this._flashDom();
      return;                                         // still readied: aim closer and try again
    }
    const o = this.last;
    const ctx = this.d.getCtx();
    ctx.aim = { point: a.point.clone(), dir: (o ? o.F : ctx.F).clone(), tree: a.tree, spec };
    ctx.schedule = (apply, comp) => this._schedule(apply, comp);
    this._stopReady();
    const comp = this.cant.castActive(ctx);
    if (!comp || !comp.valid) this.snd.fizzle();
  }

  _input() {
    if (typeof addEventListener !== 'function') return;
    const canvas = this.d.renderer && this.d.renderer.domElement;
    // capture on the window, so this runs before main.js's canvas handler (dig, build,
    // pointer lock) and stops it while a Verse is readied
    addEventListener('mousedown', (e) => {
      if (this.state !== 'ready' || !canvas || document.pointerLockElement !== canvas) return;
      if (e.button === 0) { e.stopPropagation(); e.preventDefault(); this.release(); }
      else if (e.button === 2) { e.stopPropagation(); e.preventDefault(); this.cancel(true); this._noMenuUntil = performance.now() + 400; }
    }, true);
    addEventListener('contextmenu', (e) => { if (this.state === 'ready' || performance.now() < (this._noMenuUntil || 0)) e.preventDefault(); }, true);
    addEventListener('keydown', (e) => { if (e.code === 'Escape' && this.state === 'ready') this.cancel(true); });
  }

  // ---------------------------------------------------------------- the Verse being held
  _compile() {
    const ctx = this.d.getCtx();
    const comp = compileVerse(this.cant.getActiveVerse(), this.cant.buildEnv(ctx));
    if (!comp.valid) return comp;
    this.comp = comp;
    this.strength = typeof this.cant.previewStrength === 'function' ? this.cant.previewStrength(comp) : 1;
    this.spec = aimSpec(comp, this.strength);
    this.look = lookFor(this.spec.kind, comp, this.strength);
    this.sp = voiceSound(this.spec.kind, comp, verseLoudness(comp));
    this.hex = styleHex(comp, this.spec.kind);
    this.voice = styleVoice(comp, this.spec.kind);
    if (this.state === 'ready') this.vis.setHand(true, this.hex, this.voice);
    return comp;
  }

  // ---------------------------------------------------------------- each frame
  update(o) {
    const t0 = performance.now();
    const { pos, U, F, dt } = o;
    this.last = o;
    this.frame++;
    const Rt = this._Rt.crossVectors(F, U).normalize();
    if (this.state === 'ready') {
      if (this.d.isBlocked && this.d.isBlocked()) this.cancel(false);
      else {
        // the place can change under a held Verse (a fire, a gale, shelter): look again twice a second
        this.recompT += dt;
        if (this.recompT > 0.5) { this.recompT = 0; const c = this._compile(); if (!c.valid) this.cancel(true); }
        if (this.state === 'ready') { this._aimFrame(pos, U, F, Rt); this._domFrame(); }
      }
    }
    // effects arriving
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      p.t -= dt;
      if (p.t <= 0) { this.pending.splice(i, 1); this._arrive(p, pos); }
    }
    // pushed bodies: report the roll when they stop
    for (let i = this.tracks.length - 1; i >= 0; i--) {
      const k = this.tracks[i], b = k.body;
      k.age += dt;
      if (b.dead || (!b.awake && k.age > 0.4) || k.age > 9) {
        this.tracks.splice(i, 1);
        const dist = Math.hypot(b.x - k.start.x, b.y - k.start.y, b.z - k.start.z);
        if (dist > 0.3) this.cant._toast(`${k.who}: ${k.label} ${k.verb} ${dist < 10 ? dist.toFixed(1) : Math.round(dist)} m`);
      }
    }
    this.vis.update(dt, pos, U, F, Rt);
    this.snd.setListener(pos, F, U, Rt);
    // camera kick: a jolt up that settles (main.js sets the camera fresh each frame)
    if (this.kickAmp > 1e-4 && this.d.camera) {
      this.kickT += dt;
      const env = Math.exp(-8 * this.kickT);
      if (env < 0.01) this.kickAmp = 0;
      else this.d.camera.rotateX(this.kickAmp * env * Math.cos(26 * this.kickT));
    }
    this.ms = performance.now() - t0;
    this.msAvg += (this.ms - this.msAvg) * 0.05;
  }

  // ---------------------------------------------------------------- the aim
  _aimFrame(pos, U, F, Rt) {
    const spec = this.spec, a = this.aim, vis = this.vis;
    a.tree = null; a.fromMesh = false;
    if (spec.shape === 'self') {
      const gh = this.heightAt(U.x, U.y, U.z);
      a.point.copy(U).multiplyScalar(R + gh);
      a.ok = true; a.why = null; a.dist = 0;
      this._ring(a.point, Math.max(0.8, spec.radius), F, true, false);
      if (spec.dash) {
        const h = vis.handRel;
        this._line(h, this._w.copy(h).addScaledVector(F, 6), true);
      } else vis.hidePreview({ line: true });
      vis.hidePreview({ cone: true });
      return;
    }
    if (spec.shape === 'arc') {
      if (this.frame - this.arcFrame >= 2 || !this.arcRes) {
        this.arcFrame = this.frame;
        const hand = vis.handWorld(this._v);
        this.arcRes = boltPath(hand, { x: F.x * spec.speed, y: F.y * spec.speed, z: F.z * spec.speed }, this.heightAt, R, this.arcPts);
      }
      const res = this.arcRes, n = Math.min(72, res.n), step = res.n / n;
      for (let i = 0; i < n; i++) {
        const j = Math.min(res.n - 1, Math.round(i * step));
        this.arcRel[i * 3] = this.arcPts[j * 3] - pos.x; this.arcRel[i * 3 + 1] = this.arcPts[j * 3 + 1] - pos.y; this.arcRel[i * 3 + 2] = this.arcPts[j * 3 + 2] - pos.z;
      }
      a.ok = res.hit; a.why = res.hit ? null : 'far';
      a.point.set(res.x, res.y, res.z);
      a.dist = a.point.distanceTo(pos);
      vis.previewLine(this.arcRel, n, this.hex, a.ok, 0.05);
      if (res.hit) this._ring(a.point, Math.max(0.8, spec.radius), F, true, false); else vis.hidePreview({ ring: true });
      vis.hidePreview({ cone: true });
      return;
    }
    // area, line and cone: where the view meets the ground
    const look = Math.min(LOOK_FAR, Math.max(spec.range * 3, LOOK_MIN));
    const hitDist = this._viewHit(pos, F, look);
    a.hitDist = hitDist;
    // fire and felling snap to the trunk you look at (10 times a second, as cheap as the dig's aim)
    if (spec.tree && this.d.fallingTrees) {
      const now = performance.now();
      if (now - this.treeT > 100) { this.treeT = now; this._tree = this.d.fallingTrees.findAimedTree(pos, F, spec.range); }
      if (this._tree && this._tree.basePos) a.tree = this._tree;
    }
    const cl = clampAim(hitDist, spec.range);
    if (a.tree) {
      a.point.copy(a.tree.basePos); a.ok = true; a.why = null; a.dist = a.point.distanceTo(pos);
    } else if (spec.shape === 'cone') {
      a.ok = true; a.why = null; a.dist = cl.ok ? cl.dist : spec.len;
      a.point.copy(pos).addScaledVector(F, a.dist);
    } else {
      a.ok = cl.ok; a.why = cl.why; a.dist = cl.dist;
      a.point.copy(pos).addScaledVector(F, cl.ok ? cl.dist : spec.range);
      if (!cl.ok) this._toGround(a.point);
    }
    if (spec.shape === 'cone') {
      vis.previewCone(vis.handRel, F, Rt, spec.len, (spec.halfDeg * Math.PI) / 180, this.hex, true);
      if (cl.ok) this._ring(a.point, 0.7, F, true, a.fromMesh); else vis.hidePreview({ ring: true });
      vis.hidePreview({ line: true });
    } else {
      vis.hidePreview({ cone: true });
      this._ring(a.point, Math.max(0.6, spec.radius), F, a.ok, a.fromMesh);
      if (spec.shape === 'line' || a.tree) this._line(vis.handRel, this._w.copy(a.point).sub(pos), a.ok);
      else vis.hidePreview({ line: true });
    }
  }

  // Distance along the view to the ground or a building, -1 for none within far.
  _viewHit(pos, F, far) {
    const march = marchHeight(pos, F, far, this.heightAt, R);
    if (this.frame - this.meshFrame >= MESH_EVERY) { this.meshFrame = this.frame; this.meshDist = this._meshRay(F, far); }
    const m = this.meshDist;
    // the height field misses dug pits, overhangs, caves and buildings: the meshes win
    // where they disagree; where they agree the smooth per-frame march is used
    let t;
    if (march === -2) { this.aim.fromMesh = m >= 0; t = m; }
    else if (m >= 0 && (march < 0 || Math.abs(m - march) > 1.0)) { this.aim.fromMesh = true; t = m; }
    else t = march >= 0 ? march : m;
    // loose boulders and stones (bodies.js): a ray against each one's sphere, every frame (<= 128 of them)
    const tb = this._bodyRay(pos, F, t >= 0 ? t : far);
    if (tb >= 0 && (t < 0 || tb < t)) { this.aim.fromMesh = true; t = tb; }
    return t;
  }

  _bodyRay(pos, F, far) {
    const W = this.d.props && this.d.props.world;
    if (!W || !W.bodies || !W.bodies.length) return -1;
    let best = -1;
    for (const b of W.bodies) {
      if (b.r < 0.1) continue;                         // sling stones and pebbles are too small to aim at
      const ox = b.x - pos.x, oy = b.y - pos.y, oz = b.z - pos.z;
      const tc = ox * F.x + oy * F.y + oz * F.z;
      if (tc < 0 || tc - b.r > far) continue;
      const d2 = ox * ox + oy * oy + oz * oz - tc * tc, r2 = b.r * b.r;
      if (d2 > r2) continue;
      const th = tc - Math.sqrt(r2 - d2);
      if (th > 0.3 && (best < 0 || th < best)) best = th;
    }
    return best;
  }

  // The real chunk meshes near you and the placed buildings (eye-relative ray from the origin).
  _meshRay(F, far) {
    const ray = this.ray, T = this.d.terrain;
    ray.set(this._v.set(0, 0, 0), F);
    ray.near = 0.3; ray.far = far;
    const near = this._near || (this._near = []);
    near.length = 0;
    for (const n of T.shown || []) {
      if (n.l > NEAR_LEVEL || !n.group || !n.group.visible) continue;
      const g = n.group.position, s = n.size;
      if (g.x > far || g.x + s < -far || g.y > far || g.y + s < -far || g.z > far || g.z + s < -far) continue;
      for (const c of n.group.children) if (c.geometry && c.geometry.attributes.aMat) near.push(c);
    }
    let best = -1;
    if (near.length) { const h = ray.intersectObjects(near, false); if (h.length) best = h[0].distance; }
    const wo = this.d.worldObjects, P = this.last && this.last.pos;
    if (wo && wo.items && wo.items.length && P) {
      const objs = this._objs || (this._objs = []);
      objs.length = 0;
      for (const it of wo.items) if (it.mesh && it.pos && it.pos.distanceTo(P) < far + 12) objs.push(it.mesh);
      if (objs.length) { const h = ray.intersectObjects(objs, true); if (h.length && (best < 0 || h[0].distance < best)) best = h[0].distance; }
    }
    return best;
  }

  _toGround(p) {
    const l = p.length(), ux = p.x / l, uy = p.y / l, uz = p.z / l;
    p.set(ux, uy, uz).multiplyScalar(R + this.heightAt(ux, uy, uz));
    return p;
  }

  // The ground ring at a world point: follows the ground (one height sample per point
  // when the ring moves more than 0.25 m), flat where the aim came off a mesh the
  // height field does not know (a building, a dug pit, a cave).
  _ring(center, r, F, ok, flat) {
    const k = this.ringKey;
    const moved = Math.hypot(center.x - k.x, center.y - k.y, center.z - k.z);
    if (moved > 0.25 || Math.abs(r - k.r) > 0.02 * r || flat !== k.flat) {
      k.x = center.x; k.y = center.y; k.z = center.z; k.r = r; k.flat = flat;
      const l = center.length(), ux = center.x / l, uy = center.y / l, uz = center.z / l;
      // a tangent frame at the centre
      let ax = F.x - ux * (F.x * ux + F.y * uy + F.z * uz), ay = F.y - uy * (F.x * ux + F.y * uy + F.z * uz), az = F.z - uz * (F.x * ux + F.y * uy + F.z * uz);
      let al = Math.hypot(ax, ay, az);
      if (al < 1e-6) { ax = 1 - ux * ux; ay = -ux * uy; az = -ux * uz; al = Math.hypot(ax, ay, az) || 1; }
      ax /= al; ay /= al; az /= al;
      const bx = uy * az - uz * ay, by = uz * ax - ux * az, bz = ux * ay - uy * ax;
      for (let i = 0; i < RING_N; i++) {
        const t = (i / RING_N) * Math.PI * 2, c = Math.cos(t) * r, s = Math.sin(t) * r;
        let x = center.x + ax * c + bx * s, y = center.y + ay * c + by * s, z = center.z + az * c + bz * s;
        if (!flat) {
          const pl = Math.hypot(x, y, z), px = x / pl, py = y / pl, pz = z / pl, rr = R + this.heightAt(px, py, pz);
          x = px * rr; y = py * rr; z = pz * rr;
        }
        this.ringPts[i * 3] = x; this.ringPts[i * 3 + 1] = y; this.ringPts[i * 3 + 2] = z;
      }
    }
    const dist = this.last ? center.distanceTo(this.last.pos) : 5;
    this.vis.previewRing(this.ringPts, RING_N, 0.55, this.hex, ok, Math.max(0.07, dist * 0.011));
  }

  _line(fromRel, toRel, ok) {
    const L = this.lineRel;
    L[0] = fromRel.x; L[1] = fromRel.y; L[2] = fromRel.z; L[3] = toRel.x; L[4] = toRel.y; L[5] = toRel.z;
    this.vis.previewLine(L, 2, this.hex, ok, 0.035);
  }

  // ---------------------------------------------------------------- on its way, and arriving
  _schedule(apply, comp) {
    const c = comp.cast, at = c.at, s = c.strength;
    const spec = aimSpec(comp, s), kind = spec.kind;
    const look = lookFor(kind, comp, s), sp = voiceSound(kind, comp, verseLoudness(comp));
    const hand = this.vis.handWorld(new THREE.Vector3());
    this.vis.releaseBurst(hand, at.dir, at.U, look);
    this.snd.cast(sp, hand);
    let t = 0.05, impactAt = at.aimP.clone();
    const id = comp.idiom && comp.idiom.id;
    if (spec.shape === 'self') {
      impactAt.copy(at.U).multiplyScalar(R + this.heightAt(at.U.x, at.U.y, at.U.z));
    } else if (spec.shape === 'arc') {
      const res = boltPath(hand, { x: at.dir.x * spec.speed, y: at.dir.y * spec.speed, z: at.dir.z * spec.speed }, this.heightAt, R, this.arcPts);
      t = Math.max(0.05, res.t);
      impactAt.set(res.x, res.y, res.z);
      at.aimP.copy(impactAt);             // lands where the arc comes down
      const slot = this.vis.travel(hand, impactAt, t, look, this.arcPts, res.n);
      this.snd.travel(sp, t, hand, slot, this._travelPos);
    } else if (id === 'star_call') {
      t = 0.9;
      const slot = this.vis.fallFrom(impactAt, impactAt.clone().normalize(), t, look);
      this.snd.travel({ ...sp, travel: [['tones', [1800, 1200], 'sawtooth', 1, 0.3, 0.4]] }, t, impactAt, slot, this._travelPos);
    } else if (spec.shape === 'cone') {
      t = 0.08;                          // the shock runs down the cone at once
    } else {
      // flight time by Voice (Ithrax's lance 70 m/s ... Saal's heavy streak 30 m/s), 0.12 to 0.6 s
      t = travelTime(look, hand.distanceTo(impactAt));
      const slot = this.vis.travel(hand, impactAt, t, look);
      this.snd.travel(sp, t, hand, slot, this._travelPos);
    }
    this.pending.push({ t, apply, comp, at, spec, look, sp, kind, impactAt, hand, strength: s });
  }

  _arrive(p, pos) {
    let out = { lines: [], track: null };
    try { out = p.apply() || out; } catch (e) { console.warn('Verse effect failed', e); }
    const at = p.at, P = p.impactAt, Uat = P.clone().normalize();
    const comp = p.comp;
    const opts = {};
    if (p.spec.shape === 'cone') opts.line = { from: p.hand };
    if (p.kind === 'pull') opts.toward = p.spec.shape === 'cone' ? p.hand : P;
    if (p.kind === 'light') {
      const self = (comp.clauses[0].vector || 'TOUCH') === 'SELF';
      opts.orbAt = self ? at.pos.clone().addScaledVector(at.F, 2.2).addScaledVector(at.U, 0.5) : P.clone().addScaledVector(Uat, 1.6);
    }
    if (p.kind === 'ward' || p.kind === 'veil') opts.domeLife = Math.min(6, Math.max(2.5, comp.cast.dur * 0.15));
    const radius = p.spec.shape === 'cone' ? Math.max(1.2, p.spec.len * 0.25) : p.spec.radius;
    this.vis.impact(P, Uat, at.dir, p.look, radius, opts);
    const dist = P.distanceTo(pos);
    this.snd.impact(p.sp, P);
    const kick = kickFor(p.kind, comp, p.strength, dist);
    if (kick > this.kickAmp * Math.exp(-8 * this.kickT)) { this.kickAmp = kick; this.kickT = 0; }
    this.cant._toast(out.lines.length ? `${comp.cast.msg} · ${out.lines.join(' · ')}` : comp.cast.msg);
    if (out.track && out.track.body) {
      const c0 = comp.clauses[0];
      const who = comp.idiom ? comp.idiom.name : c0.verb.charAt(0) + c0.verb.slice(1).toLowerCase();
      this.tracks.push({ ...out.track, who, age: 0 });
    }
  }

  // ---------------------------------------------------------------- the crosshair and the ready line
  _dom() {
    if (typeof document === 'undefined' || !document.body) return;
    const ch = document.createElement('div');
    ch.id = 'cantAim';
    ch.style.cssText = 'display:none;position:fixed;left:50%;top:50%;width:22px;height:22px;margin:-11px 0 0 -11px;pointer-events:none;z-index:31;border-radius:50%;border:2px solid #fff;box-shadow:0 0 6px rgba(0,0,0,0.8),inset 0 0 4px rgba(0,0,0,0.5);transition:transform 0.08s';
    const dot = document.createElement('div');
    dot.style.cssText = 'position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px 0 0 -2px;border-radius:50%;background:#fff;box-shadow:0 0 3px #000';
    ch.appendChild(dot);
    const lab = document.createElement('div');
    lab.id = 'cantReady';
    lab.style.cssText = 'display:none;position:fixed;left:50%;top:calc(50% + 22px);transform:translateX(-50%);padding:3px 10px;border-radius:6px;background:rgba(12,10,22,0.62);color:#ede9fe;font:12px/1.45 system-ui,sans-serif;pointer-events:none;z-index:31;text-align:center;white-space:nowrap';
    document.body.append(ch, lab);
    this.el = { ch, dot, lab, txt: '' };
  }
  _showDom(on) {
    if (!this.el) return;
    this.el.ch.style.display = this.el.lab.style.display = on ? 'block' : 'none';
    this.el.txt = '';
  }
  _flashDom() {
    if (!this.el) return;
    this.el.ch.style.transform = 'scale(1.5)';
    setTimeout(() => { if (this.el) this.el.ch.style.transform = ''; }, 140);
  }
  _domFrame() {
    if (!this.el || (this.frame & 3)) return;          // 15 Hz is plenty for a label
    const a = this.aim, spec = this.spec, ok = a.ok;
    const col = ok ? hexCss(this.hex) : '#ff4d4d';
    this.el.ch.style.borderColor = col; this.el.dot.style.background = col;
    const name = esc(this.comp.idiom ? this.comp.idiom.name : this.comp.name);   // the Verse's name is typed by the player
    let where;
    if (spec.shape === 'self') where = `on you · ${spec.radius.toFixed(1)} m`;
    else if (spec.shape === 'cone') where = `${spec.kind === 'pull' ? 'pull' : 'push'} cone · ${spec.len.toFixed(0)} m`;
    else if (spec.shape === 'arc') where = ok ? `bolt lands ${Math.round(a.dist)} m away` : 'the bolt would fly out of reach';
    else if (a.tree) where = `the tree ${a.dist.toFixed(1)} m away`;
    else if (ok) where = `${a.dist.toFixed(1)} m · ${spec.radius.toFixed(1)} m round`;
    else if (a.why === 'far') where = `<span style="color:#ff8a8a">out of range: ${Math.round(a.hitDist)} m, reaches ${spec.range.toFixed(spec.range < 10 ? 1 : 0)} m</span>`;
    else where = `<span style="color:#ff8a8a">aim at the ground (reach ${spec.range.toFixed(spec.range < 10 ? 1 : 0)} m)</span>`;
    const thin = this.strength < 0.95 ? ` · <span style="color:#fbbf24">${this.strength <= 0.21 ? 'the Gloam well is dry: 20%' : 'thin Gloam ' + Math.round(this.strength * 100) + '%'}</span>` : '';
    const txt = `Verse ready: <b style="color:${hexCss(this.hex)}">${name}</b> · ${where}${thin}<br><span style="opacity:0.7">X or left click: speak · right click: let go</span>`;
    if (txt !== this.el.txt) { this.el.txt = txt; this.el.lab.innerHTML = txt; }
  }

  hudLine() { return `cast feel: ${this.msAvg.toFixed(2)} ms (visuals ${this.vis.ms.toFixed(2)}) · ${this.vis.live} spell parts`; }
}
