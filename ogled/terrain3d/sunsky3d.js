// The sun in the sky of Slovenija 3D: the user's drawing (sun.svg) as a camera-facing sprite with a soft additive
// halo, where the light comes from (engine.sunAz / engine.sunAlt), and the dotted path of today's sun with a
// marker for the current moment. "☀ Sonce na nebu" and "Pot sonca" in ⛰ 3D teren → Sonce.
//
// Everything sits at skyDistance(camera.far) from the camera, moved there just before each frame is drawn
// (scene.onBeforeRender), so it never clips, keeps its size on the screen, is not fogged and nearer mountains hide
// it (depth test, no depth write). Cheap: 2 draw calls for the sun, 3 for the path; nothing when both are off.
// A jump of the light (the Sonce slider moves in 5° steps) is followed smoothly in a fraction of a second.
//
// Contract:
//   const sky = new SunSky({ engine, url })      adds itself to engine.scene
//   sky.setOn({ sun, path })                     the two switches
//   sky.setPath(points | null)                   [{az, alt, hour}] in scene azimuths (grid north), from sunpath()
//   sky.setMarker(az, alt | null)                the current moment on the path (null: none)
//   sky.stats -> {sun, path, points}             (tests and the browser check)

import {
  Group, Sprite, SpriteMaterial, CanvasTexture, Points, PointsMaterial, BufferGeometry, Float32BufferAttribute,
  AdditiveBlending, SRGBColorSpace, Vector3,
} from "./three.js";
import { SUN_DEG, skyDir, skyDistance, spriteSize, sunFade, sunTint, glowStrength, lerpDir } from "./sunsky.js";

const GLOW_K = 4.2;                    // the halo is this many times wider than the drawing
const IMG = 512;                       // the drawing's canvas (crisp at any screen size the sun gets)
const SNAP = Math.cos(60 * Math.PI / 180);

function canvas(n) { const c = document.createElement("canvas"); c.width = c.height = n; return c; }

