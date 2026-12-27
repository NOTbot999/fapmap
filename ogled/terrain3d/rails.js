// 3D railway tracks (🚂 Tiri, the model railway look, 2026-12-13): OSM railways (app/terrain/rails.py) drawn as a
// textured ribbon that lies on the terrain (railtrack.js), with the track picture of the chosen style of the 3D look
// (looks.js: "Igrača" = toy track, "Realno" = real track; the pictures come from the look pack, not from code).
// No track in tunnels (the server leaves them out); on bridges the track lies on the deck (bridges.js) at its height.
//
// Tiles of 2 × 2 km on the building grid load around the camera, in front first, and are dropped farther out (the
// same rules as the bridges). One mesh (one draw call) per tile. A tile is rebuilt when a finer terrain level moves
// the heights under it. Never floating, never z-fighting: the vertices stand on tiles.heightAt (the same heights as
// the terrain mesh), 6 cm above, and the vertex shader pulls every vertex towards the camera by 0.3 m + 0.4 % of its
// distance (in view space, so it stays at the same place on the screen); far away the ribbon is widened to at least
// MIN_PX pixels so that it does not break up into dashes.
//
// Contract:
//   const R = new Rails({engine, heightAt, looks, what = "rails"})   what: the data (/api/terrain/<what>/{x}_{y}.json,
//                          the list in doc[what]); roads.js builds on this class for the roads and streams
//   R.setOn(on), R.setStyle(trackStyleId), R.setRange(metres) (kept in R.loadR), R.update() -> true when the scene changed
//   R.reload()   every tile is loaded again (ways.js: the list of missing bridges came or went with its mod)
//   R.stats = {tiles, pieces, bridges, km, vertices, loading, failed, lastMs}

import { BufferAttribute, BufferGeometry, Group, Mesh, MeshLambertMaterial, Sphere, Vector2, Vector3 } from "./three.js";
import { buildRails, signature } from "./railtrack.js";
import { bgFetch } from "../shared/net.js";
import { onWays } from "./ways.js";

const S = 2000;                      // tile size (m), the building grid
const MAX_ALT = 6000;                // above this height over the ground no tracks are loaded
const BOX = [370000, 28000, 630000, 198000];
const MAX_INFLIGHT = 2;
const RETRY_MS = [20000, 60000, 300000];
const RESEAT_DM = 0.25;              // m: a height under the track moved this much (finer terrain) -> rebuild
const MIN_PX = 2.2;                  // the far track is never narrower than this many pixels

export class Rails {
  constructor({ engine, heightAt, looks, what = "rails", name = "Tiri" }) {
    this.eng = engine;
    this.heightAt = heightAt;
    this.looks = looks;
    this.what = what;
    this.group = new Group();
    this.group.name = name;
    engine.world.add(this.group);
    this.u = { uExag: { value: 1 }, uPxK: { value: 0.001 }, uMinPx: { value: MIN_PX }, uHalf: { value: 3 },
      uLineGlow: { value: 0 } };   // a 3D look's glow (setGlow): the picture shines as light too
    this.mat = railMaterial(this.u);
    this.tiles = new Map();
    this.failed = new Map();
    this.inflight = 0;
    this.on = false;
    this.style = null;
    this.look = null;               // {tex, width, repeat} of the style in use
    this.setRange(3500);
    this._fwd = new Vector3();
    this._reseat = 0;
    this.stats = { tiles: 0, pieces: 0, bridges: 0, km: 0, vertices: 0, loading: 0, failed: 0, lastMs: 0 };
    onWays(() => this.reload());
  }

  reload() {
    for (const key of [...this.tiles.keys()]) this._drop(key);
    this._count();
    this.eng.markDirty();
  }

  setOn(on) {
    this.on = !!on;
    this.group.visible = this.on;
    if (!this.on) for (const key of [...this.tiles.keys()]) this._drop(key);
    else this._style();
    this._count();
    this.eng.markDirty();
  }

  // a 3D look's glow (look3d glow.lines, 2026-12-15): the picture is also added as light (neon lines at night)
  setGlow(v) { this.u.uLineGlow.value = Math.max(0, Math.min(3, +v || 0)); this.eng.markDirty(); }

  // a new track style (or a new look pack): the picture and the width change; every tile is built again
  setStyle(id) {
    this.style = id;
    if (this.on) this._style();
  }

