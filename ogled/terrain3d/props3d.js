// A 3D look's props (look3d.props, 2026-12-15, e.g. Zima → Božič: decorated firs, snowmen, candy canes, lamps,
// Santas, gifts): small GLB models from the pack, scattered around the camera by the land cover (meadow, field,
// forest, asphalt = roads, squares and yards) on gentle ground. The places come from a fixed grid and a hash, so a
// prop always stands at the same spot (nothing jumps while flying); one InstancedMesh per model, rebuilt when the
// camera has moved ~60 m. Colours of a model brighter than ~0.97 in a channel (lamps, bulbs, the star) glow as light
// after the lighting. Off = nothing in the scene.
//
// Contract:
//   const P = new Props3D({engine, heightAt, classAt, tiles})   tiles: heightAt's TileStore; classAt(E, N) -> {c: land cover class 0..5, wait: bool}
//   P.set(props | null, base)      props: the checked look3d.props; base: the look's URL prefix for its files
//   P.update() -> true when the scene changed (call a few times a second)

import { BufferAttribute, BufferGeometry, Color, Group, InstancedMesh, MeshLambertMaterial, Object3D } from "./three.js";
import { loadGlb } from "./glb.js";
import { GroundWatch } from "./groundwatch.js";

const CLASS = { meadow: 1, field: 2, forest: 3, asphalt: 5 };
const MAX_PER_PROP = 500;
const MOVE_M = 60;
const AGAIN_MS = [20000, 60000, 300000];   // a model the server did not give is asked again after this, the last wait repeated
const WAIT_TRIES = 40;                // ~12 s of tries on every update while the ground there is not loaded yet

function hash(x, y, k) {
  const s = Math.sin(x * 127.1 + y * 311.7 + k * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

// one geometry from every mesh of a loaded GLB (node transforms applied), with a colour per vertex
function merged(group) {
  const pos = [], nor = [], col = [];
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    if (!o.isMesh) return;
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color;
    const base = o.material?.color || new Color(1, 1, 1);
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      col.push(c ? c.getX(i) * base.r : base.r, c ? c.getY(i) * base.g : base.g, c ? c.getZ(i) * base.b : base.b);
    }
  });
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  geo.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
  return geo;
}

function propMaterial(glow) {
  const m = new MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPropGlow = { value: glow };
    sh.fragmentShader = "uniform float uPropGlow;\n" + sh.fragmentShader.replace("#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
  { float mx = max(vColor.r, max(vColor.g, vColor.b));
    totalEmissiveRadiance += vColor * smoothstep(0.97, 0.995, mx) * uPropGlow; }`);
  };
  m.customProgramCacheKey = () => `fap-props-${glow}`;
  return m;
}

export class Props3D {
  constructor({ engine, heightAt, classAt, tiles = null }) {
    this.watch = new GroundWatch(tiles, 0.3);
    this.eng = engine;
    this.heightAt = heightAt;
    this.classAt = classAt;
    this.group = new Group();
    this.group.name = "Okrasni predmeti (videz)";
    engine.scene.add(this.group);
    this.items = [];
    this.key = "";
    this._at = null;
    this._dummy = new Object3D();
  }

  set(props, base) {
    const key = props && base ? JSON.stringify([base, props]) : "";
    if (key === this.key) return;
    this.key = key;
    for (const it of this.items) { this.group.remove(it.mesh); it.mesh?.geometry.dispose(); it.mesh?.material.dispose(); it.mesh?.dispose(); }
    this.items = [];
    this._at = null;
    if (!key) { this.eng.markDirty(); return; }
    props.forEach((p, i) => {
      const it = { p, i, mesh: null };
      this.items.push(it);
      this._load(it, base + p.model);
    });
  }

  _load(it, url, tries = 0) {
    loadGlb(url).then((g) => {
      if (!this.items.includes(it)) return;             // another look meanwhile
      it.mesh = new InstancedMesh(merged(g), propMaterial(it.p.glow ?? 1), MAX_PER_PROP);
      it.mesh.count = 0;
      it.mesh.frustumCulled = false;
      this.group.add(it.mesh);
      this._at = null;                                // place them at once
      this.eng.markDirty();
    }).catch((err) => {
      console.warn("look prop", it.p.model, err);
      if (err.again) setTimeout(() => { if (this.items.includes(it)) this._load(it, url, tries + 1); }, AGAIN_MS[Math.min(tries, AGAIN_MS.length - 1)]);
    });
  }

  update() {
    if (!this.items.length) return false;
    const cam = this.eng.frame.toEN(this.eng.camera.position);
    // the exaggeration or the terrain under them changed: placed again, also while the camera stands still
    const still = this._at && this._exag === this.eng.frame.exag && !this.watch.changed() && Math.hypot(cam.E - this._at.E, cam.N - this._at.N) < MOVE_M;
    // waiting for the ground (height, land cover) there: tried again on every update WAIT_TRIES times while the camera
    // stays, then only every 10th (outside the terrain it never comes; 2026-12-15 review: placed every 300 ms for good)
    if (still) {
      if (!this._wait) return false;
      this._tries = (this._tries || 0) + 1;
      if (this._tries > WAIT_TRIES && this._tries % 10) return false;
    } else this._tries = 0;
    this._at = { E: cam.E, N: cam.N };
    this._exag = this.eng.frame.exag;
    this.watch.clear();
    this._wait = false;
    for (const it of this.items) if (it.mesh) this._place(it, cam);
    this.eng.markDirty();
    return true;
  }

  _place(it, cam) {
    const { p, i, mesh } = it, f = this.eng.frame, d = this._dummy;
    const cell = 100 / Math.sqrt(p.per_ha), R = p.near_m;
    const want = new Set((p.on || ["any"]).map((k) => CLASS[k] ?? -1));
    const any = (p.on || []).includes("any");
    const x0 = Math.floor((cam.E - R) / cell), x1 = Math.floor((cam.E + R) / cell);
    const y0 = Math.floor((cam.N - R) / cell), y1 = Math.floor((cam.N + R) / cell);
    let n = 0;
    for (let x = x0; x <= x1 && n < MAX_PER_PROP; x++) {
      for (let y = y0; y <= y1 && n < MAX_PER_PROP; y++) {
        if (hash(x, y, i) > 0.85) continue;
        const e = (x + 0.5 + (hash(x, y, i + 17) - 0.5) * 0.9) * cell, nn = (y + 0.5 + (hash(x, y, i + 31) - 0.5) * 0.9) * cell;
        if (Math.hypot(e - cam.E, nn - cam.N) > R) continue;
        const { c, wait } = this.classAt(e, nn);
        if (wait) { this._wait = true; continue; }
        if (!any && !want.has(c)) continue;
        if (c === 4) continue;                                       // never on water
        const z = this.heightAt(e, nn);
        if (z === null || z === undefined) { this._wait = true; continue; }
        this.watch.add(e, nn, z);
        const zx = this.heightAt(e + 3, nn), zy = this.heightAt(e, nn + 3);
        if (zx !== null && zy !== null && Math.hypot(zx - z, zy - z) / 3 > 0.35) continue;   // too steep
        const s = p.scale * (1 + ((hash(x, y, i + 53) - 0.5) * 2) * (p.jitter ?? 0.3) * 0.5);
        d.position.copy(f.toWorld(e, nn, z));
        d.rotation.set(0, hash(x, y, i + 71) * Math.PI * 2, 0);
        d.scale.set(s, s, s);
        d.updateMatrix();
        mesh.setMatrixAt(n++, d.matrix);
      }
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  }
}

export const _test = { hash, CLASS };
