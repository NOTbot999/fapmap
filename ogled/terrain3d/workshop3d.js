// Installed workshop objects (buildings, trees, viaducts, bridges, house plans …) in Slovenija 3D, each at its real
// places (SPEC 3.5: one item may have many placements). Installed caves are not here: they are shown like the
// builder's caves (caves3d.js, GET /api/workshop/caves).
//   GET /api/workshop/objects -> {objects: [{id, version, name, model (GLB url), lods: [{model, max_distance_m}],
//                                 placements: [{e, n, h_mode, h, rotation {heading_deg, pitch_deg, roll_deg},
//                                 scale [x, y, z]}]}]}
//   heading: clockwise from grid north; pitch and roll turn the model inside it (as placement.js);
//   h_mode "terrain": h metres above the ground; "absolute": h metres above sea level.
// Phase 11 piece 11: every item is drawn instanced, one InstancedMesh per mesh of its model, all placements in it
// (a forest of 2000 trees of one item = a few draw calls). With model.lods each level has its own InstancedMeshes
// and every placement shows the level that fits its distance from the camera (lod.js: the full model up to a
// quarter of the first LOD's max_distance_m, each LOD up to its own, nothing beyond the last), with hysteresis.
// The ground heights of all placements come in one request (POST /api/terrain/heights).
//
// Contract:
//   const W = new Workshop3D({terrain3d, engine, onList})
//   await W.load()     (again after bus "workshop:installed") -> [{id, name, placed, state}]
//   W.setVisible(on)   the 3D menu switch "Objekti iz delavnice"
//   W.update()         a few times a second: the levels of detail -> true when the scene changed
//   W.focus(id)        fly to the first placement of an item
//   W.stats            {items, placements, draws, levels: [shown per level summed over items]}

import { Euler, Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from "./three.js";
import { api } from "../shared/api.js";
import { loadGlb } from "./glb.js";
import { disposeObject } from "./dispose.js";
import { groupByLevel, pickLevel, workshopLimits } from "./lod.js";

const RAD = Math.PI / 180;
const BAND = 0.1;                    // hysteresis of the level switch (share of the limit)
const AGAIN_MS = [5000, 20000, 60000];   // the server did not answer: what is missing is asked again after this, then every minute
const HEIGHTS_MAX = 5000;            // points per POST /api/terrain/heights

// the meshes of a model with their matrices relative to the model's root: [{geometry, material, matrix}]
export function flattenModel(model) {
  model.updateMatrixWorld(true);
  const inv = new Matrix4().copy(model.matrixWorld).invert(), parts = [];
  model.traverse((o) => {
    if (o.isMesh && o.geometry?.attributes.position) parts.push({ geometry: o.geometry, material: o.material, matrix: new Matrix4().multiplyMatrices(inv, o.matrixWorld) });
  });
  return parts;
}

// the matrix of one placement inside the item's root group (root at e0, n0, H0, not turned)
export function placementMatrix(p, H, e0, n0, H0, out = new Matrix4()) {
  const r = p.rotation || {}, sc = Array.isArray(p.scale) ? p.scale : [1, 1, 1];
  const outer = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -(r.heading_deg || 0) * RAD);
  const inner = new Quaternion().setFromEuler(new Euler((r.pitch_deg || 0) * RAD, 0, -(r.roll_deg || 0) * RAD));
  return out.compose(new Vector3(p.e - e0, H - H0, -(p.n - n0)), outer.multiply(inner), new Vector3(sc[0], sc[1], sc[2]));
}

const noAnswer = (err) => !(err?.status < 500);

export class Workshop3D {
  constructor({ terrain3d, engine = null, onList = () => {}, test = false }) {
    this.t3 = terrain3d;
    this.eng = engine;
    this.onList = onList;
    this.visible = true;
    this.placed = new Map();                  // object id in the 3D world -> item record {root, levels, …}
    this.items = [];
    this.stats = { items: 0, placements: 0, draws: 0, levels: [] };
    this._gen = 0;
    this._m = new Matrix4();
    if (test) globalThis.__fapWorkshop3d = this;
  }

