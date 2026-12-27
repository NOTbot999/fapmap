// 3D trees from the local land cover (4 m classes, app/terrain/landcover.py): scattered in the forest class and as
// single trees along forest edges (treescatter.js: the same trees every time). Not real tree positions.
// One cell = 250 × 250 m. Every cell within FAR (3D distance) gets one InstancedMesh of crossed billboards
// (procedural texture, no image files); cells within NEAR also get low-poly 3D trees (conifer + broadleaf meshes).
// The shader picks per tree: 3D closer than NEAR, billboard farther; far billboards are thinned and fade at FAR.
// The trees stand on the same heights as the terrain and buildings (tiles.heightAt); a cell is re-seated when a finer
// terrain level arrives under it. Hidden while the terrain is see-through (caves stay visible). Seen from higher
// than ALT above the ground the trees dissolve and are not built (the ortho photo shows the forest there).
// No tree stands over an open cave entrance or a terrain cut along a cave (holes.js).
// Inside the 1 km sheets of the downloaded CLSS lidar (clss3d.js, phase 11 piece 10 part B) a cell gets the real trees
// instead: the tree tops of the nDMP at their places, with their measured height and crown width; nothing is scattered
// there. A cell waits for its sheet's trees; when they cannot be had the cell is scattered as before
// (and built again if they come later).
//
// Contract:
//   const T = new Trees({engine, tiles, uniforms, clss})  uniforms.uExag: the height exaggeration (trees keep true
//                                                          size); clss: a Clss3D (clss3d.js) or null
//   T.setOn(on), T.setSeeThrough(on), T.update(now, buildMs) -> true when the scene changed (call every frame; it
//                          throttles); buildMs: cell building in this call (default 8; the frame budget, budget.js)
//   T.forgetSheets(keys)   the cells in those CLSS sheets are built again (lidar switched, sheets downloaded / gone)
//   T.reseat(bbox) -> n    a height edit changed the ground in [e0, n0, e1, n1] (tiles.js terrainEdits): the n cells
//                          it reached are seated on the new heights by the next update(), before cells still to build
//   T.setClear(id, {bbox, test(E, N) -> bool} | null)   no tree stands where test says true (a mod's road); the cells in bbox are seated again
//   T.setBudget({instances, near, far, farBg})   the tree budget (🖥 Zmogljivost računalnika, quality.js trees; default
//                          MAX_INSTANCES, NEAR, FAR): most instances, 3D trees up to near m, billboards up to far m;
//                          live: cells past the new far (or over the new budget, the farthest first) are dropped;
//                          farBg: 🌲 Daljni gozd up to this many m (0 = off; left out = unchanged)
// 🌲 Daljni gozd (farforest.js): from far to farBg a few big far trees per 125 m forest square of the land cover (the
// same tiles, no other data): the billboards of the near trees, never thinned, all in one InstancedMesh with its own
// budget MAX_BG_INSTANCES; cells farther than farBg × 1.2 are forgotten. Nothing under far changes.
// (The first version, 2026-12-19, drew one box per square: the user found the stepped green blocks ugly.)
//   T.setSnow(0..1)         a 3D look's snow on the crowns (2026-12-15, e.g. Božič): white on the upper side of every
//                           tier of the crown and a cap on top; 0 = none
//   T.setToy(colours | null)   🚂 Maketa (2026-12-13): toy trees – rounder and fuller, in the look pack's flat
//                          model greens (one picked per tree); null = the normal trees. Only uniforms change.
//   T.stats -> {cells, instances, near, draws, pending, lidar (instances at real places), bg (Daljni gozd blocks)}

import {
  BufferGeometry, Color, DataTexture, ConeGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group,
  IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4,
  MeshLambertMaterial, Quaternion, SRGBColorSpace, Vector3,
} from "./three.js";
import { CELL, cellMeets, scatterCell } from "./treescatter.js";
import { cellSheet, treesCell } from "./clss3d.js";
import { HOLES, HOLE_GLSL } from "./holes.js";
import { bgFetch } from "../shared/net.js";
import { BG_CELL, FAR_BG, MAX_BG_INSTANCES, bgTrees, cellsNear, forestMask, inBand } from "./farforest.js";

export const NEAR = 300;             // 3D trees closer than this (m)
export const FAR = 1500;             // billboards up to this, nothing beyond
const ALT = [400, 900];              // camera height above ground: all trees below, none above (dissolving between)
const MAX_INSTANCES = 150000;
const LC_TILE = 4000;                // land cover tile (m); its pixels are classes, the PNG palette says which
const LC_COLOURS = [[0, 0, 0, 0], [185, 217, 138, 1], [232, 213, 138, 2], [63, 125, 58, 3], [58, 134, 214, 4], [85, 90, 96, 5]];
const BUILD_MS = 8;                  // cell building per update
const EVERY_MS = 90;

