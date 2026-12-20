// COMBAT (slice 1): what a hit looks like (browser side; the maths is combatmath.js).
// - The flinch: the struck body leans away from the blow on a damped spring
//   (combatmath leanAt), a short shake while it staggers. creatures.js calls
//   lean() after it has placed the creature this frame (its "COMBAT hook").
// - The tint: for ~0.14 s the creature's materials are swapped for tinted twins
//   (red for blood, violet-black for a horror's ichor, green for a spider's
//   hemolymph, grey for ash, brown for splinters). Twins are made once per
//   material and shared by every creature wearing it; the creature's own
//   materials come back after the flash, so the world's light keeps driving them.
// - The burst: blood, ichor, ash or splinters thrown from where the blow landed,
//   falling under the moon's gravity and lying a moment where they land. One
//   pooled THREE.Points of 512 particles (one draw call); nothing allocated per hit.
// - Death: the body topples away from the killing blow (a long body falls on its
//   side), lies on the ground lifted by its own half-width, and stays to be
//   searched; a horror topples, then sinks into the ground and comes apart.
// - The hit marker on the crosshair and the name and health bar of a hostile or
//   lately struck creature near you (DOM; styles in world.html's COMBAT block).
// Camera at the scene origin: everything is drawn at (world - eye).

import * as THREE from 'three';
import { CREATURE_SPECS } from './creaturemath.js';
import { bodyTop, leanAt, fallsOnSide, lyingLift, toppleTime, toppleAngle } from './combatmath.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const N = 512;
// particle colours (linear RGB) and the tint flash (emissive) for each kind of body
const BLEED = {
  blood: { c: [0.30, 0.012, 0.01], c2: [0.16, 0.0, 0.0], tint: 0xa01010, size: 1 },
  ichor: { c: [0.03, 0.05, 0.025], c2: [0.09, 0.02, 0.13], tint: 0x4a1d6e, size: 1.2 },
  hemolymph: { c: [0.10, 0.22, 0.14], c2: [0.18, 0.28, 0.08], tint: 0x2f7a52, size: 1 },
  ash: { c: [0.30, 0.29, 0.27], c2: [0.12, 0.12, 0.12], tint: 0x6a645a, size: 1.1 },
  splinter: { c: [0.36, 0.22, 0.10], c2: [0.22, 0.13, 0.05], tint: 0x7a5426, size: 1.4 },
  ember: { c: [1.0, 0.42, 0.06], c2: [1.0, 0.75, 0.25], tint: 0xff5a10, size: 0.9 },
};
const TINT_S = 0.14;
const BAR_N = 4, BAR_M = 32, BAR_HURT_S = 8;

const _q = new THREE.Quaternion(), _ax = new THREE.Vector3(), _U = new THREE.Vector3(), _X = new THREE.Vector3(), _H = new THREE.Vector3();
const _m4 = new THREE.Matrix4(), _v = new THREE.Vector3();

