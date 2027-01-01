// What the counting needs: heights, land classes and the user's tours.
//
//   SIZES = [4096, 8192, 16384] m; a square of 1024 cells (the land classes come only in powers of two)
//   boxAt(E, N, size) -> {e0, n1, sp, n}
//   wider(box, metres) -> {box, margin}                             the square with a margin of so many cells
//   heights(box, signal, onProgress) -> {h, missing (share)}        from the core's terrain tiles, waits for them (throws "slow" when they do not come)
//   cover(box) -> Uint8Array land classes (row 0 = north)
//   tours(api, bus) -> {list: [{name, line: [[E, N]…]}], failed}         the tracks of ⏺ Sledi and the last way of 🧭 Navigacija

import { TileStore, TILE } from "/terrain3d/tiles.js";
import { wgs84ToD96 } from "/shared/coords.js";

export const SIZES = [4096, 8192, 16384];
const CELLS = 1024, WAIT_MS = 45000;

export function boxAt(E, N, size) {
  const sp = size / CELLS, r = (v) => Math.round(v / sp) * sp;
  return { e0: r(E - size / 2), n1: r(N + size / 2), sp, n: CELLS };
}

export function wider(b, metres) { const m = Math.ceil(metres / b.sp); return { margin: m, box: { e0: b.e0 - m * b.sp, n1: b.n1 + m * b.sp, sp: b.sp, n: b.n + 2 * m } }; }

let store = null;
export function freeHeights() { store?.dispose(); store = null; }      // the mod is switched off
export async function heights(box, signal, onProgress = () => {}) {
  if (!store) {
    const s = new TileStore({ onArrive: () => {} });
    await s.init();
    if (!s.levels) { s.dispose(); throw new Error("slow"); }            // the server did not answer: the next count asks again
    store ||= s;
  }
  const { e0, n1, sp, n } = box, k = Math.log2(sp), T = TILE(k), size = n * sp, keys = [];
  for (let x = Math.floor(e0 / T); x <= Math.floor((e0 + size) / T); x++) for (let y = Math.floor((n1 - size) / T); y <= Math.floor(n1 / T); y++) keys.push([x, y]);
  const t0 = performance.now(), tiles = new Map();
  for (;;) {
    signal.throwIfAborted();
    store.now = performance.now();
    let open = 0;
    for (const [x, y] of keys) { const t = store.get(k, x, y); if (t.state === "ready") tiles.set(`${x}_${y}`, t); else if (t.state !== "missing") open++; }
    onProgress(1 - open / keys.length);
    if (!open) break;
    if (performance.now() - t0 > WAIT_MS) throw new Error("slow");
    await new Promise((r) => setTimeout(r, 120));
  }
  const h = new Float32Array(n * n);
  let missing = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const E = e0 + (c + 0.5) * sp, N = n1 - (r + 0.5) * sp, x = Math.floor(E / T), y = Math.floor(N / T), t = tiles.get(`${x}_${y}`);
    let v = NaN;
    if (t) {                                                        // the middle of four nodes
      const cc = Math.min(t.n - 2, Math.floor((E - x * T) / sp)), rr = Math.min(t.n - 2, Math.floor(((y + 1) * T - N) / sp)), i = rr * t.n + cc;
      v = (t.h[i] + t.h[i + 1] + t.h[i + t.n] + t.h[i + t.n + 1]) / 4;
    }
    if (v > -500) h[r * n + c] = v; else { h[r * n + c] = NaN; missing++; }
  }
  store.evict(12);
  return { h, missing: missing / (n * n) };
}

export async function cover({ e0, n1, sp, n }) {
  const r = await fetch(`/api/terrain/landcover/classes?e0=${e0}&n0=${n1 - n * sp}&s=${n * sp}&px=${n}`);
  if (!r.ok) throw new Error("cover");
  const a = new Uint8Array(await r.arrayBuffer());
  if (a.length !== n * n) throw new Error("cover");
  return a;
}

// a third value that is true: nothing was recorded before this point, the straight line to it is not the way (slopes.js sections, runs)
const toLine = (pts) => pts.map(([lat, lon, gap]) => { const { e, n } = wgs84ToD96(lat, lon); return gap === true ? [e, n, true] : [e, n]; }).filter(([e, n]) => Number.isFinite(e) && Number.isFinite(n));
export async function tours(api, bus) {
  let failed = 0;
  const no = () => { failed++; return null; }, keys = (await api.get("/api/store/tracks").catch(no))?.keys || [];
  const docs = await Promise.all(keys.map((k) => api.get(`/api/store/tracks/${k}`).catch(no)));
  const way = bus.last("route:shown"), alt = way?.alts?.[way.sel ?? 0];
  const out = docs.filter((d) => d && Array.isArray(d.pts)).map((d) => ({ name: String(d.name || "?"), line: toLine(d.pts.filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && !p.loose).map((p) => [p.lat, p.lon, p.gap])) })).filter((t) => t.line.length > 1);
  if (alt?.pts?.length > 1) out.push({ name: alt.name || "", way: true, line: toLine(alt.pts) });
  return { list: out, failed };
}