  _style() {
    const look = this.looks?.track(this.style) || null;
    const same = look && this.look && look.tex === this.look.tex && look.width === this.look.width && look.repeat === this.look.repeat;
    this.look = look;
    if (!look) {                                          // nothing to draw with: no old tracks stay on the terrain
      for (const key of [...this.tiles.keys()]) this._drop(key);
      this._count();
      this.eng.markDirty();
      return;
    }
    this.mat.map = look.tex;
    this.mat.needsUpdate = true;
    this.u.uHalf.value = look.width / 2;
    if (!same) for (const t of this.tiles.values()) if (t.state === "ready") t.state = "data";
    this.eng.markDirty();
  }

  setRange(r) { this.loadR = r; this.dropR = Math.round(r * 1.7); }

  async _load(key) {
    const t = { state: "loading", tries: 0 };
    this.tiles.set(key, t);
    this.inflight++;
    try {
      const r = await bgFetch(`/api/terrain/${this.what}/${key}.json`, { priority: 3, group: "3d" });
      if (!r.ok || r.status === 202) throw new Error(String(r.status));
      t.list = (await r.json())[this.what] || [];
      t.state = t.list.length ? "data" : "empty";
      this.failed.delete(key);
    } catch {
      this._fail(key, t);
    } finally {
      this.inflight--;
    }
  }

  _build(key, t) {
    if (!this.look) return true;
    const [tx, ty] = key.split("_").map(Number), oE = tx * S, oN = ty * S, t0 = performance.now();
    const r = buildRails(t.list, this.heightAt, { oE, oN, width: this.look.width, repeat: this.look.repeat });
    if (!r) return false;
    if (t.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh = null; }
    t.sig = r.sig;
    if (!r.n) { t.state = "empty"; return true; }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(r.pos, 3));
    geo.setAttribute("aLat", new BufferAttribute(r.lat, 3));
    geo.setAttribute("uv", new BufferAttribute(r.uv, 2));
    geo.setIndex(new BufferAttribute(r.n > 65535 ? r.idx : new Uint16Array(r.idx), 1));
    geo.computeVertexNormals();
    const [x0, y0, z0, x1, y1, z1] = r.bounds;
    geo.boundingSphere = new Sphere(new Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 60);
    const mesh = new Mesh(geo, this.mat), f = this.eng.frame;
    mesh.name = `Tiri ${key}`;
    mesh.position.set(oE - f.cE, 0, -(oN - f.cN));
    mesh.onBeforeRender = (renderer, scene, camera) => {
      this.u.uExag.value = this.eng.frame.exag;
      const h = renderer.getDrawingBufferSize?.(this._sz ||= new Vector2()).y || 800;   // metres per pixel at 1 m
      this.u.uPxK.value = 2 * Math.tan((camera.fov * Math.PI) / 360) / Math.max(1, h);
    };
    Object.assign(t, { mesh, state: "ready", n: r.n, ...r.stats });
    this.group.add(mesh);
    this.stats.lastMs = Math.round(performance.now() - t0);
    return true;
  }

  _drop(key) {
    const t = this.tiles.get(key);
    if (t?.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); }
    this.tiles.delete(key);
  }

  _fail(key, t) {
    t.state = "failed";
    if (this.tiles.get(key) === t) this._drop(key);
    const f = this.failed.get(key);
    this.failed.set(key, { at: performance.now(), n: (f?.n || 0) + 1 });
  }

  _count() {
    let tiles = 0, pieces = 0, bridges = 0, km = 0, vertices = 0, loading = 0;
    for (const t of this.tiles.values()) {
      if (t.mesh) { tiles++; pieces += t.pieces; bridges += t.bridges; km += t.km; vertices += t.n; }
      if (t.state === "loading" || t.state === "data") loading++;
    }
    Object.assign(this.stats, { tiles, pieces, bridges, km: Math.round(km * 10) / 10, vertices, loading, failed: this.failed.size });
  }

  update() {
    if (!this.on || !this.look) return false;             // without a look there is nothing to load or build
    const f = this.eng.frame, cam = f.toEN(this.eng.camera.position), now = performance.now();
    const near = cam.z - (this.heightAt(cam.E, cam.N) ?? 0) < MAX_ALT;
    let changed = false;
    if (near) {
      this.eng.camera.getWorldDirection(this._fwd);
      const cx = Math.round(cam.E / S), cy = Math.round(cam.N / S), r = Math.ceil(this.loadR / S), want = [];
      for (let x = cx - r; x <= cx + r; x++) for (let y = cy - r; y <= cy + r; y++) {
        const key = `${x}_${y}`;
        const fl = this.failed.get(key);
        if (this.tiles.has(key) || (fl && now - fl.at < RETRY_MS[Math.min(fl.n, RETRY_MS.length) - 1])) continue;
        if ((x + 0.5) * S < BOX[0] || (x - 0.5) * S > BOX[2] || (y + 0.5) * S < BOX[1] || (y - 0.5) * S > BOX[3]) continue;
        const dx = x * S - cam.E, dy = y * S - cam.N, d = Math.hypot(dx, dy);
        if (d > this.loadR + S * 0.7) continue;
        const ahead = (dx * this._fwd.x - dy * this._fwd.z) / (d || 1);
        if (ahead < -0.2 && d > S) continue;
        want.push([d * (ahead > 0.3 ? 1 : 2.5), key]);
      }
      want.sort((a, b) => a[0] - b[0]).slice(0, Math.max(0, MAX_INFLIGHT - this.inflight)).forEach(([, key]) => this._load(key));
      const ready = [...this.tiles.entries()].filter(([, t]) => t.state === "data")
        .map(([key, t]) => { const [x, y] = key.split("_").map(Number); return [Math.hypot(x * S - cam.E, y * S - cam.N), key, t]; })
        .sort((a, b) => a[0] - b[0]);
      if (ready.length) {
        const [, key, t] = ready[0];
        if (this._build(key, t)) changed = true;
        else if (++t.tries > 40) this._fail(key, t);
      } else {
        const built = [...this.tiles.values()].filter((t) => t.state === "ready");
        if (built.length) {
          const t = built[this._reseat++ % built.length], sig = signature(t.list, this.heightAt);
          if (sig.some((v, i) => v !== null && (t.sig[i] === null || Math.abs(v - t.sig[i]) > RESEAT_DM))) t.state = "data";
        }
      }
    }
    for (const [key, t] of this.tiles) {
      const [x, y] = key.split("_").map(Number);
      if (near && Math.hypot(x * S - cam.E, y * S - cam.N) <= this.dropR) continue;
      if (t.mesh) changed = true;
      if (t.state !== "loading") this._drop(key);
    }
    this._count();
    if (changed) this.eng.markDirty();
    return changed;
  }
}

