// The measured trees of the downloaded lidar (CLSS, GURS) for the 2D map and for mods: tree tops with their heights, roofs already left out
// by the server (app/terrain/lidar3d.py). Slovenija 3D reads the same through web/terrain3d/clss3d.js.
//
// Contract (D96/TM metres):
//   const tops = createTreetops(api)
//   await tops.load() -> Map "x_y" -> stamp     the 1 km sheets that have trees; one downloaded again is read again
//   await tops.sheet(key) -> Sheet | null       null = not downloaded; throws when the server does not answer
//   await tops.blank(key) -> Blank | null       where that sheet has no data: "no tree" there means "not known"
//   makeBlank(key, Uint8Array of 100 × 100 cells of 10 m from the south-west, 1 = no data) -> {has(e0, n0, e1, n1), each(fn(e, n) of the middle of a cell)}
//   makeSheet(key, Float32Array [dE, dN, height, crown radius]…) -> Sheet {key, n, each(e0, n0, e1, n1, fn(e, n, h, r))}   trees with their stem in the box
//   keysOf(e0, n0, e1, n1) -> ["x_y"]           nearest(sheets, e, n, reach) -> {e, n, h, r, d} | null: whose crown the place is in, else the nearest top within reach
export const SHEET = 1000;
const CELL = 25, SIDE = SHEET / CELL;

export function keysOf(e0, n0, e1, n1) {
  const out = [];
  for (let y = Math.floor(n0 / SHEET); y * SHEET < n1; y++) for (let x = Math.floor(e0 / SHEET); x * SHEET < e1; x++) out.push(`${x}_${y}`);
  return out;
}

export function makeSheet(key, a) {
  const [x, y] = key.split("_").map((v) => +v * SHEET), n = a.length / 4 | 0, cells = Array.from({ length: SIDE * SIDE }, () => []);
  const at = (v) => Math.min(SIDE - 1, Math.max(0, Math.floor(v / CELL)));
  for (let i = 0; i < n; i++) cells[at(a[i * 4 + 1]) * SIDE + at(a[i * 4])].push(i * 4);
  return { key, n, each(e0, n0, e1, n1, fn) {
    if (e1 < x || n1 < y || e0 > x + SHEET || n0 > y + SHEET) return;
    for (let r = at(n0 - y); r <= at(n1 - y); r++) for (let c = at(e0 - x); c <= at(e1 - x); c++) for (const o of cells[r * SIDE + c]) {
      const e = x + a[o], nn = y + a[o + 1];
      if (e >= e0 && e <= e1 && nn >= n0 && nn <= n1) fn(e, nn, a[o + 2], a[o + 3]);
    }
  } };
}

export function makeBlank(key, a) {
  const [x, y] = key.split("_").map((v) => +v * SHEET), S = SHEET / 100, any = a.some((v) => v), first = (v) => Math.max(0, Math.ceil(v / S) - 1), last = (v) => Math.min(99, Math.floor(v / S));
  return {
    has(e0, n0, e1, n1) {
      if (any) for (let r = first(n0 - y); r <= last(n1 - y); r++) for (let c = first(e0 - x); c <= last(e1 - x); c++) if (a[r * 100 + c]) return true;
      return false;
    },
    each: (fn) => a.forEach((v, i) => { if (v) fn(x + (i % 100 + 0.5) * S, y + (Math.floor(i / 100) + 0.5) * S); }),
  };
}

export function nearest(sheets, e, n, reach) {
  let best = null;
  for (const s of sheets) s.each(e - reach, n - reach, e + reach, n + reach, (te, tn, h, r) => {
    const d = Math.hypot(te - e, tn - n), score = Math.max(0, d - r) * 100 + d;
    if (d <= Math.max(reach, r) && (!best || score < best.score)) best = { e: te, n: tn, h, r, d, score };
  });
  return best;
}

export function createTreetops(api) {
  const kept = new Map(), blanks = new Map();
  let stamps = new Map();
  function read(all, key, what, make) {
    if (!stamps.has(key)) return null;
    if (!all.has(key)) {
      const p = fetch(`/api/terrain/lidar3d/${what}/${key}.bin`).then(async (r) => {
        if (r.status === 404) return null;
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return make(key, await r.arrayBuffer());
      });
      all.set(key, p);
      p.catch(() => { if (all.get(key) === p) all.delete(key); });
      if (all.size > 40) all.delete(all.keys().next().value);
      return p;
    }
    return all.get(key);
  }
  return {
    async load() {
      const d = await api.get("/api/terrain/lidar3d"), now = new Map((d.sheets || []).map(([x, y, stamp]) => [`${x}_${y}`, String(stamp)]));
      for (const all of [kept, blanks]) for (const k of [...all.keys()]) if (now.get(k) !== stamps.get(k)) all.delete(k);
      stamps = now;
      return stamps;
    },
    sheet: async (key) => read(kept, key, "trees", (k, b) => makeSheet(k, new Float32Array(b))),
    blank: async (key) => read(blanks, key, "blank", (k, b) => makeBlank(k, new Uint8Array(b))),
  };
}