export class CombatFx {
  constructor(scene, camera) {
    this.scene = scene; this.camera = camera;
    // the particle pool: world positions in doubles (moon-centred metres), drawn relative to the eye
    this.P = new Float64Array(N * 3); this.V = new Float32Array(N * 3);
    this.life = new Float32Array(N); this.floorR = new Float64Array(N); this.up = new Float32Array(N);
    this.n = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(N * 3); this.col = new Float32Array(N * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.geo = g;
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.055, vertexColors: true, sizeAttenuation: true, depthWrite: true }));
    this.points.frustumCulled = false;
    this.points.name = 'combat-bursts';
    if (scene) scene.add(this.points);
    this.twins = new Map();         // material -> { bleed -> tinted twin }
    this.mark = null; this.markT = -1; this.markKill = false;
    this.bars = []; this.barPick = []; this.barT = 0;
    this.now = 0;
  }

  // ---------- particles ----------
  // A burst of n particles at world point p, thrown back along unit dir (the blow's
  // way) and out; floorR: the radius they lie at when they land.
  burst(p, dir, bleed, n, floorR, speed = 2.4) {
    const B = BLEED[bleed] || BLEED.blood;
    const L = Math.hypot(p.x, p.y, p.z) || 1, ux = p.x / L, uy = p.y / L, uz = p.z / L;
    for (let k = 0; k < n; k++) {
      let i = this.n;
      if (i >= N) i = (Math.random() * N) | 0; else this.n++;
      const o = i * 3;
      this.P[o] = p.x; this.P[o + 1] = p.y; this.P[o + 2] = p.z;
      const s = speed * (0.35 + Math.random()), sp = 0.9;
      const rx = (Math.random() - 0.5) * 2, ry = (Math.random() - 0.5) * 2, rz = (Math.random() - 0.5) * 2;
      this.V[o] = (dir ? dir.x : 0) * s + rx * sp + ux * (0.6 + Math.random() * 1.6);
      this.V[o + 1] = (dir ? dir.y : 0) * s + ry * sp + uy * (0.6 + Math.random() * 1.6);
      this.V[o + 2] = (dir ? dir.z : 0) * s + rz * sp + uz * (0.6 + Math.random() * 1.6);
      this.life[i] = bleed === 'ember' ? 0.5 + Math.random() * 0.6 : 0.9 + Math.random() * 0.9;
      this.floorR[i] = floorR || L - 1;
      this.up[i] = bleed === 'ember' ? 1 : bleed === 'ash' ? 0.35 : 0;   // embers rise, ash drifts
      const c = Math.random() < 0.5 ? B.c : B.c2;
      this.col[o] = c[0]; this.col[o + 1] = c[1]; this.col[o + 2] = c[2];
    }
  }
  _stepParticles(dt, eye, g) {
    let n = this.n;
    const P = this.P, V = this.V;
    for (let i = 0; i < n; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        // the last one takes its place
        n--;
        if (i < n) {
          const o = i * 3, q = n * 3;
          P[o] = P[q]; P[o + 1] = P[q + 1]; P[o + 2] = P[q + 2];
          V[o] = V[q]; V[o + 1] = V[q + 1]; V[o + 2] = V[q + 2];
          this.col[o] = this.col[q]; this.col[o + 1] = this.col[q + 1]; this.col[o + 2] = this.col[q + 2];
          this.life[i] = this.life[n]; this.floorR[i] = this.floorR[n]; this.up[i] = this.up[n];
          i--;
        }
        continue;
      }
      const o = i * 3;
      const L = Math.hypot(P[o], P[o + 1], P[o + 2]) || 1;
      const ux = P[o] / L, uy = P[o + 1] / L, uz = P[o + 2] / L;
      if (L <= this.floorR[i] && this.up[i] === 0) {
        V[o] = V[o + 1] = V[o + 2] = 0;              // lies where it fell
      } else {
        const a = this.up[i] ? 1.2 * this.up[i] : -g;   // embers and ash rise on the heat; drops fall
        const drag = this.up[i] ? 1 - Math.min(1, 2.5 * dt) : 1 - Math.min(1, 0.4 * dt);
        V[o] = V[o] * drag + ux * a * dt; V[o + 1] = V[o + 1] * drag + uy * a * dt; V[o + 2] = V[o + 2] * drag + uz * a * dt;
        P[o] += V[o] * dt; P[o + 1] += V[o + 1] * dt; P[o + 2] += V[o + 2] * dt;
      }
      this.pos[o] = P[o] - eye.x; this.pos[o + 1] = P[o + 1] - eye.y; this.pos[o + 2] = P[o + 2] - eye.z;
    }
    this.n = n;
    this.geo.setDrawRange(0, n);
    if (n) { this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true; }
  }

  // ---------- the tint flash ----------
  _meshes(a) {
    if (a._cMeshes) return a._cMeshes;
    if (!a.loaded) return null;
    const list = [];
    a.group.traverse((o) => { if (o.isMesh && o.material && !Array.isArray(o.material)) list.push(o); });
    a._cMeshes = list;
    return list;
  }
  _twin(mat, bleed) {
    let m = this.twins.get(mat);
    if (!m) { m = {}; this.twins.set(mat, m); }
    if (!m[bleed]) {
      const t = mat.clone();
      if (t.emissive) { t.emissive.setHex((BLEED[bleed] || BLEED.blood).tint); t.emissiveIntensity = 0.85; }
      else if (t.color) t.color.multiplyScalar(0.5).add(new THREE.Color((BLEED[bleed] || BLEED.blood).tint));
      t.userData = { ...mat.userData, combatTwin: true };
      m[bleed] = t;
    }
    return m[bleed];
  }
  _tintOn(a, bleed) {
    const ms = this._meshes(a);
    if (!ms || a._cTinted) return;
    for (const o of ms) { o.userData.cOrig = o.material; o.material = this._twin(o.material, bleed); }
    a._cTinted = true;
  }
  _tintOff(a) {
    if (!a._cTinted) return;
    for (const o of a._cMeshes) if (o.userData.cOrig) { o.material = o.userData.cOrig; o.userData.cOrig = null; }
    a._cTinted = false;
  }

  // ---------- a hit's show ----------
  // a: the agent; show: combatmath hitShow(); lx, lz: the blow's way in its own frame (unit).
  hit(a, show, lx, lz, bleed) {
    const f = a.cfx || (a.cfx = { t: 0, lean: 0, time: 0.32, lx: 0, lz: 1, tint: 0, shake: 0, bleed: 'blood' });
    f.t = 0; f.lean = show.lean; f.time = show.time; f.lx = lx; f.lz = lz;
    f.tint = TINT_S; f.shake = show.stagger; f.bleed = bleed;
  }
  // creatures.js COMBAT hook: after it placed the creature, lean it, shake it, tint it.
  lean(a, dt) {
    const f = a.cfx;
    if (!f) return;
    f.t += dt;
    if (f.tint > 0) { this._tintOn(a, f.bleed); f.tint -= dt; if (f.tint <= 0) this._tintOff(a); }
    const ang = leanAt(f.lean, f.t, f.time);
    if (ang) { _q.setFromAxisAngle(_ax.set(f.lz, 0, -f.lx), ang); a.group.quaternion.multiply(_q); }
    if (f.shake > 0 && f.t < f.shake) {
      const k = 1 - f.t / f.shake;
      _q.setFromAxisAngle(_ax.set(0, 1, 0), Math.sin(f.t * 38) * 0.07 * k); a.group.quaternion.multiply(_q);
    }
    if (f.t > Math.max(f.time * 2.2, f.shake) && f.tint <= 0) { this._tintOff(a); a.cfx = null; }
  }

  // ---------- death ----------
  // creatures.js COMBAT hook (_drawDead): the body topples and lies. Returns true (drawn here).
  // ground: the CreatureGround (settles a fresh body on the real floor); dt: the frame.
  // Returns 'gone' when a horror has come apart (take it out of the world).
  drawDead(a, pos, dist, dt, ground) {
    let cd = a.cdie;
    if (!cd) cd = a.cdie = { t: 5, lx: 1, lz: 0, init: false, dissolve: false, spawnedDead: true };   // dead when it came into the world: lying
    if (!cd.posed && a.loaded) {
      // freeze the pose: a body killed in motion keeps its last frame; one that came
      // into the world dead takes a frame of its first clip. The mixer is simply not
      // updated again (creatures.js skips the dead); stopping its actions would snap
      // the skeleton back to its bind pose (three.js restores the original state).
      cd.posed = true;
      if (a.mixer && cd.spawnedDead) a.mixer.update(0.4);
    }
    if (!cd.init) {
      cd.init = true;
      if (a.cfx) { this._tintOff(a); a.cfx = null; }
      if (fallsOnSide(a.id)) { cd.lx = cd.lx >= 0 ? 1 : -1; cd.lz = 0; }
      const l = Math.hypot(cd.lx, cd.lz) || 1; cd.lx /= l; cd.lz /= l;
      cd.T = toppleTime(a);
      cd.lift = a.id === 'shoggoth' ? 0 : lyingLift(a, cd.lx, cd.lz);
    }
    cd.t += dt;
    if (ground && cd.t < 6 && a.spec.kind !== 'water') ground.settle(a, dt);
    _U.copy(a.pos).normalize();
    _H.set(a.H.x, a.H.y, a.H.z);
    _X.crossVectors(_U, _H).normalize();
    _m4.makeBasis(_X, _U, _H);
    a.group.quaternion.setFromRotationMatrix(_m4);
    const ang = a.id === 'shoggoth' ? 0 : toppleAngle(cd.t, cd.T);
    if (ang) { _q.setFromAxisAngle(_ax.set(cd.lz, 0, -cd.lx), ang); a.group.quaternion.multiply(_q); }
    a.group.position.copy(a.pos).sub(pos).addScaledVector(_U, cd.lift * Math.sin(ang));
    let gone = false;
    if (cd.dissolve && cd.t > cd.T) {
      // a horror: it sinks and comes apart over 2.4 s, leaking ichor
      const k = clamp((cd.t - cd.T) / 2.4, 0, 1);
      a.group.position.addScaledVector(_U, -k * (bodyTop(a) * 0.9 + cd.lift));
      cd.leak = (cd.leak || 0) + dt;
      if (cd.leak > 0.12 && dist < 60) { cd.leak = 0; this.burst(_v.copy(a.pos).addScaledVector(_U, 0.4), null, 'ichor', 5, Math.hypot(a.pos.x, a.pos.y, a.pos.z), 0.8); }
      if (k >= 1) gone = true;
    }
    const vis = dist < 125;
    if (a.group.visible !== vis) a.group.visible = vis;
    return gone ? 'gone' : true;
  }

  // ---------- HUD: the hit marker and the bars ----------
  showMark(kill) {
    if (typeof document === 'undefined' || !document.body) return;
    if (!this.mark) {
      this.mark = document.createElement('div'); this.mark.id = 'hitMark';
      document.body.appendChild(this.mark);
    }
    this.markT = this.now; this.markKill = !!kill;
    this.mark.className = kill ? 'kill' : '';
  }
  _bar(i) {
    let b = this.bars[i];
    if (b) return b;
    if (typeof document === 'undefined' || !document.body) return null;
    const el = document.createElement('div'); el.className = 'cbar';
    const nm = document.createElement('div'); nm.className = 'cbarName';
    const tr = document.createElement('div'); tr.className = 'cbarTrack';
    const fl = document.createElement('div'); fl.className = 'cbarFill';
    tr.appendChild(fl); el.append(nm, tr);
    document.body.appendChild(el);
    b = this.bars[i] = { el, nm, fl, a: null, shown: false, name: '', hp: -1, calm: null };
    return b;
  }
  // agents, the eye, view F, now (s, the minds' clock); hostile(a) -> bool
  _bars(agents, eye, F, now, hostile) {
    if (typeof document === 'undefined' || !document.body) return;
    // who: every 0.2 s, the nearest hostile or lately struck creatures in front of you
    if (now - this.barT > 0.2 || now < this.barT) {
      this.barT = now;
      const pick = this.barPick;
      pick.length = 0;
      for (const a of agents) {
        if (a.dead || !a.pos || !CREATURE_SPECS[a.id]) continue;
        const h = hostile(a), hurt = a.cbarT !== undefined && now - a.cbarT < BAR_HURT_S;
        if (!h && !hurt) continue;
        const dx = a.pos.x - eye.x, dy = a.pos.y - eye.y, dz = a.pos.z - eye.z, d = Math.hypot(dx, dy, dz);
        if (d > BAR_M || (dx * F.x + dy * F.y + dz * F.z) < 0.2 * d) continue;
        a._cBarD = d; a._cHostile = h;
        pick.push(a);
      }
      pick.sort((p, q) => p._cBarD - q._cBarD);
      if (pick.length > BAR_N) pick.length = BAR_N;
    }
    const cam = this.camera;
    if (cam) cam.updateMatrixWorld();
    const W = typeof innerWidth === 'number' ? innerWidth : 0, H = typeof innerHeight === 'number' ? innerHeight : 0;
    for (let i = 0; i < BAR_N; i++) {
      const a = this.barPick[i];
      const b = a || this.bars[i] ? this._bar(i) : null;
      if (!b) continue;
      if (!a || a.dead || !cam) { if (b.shown) { b.el.style.display = 'none'; b.shown = false; } continue; }
      _U.copy(a.pos).normalize();
      _v.copy(a.pos).addScaledVector(_U, bodyTop(a) + 0.35).sub(eye).project(cam);
      if (_v.z > 1 || _v.z < -1) { if (b.shown) { b.el.style.display = 'none'; b.shown = false; } continue; }
      if (!b.shown) { b.el.style.display = 'block'; b.shown = true; }
      b.el.style.transform = `translate(${((_v.x + 1) * 0.5 * W).toFixed(1)}px, ${((1 - _v.y) * 0.5 * H - 20).toFixed(1)}px)`;
      if (b.a !== a) { b.a = a; b.name = ''; b.hp = -1; }
      const nm = CREATURE_SPECS[a.id].name;
      if (b.name !== nm) { b.name = nm; b.nm.textContent = nm; }
      const hp = clamp(a.hp === undefined ? 1 : a.hp, 0, 1);
      if (Math.abs(hp - b.hp) > 0.004) { b.hp = hp; b.fl.style.transform = `scaleX(${hp.toFixed(3)})`; }
      const calm = !a._cHostile;
      if (b.calm !== calm) { b.calm = calm; b.el.classList.toggle('calm', calm); }
    }
  }

  // Once a frame: particles, the marker's fade, the bars.
  update(dt, eye, F, agents, now, hostile, g = 7.8) {
    this.now = now;
    this._stepParticles(dt, eye, g);
    if (this.mark) {
      const age = now - this.markT;
      const o = age < 0 || age > 0.35 ? 0 : 1 - age / 0.35;
      const s = o > 0 ? (this.markKill ? 1.25 : 1) * (1 + 0.25 * (1 - o)) : 1;
      if (o !== this._mo) { this._mo = o; this.mark.style.opacity = o.toFixed(2); this.mark.style.transform = `scale(${s.toFixed(2)})`; }
    }
    this._bars(agents, eye, F, now, hostile);
  }
}

// A blow's way in a creature's own frame (x = U x H, z = H): the world direction d
// projected and normalized; into out { lx, lz }.
export function localDir(a, d, out) {
  const L = Math.hypot(a.pos.x, a.pos.y, a.pos.z) || 1;
  const ux = a.pos.x / L, uy = a.pos.y / L, uz = a.pos.z / L;
  const hx = a.H.x, hy = a.H.y, hz = a.H.z;
  const xx = uy * hz - uz * hy, xy = uz * hx - ux * hz, xz = ux * hy - uy * hx;
  let lx = d.x * xx + d.y * xy + d.z * xz, lz = d.x * hx + d.y * hy + d.z * hz;
  const l = Math.hypot(lx, lz);
  if (l < 1e-6) { lx = 0; lz = -1; } else { lx /= l; lz /= l; }
  out.lx = lx; out.lz = lz;
  return out;
}

