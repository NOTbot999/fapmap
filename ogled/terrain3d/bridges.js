// 3D bridges and viaducts (OSM, phase 11 piece 3). The terrain is the bare-ground DMR, so bridges are gaps or valleys
// there; this draws the deck along the OSM way between the terrain at both ends, with curbs, railings and piers
// (bridgedeck.js), in a procedural concrete / asphalt look without image assets.
// Tiles of 2 × 2 km on the building grid (app/terrain/bridges.py, JSON) load around the camera, in front of it first,
// and are dropped again farther out; the same distance and altitude rules as the buildings. One merged mesh (one draw
// call) per tile, built on the page (a tile has a few dozen bridges). A tile is rebuilt when a finer terrain level
// changes the heights under its anchors. Offline only what the app has cached is shown.
//
// Contract:
//   const Br = new Bridges({engine, heightAt})
//   Br.setOn(on), Br.setRange(metres), Br.update() (a few times a second) -> true when the scene changed
//   Br.reload()   every tile is loaded again (ways.js: the list of missing bridges came or went with its mod)
//   Br.setOwn(id, {decks, ways, groundAt} | null)   what a mod builds (docs/EXTENSIONS.md "Roads, bridges and tunnels of a mod"): decks = bridges with the
//       given heights z (bridgedeck.js), ways = the surface on the ground, groundAt(E, N) -> the ground under the piers; shown also with the bridges off
//   Br.stats = {tiles, bridges, piers, vertices, loading, failed, lastMs}

import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshLambertMaterial, Sphere, Vector3 } from "./three.js";
import { anchorHeight, buildBridges, buildWays } from "./bridgedeck.js";
import { tileJson } from "./tilejson.js";
import { onWays } from "./ways.js";

const S = 2000;                      // tile size (m), the building grid: tile x covers x·S − S/2 … x·S + S/2
const MAX_ALT = 4000;                // above this height over the ground no bridges are shown (as the buildings)
const BOX = [370000, 28000, 630000, 198000];        // the terrain's extent (D96/TM)
const MAX_INFLIGHT = 2;              // a block of 8 × 8 tiles is one Overpass question on the server
const RETRY_MS = [20000, 60000, 300000];   // a tile the server could not get (offline, Overpass busy) is asked again
const RESEAT_DM = 0.4;               // m: an anchor height moved this much (finer terrain) -> rebuild the tile

export class Bridges {
  constructor({ engine, heightAt }) {
    this.eng = engine;
    this.heightAt = heightAt;
    this.group = new Group();
    this.group.name = "Mostovi";
    engine.world.add(this.group);
    this.u = { uExag: { value: 1 } };
    this.mat = bridgeMaterial(this.u);
    this.ownGroup = new Group();
    this.ownGroup.name = "Mostovi in ceste modov";
    engine.world.add(this.ownGroup);
    this.own = new Map();            // id -> its meshes
    this.tiles = new Map();
    this.failed = new Map();         // key -> {at: time of the last failure, n: failures}
    this.inflight = 0;
    this.on = true;
    this.setRange(3500);
    this._fwd = new Vector3();
    this._reseat = 0;
    this.stats = { tiles: 0, bridges: 0, piers: 0, vertices: 0, loading: 0, failed: 0, lastMs: 0 };
    onWays(() => this.reload());
  }

  reload() {
    for (const key of [...this.tiles.keys()]) this._drop(key);
    this._count();
    this.eng.markDirty();
  }

  setOn(on) {
    this.on = on;
    this.group.visible = on;
    if (!on) for (const key of [...this.tiles.keys()]) this._drop(key);
    this._count();
    this.eng.markDirty();
  }

  setRange(r) { this.loadR = r; this.dropR = Math.round(r * 1.7); }

  async _load(key) {
    const t = { state: "loading", tries: 0 };
    this.tiles.set(key, t);
    this.inflight++;
    try {
      // shared queue; an answer is kept in memory (tilejson.js): a tile wanted again is not asked again
      t.list = (await tileJson(`/api/terrain/bridges/${key}.json`, { priority: 3, group: "3d" })).bridges || [];
      t.state = t.list.length ? "data" : "empty";
      this.failed.delete(key);
    } catch {
      this._fail(key, t);
    } finally {
      this.inflight--;
    }
  }

