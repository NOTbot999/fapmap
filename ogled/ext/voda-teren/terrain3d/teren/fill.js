// The water of the mod »Peskovnik« (tab 🏖 Teren): the dips that the CHANGES of the terrain make, filled to their lowest
// rim. Pure numbers (heights come in as functions), so node tests it.
//
// Only what the change made is filled (user 23. 12. 2026: "te modre lise … voda ki se ustavi in se sama generira ob
// postavitvi zida"): until then every natural dip in one box around all changes was filled too, on a very coarse grid,
// so blue squares lay kilometres away from the wall. Now, for each place that was changed (clusters of edits.js):
//   - the ground is read twice, without and with the changes; both are flooded from the edge of a window, lowest first
//     ("priority flood"): a cell's level is the lowest rim between it and the edge
//   - water stays where the level rose (behind a wall), whole lake with it, and in what was dug (up to the first place
//     the water finds a way out to the ground as it was); a natural dip the change did not raise stays dry
//   - the window is made larger until that makes the water no larger (a dam's lake reaches far upstream, and a window that
//     ends in the rising valley lets the water out there)
//   - a wall thinner than a cell still holds: a cell takes the top of the wall that crosses it, and water goes only to
//     the 4 side neighbours, never between two corners of a wall
// Still water: no flow, no time.
//
// Contract:
//   flood(z, nx, ny, outlets = null) -> {lvl, to}   NaN = unknown ground (nothing flows there); outlets: more cells the
//       water leaves at; to = the cell the water goes to, -1 = out
//   raiseCells(g, at(E, N, d) -> m, each) -> g   puts the changes on a grid {E0, N0, cell, nx, ny, z}: g.z of a changed cell (at = the
//       height there with the change d), g.tops: Map(cell -> [E, N]) = where the highest changed point of a raised cell is (the wall's
//       top); a raised cell never goes under what is there already (the bank of a road, g.tops given before the call)
//   layered(natural, layers) -> (E, N) -> m     the ground with edit layers of mods (terrainEdits) on it, counted at that very place
//   fillChanged(natural(E, N) -> m | null, edits {clusters(), delta(E, N), each(fn, bbox)}, {maxSide, others, level})
//       -> {lakes: [{g, lvl, mask, area, volume, cut}], area (m²), volume (m³)}   mask: 1 = under water;
//          cut: still reaching the edge of the largest window; others: the edit layers of other mods, which lie on the natural ground (a dam)
//   const P = createPonds(edits)      the same water, but a place is counted again only when something changed at it (a stroke anywhere
//       counted all of them: 10 walls, 2,4 s with the picture standing still)
//       P.changed(bbox, wide) -> bool   the ground changed there (wide: by another mod; true when a place looks that far)
//       P.count(natural, options) -> an iterator: each next() is a piece of the work, the last one gives {done, value: as fillChanged}
//       level(E, N) = how fine the ground known there is (0 = 1 m …): a place counted on a coarser one is counted again
//   withoutLakes(w, places [{E, N}]) -> w     the lakes at these places are another tool's (gladina/owned.js): not drawn, not counted
//   naturalOf(tiles, fallback) -> natural(E, N): the heights of a TileStore without the changes of mods

export const MAX_SIDE = 400;                 // cells across a window
export const MAX_WINDOW = 12000;             // m: the largest window
export const MIN_DEPTH = 0.05;
const WALL = 1;                              // m: raised this much, it may hold a lake
const RISE = 0.1;                            // m: a level this much higher is water the change made

export function heap(cap) {
  let key = new Float64Array(cap), val = new Int32Array(cap), n = 0;
  return {
    get size() { return n; },
    top: 0,
    push(k, v) {
      if (n === key.length) { const a = new Float64Array(n * 2), b = new Int32Array(n * 2); a.set(key); b.set(val); key = a; val = b; }
      let i = n++;
      while (i) { const p = (i - 1) >> 1; if (key[p] <= k) break; key[i] = key[p]; val[i] = val[p]; i = p; }
      key[i] = k; val[i] = v;
    },
    pop() {                                  // -> the cell; its key is left in .top
      const v0 = val[0]; this.top = key[0];
      const k = key[--n], v = val[n];
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = -1, mk = k;
        if (l < n && key[l] < mk) { m = l; mk = key[l]; }
        if (r < n && key[r] < mk) m = r;
        if (m < 0) break;
        key[i] = key[m]; val[i] = val[m]; i = m;
      }
      key[i] = k; val[i] = v;
      return v0;
    },
  };
}

