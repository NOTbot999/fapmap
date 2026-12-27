// 3D roads and streams (🏞 Maketa, 2026-12-13): OSM highways and waterways (app/terrain/roads.py) drawn like the
// railway tracks (rails.js, railtrack.js): textured ribbons that lie on the terrain. Roads (🛣 Ceste) use the road
// pictures of the 3D look (main / minor / service roads, forest tracks; width = the style's width × the road's
// factor from the server); streams are blue ribbons that belong to the land colours: they show with the double
// layer's slider (Barve tal) and fade with it.
//
// The same tiles, loading and re-seating as the tracks (this class builds on Rails). One mesh per kind per tile.
// Draw order where ribbons overlap (crossings, junctions): every vertex is pulled towards the camera by a share of
// its distance, a little more for bigger roads and a tiny bit more or less per way (aPull), so the same road is
// always on top of the same other one and nothing flickers; the railway tracks are pulled more than any road.
//
// Contract:
//   const R = new Roads({engine, heightAt, looks})
//   R.setRoads(on)      the roads (🛣 Ceste)
//   R.setLand(v)        the land colour slider 0..1: the streams show above 0, with that opacity
//   R.setStyle()        the 3D look changed: the pictures and widths again
//   R.setRange(m), R.update() -> true when the scene changed
//   R.stats = {tiles, pieces, km, vertices, loading, failed, lastMs, kinds: {main, minor, service, track, water}}

import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshLambertMaterial, Sphere, Vector2, Vector3 } from "./three.js";
import { buildRails } from "./railtrack.js";
import { Rails } from "./rails.js";

const KINDS = ["main", "minor", "service", "track", "water"];
const PULL = { main: 0.0034, minor: 0.0031, service: 0.0028, track: 0.0025, water: 0.0022 };   // share of the distance
const WATER_W = 2.5;                 // m: a stream's width at factor 1 (the server's k)
const STEP = 6;                      // m between sections (tracks: 4 m; roads are many, the pull keeps them above)

