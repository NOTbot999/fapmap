// The numbers of »Nevarna pobočja« (pure; run in worker.js and by tests/test_pobocja.py). A grid is n·n cells of sp metres, row 0 = north,
// h = Float32Array of heights (NaN = not known). All three answers are for learning: they know the shape of the ground only.
//
//   slopes(h, n, sp) -> Float32Array degrees (Horn, 3×3 cells; NaN at the edge and by unknown ground)
//   seen(h, n, sp) -> Uint8Array 1 = the slope is known
//   avalanche(h, n, sp) -> {cls, reach}     cls 1: 30–35°, 2: 35–40°, 3: 40–45°, 4: steeper (not painted, but a tour there crosses it and snow can come from it), 0 otherwise; reach: 1 = lies below such a slope
//   rocks(h, n, sp, careful) -> {cls}       3: steep wall where stones can start, 1: ground a falling stone could reach
//   erosion(h, n, sp, cover) -> {cls}       1..3 little … much, for water running over the ground; cover = land classes (landcover/classes)
//   reach(h, n, sp, src, deg) -> Uint8Array the energy line (»Fahrböschung«): a cell is reached when it can be come to from a source over ground
//                                           that lies under a line falling deg from it
//   sections(line [[E, N]…], box {e0, n1, sp, n}, cls, below, known) -> {parts: [{kind: "cross" | "below", m, from, to, pts, E, N}], on (it comes into the
//                                           square), out, blind (metres not looked at: outside the square, no heights)}
//   spread(classes, n, m) -> the classes of the middle square in a grid of n·n cells (0 in the margin)
//   crop(array, n, m) -> the array without m cells on each side

export const RUN = { snow: 23, rock: 32, rockCareful: 28 };
export const WALL = { usual: 50, careful: 45 };
const RAD = Math.PI / 180;

// where the slope can be told: beside unknown ground it cannot, though the height is known
export const seen = (h, n, sp) => Uint8Array.from(slopes(h, n, sp), (v) => +(v === v));

export function slopes(h, n, sp) {
  const out = new Float32Array(n * n).fill(NaN);
  for (let r = 1; r < n - 1; r++) for (let c = 1; c < n - 1; c++) {
    const i = r * n + c, a = h[i - n - 1], b = h[i - n], d = h[i - n + 1], e = h[i - 1], f = h[i + 1], g = h[i + n - 1], j = h[i + n], k = h[i + n + 1];
    out[i] = Math.atan(Math.hypot((d + 2 * f + k - a - 2 * e - g) / (8 * sp), (g + 2 * j + k - a - 2 * b - d) / (8 * sp))) / RAD;
  }
  return out;
}

export function reach(h, n, sp, src, deg) {
  const tan = Math.tan(deg * RAD) * sp, best = new Float32Array(n * n).fill(-Infinity), from = new Int32Array(n * n).fill(-1), waits = new Uint8Array(n * n);
  let now = [], out = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) if (src[i] && h[i] === h[i]) { best[i] = h[i]; from[i] = i; now.push(i); }
  while (now.length) {
    const next = [];
    for (const i of now) {
      waits[i] = 0;
      const s = from[i], sr = (s / n) | 0, sc = s % n, r = (i / n) | 0, c = i % n;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr, cc = c + dc, j = rr * n + cc;
        if ((!dr && !dc) || rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
        const e = h[s] - tan * Math.hypot(rr - sr, cc - sc);
        if (!(e > h[j]) || e <= best[j] + 0.01) continue;
        best[j] = e; from[j] = s;
        if (!waits[j]) { waits[j] = 1; next.push(j); }
      }
    }
    now = next;
  }
  for (let i = 0; i < n * n; i++) out[i] = from[i] >= 0 ? 1 : 0;
  return out;
}

