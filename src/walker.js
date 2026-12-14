// Walking on the planet in first person.
// "Up" is always away from the planet's centre, so you can walk all the
// way around it. The body is a small box tested against the blocks; one-block
// steps are climbed automatically. Left mouse digs (harder blocks take
// longer), right mouse places the chosen material.

import * as THREE from 'three';
import { AIR, WATER, CORE, DIRT, MATS } from './materials.js';
import { digBy, raiseBy } from './digging.js';
import { G_BLOCKS, METERS_PER_BLOCK as MPB, WALK_MS, RUN_MS, SWIM_MS, JUMP_MS, STEP_UP_M } from './environment.js';
const LIFTS = STEP_UP_M.map((m) => m / MPB);

const HEIGHT = 0.9;     // body height in blocks
const EYE = 0.78;
const HALF = 0.2;       // half the body width
const REACH = 5;

export class Walker {
  constructor(camera) {
    this.camera = camera;
    this.world = null;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.fwd = new THREE.Vector3(1, 0, 0);
    this.up = new THREE.Vector3(0, 1, 0);
    this.right = new THREE.Vector3();
    this.pitch = 0;
    this.eyeOff = 0;
    this.keys = {};
    this.mouseL = false; this.mouseR = false;
    this.body = 'man'; this.tool = 'shovel';
    this.dug = 0; // m3 dug since the button went down
    this.digCell = -1; this.digT = 0;
    this.placeMat = DIRT;
    this.grounded = false; this.inWater = false;
    this.target = null;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._x = new THREE.Vector3(1, 0, 0);
    this._p = new THREE.Vector3(); this._wish = new THREE.Vector3(); this._a = new THREE.Vector3();

    // outline of the block you are looking at
    this.outline = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.02, 1.02, 1.02)),
      new THREE.LineBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.7 }),
    );
    this.outline.visible = false;
    this.outline.material.opacity = 0;
  }

  attach(world, group) {
    this.world = world;
    group.add(this.outline);
  }

  solid(x, y, z) {
    return this.world.fieldAt(x, y, z) >= 127.5;
  }

  // Does the body at p overlap a solid block?
  collides(p, up = this.up) {
    for (const h of [0.03, HEIGHT * 0.5, HEIGHT - 0.03]) {
      const bx = p.x + up.x * h, by = p.y + up.y * h, bz = p.z + up.z * h;
      for (let k = 0; k < 8; k++) {
        if (this.solid(bx + (k & 1 ? HALF : -HALF), by + (k & 2 ? HALF : -HALF), bz + (k & 4 ? HALF : -HALF))) return true;
      }
    }
    return false;
  }

  // Land on the surface in direction dir.
  spawn(dir) {
    const w = this.world;
    const d = dir.clone().normalize();
    const s = w.surfaceAt(d.x, d.y, d.z);
    const r = s ? w.radiusI(s.ground) + 1.2 : w.R + w.maxH;
    this.pos.copy(d).multiplyScalar(r);
    this.up.copy(d);
    let guard = 0;
    while (this.collides(this.pos) && guard++ < 40) this.pos.addScaledVector(d, 0.5);
    this.vel.set(0, 0, 0);
    // face along the ground, toward the planet's north if possible
    this.fwd.set(0, 1, 0).addScaledVector(d, -d.y);
    if (this.fwd.lengthSq() < 1e-4) this.fwd.set(1, 0, 0).addScaledVector(d, -d.x);
    this.fwd.normalize();
    this.pitch = -0.1;
    this.eyeOff = 0;
  }

  look(dx, dy) {
    this.fwd.applyAxisAngle(this.up, -dx * 0.0022);
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - dy * 0.0022));
  }

  // dt: real seconds; dtH: game hours (digging follows the world clock)
  update(dt, dtH = 0) {
    const w = this.world, up = this.up, fwd = this.fwd, right = this.right, keys = this.keys;
    up.copy(this.pos).normalize();
    fwd.addScaledVector(up, -fwd.dot(up));
    if (fwd.lengthSq() < 1e-6) fwd.set(up.y, -up.x, 0);
    fwd.normalize();
    right.crossVectors(fwd, up).normalize();

    // something landed on us (falling sand, placed block): pop out on top
    let guard = 0;
    while (this.collides(this.pos) && guard++ < 20) this.pos.addScaledVector(up, 0.5);

    const p = this._p;
    this.grounded = this.collides(p.copy(this.pos).addScaledVector(up, -0.06));
    const c = w.c;
    const mid = w.get(Math.floor(this.pos.x + up.x * 0.45 + c), Math.floor(this.pos.y + up.y * 0.45 + c), Math.floor(this.pos.z + up.z * 0.45 + c));
    this.inWater = mid === WATER;

    const fw = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const st = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
    const wish = this._wish.set(0, 0, 0).addScaledVector(fwd, fw).addScaledVector(right, st);
    if (wish.lengthSq() > 0) wish.normalize();
    // real paces, in blocks per second (1 block = 2 m)
    let speed = (keys.ShiftLeft || keys.ShiftRight ? RUN_MS : WALK_MS) / MPB;
    if (this.inWater) speed = SWIM_MS / MPB;
    wish.multiplyScalar(speed);

    let vUp = this.vel.dot(up);
    if (this.inWater) {
      vUp = vUp * Math.pow(0.1, dt) - 2.5 * dt;
      if (keys.Space) vUp = Math.min(vUp + 14 * dt, 2.6);
    } else {
      vUp -= G_BLOCKS * dt; // the moon's gravity, 7.66 m/s2
      if (this.grounded && vUp < 0) vUp = 0;
      if (this.grounded && keys.Space) vUp = JUMP_MS / MPB; // rises about 0.64 m
    }
    this.vel.copy(wish).addScaledVector(up, vUp);

    // move one axis at a time so we slide along walls
    const delta = [this.vel.x * dt, this.vel.y * dt, this.vel.z * dt];
    const moving = wish.lengthSq() > 0;
    for (let a = 0; a < 3; a++) {
      if (delta[a] === 0) continue;
      p.copy(this.pos);
      p.setComponent(a, p.getComponent(a) + delta[a]);
      if (!this.collides(p)) { this.pos.copy(p); continue; }
      // blocked: try to step up onto a one-block ledge
      if ((this.grounded || this.inWater) && moving) {
        let stepped = false;
        for (const lift of LIFTS) {
          p.copy(this.pos).addScaledVector(up, lift);
          p.setComponent(a, p.getComponent(a) + delta[a]);
          const above = this._a.copy(this.pos).addScaledVector(up, lift);
          if (!this.collides(p) && !this.collides(above)) {
            this.pos.copy(p);
            this.eyeOff -= lift;
            stepped = true;
            break;
          }
        }
        if (stepped) continue;
      }
      this.vel.setComponent(a, 0);
    }
    this.eyeOff *= Math.pow(0.0005, dt); // smooth the camera after a step

    // camera
    const eye = p.copy(this.pos).addScaledVector(up, EYE + this.eyeOff);
    const back = this._a.copy(fwd).negate();
    this._m.makeBasis(right, up, back);
    this.camera.position.copy(eye);
    this.camera.quaternion.setFromRotationMatrix(this._m);
    this.camera.quaternion.multiply(this._q.setFromAxisAngle(this._x, this.pitch));

    this.updateTarget(dt, dtH);
  }

  updateTarget(dt, dtH) {
    const w = this.world, cam = this.camera;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const hit = w.raycast(cam.position, dir, false);
    let ok = false;
    if (hit) {
      const c = w.c;
      const dist = Math.hypot(hit.x + 0.5 - c - cam.position.x, hit.y + 0.5 - c - cam.position.y, hit.z + 0.5 - c - cam.position.z);
      ok = dist < REACH;
    }
    this.target = ok ? hit : null;
    this.outline.visible = false;
    this.working = null;
    if (!ok) return;
    const c = w.c;

    // hold the left button to dig, the right one to heap up the chosen
    // material; both go at a real person's pace, measured in game hours
    if (this.mouseL && hit.mat !== CORE) {
      this.dug += digBy(w, hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, 0.8, dtH, this.body, this.tool);
      this.working = { what: 'dig', mat: hit.mat };
    } else if (this.mouseR && hit.prev >= 0) {
      const p = this._a;
      w.xyz(hit.prev, this.xyzTmp || (this.xyzTmp = [0, 0, 0]));
      const [px, py, pz] = this.xyzTmp;
      p.set(px + 0.5 - c, py + 0.5 - c, pz + 0.5 - c);
      // never heap earth where you stand
      if (p.distanceTo(this.pos) > 0.9 || this.placeMat === WATER) {
        this.dug += raiseBy(w, px + 0.5, py + 0.5, pz + 0.5, 0.8, dtH, this.body, this.tool, this.placeMat);
      }
      this.working = { what: 'raise', mat: this.placeMat };
    }
    if (!this.mouseL && !this.mouseR) this.dug = 0;
  }
}