  // the mesh of one tile; false while the terrain under an anchor is not loaded
  _build(key, t) {
    const [tx, ty] = key.split("_").map(Number), oE = tx * S, oN = ty * S, t0 = performance.now();
    const r = buildBridges(t.list, this.heightAt, { oE, oN });
    if (!r) return false;
    if (t.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh = null; }
    t.sig = this._signature(t.list);
    if (!r.n) { t.state = "empty"; return true; }
    const mesh = this._mesh(r, oE, oN, `Mostovi ${key}`, this.mat);
    Object.assign(t, { mesh, state: "ready", n: r.n, bridges: r.stats.bridges, piers: r.stats.piers });
    this.group.add(mesh);
    this.stats.lastMs = Math.round(performance.now() - t0);
    return true;
  }

  _mesh(r, oE, oN, name, mat) {
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(r.pos, 3));
    geo.setAttribute("normal", new BufferAttribute(r.nrm, 3));
    geo.setAttribute("aFac", new BufferAttribute(r.fac, 4));
    const [x0, y0, z0, x1, y1, z1] = r.bounds;
    geo.boundingSphere = new Sphere(new Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 1);
    const mesh = new Mesh(geo, mat), f = this.eng.frame;
    mesh.name = name;
    mesh.position.set(oE - f.cE, 0, -(oN - f.cN));
    mesh.onBeforeRender = () => { this.u.uExag.value = this.eng.frame.exag; };
    return mesh;
  }

  setOwn(id, what) {
    for (const m of this.own.get(id) || []) { this.ownGroup.remove(m); m.geometry.dispose(); }
    this.own.delete(id);
    const first = what?.decks?.[0] || what?.ways?.[0];
    if (first) {
      const [oE, oN] = first.pts[0].map(Math.round), at = { oE, oN };
      const made = [[buildBridges(what.decks || [], what.groundAt || this.heightAt, at), this.mat], [buildWays(what.ways || [], at), (this.wayMat ||= bridgeMaterial(this.u, true))]];
      const list = made.filter(([r]) => r?.n).map(([r, mat]) => this._mesh(r, oE, oN, `Mod ${id}`, mat));
      this.own.set(id, list);
      this.ownGroup.add(...list);
    }
    this.eng.markDirty();
  }

  _signature(list) {
    const out = [];
    for (const b of list) for (const [, a] of b.anchors) out.push(anchorHeight(a, this.heightAt));
    return out;
  }

  _drop(key) {
    const t = this.tiles.get(key);
    if (t?.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); }
    this.tiles.delete(key);
  }

  _fail(key, t) {
    t.state = "failed";
    if (this.tiles.get(key) === t) this._drop(key);           // asked again after RETRY_MS
    const f = this.failed.get(key);
    this.failed.set(key, { at: performance.now(), n: (f?.n || 0) + 1 });
  }

  _count() {
    let tiles = 0, bridges = 0, piers = 0, vertices = 0, loading = 0;
    for (const t of this.tiles.values()) {
      if (t.mesh) { tiles++; bridges += t.bridges; piers += t.piers; vertices += t.n; }
      if (t.state === "loading" || t.state === "data") loading++;
    }
    Object.assign(this.stats, { tiles, bridges, piers, vertices, loading, failed: this.failed.size });
  }

  update() {
    if (!this.on) return false;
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
        if (ahead < -0.2 && d > S) continue;                 // behind the camera: not now
        want.push([d * (ahead > 0.3 ? 1 : 2.5), key]);
      }
      want.sort((a, b) => a[0] - b[0]).slice(0, Math.max(0, MAX_INFLIGHT - this.inflight)).forEach(([, key]) => {
        this._load(key);
      });
      // one tile per update: the nearest with data, else re-seat one ready tile on finer terrain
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
          const t = built[this._reseat++ % built.length], sig = this._signature(t.list);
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