export function avalanche(h, n, sp) {
  const s = slopes(h, n, sp), cls = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) if (s[i] >= 30) cls[i] = s[i] < 35 ? 1 : s[i] < 40 ? 2 : s[i] <= 45 ? 3 : 4;
  // a single steep cell (a road bank, a stream's edge) is no avalanche slope to run from: it needs neighbours, 7 of 9
  const src = new Uint8Array(n * n);
  for (let r = 1; r < n - 1; r++) for (let c = 1; c < n - 1; c++) {
    let k = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (cls[(r + dr) * n + c + dc]) k++;
    if (cls[r * n + c] && k >= 7) src[r * n + c] = 1;
  }
  const below = reach(h, n, sp, src, RUN.snow);
  for (let i = 0; i < n * n; i++) if (cls[i]) below[i] = 0;
  return { cls, reach: below };
}

export function rocks(h, n, sp, careful = false) {
  const s = slopes(h, n, sp), src = new Uint8Array(n * n), cls = new Uint8Array(n * n), wall = careful ? WALL.careful : WALL.usual;
  for (let i = 0; i < n * n; i++) if (s[i] >= wall) src[i] = 1;
  const r = reach(h, n, sp, src, careful ? RUN.rockCareful : RUN.rock);
  for (let i = 0; i < n * n; i++) cls[i] = src[i] ? 3 : r[i];
  return { cls };
}

// ------------------------------------------------------------------ water that takes the soil
// hollows are filled to their rim (Barnes' priority flood) so that the water finds its way; then each cell gives its water to the steepest neighbour
export function flow(h, n) {
  const f = Float64Array.from(h), N = n * n, seen = new Uint8Array(N), to = new Int32Array(N).fill(-1), heap = new Int32Array(N), order = new Int32Array(N);
  let size = 0, m = 0;
  const push = (i) => { let k = size++; while (k > 0) { const p = (k - 1) >> 1; if (f[heap[p]] <= f[i]) break; heap[k] = heap[p]; k = p; } heap[k] = i; };
  const pop = () => { const top = heap[0], last = heap[--size]; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= size) break; if (c + 1 < size && f[heap[c + 1]] < f[heap[c]]) c++; if (f[heap[c]] >= f[last]) break; heap[k] = heap[c]; k = c; } if (size) heap[k] = last; return top; };
  const edge = (i) => { if (!seen[i] && f[i] === f[i]) { seen[i] = 1; push(i); } };
  for (let i = 0; i < N; i++) {
    if (f[i] !== f[i]) continue;
    const r = (i / n) | 0, c = i % n;
    if (!r || !c || r === n - 1 || c === n - 1 || f[i - 1] !== f[i - 1] || f[i + 1] !== f[i + 1] || f[i - n] !== f[i - n] || f[i + n] !== f[i + n]) edge(i);
  }
  while (size) {
    const i = pop(), r = (i / n) | 0, c = i % n;
    order[m++] = i;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr, cc = c + dc, j = rr * n + cc;
      if (rr < 0 || cc < 0 || rr >= n || cc >= n || seen[j] || f[j] !== f[j]) continue;
      seen[j] = 1;
      if (f[j] <= f[i]) f[j] = f[i] + 1e-5;
      push(j);
    }
  }
  const area = new Float32Array(N).fill(1);
  for (let k = m - 1; k >= 0; k--) {
    const i = order[k], r = (i / n) | 0, c = i % n;
    let best = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr, cc = c + dc, j = rr * n + cc;
      if ((!dr && !dc) || rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
      const g = (f[i] - f[j]) / (dr && dc ? Math.SQRT2 : 1);
      if (g > best) { best = g; to[i] = j; }
    }
    if (to[i] >= 0) area[to[i]] += area[i];
  }
  return { area, to };
}

