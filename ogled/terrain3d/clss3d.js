// The downloaded CLSS lidar (0.5 m, GURS, CC BY 4.0) in Slovenija 3D (phase 11 piece 10 part B): which 1 km sheets are
// cached with their nDMP, and the real trees of a sheet. Inside those sheets trees.js shows the trees at their measured
// places and heights instead of scattering them over the land cover, and buildings.js asks the server for the measured
// roof heights of a building tile (app/terrain/lidar3d.py). No three.js here, so node can test the pure parts.
//   GET /api/terrain/lidar3d                       {sheets: [[x, y, stamp]], attribution}
//   GET /api/terrain/lidar3d/trees/{x}_{y}.bin     float32 [dE, dN, height, crown radius] per tree (from the SW corner)
//   GET /api/terrain/buildings/heights/{x}_{y}.bin float32 per building of the tile (NaN = no lidar there)
// The sheet list is read when the view opens and again on bus "lidar:uploads" (the map's CLSS section sends it after a
// download, a delete or a new cache limit); load() then says which sheets changed, so only their trees and building
// tiles are built again.
//
// Contract:
//   SHEET = 1000 (m)
//   sheetKey(E, N) -> "x_y"            cellSheet(cx, cy, cell) -> "x_y" of the sheet a cell's centre is in
//   buildingTilesOf(keys, tile = 2000, reach = 100) -> Set of building tile keys "x_y" that touch those sheets
//   treesCell(cx, cy, cell, arr, sx, sy, zAt) -> {count, x, y, h, w, type, rank, tint} like scatterCell (treescatter.js)
//       arr: Float32Array of the sheet's trees; only the trees inside the cell; w = crown width (2 × radius, kept to a
//       believable shape), type 0 conifer / 1 broadleaf (coniferShare: the lidar does not say which)
//   diffSheets(old Map key -> stamp, new Map) -> [keys added, dropped or downloaded again]
//   new Clss3D({fetchJson, fetchBuf})  .load() -> changed keys   .sheets (Map key -> stamp)   .on (the 3D switch)
//       .active() -> on and any sheet   .covers(key)   .trees(key) -> {state: "loading" | "ready" | "failed", data, again: true when
//                          "failed" is no answer now, not a sheet without trees}
//       .heights(tileKey) -> Promise of Float32Array or null   .forget(keys)   .stats {sheets, trees}

import { coniferShare, rand } from "./treescatter.js";

export const SHEET = 1000;
const AGAIN_MS = [15000, 60000, 300000];   // the trees of a sheet that did not come are asked again after this

export const sheetKey = (E, N) => `${Math.floor(E / SHEET)}_${Math.floor(N / SHEET)}`;
export const cellSheet = (cx, cy, cell) => sheetKey((cx + 0.5) * cell, (cy + 0.5) * cell);

export function buildingTilesOf(keys, tile = 2000, reach = 100) {
  const out = new Set();
  for (const k of keys) {
    const [x, y] = k.split("_").map(Number), e0 = x * SHEET - reach, n0 = y * SHEET - reach;
    const e1 = (x + 1) * SHEET + reach, n1 = (y + 1) * SHEET + reach;
    for (let ty = Math.floor(n0 / tile); ty <= Math.floor(n1 / tile); ty++) {
      for (let tx = Math.floor(e0 / tile); tx <= Math.floor(e1 / tile); tx++) out.add(`${tx}_${ty}`);
    }
  }
  return out;
}

export function treesCell(cx, cy, cell, arr, sx, sy, zAt) {
  const e0 = cx * cell, n0 = cy * cell, se = sx * SHEET, sn = sy * SHEET, pick = [];
  for (let i = 0; i + 3 < arr.length; i += 4) {
    const E = se + arr[i], N = sn + arr[i + 1];
    if (E >= e0 && E < e0 + cell && N >= n0 && N < n0 + cell) pick.push(i);
  }
  const count = pick.length, res = {
    count, x: new Float32Array(count), y: new Float32Array(count), h: new Float32Array(count), w: new Float32Array(count),
    type: new Uint8Array(count), rank: new Float32Array(count), tint: new Float32Array(count),
  };
  pick.forEach((i, k) => {
    const E = se + arr[i], N = sn + arr[i + 1], h = arr[i + 2], r = arr[i + 3];
    const ix = Math.round(E * 2), iy = Math.round(N * 2), z = zAt(E, N) ?? 600;
    const conifer = rand(ix, iy, 203) < coniferShare(E, N, z);
    res.x[k] = E - e0; res.y[k] = N - n0; res.h[k] = h;
    res.w[k] = Math.min(h * (conifer ? 0.45 : 0.85), Math.max(h * (conifer ? 0.22 : 0.35), 2 * r));
    res.type[k] = conifer ? 0 : 1;
    res.rank[k] = rand(ix, iy, 206);
    res.tint[k] = rand(ix, iy, 207);
  });
  return res;
}