// ------------------------------------------------------------------ the look
// aFac = (u along, v across / up, kind, off), kinds in bridgedeck.js. Patterns fade into their mean colour where
// they would be finer than a pixel (no shimmer far away); far railings become a solid light band.
const FRAG = /* glsl */ `
varying vec4 vBr;
float brH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float brBox(float x, float hw, float aa) { return 1.0 - smoothstep(hw - aa, hw + aa, abs(x)); }
vec3 brLook() {
  float u = vBr.x, v = vBr.y, kind = floor(vBr.z + 0.5);
  float au = max(fwidth(u), 1e-4), av = max(fwidth(v), 1e-4);
  float n1 = brH(floor(vec2(u, v) * 1.7)), n2 = brH(floor(vec2(u, v) / 5.0) + 7.0);
  vec3 c;
  if (kind < 0.5) {                                   // asphalt with a dashed centre line
    c = vec3(0.27, 0.27, 0.28) * (0.94 + 0.08 * n1) * (0.95 + 0.07 * n2);
    float detail = 1.0 - smoothstep(0.15, 0.4, max(au, av));
    float dash = brBox(v, 0.07, av) * step(fract(u / 12.0), 0.5);
    c = mix(c, vec3(0.86, 0.86, 0.82), dash * detail);
  } else if (kind < 1.5) {                            // ballast with sleepers and two rails per track
    c = vec3(0.47, 0.44, 0.40) * (0.85 + 0.25 * n1);
    float detail = 1.0 - smoothstep(0.1, 0.3, max(au, av));
    float tv = mod(v + 2.25, 4.5) - 2.25;             // across, from the nearest track centre
    float sleeper = brBox(tv, 1.3, av) * step(fract(u / 0.6), 0.4);
    float rails = brBox(abs(tv) - 0.72, 0.04, av);
    c = mix(c, vec3(0.36, 0.31, 0.27), sleeper * detail);
    c = mix(c, vec3(0.58, 0.58, 0.60), rails * detail);
  } else if (kind < 2.5) {                            // concrete slab, curbs
    c = vec3(0.66, 0.65, 0.62) * (0.92 + 0.08 * n1) * (0.9 + 0.12 * n2);
  } else if (kind < 3.5) {                            // railing (v = 0 at its top): posts every 1.6 m, two rails
    float posts = brBox(mod(u, 1.6) - 0.8, 0.04, au);
    float rails = max(brBox(v + 0.04, 0.04, av), brBox(v + 0.4, 0.025, av));
    float far = smoothstep(0.04, 0.12, max(au, av));  // bars thinner than a pixel: a solid band, no speckles
    if (far < 0.5 && max(posts, rails) < 0.5) discard;
    c = mix(vec3(0.42, 0.45, 0.48), vec3(0.58, 0.60, 0.62), far);
  } else if (kind < 4.5) {                            // pier: formwork lines, darker at the foot
    c = vec3(0.64, 0.63, 0.60) * (0.92 + 0.08 * n2);
    float detail = 1.0 - smoothstep(0.1, 0.3, av);
    c *= 1.0 - 0.08 * brBox(fract(v / 1.2) - 0.5, 0.03, av / 1.2) * detail;
    c *= mix(0.78, 1.0, smoothstep(-25.0, -3.0, v));
  } else if (kind > 5.5) {                            // gravel: a forest road, the edge of a railway
    c = vec3(0.56, 0.52, 0.45) * (0.82 + 0.26 * n1) * (0.92 + 0.12 * n2);
  } else {                                            // paving of foot and cycle bridges
    c = vec3(0.55, 0.52, 0.48) * (0.9 + 0.12 * n1);
    float detail = 1.0 - smoothstep(0.05, 0.15, max(au, av));
    c *= 1.0 - 0.18 * max(brBox(fract(u / 0.4) - 0.5, 0.02, au / 0.4), brBox(fract(v / 0.2) - 0.5, 0.03, av / 0.2)) * detail;
  }
  return c;
}
`;

// pull: a surface on the ground, drawn a little nearer to the camera (as rails.js), so that the terrain never comes through it far away
function bridgeMaterial(u, pull = false) {
  const m = new MeshLambertMaterial({ side: DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = "attribute vec4 aFac;\nuniform float uExag;\nvarying vec4 vBr;\n" + sh.vertexShader
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vBr = aFac;
        transformed.y -= aFac.w * (1.0 - 1.0 / uExag);      // deck, curbs and railings keep their true size`);
    if (pull) sh.vertexShader = sh.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
        { float brL = max(length(mvPosition.xyz), 1e-3); mvPosition.xyz *= max(0.05, 1.0 - (0.15 + 0.003 * brL) / brL); gl_Position = projectionMatrix * mvPosition; }`);
    sh.fragmentShader = FRAG + sh.fragmentShader
      .replace("#include <color_fragment>", "#include <color_fragment>\n  diffuseColor.rgb = brLook();");
  };
  m.customProgramCacheKey = () => `fap-bridges-2${pull ? "p" : ""}`;
  return m;
}