export function flood(z, nx, ny, outlets = null) {
  const n = nx * ny, lvl = new Float32Array(n), to = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  const H = heap(4 * (nx + ny) + 64);
  const start = (k) => { if (!done[k] && z[k] === z[k]) { done[k] = 1; lvl[k] = z[k]; H.push(z[k], k); } };
  for (let i = 0; i < nx; i++) { start(i); start((ny - 1) * nx + i); }
  for (let j = 0; j < ny; j++) { start(j * nx); start(j * nx + nx - 1); }
  if (outlets) for (const k of outlets) start(k);
  while (H.size) {
    const c = H.pop(), hz = H.top, i = c % nx;
    for (let s = 0; s < 4; s++) {
      if ((s === 0 && i === nx - 1) || (s === 1 && i === 0)) continue;
      const q = s === 0 ? c + 1 : s === 1 ? c - 1 : s === 2 ? c + nx : c - nx;
      if (q < 0 || q >= n || done[q] || z[q] !== z[q]) continue;
      done[q] = 1;
      lvl[q] = z[q] > hz ? z[q] : hz;
      to[q] = c;
      H.push(lvl[q], q);
    }
  }
  for (let k = 0; k < n; k++) if (!done[k]) lvl[k] = z[k];      // shut in by unknown ground: no water
  return { lvl, to };
}

// the lakes of a flooded grid: [[cells]], each one level and joined over its sides
export function lakesOf(z, lvl, nx, ny, minDepth = MIN_DEPTH) {
  const n = nx * ny, seen = new Uint8Array(n), out = [];
  for (let s = 0; s < n; s++) {
    if (seen[s] || !(lvl[s] - z[s] > minDepth)) continue;
    const L = lvl[s], cells = [s];
    seen[s] = 1;
    for (let p = 0; p < cells.length; p++) {
      const c = cells[p], i = c % nx;
      for (const q of [i < nx - 1 ? c + 1 : -1, i > 0 ? c - 1 : -1, c + nx, c - nx]) {
        if (q < 0 || q >= n || seen[q] || Math.abs(lvl[q] - L) > 1e-3 || !(lvl[q] - z[q] > 0)) continue;
        seen[q] = 1; cells.push(q);
      }
    }
    out.push(cells);
  }
  return out;
}

// a lake this close to the edge of its grid may run out over it (the ground beyond is not known): look further
export function nearEdge(k, nx, ny) {
  const i = k % nx, j = (k / nx) | 0, m = Math.max(3, Math.round(0.06 * nx));
  return i < m || j < m || i >= nx - m || j >= ny - m;
}

const meets = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

export function layered(natural, layers) {
  const on = layers.filter((l) => l.bbox), t = { E0: 0, N1: 0, sp: 1, n: 1, k: 0, h: new Float32Array(1) };
  if (!on.length) return natural;
  return (E, N) => {
    const v = natural(E, N);
    if (!Number.isFinite(v)) return v;
    t.E0 = E; t.N1 = N; t.h[0] = v;
    for (const { bbox: b, apply } of on) if (E >= b[0] && E <= b[2] && N >= b[1] && N <= b[3]) apply(t);
    return t.h[0];
  };
}

export function raiseCells(g, at, each) {
  const { E0, N0, cell, nx, ny, z } = g, low = new Map(), high = new Map();
  g.tops ||= new Map();
  each((E, N, d) => {
    const i = Math.round((E - E0) / cell), j = Math.round((N - N0) / cell);
    if (i < 0 || j < 0 || i >= nx || j >= ny) return;
    const v = at(E, N, d), k = j * nx + i;
    if (!Number.isFinite(v)) return;
    if (d > 0) {
      if (!(v <= high.get(k))) { high.set(k, v); g.tops.set(k, [E, N]); }
      if (!(z[k] >= v)) z[k] = v;
    } else low.set(k, Math.min(low.get(k) ?? Infinity, v));
  }, [E0 - cell, N0 - cell, E0 + nx * cell, N0 + ny * cell]);
  for (const [k, v] of low) if (!g.tops.has(k)) z[k] = v;
  g.low = low;
  return g;
}