export function diffSheets(a, b) {
  const out = [];
  for (const [k, s] of b) if (a.get(k) !== s) out.push(k);
  for (const k of a.keys()) if (!b.has(k)) out.push(k);
  return out;
}

import { bgFetch } from "../shared/net.js";

const getJson = async (url) => { const r = await bgFetch(url, { priority: 4, group: "3d" }); if (!r.ok || r.status === 202) throw new Error(String(r.status)); return r.json(); };
const getBuf = async (url) => { const r = await bgFetch(url, { priority: 4, group: "3d" }); if (r.status === 404) return null; if (!r.ok || r.status === 202) throw new Error(String(r.status)); return r.arrayBuffer(); };

export class Clss3D {
  constructor({ fetchJson = getJson, fetchBuf = getBuf } = {}) {
    Object.assign(this, { fetchJson, fetchBuf });
    this.sheets = new Map();
    this.on = true;
    this._trees = new Map();
    this._fails = new Map();         // key -> failed questions in a row
    this.stats = { sheets: 0, trees: 0 };
  }

  active() { return this.on && this.sheets.size > 0; }
  covers(key) { return this.on && this.sheets.has(key); }

  // the changed sheets, or null when the server did not answer (ask again)
  async load() {
    let doc;
    try { doc = await this.fetchJson("/api/terrain/lidar3d"); } catch { return null; }
    const next = new Map((doc.sheets || []).map(([x, y, s]) => [`${x}_${y}`, String(s)]));
    const changed = diffSheets(this.sheets, next);
    this.sheets = next;
    this.attribution = doc.attribution || "";
    this.forget(changed);
    this.stats.sheets = next.size;
    return changed;
  }

  forget(keys) { for (const k of keys) { this._trees.delete(k); this._fails.delete(k); } this._count(); }

  trees(key) {
    let t = this._trees.get(key);
    if (!t) {
      t = { state: "loading", data: null };
      this._trees.set(key, t);
      this.fetchBuf(`/api/terrain/lidar3d/trees/${key}.bin`).then((buf) => {
        if (this._trees.get(key) !== t) return;
        this._fails.delete(key);
        if (!buf) { t.state = "failed"; return; }
        Object.assign(t, { state: "ready", data: new Float32Array(buf) });
        this._count();
      }).catch(() => {
        t.state = "failed";
        t.again = true;
        const n = (this._fails.get(key) || 0) + 1;
        this._fails.set(key, n);
        setTimeout(() => { if (this._trees.get(key) === t) this._trees.delete(key); }, AGAIN_MS[Math.min(n, AGAIN_MS.length) - 1]);   // asked again later
      });
    }
    t.used = Date.now();
    return t;
  }

  async heights(tileKey) {
    try {
      const buf = await this.fetchBuf(`/api/terrain/buildings/heights/${tileKey}.bin`);
      return buf ? new Float32Array(buf) : null;
    } catch {
      return null;
    }
  }

  // sheets whose trees were not asked for in a while are forgotten (they are fetched again when near)
  prune(maxAgeMs = 120000, keep = 12) {
    if (this._trees.size <= keep) return;
    const now = Date.now();
    for (const [k, t] of this._trees) if (t.state !== "loading" && now - (t.used || 0) > maxAgeMs) this._trees.delete(k);
    this._count();
  }

  _count() {
    let n = 0;
    for (const t of this._trees.values()) if (t.data) n += t.data.length / 4;
    this.stats.trees = n;
  }
}