export class Trees {
  constructor({ engine, tiles, uniforms, clss = null }) {
    this.eng = engine;
    this.tiles = tiles;
    this.clss = clss;
    this.uExag = uniforms.uExag;
    this.group = new Group();
    this.group.name = "Drevesa";
    engine.world.add(this.group);
    this.cells = new Map();
    this.clear = new Map();
    this.lc = new Map();
    this.on = true;
    this.seeThrough = false;
    this.stats = { cells: 0, instances: 0, near: 0, draws: 0, pending: 0, lidar: 0, bg: 0 };
    this._last = 0;
    this.near = NEAR;
    this.far = FAR;
    this.maxInstances = MAX_INSTANCES;
    this.farBg = FAR_BG;
    this.bg = new Map();               // 🌲 Daljni gozd: "x_y" -> {x, y, trees: [{e, n, z, w, h, type, tint}]}
    this.bgMesh = null;
    this._bgAt = null;                 // where the camera was when the blocks were placed
    this._fwd = new Vector3();
    this._m = new Matrix4(); this._q = new Quaternion(); this._p = new Vector3(); this._s = new Vector3(); this._y = new Vector3(0, 1, 0);
    this._c = new Color();
    const u = { uExag: this.uExag, uNear: { value: NEAR }, uFar: { value: FAR }, uAltK: { value: 1 },
      uSnowT: { value: 0 }, uToy: { value: 0 }, uToyCols: { value: [new Color(0x3f8a34), new Color(0x4f9a3a), new Color(0x2f6e2c), new Color(0x6aa63f)] } };
    this.u = u;
    this.nearMat = nearMaterial(u);
    this.farMat = farMaterial(u);
    this.nearGeo = [coniferGeometry(), broadleafGeometry()];
    this.farGeo = billboardGeometry();
  }

  setOn(on) { this.on = on; this._show(); if (!on) this._clear(); }

  setBudget({ instances = MAX_INSTANCES, near = NEAR, far = FAR, farBg = this.farBg } = {}) {
    farBg = Math.max(0, +farBg || 0);
    if (instances === this.maxInstances && near === this.near && far === this.far && farBg === this.farBg) return;
    Object.assign(this, { maxInstances: instances, near, far, farBg });
    if (!inBand(far, far, farBg)) this._bgClear();
    this._bgAt = null;                                // the band moved: the blocks are placed again
    this.u.uNear.value = near;
    this.u.uFar.value = far;
    this._overBudget();
    this._last = 0;                                   // nearer cells, more cells: at the next update
    this.eng.markDirty();
  }

  // over the budget (a lower one was picked): the farthest cells go first
  _overBudget() {
    this._count();
    if (this.stats.instances <= this.maxInstances) return;
    const cam = this.eng.frame.toEN(this.eng.camera.position);
    const list = [...this.cells].map(([key, c]) => [this._dist(cam, c.cx, c.cy, c.mid), key, c]).sort((a, b) => b[0] - a[0]);
    for (const [, key, c] of list) {
      if (this.stats.instances <= this.maxInstances) break;
      this._drop(c);
      this.cells.delete(key);
      this._count();
    }
  }
  setSeeThrough(on) { this.seeThrough = on; this._show(); }

  setSnow(v) { this.u.uSnowT.value = Math.max(0, Math.min(1, +v || 0)); this.eng.markDirty(); }