// ------------------------------------------------------------------ the look: the pack's picture, mipmapped
export function railMaterial(u) {
  const m = new MeshLambertMaterial({ color: 0xffffff });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = "uniform float uLineGlow;\n// only coloured lights and white-hot cores glow, not white snow or grey asphalt\n" +
      "float fapGlowK(vec3 c) { float mx = max(c.r, max(c.g, c.b)); return max(clamp((mx - min(c.r, min(c.g, c.b))) * 1.6, 0.0, 1.0) * smoothstep(0.25, 0.6, mx), smoothstep(0.93, 0.99, mx)); }\n" + sh.fragmentShader.replace("#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * fapGlowK(diffuseColor.rgb) * uLineGlow;");
    sh.vertexShader = "attribute vec3 aLat;\nuniform float uExag, uPxK, uMinPx, uHalf;\n" + sh.vertexShader
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        {                                                       // far away: at least uMinPx pixels wide
          vec4 fapW = modelMatrix * vec4(transformed, 1.0);
          float fapD = distance(fapW.xyz, cameraPosition);
          float fapK = max(1.0, uMinPx * 0.5 * fapD * uPxK / max(uHalf, 0.1));
          transformed += aLat * (fapK - 1.0);
        }`)
      .replace("#include <project_vertex>", `#include <project_vertex>
        {                                                       // towards the camera: never under the terrain
          float fapL = max(length(mvPosition.xyz), 1e-3);
          mvPosition.xyz *= max(0.05, 1.0 - (0.3 + 0.004 * fapL) / fapL);
          gl_Position = projectionMatrix * mvPosition;
        }`);
  };
  m.customProgramCacheKey = () => "fap-rails-4";
  return m;
}