// slope length and steepness (RUSLE: Moore & Burch) times how well the ground is covered; no rain, no kind of soil: only a comparison inside the picture
const COVER = [0, 0.01, 0.2, 0.002, 0, 0];                          // unknown (rock, abroad), meadow, field, forest, water, asphalt
export const STEPS = [0.05, 0.15, 0.4];
export function erosion(h, n, sp, cover) {
  const s = slopes(h, n, sp), { area } = flow(h, n), cls = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) {
    if (!(s[i] < 45)) continue;                                      // a rock wall has no soil
    const len = area[i] * sp;                                        // m² of ground above for a metre of width
    if (len > 3000) continue;                                        // a gully or a stream, not a slope
    const v = 1.4 * (Math.min(300, len) / 22.13) ** 0.4 * (Math.sin(s[i] * RAD) / 0.0896) ** 1.3 * (COVER[cover[i]] ?? 0);
    cls[i] = v >= STEPS[2] ? 3 : v >= STEPS[1] ? 2 : v >= STEPS[0] ? 1 : 0;
  }
  return { cls };
}

// ------------------------------------------------------------------ the tour
// Every 5 m is looked at. Pieces that change every few metres are one section, and it »crosses« when any of them does.
// the line without what was not recorded
export const runs = (line) => line.reduce((out, p, i) => { if (!i || p[2]) out.push([]); out.at(-1).push([p[0], p[1]]); return out; }, []);

export function sections(line, box, cls, below, known) {
  const pts = [], parts = [];
  let at = 0, out = 0, blind = 0, on = 0, last = null, run = 0;
  for (let i = 1; i < line.length; i++) {
    const [x, y] = line[i - 1], [X, Y, gap] = line[i];
    if (i === 1 && gap) pts.push([x, y, 0, 0]);
    if (gap) { pts.push([X, Y, at, ++run]); continue; }
    const l = Math.hypot(X - x, Y - y), k = Math.max(1, Math.ceil(l / 5));
    for (let j = i === 1 ? 0 : 1; j <= k; j++) pts.push([x + (X - x) * j / k, y + (Y - y) * j / k, at + l * j / k, run]);
    at += l;
  }
  for (const [E, N, d, r0] of pts) {
    const c = Math.floor((E - box.e0) / box.sp), r = Math.floor((box.n1 - N) / box.sp), i = r * box.n + c, step = d - (last ?? d);
    last = d;
    if (c < 0 || r < 0 || c >= box.n || r >= box.n) { out += step; continue; }
    on++;
    if (!known[i] && !below[i]) { blind += step; continue; }
    const kind = cls[i] ? "cross" : below[i] ? "below" : null, p = parts.at(-1);
    if (!kind) continue;
    if (p && p.kind === kind && p.run === r0 && d - p.to < 15) { p.to = d; p.pts.push([E, N]); } else parts.push({ kind, run: r0, from: d, to: d, pts: [[E, N]] });
  }
  for (let i = 1; i < parts.length; i++) {
    const a = parts[i - 1], b = parts[i];
    if (a.run !== b.run || b.from - a.to >= 15 || (a.to - a.from >= 15 && b.to - b.from >= 15)) continue;
    parts.splice(--i, 2, { kind: a.kind === "cross" || b.kind === "cross" ? "cross" : "below", run: a.run, from: a.from, to: b.to, pts: [...a.pts, ...b.pts] });
  }
  return { on: on > 0, out, blind, parts: parts.map((s) => { const [E, N] = s.pts[s.pts.length >> 1]; return { ...s, m: Math.max(5, s.to - s.from), E, N }; }) };
}

// the land classes of the middle square laid into the grid with its margin (there only the water that comes in is needed, not the class)
export function spread(a, n, m) {
  const k = n - 2 * m, out = new Uint8Array(n * n);
  for (let r = 0; r < k; r++) out.set(a.subarray(r * k, (r + 1) * k), (r + m) * n + m);
  return out;
}

// the middle of a grid counted with a margin (slopes just outside the square reach into it)
export function crop(a, n, m) {
  const k = n - 2 * m, out = new a.constructor(k * k);
  for (let r = 0; r < k; r++) out.set(a.subarray((r + m) * n + m, (r + m) * n + m + k), r * k);
  return out;
}