// edit layers on a square grid; its rows go north, those of a tile south
function putLayers({ E0, N0, cell, nx: n, z }, layers) {
  const side = (n - 1) * cell, on = layers.filter((l) => l.bbox && meets(l.bbox, [E0, N0, E0 + side, N0 + side]));
  if (!on.length) return;
  const h = new Float32Array(n * n);
  for (let j = 0; j < n; j++) h.set(z.subarray(j * n, (j + 1) * n), (n - 1 - j) * n);
  for (const l of on) l.apply({ E0, N1: N0 + side, sp: cell, n, h, k: Math.max(0, Math.round(Math.log2(cell))) });
  for (let j = 0; j < n; j++) z.set(h.subarray((n - 1 - j) * n, (n - j) * n), j * n);
}

function windowOf(natural, edits, box, side, others) {
  const cE = (box[0] + box[2]) / 2, cN = (box[1] + box[3]) / 2, cell = Math.max(2, Math.ceil(side / MAX_SIDE));
  const n = Math.max(3, Math.round(side / cell) + 1);
  const E0 = Math.round((cE - side / 2) / cell) * cell, N0 = Math.round((cN - side / 2) / cell) * cell;
  const z0 = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const v = natural(E0 + i * cell, N0 + j * cell); z0[j * n + i] = Number.isFinite(v) ? v : NaN; }
  putLayers({ E0, N0, cell, nx: n, z: z0 }, others);
  const ground = layered(natural, others);
  const g = raiseCells({ E0, N0, cell, nx: n, ny: n, z: z0.slice() }, (E, N, d) => { const v = ground(E, N); return Number.isFinite(v) ? v + d : NaN; }, edits.each);
  return { g, z0 };
}

// the water the changes make in one window -> {g, lvl, mask, cut} or null
function* lakesIn(natural, edits, box, side, others) {
  const { g, z0 } = windowOf(natural, edits, box, side, others), { nx, ny, z } = g, n = nx * ny;
  yield;
  const was = flood(z0, nx, ny).lvl;
  yield;
  const now = flood(z, nx, ny);
  yield;
  const mask = new Uint8Array(n), lvl = new Float32Array(n);
  // water that a wall holds or a pit takes always touches it: what lies elsewhere in the window belongs to another changed place, which is counted for itself
  const i0 = (box[0] - g.E0) / g.cell - 2, i1 = (box[2] - g.E0) / g.cell + 2, j0 = (box[1] - g.N0) / g.cell - 2, j1 = (box[3] - g.N0) / g.cell + 2;
  const its = (k) => { const i = k % nx, j = (k / nx) | 0; return i >= i0 && i <= i1 && j >= j0 && j <= j1; };
  let any = false, cut = false;
  const keep = (cells, f) => {
    for (const k of cells) { mask[k] = 1; lvl[k] = f.lvl[k]; }
    any = true;
    cut ||= cells.some((k) => nearEdge(k, nx, ny));
  };
  for (const cells of lakesOf(z, now.lvl, nx, ny)) if (cells.some((k) => now.lvl[k] > was[k] + RISE && was[k] === was[k]) && cells.some(its)) keep(cells, now);
  // what was dug: the natural dips around it let their water out (at their lowest place that was not dug)
  const dug = [...g.low.keys()].filter((k) => its(k) && !g.tops.has(k) && z[k] < z0[k] - MIN_DEPTH && !mask[k]);
  if (dug.length) {
    yield;
    const outs = [];
    for (const cells of lakesOf(z0, was, nx, ny)) {
      let b = -1;
      for (const k of cells) if (!g.low.has(k) && !g.tops.has(k) && (b < 0 || z0[k] < z0[b])) b = k;
      if (b >= 0) outs.push(b);
    }
    const f = flood(z, nx, ny, outs), is = new Set(dug);
    for (const cells of lakesOf(z, f.lvl, nx, ny)) if (cells.some((k) => is.has(k)) && !cells.some((k) => mask[k])) keep(cells, f);
  }
  let volume = 0;
  if (any) for (let k = 0; k < n; k++) if (mask[k]) volume += (lvl[k] - z[k]) * g.cell * g.cell;
  return any ? { g, lvl, mask, cut, volume } : null;
}