  clear() {
    for (const [id, rec] of this.placed) {
      this.t3.removeObject(id, rec.root);
      for (const lv of rec.levels) disposeObject(lv.model);         // the GLB's geometries, materials, textures
      disposeObject(rec.root);                                      // the instance buffers
    }
    this.placed.clear();
    this._count();
  }

  // the ground under every placement (null: no terrain there, undefined: the server did not answer)
  async _heights(list) {
    const pts = [];
    for (const o of list) for (const p of o.placements || []) if (p.h_mode !== "absolute") pts.push([p.e, p.n]);
    const out = [];
    for (let i = 0; i < pts.length; i += HEIGHTS_MAX) {
      let h, none = null;
      try { h = (await api.post("/api/terrain/heights", { points: pts.slice(i, i + HEIGHTS_MAX) })).h; } catch (err) { h = []; if (noAnswer(err)) none = undefined; }
      for (let k = 0; k < Math.min(HEIGHTS_MAX, pts.length - i); k++) out.push(Number.isFinite(h[k]) ? h[k] : none);
    }
    return out;
  }

  async load(tries = 0) {
    const gen = ++this._gen;
    this.clear();
    let list = [], failed = false;
    try { list = (await api.get("/api/workshop/objects")).objects || []; } catch (err) { failed = noAnswer(err); }
    if (gen !== this._gen) return this.items;
    if (failed) this._later(gen, tries, () => this.load(tries + 1));
    this.items = list.map((o) => ({ id: o.id, name: o.name, placed: 0, state: "loading", first: o.placements?.[0] }));
    this.onList(this.items);
    return this._place(list.map((o, k) => [o, this.items[k]]), gen);
  }

  _later(gen, tries, fn) {
    setTimeout(() => { if (gen === this._gen) fn(); }, AGAIN_MS[Math.min(tries, AGAIN_MS.length - 1)]);
  }

  // puts [object, its item] pairs in the world; the ones the server did not answer for are tried again, the others stay
  async _place(pairs, gen, tries = 0) {
    const ground = await this._heights(pairs.map(([o]) => o));
    if (gen !== this._gen) return this.items;
    const again = [];
    let gi = 0;
    for (const [o, it] of pairs) {
      let wait = false;
      // the world height of every placement (null: no terrain there)
      const where = (o.placements || []).map((p) => {
        const g = p.h_mode === "absolute" ? 0 : ground[gi++];
        if (g === undefined) wait = true;
        const H = p.h_mode === "absolute" ? +p.h : g === null ? null : g + (+p.h || 0);
        return Number.isFinite(p.e) && Number.isFinite(p.n) && Number.isFinite(H) ? { p, H } : null;
      }).filter(Boolean);
      if (wait) { again.push([o, it]); it.state = "noheight"; this.onList(this.items); continue; }
      const levels = [];
      for (const lv of workshopLimits(o.model, o.lods)) {
        try { levels.push({ ...lv, model: await loadGlb(lv.model) }); } catch (err) { if (!levels.length) { wait = err.again; break; } }
        if (gen !== this._gen) { for (const l of levels) disposeObject(l.model); return this.items; }
      }
      if (wait) again.push([o, it]);
      if (!levels.length) { it.state = "broken"; this.onList(this.items); continue; }
      if (!where.length) { for (const l of levels) disposeObject(l.model); it.state = "noheight"; this.onList(this.items); continue; }
      const rec = this._build(o, levels, where);
      const wid = `ws:${o.id}`;
      let added;
      try {
        // added only while this load is the newest: a stale one must not replace (or later remove) the newer object
        added = await this.t3.addObject(wid, rec.root, { e: rec.e0, n: rec.n0, h_mode: "absolute", h: rec.H0, rotation_deg: 0, offset: {} },
          { current: () => gen === this._gen });
      } catch {
        disposeObject(rec.root);
        for (const l of levels) disposeObject(l.model);
        it.state = "noheight";
        continue;
      }
      if (!added) { disposeObject(rec.root); for (const l of levels) disposeObject(l.model); return this.items; }
      this.placed.set(wid, rec);
      it.placed = where.length;
      it.state = "ok";
      this._relevel(rec, true);
      this.onList(this.items);
    }
    if (again.length) this._later(gen, tries, () => this._place(again, gen, tries + 1));
    this._count();
    this.onList(this.items);
    return this.items;
  }