function hash01(n) {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

export class Roads extends Rails {
  constructor({ engine, heightAt, looks }) {
    super({ engine, heightAt, looks, what: "roads", name: "Ceste" });
    this.roadGroup = new Group();
    this.waterGroup = new Group();
    this.group.add(this.roadGroup, this.waterGroup);
    this.roadsOn = false;
    this.land = 0;
    this.mats = {};
    for (const k of KINDS) this.mats[k] = roadMaterial(this.u, k === "water");
    this.styles = {};
    this.stats.kinds = {};
  }

  setRoads(on) { this.roadsOn = !!on; this._want(); }

  setLand(v) {
    this.land = Math.max(0, Math.min(1, +v || 0));
    this.mats.water.opacity = this.land;
    this._want();
  }

  _want() {
    const want = this.roadsOn || this.land > 0;
    this.roadGroup.visible = this.roadsOn;
    this.waterGroup.visible = this.land > 0;
    if (want !== this.on) this.setOn(want);
    this.eng.markDirty();
  }

  setStyle() { if (this.on) this._style(); }

  _style() {
    const L = this.looks, old = JSON.stringify(this.styles, (k, v) => (k === "tex" ? undefined : v));
    const st = {};
    for (const k of KINDS.slice(0, 4)) st[k] = L?.road(k) || null;
    const tx = L?.terrainTextures?.()?.water || null;
    st.water = { tex: tx, width: WATER_W, repeat: 8, colour: L?.land?.().water || "#3a7cc8" };
    this.styles = st;
    this.look = st;                                     // Rails builds only while it has a look
    for (const k of KINDS) {
      const m = this.mats[k], s = st[k];
      m.map = s?.tex || null;
      if (k === "water") m.color = new Color(s.tex ? "#ffffff" : s.colour);
      m.needsUpdate = true;
    }
    const now = JSON.stringify(st, (k, v) => (k === "tex" ? undefined : v));
    if (now !== old) for (const t of this.tiles.values()) {
      this._dropMeshes(t, (m) => KINDS.some((k) => m.material === this.mats[k] && !st[k]));   // a kind the look does not draw
      // "empty" with roads in its data: the look before had no picture for them
      if (t.state === "ready" || (t.state === "empty" && t.list?.length)) t.state = "data";
    }
    this.eng.markDirty();
  }

  _build(key, t) {
    const [tx, ty] = key.split("_").map(Number), oE = tx * 2000, oN = ty * 2000, t0 = performance.now();
    const by = {};
    for (const r of t.list) if (this.styles[r.kind]) (by[r.kind] ||= []).push(r);
    const built = [];
    for (const [kind, list] of Object.entries(by)) {
      const s = this.styles[kind];
      const r = buildRails(list, this.heightAt, { oE, oN, repeat: s.repeat, crown: kind === "water" ? 0 : 0.04, step: STEP,
        widthOf: (x) => s.width * (x.k || 1), pullOf: (x) => PULL[kind] + hash01(x.id % 100003) * 0.00012 });
      if (!r) return false;                               // the terrain is not ready under this tile
      built.push([kind, r]);
    }
    this._dropMeshes(t);
    t.meshes = [];
    let n = 0, pieces = 0, km = 0;
    const kinds = {};
    for (const [kind, r] of built) {
      if (!r.n) continue;
      const geo = new BufferGeometry();
      geo.setAttribute("position", new BufferAttribute(r.pos, 3));
      geo.setAttribute("aLat", new BufferAttribute(r.lat, 3));
      geo.setAttribute("aPull", new BufferAttribute(r.pull, 1));
      geo.setAttribute("uv", new BufferAttribute(r.uv, 2));
      geo.setIndex(new BufferAttribute(r.n > 65535 ? r.idx : new Uint16Array(r.idx), 1));
      geo.computeVertexNormals();
      const [x0, y0, z0, x1, y1, z1] = r.bounds;
      geo.boundingSphere = new Sphere(new Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 60);
      const mesh = new Mesh(geo, this.mats[kind]), f = this.eng.frame;
      mesh.name = `Ceste ${kind} ${key}`;
      mesh.position.set(oE - f.cE, 0, -(oN - f.cN));
      mesh.renderOrder = kind === "water" ? 2 : 1;
      mesh.onBeforeRender = (renderer, scene, camera) => {
        this.u.uExag.value = this.eng.frame.exag;
        const h = renderer.getDrawingBufferSize?.(this._sz ||= new Vector2()).y || 800;
        this.u.uPxK.value = 2 * Math.tan((camera.fov * Math.PI) / 360) / Math.max(1, h);
        this.u.uHalf.value = 2;
      };
      (kind === "water" ? this.waterGroup : this.roadGroup).add(mesh);
      t.meshes.push(mesh);
      n += r.n; pieces += r.stats.pieces; km += r.stats.km;
      kinds[kind] = Math.round(r.stats.km * 10) / 10;
    }
    t.sig = null;
    Object.assign(t, { state: t.meshes.length ? "ready" : "empty", n, pieces, km, bridges: 0, kinds, mesh: t.meshes[0] || null });
    t.sig = this._sig(t.list);
    this.stats.lastMs = Math.round(performance.now() - t0);
    return true;
  }

  _sig(list) {
    const out = [];
    for (const r of list) {
      const p = r.pts, m = p[Math.floor(p.length / 2)];
      for (const q of [p[0], m, p[p.length - 1]]) out.push(this.heightAt(q[0], q[1]));
    }
    return out;
  }

  _dropMeshes(t, gone = () => true) {
    t.meshes = (t.meshes || []).filter((m) => { if (!gone(m)) return true; m.parent?.remove(m); m.geometry.dispose(); return false; });
    t.mesh = t.meshes[0] || null;
  }

  _drop(key) {
    const t = this.tiles.get(key);
    if (t) this._dropMeshes(t);
    this.tiles.delete(key);
  }

  _count() {
    super._count();
    const kinds = {};
    for (const t of this.tiles.values()) for (const [k, v] of Object.entries(t.kinds || {})) kinds[k] = Math.round(((kinds[k] || 0) + v) * 10) / 10;
    this.stats.kinds = kinds;
  }
}

// ------------------------------------------------------------------ the look: the pack's pictures, mipmapped
function roadMaterial(u, water) {
  const m = new MeshLambertMaterial({ color: 0xffffff, transparent: water, depthWrite: !water, opacity: water ? 0 : 1 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = "uniform float uLineGlow;\n// only coloured lights and white-hot cores glow, not white snow or grey asphalt\n" +
      "float fapGlowK(vec3 c) { float mx = max(c.r, max(c.g, c.b)); return max(clamp((mx - min(c.r, min(c.g, c.b))) * 1.6, 0.0, 1.0) * smoothstep(0.25, 0.6, mx), smoothstep(0.93, 0.99, mx)); }\n" + sh.fragmentShader.replace("#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * fapGlowK(diffuseColor.rgb) * uLineGlow * " + (water ? "0.5" : "1.0") + ";");
    sh.vertexShader = "attribute vec3 aLat;\nattribute float aPull;\nuniform float uExag, uPxK, uMinPx, uHalf;\n" + sh.vertexShader
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        {                                                       // far away: at least uMinPx pixels wide
          vec4 fapW = modelMatrix * vec4(transformed, 1.0);
          float fapD = distance(fapW.xyz, cameraPosition);
          float fapK = max(1.0, uMinPx * 0.5 * fapD * uPxK / max(length(aLat), 0.1));
          transformed += aLat * (fapK - 1.0);
        }`)
      .replace("#include <project_vertex>", `#include <project_vertex>
        {                                                       // towards the camera: the draw order of the roads
          float fapL = max(length(mvPosition.xyz), 1e-3);
          mvPosition.xyz *= max(0.05, 1.0 - (0.2 + aPull * fapL) / fapL);
          gl_Position = projectionMatrix * mvPosition;
        }`);
  };
  m.customProgramCacheKey = () => (water ? "fap-roads-water-4" : "fap-roads-4");
  return m;
}
