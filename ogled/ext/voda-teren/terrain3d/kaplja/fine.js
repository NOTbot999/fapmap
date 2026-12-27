// Fine heights for »Kaplja« (user 2026-12-19: "zarisati najbolj natančno pot po hribu navzdol"): the drop gets its own
// lidar tiles (the same FMDT tiles, an own TileStore, not the view's): 1 m for the first `near` metres from where it fell
// (until 23. 12. only 2 km, then 2 m), 4 m beyond, and 4 m for the coarse floods of big dips. Only the tiles the path really needs are loaded:
// where one is not there yet, the flow (flow.js) waits for it and goes on from the same place. (Until 23. 12. 2026 the
// path was counted again from its start at most 8 times and then ran over the view's far terrain, 16–32 m: long
// straight lines and huge ponds, user's pictures.) The store keeps at most KEEP tiles between drops (a rain shares them).
//
// Contract:
//   levelFor(d, grid, near) -> 0 | 2   the tile level d metres (horizontally) from the start for heights `grid` m apart (pure)
//   tileOf(k, E, N) -> [x, y]                                                                          (pure)
//   const F = createFine(coarse)  coarse(E, N) = the view's heightAt (stands in only where there is no tile at all)
//   await F.trace(E, N, make, alive, near)   make(heightAt) -> flow (createFlow of flow.js) -> its result, or null when
//                                 alive() turned false meanwhile; F.stats -> {tiles, missing} (of the last drop);  F.again() forgets the failed tiles

import { Wait } from "./flow.js";

export const NEAR = 20000, KEEP = 60, MAX_TILES = 300, WAIT_MS = 20000;
const SLICE_MS = 25;                       // the view keeps drawing while a path is counted
const SIZE = (k) => 1000 * 2 ** k;

export function levelFor(d, grid = 1, near = NEAR) { return d < near && grid < 5 ? 0 : 2; }
export function tileOf(k, E, N) { return [Math.floor(E / SIZE(k)), Math.floor(N / SIZE(k))]; }
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

export function createFine(coarse) {
  let store = null, ready = null;
  const failed = new Set();                // tiles that did not come in time: a coarser one stands in
  const stats = { tiles: 0, missing: 0 };

  async function init() {
    if (!ready) {
      ready = import("/terrain3d/tiles.js").then(async ({ TileStore }) => {
        store = new TileStore({ onArrive: () => {} });
        if (!(await store.init())) store = null;
      }).catch(() => { store = null; });
    }
    await ready;
    if (!store) ready = null;                  // no answer now: asked again at the next drop
  }

  // ask for one tile and wait until it came (or failed); a full queue ("wait") is asked again
  async function load(key, k, x, y) {
    stats.tiles++;
    const t0 = performance.now();
    while (performance.now() - t0 < WAIT_MS) {
      const { state } = store.get(k, x, y);
      if (state !== "loading" && state !== "wait") return;
      await pause(15);
    }
    failed.add(key);
    stats.missing++;
  }

  // bilinear height of the tile for this place; throws Wait while it is loading
  function sampler(E0, N0, near) {
    let last = null;                       // the tile of the call before: nearly always the same one
    const at = (t, E, N) => {
      const n = t.n, c = (E - t.e) / t.sp, r = (t.top - N) / t.sp;
      const c0 = Math.min(n - 2, Math.floor(c)), r0 = Math.min(n - 2, Math.floor(r)), fc = c - c0, fr = r - r0, i = r0 * n + c0;
      const z = t.h[i] * (1 - fc) * (1 - fr) + t.h[i + 1] * fc * (1 - fr) + t.h[i + n] * (1 - fc) * fr + t.h[i + n + 1] * fc * fr;
      return Number.isFinite(z) ? z : coarse(E, N);      // no data in this tile (outside Slovenia)
    };
    return (E, N, grid = 1) => {
      if (!store) return coarse(E, N);
      // the finest level this terrain has (the public package: 3 = 8 m), and on to the coarsest one before the view's heights, which depend on where the camera is
      let k = Math.max(levelFor(Math.hypot(E - E0, N - N0), grid, near), store.finest || 0);
      for (; k <= 5; k++) {
        const [x, y] = tileOf(k, E, N);
        if (last && last.k === k && last.x === x && last.y === y) return at(last, E, N);
        const key = `${k}/${x}_${y}`;
        if (failed.has(key) || !store.has(k, x, y)) continue;    // no tile on this level: a coarser one
        const t = store.tiles.get(key);
        if (t?.state === "missing") continue;
        if (t?.state !== "ready") {
          if (stats.tiles >= MAX_TILES) return null;             // far enough: the edge
          throw new Wait(load(key, k, x, y));
        }
        store.now = performance.now();                           // its clock (the terrain sets the view's own)
        store.get(k, x, y);                                      // counts as used: evict() keeps it
        last = { k, x, y, h: t.h, n: t.n, sp: 2 ** k, e: x * SIZE(k), top: (y + 1) * SIZE(k) };
        return at(last, E, N);
      }
      return coarse(E, N);
    };
  }

  async function trace(E, N, make, alive = () => true, near = NEAR) {
    await init();
    stats.tiles = 0; stats.missing = 0;
    const flow = make(sampler(E, N, near));
    let got = null;
    while (!got) {
      try {
        got = flow.run(SLICE_MS);
        if (!got) await pause(0);
      } catch (e) {
        if (!(e instanceof Wait)) throw e;
        await e.promise;
      }
      if (!alive()) return null;
    }
    if (store) { store.now = performance.now(); store.evict(KEEP); }
    return got;
  }

  // a new rain asks again for what did not come the last time
  return { trace, again: () => failed.clear(), dispose() { store?.dispose(); store = null; ready = null; }, get stats() { return stats; } };
}
