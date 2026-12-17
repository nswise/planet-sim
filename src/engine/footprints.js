// Dynamic player footprints in snow, mud/wet earth, sand, ash, and wet-boot trails.
// Pure condition logic (footprintKind) is separated so it can be unit-tested in Node.

import * as THREE from 'three';
import { footprintKind } from './realismmath.js';
export { footprintKind };

function makeBootTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 256);

  // Soft outer rim shadow for depth
  g.save();
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.shadowColor = 'rgba(255,255,255,0.55)';
  g.shadowBlur = 10;

  // Forefoot sole
  g.beginPath();
  g.ellipse(64, 78, 34, 58, -0.05, 0, Math.PI * 2);
  g.fill();

  // Heel
  g.beginPath();
  g.ellipse(62, 198, 27, 36, 0.04, 0, Math.PI * 2);
  g.fill();
  g.restore();

  // Subtle arch pinch & tread grooves
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = 'rgba(0,0,0,0.45)';
  for (let y = 42; y <= 116; y += 18) g.fillRect(26, y, 76, 4);
  for (let y = 178; y <= 216; y += 16) g.fillRect(32, y, 64, 4);
  g.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

const MAX_PRINTS = 180;
const STRIDE_M = 0.78;

const STYLE = {
  snow: { color: 0x3b4d66, opacity: 0.56, life: 190 },
  mud:  { color: 0x1c140e, opacity: 0.62, life: 150 },
  sand: { color: 0x4b3b28, opacity: 0.44, life: 120 },
  soil: { color: 0x221b13, opacity: 0.32, life: 95 },
  wet:  { color: 0x16191e, opacity: 0.38, life: 55 },
};

export class Footprints {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.renderOrder = 3;
    scene.add(this.group);

    this.tex = makeBootTexture();
    this.geo = new THREE.PlaneGeometry(0.17, 0.34);
    this.geo.rotateX(-Math.PI / 2); // lies flat in local XZ, facing +Y (ground normal)

    this.prints = [];
    this.cursor = 0;
    this.strideAcc = 0;
    this.leftFoot = true;
    this.wetShoes = 0;
    this.lastPos = new THREE.Vector3();
    this.hasLast = false;
    this.count = 0;

    // Pre-allocate reusable decal pool
    for (let i = 0; i < MAX_PRINTS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.tex,
        color: 0x222222,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.prints.push({
        mesh, mat,
        x: 0, y: 0, z: 0,
        age: 0, life: 100, baseOp: 0.5, active: false,
      });
    }
    this._q = new THREE.Quaternion();
    this._m = new THREE.Matrix4();
    this._r = new THREE.Vector3();
    this._f = new THREE.Vector3();
    this._u = new THREE.Vector3();
  }

  stamp(footPos, normal, heading, kind, isLeft) {
    const st = STYLE[kind] || STYLE.mud;
    const slot = this.prints[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_PRINTS;

    const u = this._u.copy(normal).normalize();
    // Project travel heading onto the ground tangent plane
    const f = this._f.copy(heading).addScaledVector(u, -heading.dot(u));
    if (f.lengthSq() < 1e-6) f.set(1, 0, 0).addScaledVector(u, -u.x);
    f.normalize();
    const r = this._r.crossVectors(f, u).normalize(); // right vector (det = +1 with [r, u, -f])
    const zAxis = f.clone().negate();

    // Slight lateral left/right stance offset + tiny lift to prevent Z-fighting
    const latOff = (isLeft ? -0.13 : 0.13);
    slot.x = footPos.x + r.x * latOff + u.x * 0.025;
    slot.y = footPos.y + r.y * latOff + u.y * 0.025;
    slot.z = footPos.z + r.z * latOff + u.z * 0.025;

    this._m.makeBasis(r, u, zAxis);
    this._q.setFromRotationMatrix(this._m);
    slot.mesh.quaternion.copy(this._q);
    slot.mesh.scale.set(isLeft ? 1 : -1, 1, 1);
    slot.mat.color.setHex(st.color);
    const wetMul = kind === 'wet' ? Math.max(0.25, this.wetShoes / 7) : 1.0;
    slot.baseOp = st.opacity * wetMul;
    slot.mat.opacity = slot.baseOp;
    slot.age = 0;
    slot.life = st.life;
    slot.active = true;
    slot.mesh.visible = true;
  }

  update(ctx) {
    const {
      camPos, footPos, U, groundNormal, heading, dt,
      walking, onGround, swim, inWater,
      mineral, surfaceSnow, surfaceWet, surfacePuddle, climateSnow, onStructure,
      precipRate, precipSnow,
    } = ctx;

    // Refill wet shoes when wading in shallow water or puddles
    if (inWater || (onGround && surfacePuddle > 0.28 && !onStructure)) {
      this.wetShoes = 7;
    }

    if (walking && onGround && !swim) {
      if (this.hasLast) {
        const d = footPos.distanceTo(this.lastPos);
        if (d > 0.002 && d < 6.0) {
          this.strideAcc += d;
          if (this.strideAcc >= STRIDE_M) {
            this.strideAcc %= STRIDE_M;
            const kind = footprintKind({
              mineral, surfaceSnow, surfaceWet, surfacePuddle,
              climateSnow, onStructure, wetShoes: this.wetShoes, nearWater: inWater,
            });
            if (kind) {
              this.stamp(footPos, groundNormal || U, heading, kind, this.leftFoot);
              this.leftFoot = !this.leftFoot;
            }
            if (this.onStep) this.onStep(kind || (onStructure ? 'wood' : 'rock'));
            if (this.wetShoes > 0 && !inWater) this.wetShoes--;
          }
        }
      }
      this.lastPos.copy(footPos);
      this.hasLast = true;
    } else {
      this.hasLast = false;
    }

    // Floating-origin repositioning & natural weather-accelerated fadeout
    const fadeMul = 1 + (precipRate > 0.5 ? (precipSnow > 0.5 ? 4.5 : 2.8) : 0);
    let active = 0;
    for (let i = 0; i < MAX_PRINTS; i++) {
      const s = this.prints[i];
      if (!s.active) continue;
      s.age += dt * fadeMul;
      if (s.age >= s.life) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const dx = s.x - camPos.x, dy = s.y - camPos.y, dz = s.z - camPos.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 140 * 140) {
        s.mesh.visible = false;
        continue;
      }
      s.mesh.visible = true;
      s.mesh.position.set(dx, dy, dz);
      const t = s.age / s.life;
      s.mat.opacity = s.baseOp * (1 - t * t);
      active++;
    }
    this.count = active;
  }

  clear() {
    for (const s of this.prints) { s.active = false; s.mesh.visible = false; }
    this.count = 0;
    this.strideAcc = 0;
  }
}
