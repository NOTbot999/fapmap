// 3D tunnels (🚇 Predori, OSM, 2026-12-11). The terrain is the bare-ground DMR, so a tunnel does not show in it; this
// draws its tube under the terrain along the floor line app/terrain/tunnels.py worked out (heights from the terrain,
// kept under it, open cuts left out), with a concrete collar at every portal (tunneltube.js), and opens the terrain
// over the nearest MAX_PORTALS mouths (holes.js fapInPortal). From outside a mouth is dark: deeper than ~15 m the
// tube gets no daylight, only its lights (a strip under the arch every 12 m) and a lamp around the camera (noclip).
// With "Rentgen" the tubes show through the terrain (as the caves), and with a see-through terrain anyway.
// Tiles of 2 × 2 km as the bridges (one Overpass question per block for both), the same distance and altitude
// rules; one merged mesh (one draw call) per tile; nothing is loaded or drawn while the switch is off.
//
// Contract:
//   const Tu = new Tunnels({engine, heightAt})
//   Tu.setOn(on), Tu.setRange(metres), Tu.setXray(on), Tu.setExag(x)
//   Tu.reload()   every tile is loaded again (ways.js: the list of moved portals came or went with its mod)
//   Tu.update() (every tick; works at most every EVERY_MS) -> true when the scene changed
//   Tu.setOwn(id, [tunnel] | null)   tunnels of a mod in the form of app/terrain/tunnels.py (axis with heights, parts, portals); shown also with the tunnels off
//   Tu.stats = {tiles, tunnels, portals, cuts, vertices, loading, failed, lastMs}
//   Tu.portalAt(E, N) -> the nearest portal cut within 60 m ({name, id, …}) or null

import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshLambertMaterial, Sphere, Vector3 } from "./three.js";
import { buildTunnels, nearestPortals, portalUniforms } from "./tunneltube.js";
import { MAX_PORTALS, setPortalExag, setPortals } from "./holes.js";
import { tileJson } from "./tilejson.js";
import { onWays } from "./ways.js";

const S = 2000;                      // tile size (m), the building grid
const MAX_ALT = 4000;                // above this height over the ground no tunnels are shown (as the bridges)
const BOX = [370000, 28000, 630000, 198000];
const MAX_INFLIGHT = 2;
const RETRY_MS = [20000, 60000, 300000];
const CUT_DIST = 4000;               // m: portals farther than this from the camera are not opened
const EVERY_MS = 200;

export class Tunnels {
  constructor({ engine, heightAt }) {
    this.eng = engine;
    this.heightAt = heightAt;
    this.group = new Group();
    this.group.name = "Predori";
    engine.world.add(this.group);
    this.u = { uExag: { value: 1 }, uTx: { value: 0 } };
    this.mat = tunnelMaterial(this.u);
    this.ownGroup = new Group();
    this.ownGroup.name = "Predori modov";
    engine.world.add(this.ownGroup);
    this.own = new Map();            // id -> {mesh, cuts}
    this.tiles = new Map();
    this.failed = new Map();
    this.inflight = 0;
    this.on = true;
    this.xray = false;
    this.setRange(3500);
    this._fwd = new Vector3();
    this._cutKey = "";
    this.stats = { tiles: 0, tunnels: 0, portals: 0, cuts: 0, vertices: 0, loading: 0, failed: 0, lastMs: 0 };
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
    this._at = 0;
    if (!on) for (const key of [...this.tiles.keys()]) this._drop(key);
    this._cuts();
    this._count();
    this.eng.markDirty();
  }

  setRange(r) { this.loadR = r; this.dropR = Math.round(r * 1.7); }

  setExag(x) { setPortalExag(x); this.u.uExag.value = x; }

  setXray(on) {
    this.xray = on;
    Object.assign(this.mat, { depthTest: !on, depthWrite: !on, transparent: on, opacity: on ? 0.85 : 1, needsUpdate: true });
    this.u.uTx.value = on ? 1 : 0;
    for (const t of [...this.tiles.values(), ...this.own.values()]) if (t.mesh) t.mesh.renderOrder = on ? 9 : 0;
    this.eng.markDirty();
  }

  async _load(key) {
    const t = { state: "loading" };
    this.tiles.set(key, t);
    this.inflight++;
    try {
      // shared queue; an answer is kept in memory (tilejson.js): a tile wanted again is not asked again
      t.list = (await tileJson(`/api/terrain/tunnels/${key}.json`, { priority: 3, group: "3d" })).tunnels || [];
      t.state = t.list.length ? "data" : "empty";
      this.failed.delete(key);
    } catch {
      this._fail(key, t);
    } finally {
      this.inflight--;
    }
  }

