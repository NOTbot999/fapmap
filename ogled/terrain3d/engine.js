// The 3D scene and its drawing loop.
//
// Speed rules (SPEC 0.3, 2.C):
//   - render on change: a frame is drawn only when the camera moved, something arrived or a setting changed;
//   - idle throttle: otherwise one frame about every 0.4 s, and the terrain walk every ~0.25 s;
//   - adaptive resolution: the pixel ratio drops when it is slow while moving and comes back when it is fast;
//   - stop(): a hidden view does no work at all.
//
// Contract:
//   const eng = new Engine(canvas)
//   eng.frame: Frame        D96/TM <-> scene (origin in the middle of Slovenia, y up, z south)
//   eng.world               group of everything placed on the map; its y scale is the height exaggeration
//   eng.scene, eng.camera, eng.renderer
//   eng.onTick(fn(dt, frameNo) -> bool "changed", core = false) -> off()   per-frame work before drawing (controls, terrain, …)
//   eng.onDraw(fn(), core = false) -> off()        after a frame is drawn (labels, pin)
//                           A function that throws stops neither the others nor the drawing; after FAILS_MAX times in a
//                           row it is not called any more (core = true: the view's own, always called). off() takes it away.
//   eng.markDirty()         draw the next frames
//   eng.setSun(azimuthDeg)   the manual sun: that azimuth, ~39° high, full daylight
//   eng.setSunPosition(azimuthDeg, altitudeDeg)   the real sun (Sonce v živo): low sun = warm light, below the
//                           horizon = no sun light, dim blue sky light and a dark sky / fog (night)
//   eng.moveSun(azimuthDeg, altitudeDeg | null, how)   the same (null = the manual sun), but a far new place is glided to
//                           (sunglide.js; how: "glide", "hand", "follow"); frames are drawn only while it glides. With
//                           reduced motion in the system it is there at once
//   eng.sunAz, eng.sunAlt   where the sun stands in the scene (degrees; the manual sun: its fixed height); while it glides: where it goes
//   eng.sunShown            {az, alt} where it is drawn in this frame (the light, and the sun in the sky, sunsky3d.js)
//   eng.setShade(0..100), eng.setExag(x)
//   eng.setFog(0..200)      0 = no fog, 50 = the usual haze, 100 = dense (fog distances ÷ 4), 200 = thick fog close
//                           by (÷ 64: from ~125 m, nothing seen past ~0,5 km near the ground; user 2026-12-21)
//   eng.setAtmosphere({sky, fog, light: "#rrggbb", brightness} | null)   a 3D look's own sky (2026-12-15, e.g. the
//                           neon night of a look3d mod): the sky and fog colours, the light tinted and scaled
//                           (brightness 1 = as the sun gives it); null = the sun's sky and light again
//   eng.setMaxRatio(r)      the highest pixel ratio (🖥 Zmogljivost računalnika, quality.js maxRatio; never above the
//                           screen's own); the resolution goes there at once, and still drops while it is slow
//   eng.start(), eng.stop(), eng.fps, eng.still (nothing moved in the last half second: fps then counts only the
//   frames drawn for changes), eng.resize()
//   eng.budget              the work scheduler of the frame (budget.js, engine core step 2): each part that builds
//                           (terrain, buildings, bridges, …) asks it how much time this frame has left for it
//   eng.probe               null, or the speed probe while it collects (perfprobe.js, test mode only): each loop run
//                           reports its start and end time to probe.frame(t0, t1) (real ms); start() reports a gap

import {
  WebGLRenderer, Scene, PerspectiveCamera, HemisphereLight, DirectionalLight, Color, Fog, Group, Vector3, Clock, Matrix4,
} from "./three.js";
import { FrameBudget } from "./budget.js";
import { SunGlide } from "./sunglide.js";

