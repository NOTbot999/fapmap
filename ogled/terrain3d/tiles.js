// Terrain tiles (FMDT, decoded in a worker) and heights from them.
//
// Contract:
//   const tiles = new TileStore({onArrive})     onArrive() is called when a tile is ready (to redraw)
//   await tiles.init()                          loads /api/terrain/index; false when there is no terrain at all, null when
//                         the server did not answer (ask again)
//   tiles.get(k, x, y) -> {state: "loading"|"wait"|"ready"|"missing", h, n, min, max}
//                         "wait" = not asked yet because enough tiles are on their way (ask again next frame)
//   tiles.heightAt(E, N) -> metres (bilinear, finest ready level) or null
//                         tiles.heightAt(E, N, false): only looked at, the tile does not count as used;
//                         tiles.level = the level the last height was read from
//   tiles.levelAt(E, N) -> the finest ready level at (E, N) (0 = 1 m … 5), or null
//   tiles.nodeHeight(k, E, N) -> height of the level-k node at (E, N) or null
//   tiles.finest               the finest level this terrain has (the public package: 3 = 8 m). get() of a finer level still
//                              gives heights: the server makes them from the finest one (has() says only what is real)
//   tiles.coarsest             the coarsest level: 5 (32 m); 8 in the browser, where far patches come from small far levels (tools/viewer_terrain.py)
//   tiles.evict(keep)          drops the least recently used ready tiles above keep, never one used in the last
//                              TILE_KEEP_MS; "used" = tiles.now (ms, set by the terrain each frame) when a patch was
//                              built from it or a height was read from it (heightAt, levelAt, nodeHeight)
//   tiles.inflight             tiles on their way
//   tiles.trouble              true while tiles failed (network, server) more than once in a row; a failed tile is asked
//                         again after 5 s, 10 s … at most 1 min; until then get() gives {state: "wait", until: ms}
//   await tiles.reloadIndex() -> ["k/x_y", ...]  the user's own lidar was switched (bus "lidar:uploads"): the index
//                         is read again and the tiles under the old and new overlay are dropped (asked again)
// Tiles under the user's own lidar (index.overlay) are asked with ?o=<version>, so the browser never reuses the
// normal tile it may keep for that address.
//
// Height edits of mods (2026-12-20: 🏖 Peskovnik raises / lowers / flattens the terrain, Gladke ceste smooths the roads):
// a mod sets an edit layer in terrainEdits; every TileStore (the view's and the ones mods keep, e.g. 💧 Kaplja's) puts
// the layers on a tile when it arrives, always starting from the tile's own heights (kept as t.h0 while edited), so a
// layer can change or go and the tiles are simply edited again. The lidar files are never changed.
//   terrainEdits.set(id, {bbox: [e0, n0, e1, n1], apply(tile)})   tile = {E0, N1, sp, n, h, k}: node (c, r) is at
//                         E0 + c·sp, N1 − r·sp; apply changes h in place (only the nodes it covers)
//   terrainEdits.remove(id)   terrainEdits.changed(bbox, hits = null)   the layers' heights changed inside bbox: every store edits
//                         its ready tiles there again and tells store.onEdited(["k/x_y", …], bbox) (the view reshapes
//                         the terrain patches made from them inside bbox, terrain.js reshape); also with no tile at all:
//                         what was built from tiles dropped since then has the old shape too. hits(e0, n0, e1, n1) -> bool: does the change
//                         reach that box (a long slanting road covers little of its bbox): the patches it does not reach are left alone
//   terrainEdits.layers (Map)  terrainEdits.stores (Set)

import { bgSlot } from "../shared/net.js";

export const TILE = (k) => 1000 * 2 ** k;

const meets = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
export const terrainEdits = {
  layers: new Map(),
  stores: new Set(),
  set(id, layer) { this.layers.set(id, layer); },
  remove(id) {
    const l = this.layers.get(id);
    if (!l) return;
    this.layers.delete(id);
    if (l.bbox) this.changed(l.bbox);
  },
  changed(bbox, hits = null) { for (const s of this.stores) s._reedit(bbox, hits); },
};
const MAX_INFLIGHT = 8;              // asked at once; each fetch waits for a slot of the shared queue (web/shared/net.js)
const RETRY_MS = 5000, RETRY_MAX_MS = 60000;   // a tile that failed (as imagery.js)
const TILE_KEEP_MS = 3000;

