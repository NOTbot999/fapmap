// Falling snow around the camera (a 3D look's atmosphere.snowfall, 2026-12-15, e.g. Božič): white flakes in a box
// that moves with the camera; each flake falls and sways and comes back at the top when it leaves the box. Only while
// a look asks for it: then the view draws every frame (the flakes move); off = nothing in the scene, no work.
//
// Contract:
//   const F = new Snowfall({engine})
//   F.setAmount(0..1)       how much snow (0 = off; 1 = the most flakes)
//   F.tick(dt) -> true while snowing (the engine's onTick: draw the next frame)

import { BufferAttribute, BufferGeometry, CanvasTexture, Points, PointsMaterial } from "./three.js";

const MAX = 9000;
const BOX = { x: 360, y: 180, z: 360 };      // metres around the camera
const FALL = 1.3;                            // m/s

function flakeTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d");
  const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.45, "rgba(255,255,255,0.8)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 32, 32);
  return new CanvasTexture(c);
}

export class Snowfall {
  constructor({ engine }) {
    this.eng = engine;
    this.amount = 0;
    this.pos = new Float32Array(MAX * 3);
    this.seed = new Float32Array(MAX);
    for (let i = 0; i < MAX; i++) {
      this.pos[i * 3] = (Math.random() - 0.5) * BOX.x;
      this.pos[i * 3 + 1] = (Math.random() - 0.5) * BOX.y;
      this.pos[i * 3 + 2] = (Math.random() - 0.5) * BOX.z;
      this.seed[i] = Math.random() * 100;
    }
    this.geo = new BufferGeometry();
    this.geo.setAttribute("position", new BufferAttribute(this.pos, 3));
    this.mat = new PointsMaterial({ color: 0xffffff, size: 0.45, sizeAttenuation: true, map: flakeTexture(),
      transparent: true, depthWrite: false, opacity: 0.9, fog: true });
    this.points = new Points(this.geo, this.mat);
    this.points.name = "Sneženje";
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.t = 0;
    engine.scene.add(this.points);
  }

  setAmount(a) {
    this.amount = Math.max(0, Math.min(1, +a || 0));
    this.points.visible = this.amount > 0;
    this.geo.setDrawRange(0, Math.round(MAX * this.amount));
    this.eng.markDirty();
  }

  tick(dt) {
    if (this.amount <= 0) return false;
    const n = Math.round(MAX * this.amount), cam = this.eng.camera.position, p = this.pos;
    this.t += dt;
    const d = Math.min(dt, 0.1);
    for (let i = 0; i < n; i++) {
      const k = i * 3, s = this.seed[i];
      p[k] += Math.sin(this.t * 0.7 + s) * 0.35 * d;
      p[k + 1] -= FALL * (0.7 + (s % 1) * 0.6) * d;
      p[k + 2] += Math.cos(this.t * 0.6 + s * 1.3) * 0.35 * d;
      if (p[k + 1] < -BOX.y / 2) p[k + 1] += BOX.y;
    }
    // the box follows the camera in whole steps, so the flakes do not slide with it
    this.points.position.set(Math.round(cam.x / BOX.x) * BOX.x, cam.y, Math.round(cam.z / BOX.z) * BOX.z);
    for (let i = 0; i < n; i++) {                             // keep every flake within half a box of the camera
      const k = i * 3;
      const wx = p[k] + this.points.position.x - cam.x, wz = p[k + 2] + this.points.position.z - cam.z;
      if (wx > BOX.x / 2) p[k] -= BOX.x; else if (wx < -BOX.x / 2) p[k] += BOX.x;
      if (wz > BOX.z / 2) p[k + 2] -= BOX.z; else if (wz < -BOX.z / 2) p[k + 2] += BOX.z;
    }
    this.geo.attributes.position.needsUpdate = true;
    return true;
  }
}