const SKY = 0xa9c1d6;
const SKY_DUSK = new Color(0xc79a80), SKY_NIGHT = new Color(0x0d1522), SKY_DAY = new Color(SKY);
const SUN_DAY = new Color(0xfff1dc), SUN_LOW = new Color(0xff9a52);
const MANUAL_ALT = Math.atan2(800, 1000) * 180 / Math.PI;      // the manual sun's height (as before: 38.7°)
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const IDLE_DRAW_FRAMES = 24;
const IDLE_WALK_FRAMES = 15;
const FAILS_MAX = 300;               // about 5 s of frames

export class Frame {
  constructor(cE = 500000, cN = 113000) {
    this.cE = cE;
    this.cN = cN;
    this.exag = 1;
  }

  // position inside the world group (true heights)
  toLocal(E, N, z) { return new Vector3(E - this.cE, z, -(N - this.cN)); }
  // position in the scene (heights times the exaggeration)
  toWorld(E, N, z) { return new Vector3(E - this.cE, z * this.exag, -(N - this.cN)); }
  toEN(v) { return { E: v.x + this.cE, N: -v.z + this.cN, z: v.y / this.exag }; }
}

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    this.frame = new Frame();
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.maxRatio = Math.min(devicePixelRatio || 1, 1.5);
    this.ratio = this.maxRatio;
    this.renderer.setPixelRatio(this.ratio);
    this.scene = new Scene();
    this.scene.background = new Color(SKY);
    this.scene.fog = new Fog(SKY, 8000, 30000);
    this.camera = new PerspectiveCamera(60, 1, 0.5, 60000);
    this.scene.add(this.camera);
    this.world = new Group();
    this.world.name = "Svet";
    this.scene.add(this.world);
    this.hemi = new HemisphereLight(0xe6efff, 0x4a4632, 1.3);
    this.sun = new DirectionalLight(0xfff1dc, 2.4);
    this.scene.add(this.hemi, this.sun);
    this._glide = new SunGlide();
    this.setSun(300);
    this.setShade(40);
    this.fogK = 1;
    this._alt = 1000;
    this.ticks = [];
    this.draws = [];
    this._core = new Set();
    this._fails = new Map();         // function -> how many times in a row it threw
    this._told = new WeakSet();      // functions whose error was written to the console
    this.dirty = 3;
    this.idle = 0;
    this.frameNo = 0;
    this.fps = 0;
    this._fpsT = 0; this._fpsN = 0; this._slow = 0; this._fast = 0;
    this._lastCam = new Matrix4();
    this._clock = new Clock();
    this._raf = 0;
    this.probe = null;
    this.budget = new FrameBudget();
    this._loop = () => this._tick();
    this.onTick(() => {
      if (!this._glide.on) return false;
      this._drawSun(this._glide.at(performance.now()));
      return true;
    }, true);
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  onTick(fn, core = false) { return this._add("ticks", fn, core); }
  onDraw(fn, core = false) { return this._add("draws", fn, core); }

  _add(list, fn, core) {
    this[list].push(fn);
    if (core) this._core.add(fn);
    return () => this._remove(list, fn);
  }

  _remove(list, fn) {                 // a new list: the loop may be running over the old one
    this[list] = this[list].filter((x) => x !== fn);
    this._fails.delete(fn);
  }

  _threw(list, fn, err) {
    const n = (this._fails.get(fn) || 0) + 1;
    this._fails.set(fn, n);
    if (!this._told.has(fn)) { this._told.add(fn); console.error(`3D ${list}:`, err); }
    if (n < FAILS_MAX || this._core.has(fn)) return;
    this._remove(list, fn);
    console.error(`3D ${list}: switched off after ${n} errors in a row`, err);
  }

  markDirty() { this.dirty = 3; }

  setSun(az) { this.setSunPosition(az, null); }

  // altitude null = the manual sun: a fixed height at which it is full day
  setSunPosition(az, alt) { this.moveSun(az, alt, "jump"); }

  moveSun(az, alt, how) {
    this.sunAz = az;
    this.sunAlt = alt ?? MANUAL_ALT;
    if (how !== "jump" && matchMedia("(prefers-reduced-motion: reduce)").matches) how = "jump";
    this._drawSun(this._glide.to(this.sunShown || { az, alt: this.sunAlt }, { az, alt: this.sunAlt }, how, performance.now()));
  }

  // The light comes from the sun's direction (azimuth from north, clockwise; north is -z); under the horizon it is kept
  // just above it and switched off.
  _drawSun({ az, alt }) {
    const h = Math.max(0.5, alt);
    this.sunShown = { az, alt };
    const a = (az * Math.PI) / 180, e = (h * Math.PI) / 180;
    this.sun.position.set(Math.sin(a) * Math.cos(e) * 1000, Math.sin(e) * 1000, -Math.cos(a) * Math.cos(e) * 1000);
    this._sunK = smooth(-1, 5, alt);                             // direct light fades as the sun sets
    this._skyK = 0.16 + 0.84 * smooth(-8, 6, alt);               // sky light: civil twilight → a dim night
    const warm = 1 - smooth(2, 22, alt);                         // low sun: orange light and a tinted sky
    this.sun.color.copy(SUN_DAY).lerp(SUN_LOW, warm);
    const sky = this.scene.background;
    sky.copy(SKY_DAY).lerp(SKY_DUSK, warm * 0.75);
    sky.lerp(SKY_NIGHT, 1 - smooth(-9, 3, alt));
    this.scene.fog.color.copy(sky);
    if (this._atm) {                                             // a look's own sky wins over the sun's colours
      sky.copy(this._atm.sky);
      this.scene.fog.color.copy(this._atm.fog);
      this.sun.color.multiply(this._atm.light);
    }
    this._light();
  }

  setAtmosphere(a) {
    this._atm = a ? { sky: new Color(a.sky || SKY), fog: new Color(a.fog || a.sky || SKY), light: new Color(a.light || 0xffffff),
      k: Math.max(0.05, Math.min(2, +(a.brightness ?? 1))) } : null;
    this.hemi.color.set(0xe6efff);
    if (this._atm) this.hemi.color.multiply(this._atm.light);
    this._drawSun(this.sunShown);
  }

  // shading strength: less sky light and more sun = stronger relief shading (like a hillshade)
  setShade(v) {
    this._shadeK = v / 100;
    this._light();
  }

  _light() {
    const k = this._shadeK ?? 0.4;
    const a = this._atm?.k ?? 1;
    this.hemi.intensity = (2.0 - 1.7 * k) * (this._skyK ?? 1) * a;
    this.sun.intensity = (1.2 + 3 * k) * (this._sunK ?? 1) * a;
    this.markDirty();
  }

  setExag(x) {
    const old = this.frame.exag;
    if (x === old) return;
    this.frame.exag = x;
    this.world.scale.y = x;
    this.camera.position.y *= x / old;          // the camera keeps its real height
    this.markDirty();
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.markDirty();
  }

  start() {
    if (this._raf) return;
    this._clock.getDelta();
    this.probe?.gap();
    this.budget.gap();
    this.markDirty();
    this._raf = requestAnimationFrame(this._loop);
  }

  stop() {
    cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  _tick() {
    // never draw while the canvas is not shown (another view in front): stop; the view's show() starts again
    if (this.canvas.getClientRects().length === 0) { this._raf = 0; return; }
    this._raf = requestAnimationFrame(this._loop);
    const P = this.probe, t0 = performance.now();
    this.budget.begin(t0);
    const dt = Math.min(this._clock.getDelta(), 0.1);
    this.frameNo++;
    this.camera.updateMatrixWorld();
    const moved = !this._lastCam.equals(this.camera.matrixWorld);
    let changed = false;
    if (moved || this.dirty > 0 || this.idle % IDLE_WALK_FRAMES === 0) {
      for (const fn of this.ticks) {
        try { changed = fn(dt, this.frameNo, moved) || changed; } catch (err) { this._threw("ticks", fn, err); continue; }
        if (this._fails.size) this._fails.delete(fn);
      }
    }
    this.camera.updateMatrixWorld();
    const movedNow = moved || !this._lastCam.equals(this.camera.matrixWorld);
    if (movedNow || changed || this.dirty > 0 || ++this.idle > IDLE_DRAW_FRAMES) {
      this.idle = 0;
      if (this.dirty > 0) this.dirty--;
      this._lastCam.copy(this.camera.matrixWorld);
      this.renderer.render(this.scene, this.camera);
      for (const fn of this.draws) {
        try { fn(); } catch (err) { this._threw("draws", fn, err); continue; }
        if (this._fails.size) this._fails.delete(fn);
      }
      this._fpsN++;
    }
    this._measure(dt, movedNow);
    const t1 = performance.now();
    this.budget.end(t1);
    if (P) P.frame(t0, t1);
  }

  // frames per second while moving (when every frame is drawn) and the resolution that follows from it
  _measure(dt, moving) {
    this._fpsT += dt;
    if (moving) this._fpsMoved = (this._fpsMoved || 0) + 1;
    if (this._fpsT < 0.5) return;
    this.fps = Math.round(this._fpsN / this._fpsT);
    // still: nothing moved in this half second, so only changes were drawn and fps says nothing about speed (the HUD
    // showed "2 fps" while the view ran at 60, 2026-12-14 test)
    this.still = !this._fpsMoved;
    this._fpsMoved = 0;
    this._fpsT = 0;
    this._fpsN = 0;
    if (!moving) return;
    if (this.fps < 28) {
      this._fast = 0;
      if (++this._slow >= 3 && this.ratio > 0.75) this._setRatio(this.ratio - 0.25);
    } else if (this.fps > 50) {
      this._slow = 0;
      if (++this._fast >= 6 && this.ratio < this.maxRatio) this._setRatio(this.ratio + 0.25);
    }
  }

  setMaxRatio(r) {
    const max = Math.min(devicePixelRatio || 1, Math.max(0.75, +r || 1.5));
    if (max === this.maxRatio) return;
    this.maxRatio = max;
    this._setRatio(max);
  }

  _setRatio(r) {
    this.ratio = Math.max(0.75, Math.min(this.maxRatio, r));
    this.renderer.setPixelRatio(this.ratio);
    this._slow = this._fast = 0;
    this.resize();
  }

  // Fog density from the panel's "Megla" slider. The factor scales the fog distances: 50 → ×1 (the usual haze),
  // 100 → ×¼ (dense), 150 → ×1/16, 200 → ×1/64 (thick fog close by), 5 → ×3.5; 0 = no fog at all (the distances are pushed past the far plane). Fog costs almost
  // nothing on the graphics card; what is loaded in the distance depends only on "Razdalja prikaza".
  setFog(v) {
    v = Math.max(0, Math.min(200, +v || 0));
    this.fogK = v <= 0 ? Infinity : 4 ** ((50 - v) / 50);
    this.fitDepth(this._alt, true);
    this.markDirty();
  }

  // depth range and fog follow the height above ground: whole-country views far away, crisp close-ups
  fitDepth(altitude, force = false) {
    const alt = Math.max(10, altitude);
    this._alt = alt;
    const k = this.fogK, fogNear = Math.max(8000, alt * 2) * k, fogFar = Math.max(30000, alt * 6) * k;
    // without fog, or with thin fog, the far plane moves out so the terrain fades out in the haze, not at a cut
    const far = Math.max(60000, alt * 8, Math.min(Number.isFinite(fogFar) ? fogFar * 1.05 : 250000, 400000));
    const near = Math.min(50, Math.max(0.3, alt / 400));
    const cam = this.camera;
    if (force || Math.abs(cam.far - far) > far * 0.1 || Math.abs(cam.near - near) > near * 0.25) {
      cam.far = far;
      cam.near = near;
      cam.updateProjectionMatrix();
      this.scene.fog.near = Number.isFinite(fogNear) ? fogNear : 1e9;
      this.scene.fog.far = Number.isFinite(fogFar) ? fogFar : 2e9;
    }
  }

  dispose() {
    this.stop();
    this.renderer.dispose();
  }
}