  // one root group per item; per level one InstancedMesh per mesh of that level's model, room for all placements
  _build(o, levels, where) {
    const { p: p0, H: H0 } = where[0], e0 = p0.e, n0 = p0.n;
    const root = new Group();
    root.name = o.name || o.id;
    root.visible = this.visible;
    root.userData.workshop = { id: o.id, version: o.version, name: o.name };
    const mats = where.map(({ p, H }) => placementMatrix(p, H, e0, n0, H0));
    const rec = { id: o.id, root, e0, n0, H0, where, mats, levels: [], level: new Int16Array(where.length).fill(-1) };
    for (const lv of levels) {
      const meshes = flattenModel(lv.model).map(({ geometry, material, matrix }) => {
        const m = new InstancedMesh(geometry, material, where.length);
        m.count = 0;
        m.userData.part = matrix;
        m.userData.workshop = root.userData.workshop;
        root.add(m);
        return m;
      });
      rec.levels.push({ max: lv.max, model: lv.model, meshes });
    }
    return rec;
  }

  // the level of every placement of one item; the instance lists are rewritten when one changed
  _relevel(rec, force = false) {
    const cam = this.eng ? this.eng.frame.toEN(this.eng.camera.position) : null;
    const limits = rec.levels.map((l) => l.max);
    let moved = force;
    for (let i = 0; i < rec.where.length; i++) {
      const { p, H } = rec.where[i];
      const d = cam ? Math.hypot(p.e - cam.E, p.n - cam.N, H - cam.z) : 0;
      const lv = pickLevel(d, rec.level[i] < 0 ? null : rec.level[i], limits, BAND);
      if (lv !== rec.level[i]) { rec.level[i] = lv; moved = true; }
    }
    if (!moved) return false;
    const groups = groupByLevel(rec.level, rec.levels.length);
    rec.levels.forEach((lv, li) => {
      const idx = groups[li];
      for (const m of lv.meshes) {
        idx.forEach((i, k) => m.setMatrixAt(k, this._m.multiplyMatrices(rec.mats[i], m.userData.part)));
        m.count = idx.length;
        m.visible = idx.length > 0;
        m.instanceMatrix.needsUpdate = true;
        if (idx.length) m.computeBoundingSphere();
      }
    });
    return true;
  }

  update() {
    if (!this.visible || !this.placed.size) return false;
    let changed = false;
    for (const rec of this.placed.values()) if (rec.levels.length > 1 && this._relevel(rec)) changed = true;
    if (changed) { this._count(); this.eng?.markDirty(); }
    return changed;
  }

  _count() {
    let placements = 0, draws = 0;
    const levels = [];
    for (const rec of this.placed.values()) {
      placements += rec.where.length;
      rec.levels.forEach((lv, li) => {
        const n = lv.meshes[0]?.count || 0;
        levels[li] = (levels[li] || 0) + n;
        if (n) draws += lv.meshes.length;
      });
    }
    this.stats = { items: this.placed.size, placements, draws, levels };
  }

  setVisible(on) {
    this.visible = on;
    for (const rec of this.placed.values()) rec.root.visible = on;
    if (on) this.update();
  }

  focus(id) {
    const it = this.items.find((x) => x.id === id);
    if (!it?.first) return false;
    this.t3.flyTo({ e: it.first.e, n: it.first.n, title: it.name });
    return true;
  }
}