export class TileStore {
  constructor({ onArrive = () => {} } = {}) {
    this.onArrive = onArrive;
    this.tiles = new Map();
    this.pending = new Map();
    this.releases = new Map();         // id -> release() of its slot in the shared background queue
    this.nextId = 1;
    this.inflight = 0;
    this.bad = new Map();              // key -> {n: failures in a row, until: asked again after this}
    this.frame = 0;
    this.now = 0;                      // performance.now() of the frame (the terrain sets it): "used" stamps
    this.levels = null;
    this.finest = 0;
    this.coarsest = 5;
    this.overlay = { version: 0, keys: new Set() };
    this.packs = { tag: "", below: 0 };                // the terrain of mods: the levels under `below` change with the tag
    this.worker = new Worker(new URL("./fmdt-worker.js", import.meta.url));
    this.worker.onmessage = (e) => this._arrived(e.data);
    this.onEdited = null;              // (keys, bbox, hits) => …: tiles whose heights an edit layer changed (terrainEdits)
    terrainEdits.stores.add(this);
  }

  // the edit layers put on one ready tile, from its own heights; -> true when its heights changed
  _edit(key, t) {
    const [k, xy] = key.split("/"), [x, y] = xy.split("_").map(Number), T = TILE(+k);
    const box = [x * T, y * T, (x + 1) * T, (y + 1) * T];
    const on = [...terrainEdits.layers.values()].filter((l) => l.bbox && meets(l.bbox, box));
    if (!on.length) {
      if (!t.h0) return false;
      t.h = t.h0; delete t.h0;                      // the layers went away: the tile's own heights again
      return true;
    }
    if (!t.h0) { t.h0 = t.h; t.h = new Float32Array(t.h0); } else t.h.set(t.h0);
    const tile = { E0: x * T, N1: (y + 1) * T, sp: 2 ** +k, n: t.n, h: t.h, k: +k };
    for (const l of on) l.apply(tile);
    return true;
  }

  _reedit(bbox, hits = null) {
    const keys = [];
    for (const [key, t] of this.tiles) {
      if (t.state !== "ready") continue;
      const [k, xy] = key.split("/"), [x, y] = xy.split("_").map(Number), T = TILE(+k);
      if (!meets(bbox, [x * T, y * T, (x + 1) * T, (y + 1) * T])) continue;
      if (this._edit(key, t)) keys.push(key);
    }
    this.onEdited?.(keys, bbox, hits);
    return keys;
  }

  async init() {
    try {
      const r = await fetch("/api/terrain/index");
      if (!r.ok) return r.status < 500 ? false : null;
      const j = await r.json();
      this._index(j);
      return Object.values(this.levels).some((s) => s.size > 0);
    } catch {
      return null;
    }
  }

  _index(j) {
    this.levels = Object.fromEntries(Object.entries(j.levels || {}).map(([k, v]) => [k, new Set(v)]));
    this.finest = j.finest || 0;
    this.coarsest = Math.max(5, ...Object.keys(this.levels).filter((k) => this.levels[k].size).map(Number));
    const keys = new Set();
    for (const [k, v] of Object.entries(j.overlay?.levels || {})) for (const xy of v) keys.add(`${k}/${xy}`);
    this.overlay = { version: j.overlay?.version || 0, keys };
    this.packs = { tag: j.packs?.tag || "", below: j.packs?.below ?? this.finest };
  }

  async reloadIndex() {
    const before = this.overlay.keys, was = this.packs;
    try {
      const r = await fetch("/api/terrain/index", { cache: "no-store" });
      if (!r.ok) return [];
      this._index(await r.json());
    } catch {
      return [];
    }
    const changed = new Set([...before, ...this.overlay.keys]);
    if (was.tag !== this.packs.tag) {                    // finer terrain came or went: every tile of those levels is asked again
      const below = Math.max(was.below, this.packs.below);
      for (const key of [...this.tiles.keys(), ...this.bad.keys()]) if (Number(key.split("/")[0]) < below) changed.add(key);
    }
    for (const key of changed) { this.tiles.delete(key); this.bad.delete(key); }
    return [...changed];
  }

  has(k, x, y) { return !!this.levels?.[k]?.has(`${x}_${y}`); }

  get(k, x, y) {
    // before the index arrives nothing is known: "wait" (never "missing", which a patch would remember for good)
    if (!this.levels) return { state: "wait" };
    const key = `${k}/${x}_${y}`;
    let t = this.tiles.get(key);
    if (!t || t.state === "wait") {
      const bad = this.bad.get(key);
      if (bad && performance.now() < bad.until) return { state: "wait", until: bad.until };
      if (!this.has(k, x, y) && !(k < this.finest && this.has(this.finest, x >> (this.finest - k), y >> (this.finest - k)))) t = { state: "missing" };
      else if (this.inflight >= MAX_INFLIGHT) t = { state: "wait" };
      else {
        t = { state: "loading" };
        const id = this.nextId++;
        t.id = id;
        this.pending.set(id, key);
        this.inflight++;
        const o = this.overlay.keys.has(key) ? `?o=${this.overlay.version}` : this.packs.tag && k < this.packs.below ? `?p=${this.packs.tag}` : "";
        const ask = () => this.worker.postMessage({ id, url: `/api/terrain/tile/${k}/${x}_${y}${o}` });
        // the worker's fetch shares the browser's connections: it waits for a slot like every background load
        bgSlot({ priority: 0, group: "3d" }).then((release) => {
          this.releases.set(id, release);
          setTimeout(release, 60000);                 // never kept for good (a worker that died)
          ask();
        }, ask);
      }
      this.tiles.set(key, t);
    }
    t.used = this.now;
    return t;
  }

