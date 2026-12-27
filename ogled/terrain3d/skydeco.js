// A 3D look's night sky (atmosphere.moon and atmosphere.stars, 2026-12-15, e.g. Zima → Božič): a big moon with a soft
// halo low in the south-east and stars all over the sky. Both are far away and follow the camera (they never come
// closer), the fog does not touch them. Off = nothing in the scene.
//
// Contract:
//   const D = new SkyDeco({engine})
//   D.set({moon: 0..1, stars: 0..1} | null)    0 / null = off
//   D.follow()                                  every frame while on: keep them around the camera

import { BufferAttribute, BufferGeometry, CanvasTexture, Group, Points, PointsMaterial, Sprite, SpriteMaterial, SRGBColorSpace } from "./three.js";

const R = 45000;                         // metres: inside the far plane, far beyond the terrain around the camera
const MOON_AZ = 150, MOON_ALT = 16;       // degrees: south-south-east, low

function moonTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  const halo = g.createRadialGradient(128, 128, 30, 128, 128, 128);
  halo.addColorStop(0, "rgba(255,240,190,0.55)");
  halo.addColorStop(1, "rgba(255,240,190,0)");
  g.fillStyle = halo;
  g.fillRect(0, 0, 256, 256);
  const disc = g.createRadialGradient(118, 118, 4, 128, 128, 44);
  disc.addColorStop(0, "#fffbe8");
  disc.addColorStop(1, "#f4e3a8");
  g.fillStyle = disc;
  g.beginPath();
  g.arc(128, 128, 44, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "rgba(200,180,130,0.35)";                    // a few soft "seas"
  for (const [x, y, r] of [[112, 116, 10], [140, 132, 8], [124, 146, 6], [146, 110, 5]]) {
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export class SkyDeco {
  constructor({ engine }) {
    this.eng = engine;
    this.group = new Group();
    this.group.name = "Nebo (videz)";
    this.group.visible = false;
    this.moon = new Sprite(new SpriteMaterial({ map: moonTexture(), fog: false, depthWrite: false, transparent: true }));
    const a = (MOON_AZ * Math.PI) / 180, e = (MOON_ALT * Math.PI) / 180;
    this.moon.position.set(Math.sin(a) * Math.cos(e) * R, Math.sin(e) * R, -Math.cos(a) * Math.cos(e) * R);
    this.moon.renderOrder = -1;
    const n = 2500, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {                                 // only above the horizon
      const z = 0.05 + Math.random() * 0.95, t = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z);
      pos.set([Math.cos(t) * r * R, z * R, Math.sin(t) * r * R], i * 3);
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    this.stars = new Points(geo, new PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false,
      transparent: true, depthWrite: false }));
    this.stars.renderOrder = -2;
    this.stars.frustumCulled = this.moon.frustumCulled = false;
    this.group.add(this.stars, this.moon);
    engine.scene.add(this.group);
  }

  set(a) {
    const moon = +(a?.moon || 0), stars = +(a?.stars || 0);
    this.group.visible = moon > 0 || stars > 0;
    this.moon.visible = moon > 0;
    this.moon.scale.setScalar(R * (0.08 + 0.12 * moon));
    this.stars.visible = stars > 0;
    this.stars.material.opacity = Math.min(1, 0.25 + 0.75 * stars);
    this.follow();
    this.eng.markDirty();
  }

  follow() {
    if (this.group.visible) this.group.position.copy(this.eng.camera.position);
  }
}