  setToy(colours) {
    this.u.uToy.value = colours ? 1 : 0;
    const list = (colours || []).filter((c) => /^#[0-9a-f]{6}$/i.test(c));
    for (let i = 0; i < 4 && list.length; i++) this.u.uToyCols.value[i].set(list[i % list.length]);
    this.eng.markDirty();
  }
  _show() { this.group.visible = this.on && !this.seeThrough && this.u.uAltK.value > 0; this.eng.markDirty(); }

  // ------------------------------------------------------------------ land cover
  _lcTile(x, y) {
    const key = `${x}_${y}`;
    let t = this.lc.get(key);
    if (!t) {
      t = { state: "loading", used: 0 };
      this.lc.set(key, t);
      this._loadLc(x, y, t);
    }
    t.used = performance.now();
    return t;
  }

  async _loadLc(x, y, t) {
    try {
      const r = await bgFetch(`/api/terrain/landcover/${x}_${y}.png`, { priority: 3, group: "3d" });   // shared queue
      if (r.status === 404) { t.state = "missing"; return; }
      if (!r.ok) throw new Error(String(r.status));
      const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
      const W = bmp.width, H = bmp.height, cv = new OffscreenCanvas(W, H), cx = cv.getContext("2d", { willReadFrequently: true });
      cx.drawImage(bmp, 0, 0);
      bmp.close?.();
      const px = cx.getImageData(0, 0, W, H).data, cls = new Uint8Array(W * H), seen = new Map();
      for (let i = 0, o = 0; i < cls.length; i++, o += 4) {
        const k = (px[o] << 16) | (px[o + 1] << 8) | px[o + 2];
        let c = seen.get(k);
        if (c === undefined) {          // nearest palette colour (the browser may round a little)
          let best = 1e9;
          for (const [r, g, b, n] of LC_COLOURS) {
            const d = (r - px[o]) ** 2 + (g - px[o + 1]) ** 2 + (b - px[o + 2]) ** 2;
            if (d < best) { best = d; c = d < 300 ? n : 0; }
          }
          seen.set(k, c);
        }
        cls[i] = c;
      }
      Object.assign(t, { state: "ready", cls, W, res: LC_TILE / W });
    } catch {
      t.state = "failed";
      setTimeout(() => this.lc.delete(`${x}_${y}`), 15000);      // asked again later
    }
  }

  // class at (E, N); a tile still on its way, or one that failed and is asked again, sets _wait (the cell is built later,
  // so it is always the same)
  _classAt(E, N) {
    const x = Math.floor(E / LC_TILE), y = Math.floor(N / LC_TILE);
    if (x !== this._lx || y !== this._ly || this._lt.state === "failed") { this._lx = x; this._ly = y; this._lt = this._lcTile(x, y); }
    const t = this._lt;
    if (t.state === "loading" || t.state === "failed") { this._wait = true; return 0; }
    if (t.state !== "ready") return 0;
    const c = Math.min(t.W - 1, Math.floor((E - x * LC_TILE) / t.res)), r = Math.min(t.W - 1, Math.floor(((y + 1) * LC_TILE - N) / t.res));
    return t.cls[r * t.W + c];
  }

  // ------------------------------------------------------------------ cells
  _build(cx, cy) {
    const hAt = (E, N) => this.tiles.heightAt(E, N), mid = hAt((cx + 0.5) * CELL, (cy + 0.5) * CELL);
    if (mid === null) return null;
    let d = null, lidar = null, lacks = null;
    const key = this.clss ? cellSheet(cx, cy, CELL) : null;
    if (key && this.clss.covers(key)) {              // real trees from the CLSS lidar
      const st = this.clss.trees(key);
      if (st.state === "loading") return null;
      if (st.again) lacks = key;                      // scattered for now (update)
      if (st.state === "ready") {
        const [sx, sy] = key.split("_").map(Number);
        d = treesCell(cx, cy, CELL, st.data, sx, sy, hAt);
        lidar = key;
      }
    }
    if (!d) {
      this._wait = false;
      this._lx = null;
      this._classAt((cx + 0.5) * CELL, (cy + 0.5) * CELL);
      if (this._wait) return null;                    // nothing to scatter on yet
      d = scatterCell(cx, cy, (E, N) => this._classAt(E, N), hAt);
      if (this._wait) return null;
    }
    const cell = { cx, cy, d, lidar, lacks, lvl: this.tiles.levelAt((cx + 0.5) * CELL, (cy + 0.5) * CELL), mid, far: null, near: null };
    this._seat(cell);
    return cell;
  }

  setClear(id, clear) {
    const was = this.clear.get(id);
    if (clear) this.clear.set(id, clear); else this.clear.delete(id);
    for (const c of [was, clear]) if (c) this.reseat(c.bbox);
    this.eng.markDirty();
  }

  // the trees of a cell without those on a mod's road
  _kept(cell) {
    const e0 = cell.cx * CELL, n0 = cell.cy * CELL, all = (cell.all ||= cell.d), tests = [...this.clear.values()].filter((c) => cellMeets(cell.cx, cell.cy, c.bbox));
    if (!tests.length) return all;
    const keep = [];
    for (let i = 0; i < all.count; i++) if (!tests.some((c) => c.test(e0 + all.x[i], n0 + all.y[i]))) keep.push(i);
    if (keep.length === all.count) return all;
    return { ...Object.fromEntries(Object.entries(all).map(([k, v]) => [k, ArrayBuffer.isView(v) && v.length === all.count ? v.constructor.from(keep, (i) => v[i]) : v])), count: keep.length };
  }

  reseat(bbox) {
    let n = 0;
    for (const c of this.cells.values()) if (cellMeets(c.cx, c.cy, bbox)) { c.stale = true; n++; }
    return n;
  }

  // a built cell on the ground as it is now, with its 3D trees when it had them
  _again(cell) {
    const near = !!cell.near;
    cell.stale = false;
    this._seat(cell);
    if (near) this._nearOn(cell);
  }

  // ground heights and the billboard mesh (again when a finer terrain level arrived or a height edit reached the cell)
  _seat(cell) {
    cell.d = this._kept(cell);
    const { d, cx, cy } = cell, z = new Float32Array(d.count), e0 = cx * CELL, n0 = cy * CELL;
    for (let i = 0; i < d.count; i++) z[i] = this.tiles.heightAt(e0 + d.x[i], n0 + d.y[i]) ?? cell.mid;
    cell.z = z;
    this._drop(cell);
    if (!d.count) return;
    const geo = this.farGeo.clone(), tree = new Float32Array(d.count * 2);
    for (let i = 0; i < d.count; i++) { tree[i * 2] = d.rank[i]; tree[i * 2 + 1] = d.type[i]; }
    geo.setAttribute("aTree", new InstancedBufferAttribute(tree, 2));
    cell.far = this._mesh(cell, geo, this.farMat, null);
  }

  _mesh(cell, geo, mat, type) {
    const { d, z, cx, cy } = cell, f = this.eng.frame, e0 = cx * CELL, n0 = cy * CELL;
    const idx = [];
    for (let i = 0; i < d.count; i++) if (type === null || d.type[i] === type) idx.push(i);
    if (!idx.length) return null;
    const mesh = new InstancedMesh(geo, mat, idx.length);
    idx.forEach((i, k) => {
      const E = e0 + d.x[i], N = n0 + d.y[i];
      this._p.set(E - f.cE, z[i] - 0.6, -(N - f.cN));
      this._q.setFromAxisAngle(this._y, d.tint[i] * 40);
      this._s.set(d.w[i], d.h[i], d.w[i]);
      mesh.setMatrixAt(k, this._m.compose(this._p, this._q, this._s));
      const tint = 0.78 + 0.4 * d.tint[i];
      mesh.setColorAt(k, this._c.setRGB(tint * (d.type[i] ? 1.02 : 0.96), tint, tint * (d.type[i] ? 0.9 : 1)));
    });
    mesh.computeBoundingSphere();
    mesh.boundingSphere.radius += 40;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    return mesh;
  }

  _nearOn(cell) {
    if (cell.near || !cell.d.count) return;
    cell.near = [0, 1].map((type) => this._mesh(cell, this.nearGeo[type], this.nearMat, type)).filter(Boolean);
  }

  _nearOff(cell) {
    for (const m of cell.near || []) { this.group.remove(m); m.dispose(); }
    cell.near = null;
  }

  _drop(cell) {
    this._nearOff(cell);
    if (cell.far) { this.group.remove(cell.far); cell.far.geometry.dispose(); cell.far.dispose(); cell.far = null; }
  }

  _clear() {
    for (const c of this.cells.values()) this._drop(c);
    this.cells.clear();
    this._bgClear();
    this._count();
  }

  // ------------------------------------------------------------------ 🌲 Daljni gozd
  _bgClear() {
    this.bg.clear();
    this._bgAt = null;
    if (this.bgMesh) { this.bgMesh.count = 0; this.bgMesh.visible = false; }
    this.stats.bg = 0;
  }

  // one 500 m cell: the far trees in its forest squares, each on its ground (null while the land cover or the terrain
  // under them is not there)
  _bgBuild(x, y) {
    this._wait = false;
    this._lx = null;
    const mask = forestMask(x, y, (E, N) => this._classAt(E, N));
    if (this._wait) return null;
    const trees = bgTrees(x, y, mask);
    for (const t of trees) {
      const z = this.tiles.heightAt(t.e, t.n);
      if (z === null || z === undefined) return null;
      t.z = z;
    }
    return { x, y, trees };
  }

  // the far trees: the billboards of the near trees (the same picture), bigger and fewer, never thinned out
  _bgMeshMake() {
    const geo = this.farGeo.clone();
    this.bgAttr = new InstancedBufferAttribute(new Float32Array(MAX_BG_INSTANCES * 2), 2);
    geo.setAttribute("aTree", this.bgAttr);
    const m = new MeshLambertMaterial({ map: this.farMat.map, alphaTest: 0.45, side: DoubleSide, color: 0xb4b4b4 });
    m.userData.u = this.u;
    inject(m, "fap-trees-bg", { decl: "attribute vec2 aTree;\n", body: "transformed *= uAltK;" }, "vMapUv.x = (vMapUv.x + aTree.y) * 0.5;");
    const mesh = new InstancedMesh(geo, m, MAX_BG_INSTANCES);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.name = "Daljni gozd";
    this.group.add(mesh);
    return mesh;
  }

  // forget far cells, build new ones in the band (time-boxed), place the trees again when the set or the camera moved
  _bgUpdate(cam, low, t0, buildMs) {
    if (!inBand(this.far, this.far, this.farBg)) return false;
    let dirty = false;
    for (const [key, c] of this.bg) {
      const dx = Math.max(c.x * BG_CELL - cam.E, 0, cam.E - (c.x + 1) * BG_CELL), dy = Math.max(c.y * BG_CELL - cam.N, 0, cam.N - (c.y + 1) * BG_CELL);
      if (Math.hypot(dx, dy) > this.farBg * 1.2) { this.bg.delete(key); dirty = true; }
    }
    if (low) {
      for (const [x, y, d] of cellsNear(cam.E, cam.N, this.farBg)) {
        if (performance.now() - t0 > buildMs) break;
        const key = `${x}_${y}`;
        if (this.bg.has(key) || d + BG_CELL * Math.SQRT2 < this.far) continue;     // wholly inside the trees' range
        const c = this._bgBuild(x, y);
        if (c) { this.bg.set(key, c); dirty = true; }
      }
    }
    const moved = !this._bgAt || Math.hypot(cam.E - this._bgAt.E, cam.N - this._bgAt.N) > 40;
    if (!dirty && !moved) return false;
    this._bgAt = { E: cam.E, N: cam.N };
    const mesh = this.bgMesh || (this.bgMesh = this._bgMeshMake()), f = this.eng.frame, a = this.bgAttr.array;
    let k = 0;
    for (const c of this.bg.values()) for (const t of c.trees) {
      if (k >= MAX_BG_INSTANCES) break;
      if (!inBand(Math.hypot(t.e - cam.E, t.n - cam.N), this.far, this.farBg)) continue;
      this._p.set(t.e - f.cE, t.z - 0.6, -(t.n - f.cN));
      this._q.setFromAxisAngle(this._y, t.tint * 40);
      this._s.set(t.w, t.h, t.w);
      mesh.setMatrixAt(k, this._m.compose(this._p, this._q, this._s));
      const v = 0.8 + 0.35 * t.tint;
      mesh.setColorAt(k, this._c.setRGB(v * (t.type ? 1.02 : 0.96), v, v * (t.type ? 0.9 : 1)));
      a[k * 2] = 0; a[k * 2 + 1] = t.type;
      k++;
    }
    mesh.count = k;
    mesh.visible = k > 0;
    mesh.instanceMatrix.needsUpdate = true;
    this.bgAttr.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.stats.bg = k;
    return true;
  }

  forgetSheets(keys) {
    const set = new Set(keys);
    if (!set.size) return;
    for (const [k, c] of this.cells) {
      if (!set.has(cellSheet(c.cx, c.cy, CELL))) continue;
      this._drop(c);
      this.cells.delete(k);
    }
    this._count();
    this._last = 0;                                   // build them again at the next update
    this.eng.markDirty();
  }

  // distance from the camera to the nearest point of a cell, with the cell's ground height
  _dist(cam, cx, cy, z) {
    const dx = Math.max(cx * CELL - cam.E, 0, cam.E - (cx + 1) * CELL), dy = Math.max(cy * CELL - cam.N, 0, cam.N - (cy + 1) * CELL);
    return Math.hypot(dx, dy, Math.max(0, cam.z - z - 30));
  }

  update(now = performance.now(), buildMs = BUILD_MS) {
    if (!this.on || this.seeThrough || now - this._last < EVERY_MS) return false;
    this._last = now;
    const f = this.eng.frame, cam = f.toEN(this.eng.camera.position);
    const g = this.tiles.heightAt(cam.E, cam.N) ?? cam.z;
    let changed = false;
    const k = 1 - Math.min(1, Math.max(0, (cam.z - g - ALT[0]) / (ALT[1] - ALT[0])));
    if (Math.abs(k - this.u.uAltK.value) > 0.005 || (k === 0) !== (this.u.uAltK.value === 0)) {
      this.u.uAltK.value = k;
      this._show();
      changed = true;
    }
    // drop what is far now; switch the 3D trees of near cells on and off
    for (const [key, c] of this.cells) {
      const d = this._dist(cam, c.cx, c.cy, c.mid);
      if (d > this.far * 1.2) { this._drop(c); this.cells.delete(key); changed = true; continue; }
      // its real trees came after all (asked again by clss3d.js): built with them below
      if (c.lacks && this.clss.trees(c.lacks).state === "ready") { this._drop(c); this.cells.delete(key); changed = true; continue; }
      if (d < this.near + 40 && !c.near) { this._nearOn(c); changed = true; }
      else if (d > this.near + 150 && c.near) { this._nearOff(c); changed = true; }
    }
    // new cells, nearest and ahead first
    const want = [];
    if (cam.z - g < ALT[1]) {
      this.eng.camera.getWorldDirection(this._fwd);
      const r = Math.ceil(this.far / CELL), x0 = Math.floor(cam.E / CELL), y0 = Math.floor(cam.N / CELL);
      for (let x = x0 - r; x <= x0 + r; x++) for (let y = y0 - r; y <= y0 + r; y++) {
        if (this.cells.has(`${x}_${y}`)) continue;
        const d = this._dist(cam, x, y, g);
        if (d > this.far) continue;
        const dx = (x + 0.5) * CELL - cam.E, dy = (y + 0.5) * CELL - cam.N, l = Math.hypot(dx, dy) || 1;
        const ahead = (dx * this._fwd.x - dy * this._fwd.z) / l;
        want.push([d * (ahead > 0 || d < CELL ? 1 : 2), x, y]);
      }
      want.sort((a, b) => a[0] - b[0]);
    }
    const t0 = performance.now();
    // a height edit reached a cell (reseat): its trees come before the forest still to be built further away, which
    // can take many seconds after a jump (2026-12-25); at least one cell per update, more while there is time
    for (const c of this.cells.values()) {
      if (!c.stale) continue;
      this._again(c);
      changed = true;
      if (performance.now() - t0 > buildMs) break;
    }
    for (const [, x, y] of want) {
      if (performance.now() - t0 > buildMs || this.stats.instances >= this.maxInstances) break;
      const c = this._build(x, y);
      if (!c) continue;
      this.cells.set(`${x}_${y}`, c);
      this.stats.instances += c.d.count;
      if (this._dist(cam, x, y, c.mid) < this.near + 40) this._nearOn(c);
      changed = true;
    }
    // a finer terrain level arrived under a cell: seat its trees on it (one cell per update)
    if (performance.now() - t0 < buildMs) {
      for (const c of this.cells.values()) {
        const lvl = this.tiles.levelAt((c.cx + 0.5) * CELL, (c.cy + 0.5) * CELL);
        if (lvl === null || c.lvl === null || lvl >= c.lvl) continue;
        c.lvl = lvl;
        this._again(c);
        changed = true;
        break;
      }
    }
    if (this._bgUpdate(cam, cam.z - g < ALT[1], t0, buildMs + 3)) changed = true;
    this._count(want.length);
    // land cover tiles not used for a minute are forgotten (and the lidar trees of sheets far away)
    for (const [key, t] of this.lc) if (t.state === "ready" && now - t.used > 60000 && this.lc.size > 4) this.lc.delete(key);
    this.clss?.prune();
    return changed;
  }

  _count(pending = 0) {
    let inst = 0, near = 0, draws = 0, lidar = 0;
    for (const c of this.cells.values()) {
      if (c.far) { inst += c.far.count; draws++; }
      for (const m of c.near || []) { inst += m.count; near += m.count; draws++; }
      if (c.lidar) lidar += c.d.count;
    }
    Object.assign(this.stats, { cells: this.cells.size, instances: inst, near, draws, pending, lidar });
  }
}

// ------------------------------------------------------------------ shaders
// Every tree keeps its true height under the height exaggeration; the switch 3D / billboard is per tree.
function inject(m, key, extraVertex, uvLine = "") {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, m.userData.u, HOLES);
    shader.vertexShader = "uniform float uExag, uNear, uFar, uAltK, uToy;\nvarying float vToyPick;\nvarying float vTreeY;\n" + HOLE_GLSL + extraVertex.decl + shader.vertexShader
      .replace("#include <uv_vertex>", "#include <uv_vertex>\n" + uvLine)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vec4 fapRoot = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float fapD = distance(fapRoot.xyz, cameraPosition);
        vToyPick = fract(sin(dot(fapRoot.xz, vec2(12.9898, 78.233))) * 43758.5453);
        vTreeY = position.y;
        transformed.xz *= 1.0 + 0.3 * uToy;                     // toy trees: rounder, fuller crowns
        ${extraVertex.body}
        if (fapInHole(fapRoot.xz) || (uPortN > 0 && fapInPortal(fapRoot.xz, fapRoot.y / uExag))) transformed *= 0.0;   // none over an open entrance, a cut or in a tunnel's mouth
        transformed.y /= uExag;`);
    // toy trees: crown pixels (green) in one flat model green per tree, the trunk stays
    shader.fragmentShader = "uniform float uToy, uSnowT;\nuniform vec3 uToyCols[4];\nvarying float vToyPick;\nvarying float vTreeY;\n" + shader.fragmentShader
      .replace("#include <color_fragment>", `#include <color_fragment>
        if (uToy > 0.5) {
          vec3 fapC = diffuseColor.rgb;
          float fapGreen = smoothstep(0.0, 0.03, fapC.g - max(fapC.r, fapC.b));
          int fapI = int(floor(vToyPick * 3.999));
          vec3 fapT = fapI == 0 ? uToyCols[0] : fapI == 1 ? uToyCols[1] : fapI == 2 ? uToyCols[2] : uToyCols[3];
          float fapL = dot(fapC, vec3(0.2126, 0.7152, 0.0722));
          diffuseColor.rgb = mix(fapC, fapT * clamp(fapL / 0.06, 0.7, 1.35), fapGreen);
        }
        if (uSnowT > 0.0) {                                       // snow on the crown: each tier's upper side, a cap
          vec3 fapC2 = diffuseColor.rgb;
          float fapCrown = 1.0 - smoothstep(0.02, 0.08, fapC2.r - fapC2.g);   // not the brown trunk
          float fapTier = smoothstep(0.3, 0.7, fract(vTreeY * 4.0 + vToyPick * 0.5));
          float fapCap = smoothstep(0.65, 0.9, vTreeY);
          diffuseColor.rgb = mix(fapC2, vec3(0.93, 0.95, 1.0), uSnowT * fapCrown * max(fapTier * 0.9, fapCap));
        }`);
    // billboards: both sides lit from above (three would turn the normal of a back face downwards: black trees)
    if (m.side === DoubleSide) shader.fragmentShader = shader.fragmentShader
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n  normal = normalize(vNormal);");
  };
  m.customProgramCacheKey = () => key;
}

function nearMaterial(u) {
  const m = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
  m.userData.u = u;
  inject(m, "fap-trees-near", { decl: "", body: "transformed *= 1.0 - step(uNear, fapD);" });
  return m;
}

function farMaterial(u) {
  const m = new MeshLambertMaterial({ map: treeAtlas(), alphaTest: 0.45, side: DoubleSide, color: 0xc8c8c8 });
  m.userData.u = u;
  inject(m, "fap-trees-far", {
    decl: "attribute vec2 aTree;\n",
    // far away: fewer, bigger trees, dissolving tree by tree towards FAR (no hard edge, also seen from above)
    body: `float fapThin = smoothstep(uFar * 0.45, uFar, fapD);
        transformed *= step(uNear, fapD) * step(aTree.x, (1.0 - fapThin) * uAltK) * (1.0 + 0.6 * fapThin);`,
  }, "vMapUv.x = (vMapUv.x + aTree.y) * 0.5;");
  return m;
}

// ------------------------------------------------------------------ shapes (unit tree: height 1, crown width 1)
function coloured(geo, rgb, shade = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo, pos = g.attributes.position, col = new Float32Array(pos.count * 3), c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const k = 1 - shade + shade * 2 * Math.max(0, Math.min(1, pos.getY(i)));
    c.setRGB(rgb[0] * k, rgb[1] * k, rgb[2] * k, SRGBColorSpace);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  return g;
}

function merge(parts) {
  const pos = [], col = [];
  for (const g of parts) { pos.push(...g.attributes.position.array); col.push(...g.attributes.color.array); }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

const TRUNK = [0.36, 0.27, 0.19];

function coniferGeometry() {
  const crown = [0.13, 0.27, 0.15];
  const cone = (r, h, y, rot) => coloured(new ConeGeometry(r, h, 7).rotateY(rot).translate(0, y + h / 2, 0), crown, 0.35);
  return merge([
    coloured(new CylinderGeometry(0.035, 0.05, 0.32, 5, 1, true).translate(0, 0.06, 0), TRUNK),
    cone(0.5, 0.52, 0.14, 0), cone(0.38, 0.44, 0.4, 0.4), cone(0.24, 0.36, 0.64, 0.9),
  ]);
}

function broadleafGeometry() {
  const crown = [0.25, 0.42, 0.18];
  return merge([
    coloured(new CylinderGeometry(0.045, 0.07, 0.55, 5, 1, true).translate(0, 0.17, 0), TRUNK),
    coloured(new IcosahedronGeometry(0.5, 0).scale(1, 0.72, 1).translate(0, 0.62, 0), crown, 0.3),
    coloured(new IcosahedronGeometry(0.3, 0).rotateY(0.6).translate(0.17, 0.78, 0.08), crown, 0.3),
  ]);
}

// two crossed quads (side views) and one level quad (seen from above); the atlas has conifer left, broadleaf right,
// side views in the top half, views from above in the bottom half
function billboardGeometry() {
  const pos = [], uv = [], nor = [], idx = [];
  const quad = (p, t) => {
    const b = pos.length / 3;
    pos.push(...p.flat()); uv.push(...t.flat());
    for (let i = 0; i < 4; i++) nor.push(0, 1, 0);       // lit like the ground: no flicker as the view turns
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  const side = [[0, 0.5], [1, 0.5], [1, 1], [0, 1]];
  quad([[-0.5, -0.03, 0], [0.5, -0.03, 0], [0.5, 1, 0], [-0.5, 1, 0]], side);
  quad([[0, -0.03, 0.5], [0, -0.03, -0.5], [0, 1, -0.5], [0, 1, 0.5]], side);
  quad([[-0.45, 0.6, 0.45], [0.45, 0.6, 0.45], [0.45, 0.6, -0.45], [-0.45, 0.6, -0.45]], [[0, 0], [1, 0], [1, 0.5], [0, 0.5]]);
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geo.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  geo.setIndex(idx);
  return geo;
}

function treeAtlas() {
  const S = 128, cv = document.createElement("canvas");
  cv.width = 2 * S; cv.height = 2 * S;
  const g = cv.getContext("2d");
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const blob = (x, y, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
  // conifer from the side: stacked layers, light from the upper right
  g.fillStyle = "#5c4430"; g.fillRect(S / 2 - 3, S - 22, 6, 22);
  for (let i = 0; i < 7; i++) {
    const y = S - 14 - i * 14, w = 54 - i * 7;
    for (const [dx, col] of [[0, "#2a4c2c"], [4, "#3b6a3e"]]) {
      g.fillStyle = col; g.beginPath();
      g.moveTo(S / 2 - w + dx, y); g.lineTo(S / 2 + w * (dx ? 0.75 : 1) + dx, y); g.lineTo(S / 2 + dx * 0.3, y - 30); g.fill();
    }
  }
  // broadleaf from the side: trunk and a lumpy crown
  g.fillStyle = "#5c4430"; g.fillRect(S + S / 2 - 4, S - 46, 8, 46);
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, r = rnd() * 32;
    blob(S + S / 2 + Math.cos(a) * r * 1.05, 58 + Math.sin(a) * r * 0.85, 14 + rnd() * 10, i < 13 ? "#3d6a2e" : "#55883c");
  }
  // from above
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    blob(S / 2 + Math.cos(a) * 30, S + S / 2 + Math.sin(a) * 30, 18, "#2f5532");
  }
  blob(S / 2, S + S / 2, 30, "#3b6a3e");
  blob(S / 2 + 6, S + S / 2 - 6, 12, "#4c7d48");
  for (let i = 0; i < 22; i++) {
    const a = rnd() * Math.PI * 2, r = rnd() * 34;
    blob(S + S / 2 + Math.cos(a) * r, S + S / 2 + Math.sin(a) * r, 13 + rnd() * 9, i < 11 ? "#3d6a2e" : "#5a8e42");
  }
  // empty pixels get a crown colour (alpha stays 0): the smaller mipmaps then have no dark fringes; rows are turned
  // so the top of the drawing is the top of the texture
  const W = 2 * S, src = g.getImageData(0, 0, W, W).data, data = new Uint8Array(W * W * 4);
  for (let y = 0; y < W; y++) {
    const from = y * W * 4, to = (W - 1 - y) * W * 4;
    for (let i = 0; i < W * 4; i += 4) {
      const a = src[from + i + 3];
      if (a) data.set(src.subarray(from + i, from + i + 4), to + i);
      else data.set([58, 98, 52, 0], to + i);
    }
  }
  const tex = new DataTexture(data, W, W);
  Object.assign(tex, { colorSpace: SRGBColorSpace, anisotropy: 4, generateMipmaps: true, minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter, needsUpdate: true });
  return tex;
}