// the water of one changed place -> {w: lakesIn | null, reach: the place with its water, win: the largest window looked at}
function* placeOf(natural, edits, box, maxSide, others) {
  let high = false;
  edits.each((E, N, d) => { if (d >= WALL) high = true; }, box);
  const size = Math.max(box[2] - box[0], box[3] - box[1]);
  let side = Math.min(maxSide, size + 2 * Math.max(60, 0.5 * size)), w = yield* lakesIn(natural, edits, box, side, others);
  while (side < maxSide) {
    side = Math.min(maxSide, side * 2);
    yield;
    const far = yield* lakesIn(natural, edits, box, side, others);
    if (w && (!far || (!w.cut && far.volume < w.volume * 1.1 + 50))) break;
    w = far;
    if (!w && !high) break;                     // a low bump; behind a real wall on flat ground the lake starts far away
  }
  const reach = box.slice(), cE = (box[0] + box[2]) / 2, cN = (box[1] + box[3]) / 2;
  if (w) {
    const { g, mask } = w, m = 2 * g.cell;       // with its shore: a stroke there may let the water out
    for (let k = 0; k < mask.length; k++) {
      if (!mask[k]) continue;
      const E = g.E0 + (k % g.nx) * g.cell, N = g.N0 + ((k / g.nx) | 0) * g.cell;
      if (E - m < reach[0]) reach[0] = E - m; if (E + m > reach[2]) reach[2] = E + m;
      if (N - m < reach[1]) reach[1] = N - m; if (N + m > reach[3]) reach[3] = N + m;
    }
  }
  return { w, reach, win: [cE - side / 2, cN - side / 2, cE + side / 2, cN + side / 2] };
}

