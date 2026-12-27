// The lake behind a dam, at once (Teren in voda 1.3.0; user 23. 12. 2026: "kako bi to popravil, da bi lahko bolj
// napolnil jez? 4 km je veliko premalo. kako bi optimiziral in pospešil"): no flow is counted, only the still lake at a
// chosen level. Pure numbers, runs in the worker (run.js), node tests it.
//
// From the click the water runs down (teren/fill.js flood); the lake is the one the click lies in, else the first one on
// the way that stands behind a wall, else the largest on the way. A click on the wall itself or just past it (REACH) means the lake beside it. Its cells are then taken from its lowest point up, in
// the order in which rising water reaches them, so the volume and the area of every level are one binary search.
//
// Contract:
//   findLake(g {nx, ny, cell, z, raised: Uint8Array | null}, si, sj) -> null | {cells: Int32Array, conn: Float32Array,
//       top, bottom (m), low, rim, way, wall, cut, outside}   conn[i] = the level at which the water reaches cells[i] (ascending); top = the
//       lowest place of the rim (cell rim); low: the deepest cell; way: m the water ran from the click to it;
//       wall: it stands behind a raised place; cut: the lake comes to the edge of the grid (a larger area is needed); outside:
//       over the edge of the known ground
//   curve(lake, z, cell) -> {volume(level) m³, area(level) m², level(volume)}

import { flood, heap, nearEdge } from "../teren/fill.js";

const MIN_LAKE = 0.5;            // m: a dip less deep is not a lake to fill
const REACH = 60;                // m around the click

const sides = (k, nx, n) => { const i = k % nx; return [i < nx - 1 ? k + 1 : -1, i > 0 ? k - 1 : -1, k + nx < n ? k + nx : -1, k - nx]; };

export function findLake(g, si, sj) {
  const { nx, ny, z, raised } = g, n = nx * ny;
  const i = Math.min(nx - 1, Math.max(0, Math.round(si))), j = Math.min(ny - 1, Math.max(0, Math.round(sj)));
  let start = j * nx + i;
  if (z[start] !== z[start]) return null;
  // unknown ground: the water leaves there (never a wall that holds a lake)
  const outs = [], unknown = new Uint8Array(n);
  for (let k = 0; k < n; k++) if (z[k] === z[k]) for (const q of sides(k, nx, n)) if (q >= 0 && z[q] !== z[q]) { outs.push(k); unknown[k] = 1; break; }
  const { lvl, to } = flood(z, nx, ny, outs);
  if (!(lvl[start] - z[start] > MIN_LAKE)) {
    const r = Math.max(1, Math.round(REACH / g.cell));
    let deep = MIN_LAKE;
    for (let b = Math.max(0, j - r); b <= Math.min(ny - 1, j + r); b++) for (let a = Math.max(0, i - r); a <= Math.min(nx - 1, i + r); a++) {
      const k = b * nx + a;
      if ((a - i) ** 2 + (b - j) ** 2 <= r * r && lvl[k] - z[k] > deep) { deep = lvl[k] - z[k]; start = k; }
    }
  }
  const seen = new Uint8Array(n);
  const lakeAt = (s) => {
    const L = lvl[s], cells = [s];
    let vol = 0, low = s, wall = false, cut = false, outside = false;
    seen[s] = 1;
    for (let p = 0; p < cells.length; p++) {
      const c = cells[p];
      vol += L - z[c];
      if (z[c] < z[low]) low = c;
      const t = to[c];
      if (unknown[c] || (t >= 0 && unknown[t] && to[t] < 0 && Math.abs(z[t] - L) < 1e-3)) outside = true;
      if (!cut && nearEdge(c, nx, ny)) cut = true;
      for (const q of sides(c, nx, n)) {
        if (q < 0) continue;
        if (raised?.[q]) wall = true;
        if (seen[q] || Math.abs(lvl[q] - L) > 1e-3 || !(L - z[q] > 0)) continue;
        seen[q] = 1; cells.push(q);
      }
    }
    return { cells, vol, low, wall, cut, outside, top: L };
  };
  let best = null, way = 0;
  for (let k = start, first = true; k >= 0; k = to[k], first = false, way += g.cell) {
    if (seen[k] || !(lvl[k] - z[k] > 0.05)) continue;
    const l = lakeAt(k);
    l.way = way;
    if (l.top - z[l.low] < MIN_LAKE) continue;
    if (first || l.wall) { best = l; break; }
    if (!best || l.vol > best.vol) best = l;
  }
  if (!best) return null;
  // from the lowest point up: the order in which the rising water reaches the cells
  const inLake = new Uint8Array(n), m = best.cells.length, cells = new Int32Array(m), conn = new Float32Array(m);
  for (const k of best.cells) inLake[k] = 1;
  const H = heap(1024);
  let c = 0;
  H.push(z[best.low], best.low); inLake[best.low] = 0;
  while (H.size) {
    const k = H.pop(), h = H.top;
    cells[c] = k; conn[c++] = h;
    for (const q of sides(k, nx, n)) if (q >= 0 && inLake[q]) { inLake[q] = 0; H.push(Math.max(h, z[q]), q); }
  }
  let rim = best.low;                                      // where more water would run over
  while (to[rim] >= 0 && lvl[to[rim]] > best.top - 1e-3) rim = to[rim];
  return { cells, conn, top: best.top, bottom: z[best.low], low: best.low, rim, way: best.way, wall: best.wall, cut: best.cut, outside: best.outside };
}

export function curve(lake, z, cell) {
  const { cells, conn, top, bottom } = lake, m = cells.length, sum = new Float64Array(m + 1), A = cell * cell;
  for (let i = 0; i < m; i++) sum[i + 1] = sum[i] + z[cells[i]];
  const count = (L) => { let a = 0, b = m; while (a < b) { const c = (a + b) >> 1; if (conn[c] < L) a = c + 1; else b = c; } return a; };
  const volume = (L) => { const c = count(L); return Math.max(0, (L * c - sum[c]) * A); };
  return {
    volume, area: (L) => count(L) * A,
    level(v) { let a = bottom, b = top; for (let i = 0; i < 40; i++) { const c = (a + b) / 2; if (volume(c) < v) a = c; else b = c; } return b; },
  };
}