  _build(key, t) {
    const [tx, ty] = key.split("_").map(Number), oE = tx * S, oN = ty * S, t0 = performance.now();
    const r = buildTunnels(t.list, { oE, oN });
    t.cuts = r.portals;
    if (!r.n) { t.state = "empty"; return; }
    const mesh = this._mesh(r, oE, oN, `Predori ${key}`);
    Object.assign(t, { mesh, state: "ready", n: r.n, tunnels: r.stats.tunnels, portals: r.stats.portals });
    this.group.add(mesh);
    this.stats.lastMs = Math.round(performance.now() - t0);
  }

  setOwn(id, list) {
    const was = this.own.get(id);
    if (was) { this.ownGroup.remove(was.mesh); was.mesh.geometry.dispose(); this.own.delete(id); }
    if (list?.length) {
      const [oE, oN] = list[0].axis[0].map(Math.round), r = buildTunnels(list, { oE, oN });
      if (r.n) {
        const mesh = this._mesh(r, oE, oN, `Predori ${id}`);
        this.own.set(id, { mesh, cuts: r.portals });
        this.ownGroup.add(mesh);
      }
    }
    this._at = 0;
    this.eng.markDirty();
  }

  _mesh(r, oE, oN, name) {
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(r.pos, 3));
    geo.setAttribute("normal", new BufferAttribute(r.nrm, 3));
    geo.setAttribute("aFac", new BufferAttribute(r.fac, 4));
    geo.setAttribute("aTun", new BufferAttribute(r.tun, 3));
    const [x0, y0, z0, x1, y1, z1] = r.bounds;
    geo.boundingSphere = new Sphere(new Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 1);
    const mesh = new Mesh(geo, this.mat), f = this.eng.frame;
    mesh.name = name;
    mesh.position.set(oE - f.cE, 0, -(oN - f.cN));
    mesh.renderOrder = this.xray ? 9 : 0;
    mesh.onBeforeRender = () => { this.u.uExag.value = this.eng.frame.exag; };
    return mesh;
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
    let tiles = 0, tunnels = 0, portals = 0, vertices = 0, loading = 0;
    for (const t of this.tiles.values()) {
      if (t.mesh) { tiles++; tunnels += t.tunnels; portals += t.portals; vertices += t.n; }
      if (t.state === "loading" || t.state === "data") loading++;
    }
    Object.assign(this.stats, { tiles, tunnels, portals, vertices, loading, failed: this.failed.size });
  }

  // the portals nearest to the camera open the terrain; true when the set changed
  _cuts(cam = null, near = true) {
    const all = [...(this.on && near ? this.tiles.values() : []), ...this.own.values()].flatMap((t) => t.cuts || []);
    const pick = cam ? nearestPortals(all, cam.E, cam.N, MAX_PORTALS, CUT_DIST) : [];
    const f = this.eng.frame, key = pick.map((c) => `${c.id}:${c.e}:${c.n}`).join("|");
    setPortalExag(f.exag);
    this.stats.cuts = pick.length;
    if (key === this._cutKey) return false;
    this._cutKey = key;
    this._pick = pick;
    setPortals(pick.map((c) => portalUniforms(c, f.cE, f.cN)), f.exag);
    return true;
  }

  portalAt(E, N) {
    const near = nearestPortals(this._pick || [], E, N, 1, 60);
    return near[0] || null;
  }

  update() {
    const now = performance.now();
    if ((!this.on && !this.own.size && !this._cutKey) || now - (this._at || 0) < EVERY_MS) return false;
    this._at = now;
    const f = this.eng.frame, cam = f.toEN(this.eng.camera.position);
    const near = this.on && cam.z - (this.heightAt(cam.E, cam.N) ?? 0) < MAX_ALT;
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
      // one tile per update: the nearest with data
      let best = null;
      for (const [key, t] of this.tiles) {
        if (t.state !== "data") continue;
        const [x, y] = key.split("_").map(Number), d = Math.hypot(x * S - cam.E, y * S - cam.N);
        if (!best || d < best[0]) best = [d, key, t];
      }
      if (best) { this._build(best[1], best[2]); changed = true; }
    }
    for (const [key, t] of this.tiles) {
      const [x, y] = key.split("_").map(Number);
      if (near && Math.hypot(x * S - cam.E, y * S - cam.N) <= this.dropR) continue;
      if (t.mesh) changed = true;
      if (t.state !== "loading") this._drop(key);
    }
    changed = this._cuts(cam, near) || changed;
    this._count();
    if (changed) this.eng.markDirty();
    return changed;
  }
}