export function createPonds(edits) {
  const places = new Map();                    // "e0,n0,e1,n1" of a changed place -> placeOf(…) with `at`, the change it knows of, and `level`
  let now = 0, log = [];                       // changes of the ground: [{box, wide, at}]
  const stale = (p) => log.some((x) => x.at > p.at && meets(x.box, x.wide ? p.win : p.reach));
  function* count(natural, { maxSide = MAX_WINDOW, others = [], level = () => 0 } = {}) {
    const boxes = edits.clusters().map((b) => [b.join(), b]), here = new Set(boxes.map(([k]) => k)), fine = (b) => level((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) ?? 9;
    for (const [k, p] of places) if (!here.has(k)) { places.delete(k); log.push({ box: p.reach, at: now }); }      // undone, or a part of a larger place now
    // the water of a counted place, before and after, may meet that of a neighbour: then the neighbour is counted too (once: it knows of the change then)
    for (let again = true; again;) {
      again = false;
      for (const [k, box] of boxes) {
        const old = places.get(k), at = now, f = fine(box);
        if (old && !stale(old) && f >= old.level) continue;
        const p = { ...(yield* placeOf(natural, edits, box, maxSide, others)), at, level: f };
        yield;
        places.set(k, p);
        for (const q of [old, p]) if (q) log.push({ box: q.reach, at });
        again = true;
      }
    }
    for (const p of places.values()) p.at = now;
    log = [];
    return together(boxes.map(([k]) => places.get(k).w));
  }
  return {
    count,
    changed(box, wide = false) {
      if (!box) return false;
      const l = log[log.length - 1], one = l && !l.wide === !wide && meets(l.box, box);             // the dabs of a stroke are one change
      if (one) log.pop();
      log.push({ box: one ? [Math.min(l.box[0], box[0]), Math.min(l.box[1], box[1]), Math.max(l.box[2], box[2]), Math.max(l.box[3], box[3])] : box, wide, at: ++now });
      return [...places.values()].some((p) => meets(box, wide ? p.win : p.reach));
    },
  };
}

export function fillChanged(natural, edits, options) {
  const it = createPonds(edits).count(natural, options);
  for (;;) { const { done, value } = it.next(); if (done) return value; }
}

function together(waters) {
  const lakes = [];
  let area = 0, volume = 0;
  for (const w of waters) {
    if (!w) continue;
    const { g, lvl } = w, mask = w.mask.slice(), A = g.cell * g.cell;      // its own copy: the kept water of the place stays whole
    // a large window may reach into the water of another place: every lake is drawn and counted once
    for (const o of lakes) {
      for (let k = 0; k < mask.length; k++) {
        if (!mask[k]) continue;
        const i = Math.round((g.E0 + (k % g.nx) * g.cell - o.g.E0) / o.g.cell), j = Math.round((g.N0 + ((k / g.nx) | 0) * g.cell - o.g.N0) / o.g.cell);
        if (i >= 0 && j >= 0 && i < o.g.nx && j < o.g.ny && o.mask[j * o.g.nx + i]) mask[k] = 0;
      }
    }
    let n = 0, v = 0;
    for (let k = 0; k < mask.length; k++) if (mask[k]) { n++; v += lvl[k] - g.z[k]; }
    if (!n) continue;
    lakes.push({ g, lvl, mask, whole: w.mask, area: n * A, volume: v * A, cut: w.cut });
    area += n * A; volume += v * A;
  }
  return { lakes, area, volume };
}

export function withoutLakes(w, places) {
  for (const l of w.lakes) {
    // looked for in the whole water of the place: of a lake that two walls hold, the second place has only slivers left (together), and none of them is near the low point
    const { g, mask, lvl } = l, A = g.cell * g.cell, all = (l.whole || mask).slice();
    for (const p of places) {
      const i = Math.round((p.E - g.E0) / g.cell), j = Math.round((p.N - g.N0) / g.cell);
      if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) continue;
      let s = -1;                                            // the grids differ: the nearest wet cell close by
      for (let b = Math.max(0, j - 2); b <= Math.min(g.ny - 1, j + 2) && s < 0; b++) for (let a = Math.max(0, i - 2); a <= Math.min(g.nx - 1, i + 2); a++) if (all[b * g.nx + a]) { s = b * g.nx + a; break; }
      if (s < 0) continue;
      const cells = [s];
      let n = 0, v = 0;
      all[s] = 0;
      for (let q = 0; q < cells.length; q++) {
        const c = cells[q], x = c % g.nx;
        if (mask[c]) { mask[c] = 0; n++; v += lvl[c] - g.z[c]; }
        for (const o of [x < g.nx - 1 ? c + 1 : -1, x > 0 ? c - 1 : -1, c + g.nx, c - g.nx]) if (o >= 0 && all[o]) { all[o] = 0; cells.push(o); }
      }
      l.area -= n * A; l.volume -= v * A; w.area -= n * A; w.volume -= v * A;
    }
  }
  w.lakes = w.lakes.filter((l) => l.area > 0.5);
  return w;
}

export function naturalOf(tiles, fallback) {
  if (!tiles?.tiles?.get) return fallback;
  // the finest level that is here, remembered for the square kilometre of the last point (most points are neighbours)
  let kmE = NaN, kmN = NaN, first = 0, last = null;
  return (E, N) => {
    const e = Math.floor(E / 1000), m = Math.floor(N / 1000);
    if (e !== kmE || m !== kmN) { kmE = e; kmN = m; first = 0; last = null; }
    for (let k = first; k <= 5; k++) {
      const T = 1000 * 2 ** k, x = Math.floor(E / T), y = Math.floor(N / T);
      const t = last && k === first ? last : tiles.tiles.get(`${k}/${x}_${y}`);
      if (t?.state !== "ready") continue;
      if (!last) { last = t; first = k; }
      const h = t.h0 || t.h, n = t.n, sp = 2 ** k, c = (E - x * T) / sp, r = ((y + 1) * T - N) / sp;
      const c0 = Math.min(n - 2, Math.floor(c)), r0 = Math.min(n - 2, Math.floor(r)), fc = c - c0, fr = r - r0;
      const v = h[r0 * n + c0] * (1 - fc) * (1 - fr) + h[r0 * n + c0 + 1] * fc * (1 - fr)
        + h[(r0 + 1) * n + c0] * (1 - fc) * fr + h[(r0 + 1) * n + c0 + 1] * fc * fr;
      if (Number.isFinite(v)) return v;
    }
    return null;
  };
}
