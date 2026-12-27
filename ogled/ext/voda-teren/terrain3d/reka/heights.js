// The heights »Reka« counts on (Teren in voda 1.3.0): an own TileStore (like 💧 Kaplja's fine.js), so the ground is as
// fine as the grid needs it wherever the camera is – the view's own terrain is coarse far from the camera. The changes
// of other tools (terrainEdits: a wall of 🏖 Teren, a crater) are on these tiles too; a wall thinner than a cell is put
// on the grid with its top (teren/fill.js raiseCells), counted on the ground with all the changes (a wall on the dam of a road stands on
// the dam). What another mod raised by more than a metre (the bank of a road, the rim of a crater) counts as a wall too.
//
// Contract:
//   const H = createHeights(view, bus)   bus "lidar:uploads": the user's own lidar was switched
//   await H.need(box [e0, n0, e1, n1], cell, {onProgress(0…1), waitMs}) -> bool   the tiles of the level that fits the
//        cell are here (false: some did not come in time, or the index of the terrain did not; read() then takes what the view has. A view without
//        terrain tiles has nothing finer than its own heights: true)
//   H.read(g {E0, N0, cell, nx, ny, z}) -> g   g.z (NaN = unknown), g.tops
//   levelFor(cell) -> 0 … 5

import { terrainEdits } from "/terrain3d/tiles.js";
import { layered, naturalOf, raiseCells } from "../teren/fill.js";

const KEEP = 14;                                    // tiles kept (4 MB each, 8 with a change on it)
const BANK = 1;                                     // m
export const levelFor = (cell) => Math.max(0, Math.min(5, Math.floor(Math.log2(Math.max(1, cell)) + 1e-9)));
const SIZE = (k) => 1000 * 2 ** k;

export function createHeights(view, bus = null) {
  let store = null, ready = null;
  const init = () => (ready ||= import("/terrain3d/tiles.js").then(async ({ TileStore }) => {
    const s = new TileStore({ onArrive: () => {} });
    if (await s.init()) store = s; else { s.dispose(); ready = null; }      // no answer: asked again the next time
  }).catch((err) => { ready = null; console.error("voda-teren: heights", err); }));

  bus?.on("lidar:uploads", () => store?.reloadIndex());

  async function need(box, cell, { onProgress = null, waitMs = 20000 } = {}) {
    await init();
    if (!store) return !view.tiles;
    const list = [], k0 = levelFor(cell), T = SIZE(k0);
    for (let y = Math.floor(box[1] / T); y * T <= box[3]; y++) for (let x = Math.floor(box[0] / T); x * T <= box[2]; x++) {
      let k = k0, tx = x, ty = y;
      while (k < 5 && !store.has(k, tx, ty)) { k++; tx = Math.floor(tx / 2); ty = Math.floor(ty / 2); }    // only a coarser one here
      if (store.has(k, tx, ty)) list.push([k, tx, ty]);
    }
    const t0 = performance.now();
    for (;;) {
      store.now = performance.now();
      const open = list.filter(([k, x, y]) => { const s = store.get(k, x, y).state; return s === "loading" || s === "wait"; }).length;
      onProgress?.(1 - open / Math.max(1, list.length));
      if (!open) break;
      if (performance.now() - t0 > waitMs) return false;
      await new Promise((r) => setTimeout(r, 60));
    }
    store.evict(Math.max(KEEP, list.length));
    return true;
  }

  function read(g) {
    const { E0, N0, cell, nx, ny, z } = g, k0 = levelFor(cell);
    let tile = null, x0 = 0, y0 = 0, x1 = -1, y1 = -1, T = 0, sp = 1;
    const find = (E, N) => {                        // the tile at a point: the level of the cell, else a coarser, else finer
      tile = null;
      for (const k of [k0, k0 + 1, k0 + 2, k0 + 3, k0 + 4, k0 + 5, k0 - 1, k0 - 2]) {
        if (k < 0 || k > 5) continue;
        T = SIZE(k); sp = 2 ** k;
        const x = Math.floor(E / T), y = Math.floor(N / T), t = store?.tiles.get(`${k}/${x}_${y}`);
        if (t?.state === "ready") { tile = t; x0 = x * T; y0 = y * T; x1 = x0 + T; y1 = y0 + T; return; }
      }
      const Tq = SIZE(0);                           // nothing here: the view's heights for this square kilometre
      x0 = Math.floor(E / Tq) * Tq; y0 = Math.floor(N / Tq) * Tq; x1 = x0 + Tq; y1 = y0 + Tq;
    };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const E = E0 + i * cell, N = N0 + j * cell;
      if (E < x0 || N < y0 || E >= x1 || N >= y1) find(E, N);
      let v = NaN;
      if (tile) {
        const n = tile.n, h = tile.h, c = (E - x0) / sp, r = (y1 - N) / sp;
        const c0 = Math.min(n - 2, Math.floor(c)), r0 = Math.min(n - 2, Math.floor(r)), fc = c - c0, fr = r - r0, q = r0 * n + c0;
        v = h[q] * (1 - fc) * (1 - fr) + h[q + 1] * fc * (1 - fr) + h[q + n] * (1 - fc) * fr + h[q + n + 1] * fc * fr;
      }
      if (v !== v) { const w = view.heightAt(E, N); v = Number.isFinite(w) ? w : NaN; }
      z[j * nx + i] = v;
    }
    const own = naturalOf(store, () => null), seen = naturalOf(view.tiles, () => null), bare = (E, N) => own(E, N) ?? seen(E, N);
    const layers = [...terrainEdits.layers.values()], walls = layers.filter((l) => l.each);
    g.tops = new Map();
    for (const { bbox: b, each } of layers) {
      if (each || !b) continue;
      const i0 = Math.max(0, Math.ceil((b[0] - E0) / cell)), i1 = Math.min(nx - 1, Math.floor((b[2] - E0) / cell)), j0 = Math.max(0, Math.ceil((b[1] - N0) / cell)), j1 = Math.min(ny - 1, Math.floor((b[3] - N0) / cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const k = j * nx + i, E = E0 + i * cell, N = N0 + j * cell, v = g.tops.has(k) ? null : bare(E, N);
        if (Number.isFinite(v) && z[k] > v + BANK) g.tops.set(k, [E, N]);
      }
    }
    if (walls.length) raiseCells(g, layered(bare, layers), (fn, bbox) => { for (const l of walls) l.each(fn, bbox); });
    return g;
  }
  return { need, read, dispose() { store?.dispose(); store = null; ready = null; } };
}