// ------------------------------------------------------------------ the look
// aFac = (u along, v across / around, kind, off), aTun = (metres from the nearest portal, height, half width); kinds in
// tunneltube.js. Inside (front faces) the scene's light is replaced: daylight fading in from the mouth, the lights
// under the arch and a lamp around the camera. Outside (back faces: Rentgen, see-through terrain) plain lit concrete.
const FRAG = /* glsl */ `
uniform float uTx;
varying vec4 vTu;
varying vec3 vTd;
varying float vTcam;
float tuH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float tuBox(float x, float hw, float aa) { return 1.0 - smoothstep(hw - aa, hw + aa, abs(x)); }
vec3 tuBase() {
  float u = vTu.x, v = vTu.y, kind = floor(vTu.z + 0.5), off = vTu.w;
  float au = max(fwidth(u), 1e-4), av = max(fwidth(v), 1e-4);
  float n1 = tuH(floor(vec2(u, v) * 1.7)), n2 = tuH(floor(vec2(u, v) / 5.0) + 7.0);
  vec3 c;
  if (kind < 0.5) {                                   // asphalt: edge lines and a dashed centre line
    c = vec3(0.24, 0.24, 0.25) * (0.94 + 0.08 * n1) * (0.95 + 0.07 * n2);
    float detail = 1.0 - smoothstep(0.15, 0.4, max(au, av)), hw = vTd.z;
    float edge = tuBox(abs(v) - (hw - 1.0), 0.07, av);
    float centre = tuBox(v, 0.07, av) * step(fract(u / 12.0), 0.5);
    c = mix(c, vec3(0.86, 0.86, 0.82), max(edge, centre) * detail);
    c = mix(c, vec3(0.56, 0.55, 0.53), step(hw - 0.85, abs(v)));     // the walkways along the walls
  } else if (kind < 1.5) {                            // ballast with sleepers and rails
    c = vec3(0.40, 0.37, 0.34) * (0.85 + 0.25 * n1);
    float detail = 1.0 - smoothstep(0.1, 0.3, max(au, av));
    float tv = mod(v + 2.25, 4.5) - 2.25;
    float sleeper = tuBox(tv, 1.3, av) * step(fract(u / 0.6), 0.4);
    float rails = tuBox(abs(tv) - 0.72, 0.04, av);
    c = mix(c, vec3(0.33, 0.28, 0.24), sleeper * detail);
    c = mix(c, vec3(0.58, 0.58, 0.60), rails * detail);
  } else if (kind < 2.5) {                            // paving (paths, service roads)
    c = vec3(0.52, 0.50, 0.47) * (0.9 + 0.12 * n1);
  } else if (kind < 3.5) {                            // the lining: concrete rings every 12 m, a pale lower wall
    c = vec3(0.66, 0.65, 0.62) * (0.93 + 0.07 * n1) * (0.92 + 0.1 * n2);
    float detail = 1.0 - smoothstep(0.1, 0.3, au);
    c *= 1.0 - 0.25 * tuBox(fract(u / 12.0) - 0.5, 0.02, au / 12.0) * detail;
    c = mix(c, vec3(0.86, 0.86, 0.83), step(off, 1.6) * 0.8);
  } else {                                            // the portal collar
    c = vec3(0.70, 0.69, 0.66) * (0.92 + 0.08 * n2);
  }
  return c;
}
vec3 tuLights() {                                     // a 3 m light every 12 m under the arch, both sides
  float kind = floor(vTu.z + 0.5);
  if (kind < 2.5 || kind > 3.5) return vec3(0.0);
  float off = vTu.w, h = vTd.y;
  float band = step(h * 0.70, off) * step(off, h * 0.70 + 0.35);
  float on = step(fract(vTu.x / 12.0), 0.25);
  return vec3(1.0, 0.86, 0.6) * band * on * 1.6;
}
`;

function tunnelMaterial(u) {
  const m = new MeshLambertMaterial({ side: DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = "attribute vec4 aFac;\nattribute vec3 aTun;\nuniform float uExag;\nvarying vec4 vTu;\nvarying vec3 vTd;\nvarying float vTcam;\n" + sh.vertexShader
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vTu = aFac;
        vTd = aTun;
        transformed.y -= aFac.w * (1.0 - 1.0 / uExag);      // the cross-section keeps its true size`)
      .replace("#include <project_vertex>", "#include <project_vertex>\n        vTcam = length(mvPosition.xyz);");
    sh.fragmentShader = FRAG + sh.fragmentShader
      .replace("#include <color_fragment>", "#include <color_fragment>\n  vec3 tuC = tuBase();\n  bool tuIn = gl_FrontFacing && uTx < 0.5;\n  diffuseColor.rgb = tuIn ? vec3(0.0) : tuC * (vTu.z > 3.5 ? 1.0 : 0.85);")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
  if (tuIn) {                                         // inside: daylight from the mouth, lights, the camera's lamp
    float day = 0.04 + 0.9 * exp(-vTd.x / 9.0);
    float lamp = 0.75 * (1.0 - smoothstep(4.0, 45.0, vTcam));
    totalEmissiveRadiance += tuC * max(day, lamp) + tuLights();
  }`);
  };
  m.customProgramCacheKey = () => "fap-tunnels-1";
  return m;
}