function glowTexture() {
  const c = canvas(128), g = c.getContext("2d"), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,240,200,0.6)");
  r.addColorStop(0.15, "rgba(255,226,160,0.38)");
  r.addColorStop(0.4, "rgba(255,200,120,0.12)");
  r.addColorStop(1, "rgba(255,180,90,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function dotTexture(ring) {
  const c = canvas(64), g = c.getContext("2d");
  g.beginPath();
  g.arc(32, 32, ring ? 24 : 28, 0, Math.PI * 2);
  if (ring) { g.lineWidth = 9; g.strokeStyle = "#fff"; g.stroke(); g.beginPath(); g.arc(32, 32, 9, 0, Math.PI * 2); }
  g.fillStyle = "#fff";
  g.fill();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

const pointsOf = (size, color, map, order) => {
  const p = new Points(new BufferGeometry(), new PointsMaterial({ size, color, map, sizeAttenuation: false,
    transparent: true, depthWrite: false, fog: false, alphaTest: 0.05 }));
  p.frustumCulled = false;
  p.renderOrder = order;
  return p;
};

export class SunSky {
  constructor({ engine, url = "/terrain3d/sun.svg" }) {
    this.eng = engine;
    this.on = { sun: true, path: false };
    this.dir = null;                    // the direction drawn now (follows the light smoothly)
    this.root = new Group();
    this.root.name = "Sonce na nebu";
    this.sunGroup = new Group();
    this.glow = new Sprite(new SpriteMaterial({ map: glowTexture(), blending: AdditiveBlending, transparent: true,
      depthWrite: false, fog: false }));
    this.glow.renderOrder = 10;
    this.disc = new Sprite(new SpriteMaterial({ transparent: true, depthWrite: false, fog: false }));
    this.disc.renderOrder = 12;
    this.disc.visible = false;          // until the drawing has loaded
    this.sunGroup.add(this.glow, this.disc);
    this.pathGroup = new Group();
    this.dots = pointsOf(5, 0xffd27a, dotTexture(false), 11);
    this.hours = pointsOf(8, 0xffc04a, dotTexture(false), 11);
    this.marker = pointsOf(15, 0xffffff, dotTexture(true), 13);
    this.pathGroup.add(this.dots, this.hours, this.marker);
    this.root.add(this.sunGroup, this.pathGroup);
    this.root.visible = false;
    this.stats = { sun: false, path: false, points: 0 };
    engine.scene.add(this.root);
    this._load(url);
    const prev = engine.scene.onBeforeRender;
    engine.scene.onBeforeRender = (...a) => { prev?.apply(engine.scene, a); this._place(); };
    engine.onTick((dt) => this._follow(dt));
  }

  _load(url) {
    const img = new Image();
    img.onload = () => {
      const c = canvas(IMG);
      c.getContext("2d").drawImage(img, 0, 0, IMG, IMG);
      const tex = new CanvasTexture(c);
      tex.colorSpace = SRGBColorSpace;
      tex.anisotropy = 4;
      this.disc.material.map = tex;
      this.disc.material.needsUpdate = true;
      this.disc.visible = true;
      this.eng.markDirty();
    };
    img.onerror = () => console.warn("sun.svg did not load");
    img.src = url;
  }

  setOn({ sun = this.on.sun, path = this.on.path } = {}) {
    this.on = { sun: !!sun, path: !!path };
    this.eng.markDirty();
  }

  setPath(points) {
    const all = [], big = [];
    for (const p of points || []) (p.hour ? big : all).push(...skyDir(p.az, p.alt));
    this.dots.geometry.setAttribute("position", new Float32BufferAttribute(all, 3));
    this.hours.geometry.setAttribute("position", new Float32BufferAttribute(big, 3));
    this.stats.points = (all.length + big.length) / 3;
    this.eng.markDirty();
  }

  setMarker(az, alt) {
    const has = alt !== null && alt !== undefined && Number.isFinite(az);
    this.marker.geometry.setAttribute("position", new Float32BufferAttribute(has ? skyDir(az, alt) : [], 3));
    this.marker.visible = has && alt > -1;
    this.eng.markDirty();
  }

  // per tick: the drawn direction glides to the light's direction (frames are drawn until it is there)
  _follow(dt) {
    if (!this.on.sun) return false;
    const to = skyDir(this.eng.sunAz ?? 0, this.eng.sunAlt ?? 0), d = this.dir;
    const dot = d ? d[0] * to[0] + d[1] * to[1] + d[2] * to[2] : -1;
    if (dot > 0.9999995) { if (d !== to) this.dir = to; return false; }
    this.dir = dot < SNAP ? to : lerpDir(d, to, 1 - Math.exp(-dt / 0.09));
    this.eng.markDirty();
    return true;
  }

  // just before drawing: around the camera, at the sky distance
  _place() {
    const alt = this.eng.sunAlt ?? 0, fade = sunFade(alt);
    const sun = this.on.sun && fade > 0, path = this.on.path;
    this.stats.sun = sun; this.stats.path = path;
    this.root.visible = sun || path;
    if (!this.root.visible) return;
    const cam = this.eng.camera, R = skyDistance(cam.far);
    this.root.position.copy(cam.getWorldPosition(this._v ||= new Vector3()));
    this.sunGroup.visible = sun;
    if (sun) {
      const d = this.dir || skyDir(this.eng.sunAz ?? 0, alt), s = spriteSize(R, SUN_DEG);
      this.sunGroup.position.set(d[0] * R, d[1] * R, d[2] * R);
      const [r, g, b] = sunTint(alt);
      this.disc.scale.set(s, s, 1);
      this.disc.material.color.setRGB(r, g, b);
      this.disc.material.opacity = fade;
      this.glow.scale.set(s * GLOW_K, s * GLOW_K, 1);
      this.glow.material.color.setRGB(r, g * 0.97, b * 0.9);
      this.glow.material.opacity = fade * glowStrength(alt);
    }
    this.pathGroup.visible = path;
    this.pathGroup.scale.setScalar(R);
    this.root.updateMatrixWorld(true);
  }
}