  _arrived(m) {
    const key = this.pending.get(m.id);
    this.pending.delete(m.id);
    this.releases.get(m.id)?.();
    this.releases.delete(m.id);
    this.inflight--;
    const t = this.tiles.get(key);
    if (!t || (t.id !== undefined && t.id !== m.id)) return;     // dropped (own lidar switched) and asked again
    if (m.error) {                                     // network or server trouble: asked again later, when still needed
      const n = (this.bad.get(key)?.n || 0) + 1;
      this.bad.set(key, { n, until: performance.now() + Math.min(RETRY_MAX_MS, RETRY_MS * n) });
      this.tiles.delete(key);
      this.onArrive();
      return;
    }
    if (this.bad.delete(key)) for (const b of this.bad.values()) b.until = 0;      // the server is back: the others need not wait
    if (m.missing) t.state = "missing";
    else {
      Object.assign(t, { state: "ready", h: m.h, n: m.n, min: m.min, max: m.max });
      if (terrainEdits.layers.size) this._edit(key, t);
    }
    this.onArrive();
  }

  get trouble() {
    for (const b of this.bad.values()) if (b.n > 1) return true;
    return false;
  }

  _ready(k, E, N, use = true) {
    const T = TILE(k), t = this.tiles.get(`${k}/${Math.floor(E / T)}_${Math.floor(N / T)}`);
    if (t?.state !== "ready") return null;
    if (use) t.used = this.now;        // read from: the LRU keeps it (step 0 found only builds counted as use)
    return t;
  }

  levelAt(E, N) {
    for (let k = 0; k <= this.coarsest; k++) if (this._ready(k, E, N)) return k;
    return null;
  }

  heightAt(E, N, use = true) {
    for (let k = 0; k <= this.coarsest; k++) {
      const t = this._ready(k, E, N, use);
      if (!t) continue;
      const T = TILE(k), sp = 2 ** k, n = t.n, h = t.h;
      const c = (E - Math.floor(E / T) * T) / sp, r = ((Math.floor(N / T) + 1) * T - N) / sp;
      const c0 = Math.min(n - 2, Math.floor(c)), r0 = Math.min(n - 2, Math.floor(r)), fc = c - c0, fr = r - r0;
      const z = h[r0 * n + c0] * (1 - fc) * (1 - fr) + h[r0 * n + c0 + 1] * fc * (1 - fr)
        + h[(r0 + 1) * n + c0] * (1 - fc) * fr + h[(r0 + 1) * n + c0 + 1] * fc * fr;
      if (Number.isFinite(z)) { this.level = k; return z; }
    }
    return null;
  }

  // exact height of a level-k node (levels are decimations of the 1 m data); a node on a tile border is shared
  nodeHeight(k, E, N) {
    const T = TILE(k), sp = 2 ** k;
    let tx = Math.floor(E / T), ty = Math.floor(N / T);
    let c = Math.round((E - tx * T) / sp), r = Math.round(((ty + 1) * T - N) / sp);
    let t = this.tiles.get(`${k}/${tx}_${ty}`);
    if (t?.state !== "ready" && (c === 0 || r === 0)) {
      if (c === 0) tx -= 1;
      if (r === 0) ty += 1;
      t = this.tiles.get(`${k}/${tx}_${ty}`);
      if (t?.state === "ready") { if (c === 0) c = t.n - 1; if (r === 0) r = t.n - 1; }
    }
    if (t?.state !== "ready") return null;
    t.used = this.now;
    const v = t.h[Math.min(t.n - 1, r) * t.n + Math.min(t.n - 1, c)];
    return Number.isFinite(v) ? v : null;
  }

  evict(keep = 80) {
    const ready = [...this.tiles.entries()].filter(([, t]) => t.state === "ready").sort((a, b) => a[1].used - b[1].used);
    for (const [key, t] of ready.slice(0, Math.max(0, ready.length - keep))) {
      if (this.now - (t.used || 0) > TILE_KEEP_MS) this.tiles.delete(key);
    }
    const now = performance.now();                     // nobody asked for it again: not needed any more
    for (const [key, b] of this.bad) if (now > b.until + RETRY_MS && !this.tiles.has(key)) this.bad.delete(key);
    for (const [key, t] of this.tiles) if (t.state === "wait") this.tiles.delete(key);
  }

  dispose() { this.worker.terminate(); terrainEdits.stores.delete(this); }
}
