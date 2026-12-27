// The changes of the mod »Peskovnik« (user's idea 20. 12. 2026: "teren lahko po svoje dvigaš, spuščaš, ravnaš (čopič,
// razveljavi), voda se izračuna iz spremenjenega terena"): a grid of height changes over the lidar, never the lidar
// itself. Pure numbers (the ground comes from heightAt), so node tests it.
//
// The changes are kept on a CELL m grid in CHUNK × CHUNK pieces (only where something was changed). The 3D view gets
// them as an edit layer (web/terrain3d/tiles.js terrainEdits): every height node of the terrain inside the changed
// area gets the change at its place (bilinear between grid nodes).
//
// Brushes (a soft round brush: full in the middle, nothing at the rim):
//   raise / lower   by `amount` metres in the middle;  flatten   towards `level` (the height where the stroke began);
//   smooth          towards the mean of the ground around each point (bumps and pits go).
//   shape "hard" (2026-12-21): full up to 85 % of the radius, a short soft rim (walls of a pit, a step), else "soft".
//   flatten with a fixed `level` (m above sea level, chosen by the user) is the brush "Nastavi višino".
// Point tools (2026-12-21, user: "orodje za lažje postavljanje sten"), one stroke each, on a polyline / polygon:
//   wall    a wall along the line: `width` m wide, `height` m above the ground (follows it) or, with `flat`, a level
//           top at the highest ground under the line + height; `slope` m of side slope (0: as steep as the 2 m grid
//           can be). Only raises (a wall over a hill stays the hill where it is higher).
//   trench  the same, downwards: `height` m deep (flat: a level floor at the lowest ground under the line − height)
//   pad     the closed polygon of the points to one level (`level`, or the mean ground at the points), with `slope`
//           m of soft edge around it (a building site, a car park, a dam's top)
//
// Contract:
//   CELL, CHUNK, MAX_CHUNKS
//   const X = createEdits()
//   X.delta(E, N) -> m                   the change at a place (0 where nothing was changed)
//   X.bbox() -> [e0, n0, e1, n1] | null  the changed area
//   X.apply(tile)                        tile = {E0, N1, sp, n, h} (tiles.js): adds the changes to the nodes in the area
//   X.begin(); X.brush(op, {E, N, r, amount, level}, heightAt) -> bbox | null; X.end()   one stroke (undo step)
//   X.shapeTool(op, points [{E, N}], {width, height, slope, flat, level}, heightAt) -> bbox | null   (call inside
//          begin() / end() like a brush; op "wall" | "trench" | "pad")
//   X.undo() -> bbox | null   X.redo() -> bbox | null   (only what the step touched)   X.clear() -> bbox | null   X.canUndo   X.canRedo
//   X.toJSON() -> {format, cell, chunks: {"cx,cy": base64 Float32}}   X.load(json) -> bbox | null
//   X.clusters() -> [[e0, n0, e1, n1]]   the changed places: pieces near each other in one box (fill.js: the water)
//   X.each(fn(E, N, d), bbox = null)     every changed grid node (|d| > 5 cm), only inside bbox when given
//   X.stats() -> {chunks, area (m² changed), min, max (m)}
//   joinEdits(was, mine, stored) -> doc      saved changes of two windows in one (store.js kept): where `mine` differs from `was` (what this
//          window knew as stored) it wins, node by node, everything else is as it is stored now;  was = null: all of `mine` is new

export const CELL = 2;
export const CHUNK = 64;
export const MAX_CHUNKS = 400;          // ~6.5 km² of changes (a stroke over that is refused: the page has to keep it)
const UNDO = 30;

const soft = (t) => (t >= 1 ? 0 : t <= 0 ? 1 : 0.5 + 0.5 * Math.cos(Math.PI * t));
const hard = (t) => (t >= 1 ? 0 : t <= 0.85 ? 1 : soft((t - 0.85) / 0.15));

// the distance from (E, N) to a polyline
function lineDist(E, N, pts) {
  let best = Infinity;
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k], b = pts[k + 1], dx = b.E - a.E, dy = b.N - a.N, L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((E - a.E) * dx + (N - a.N) * dy) / L2)) : 0;
    best = Math.min(best, Math.hypot(E - a.E - t * dx, N - a.N - t * dy));
  }
  if (pts.length === 1) best = Math.hypot(E - pts[0].E, N - pts[0].N);
  return best;
}
function inside(E, N, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.N > N) !== (b.N > N) && E < ((b.E - a.E) * (N - a.N)) / (b.N - a.N) + a.E) c = !c;
  }
  return c;
}

function b64(f32) {
  const u8 = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return typeof btoa === "function" ? btoa(s) : Buffer.from(s, "binary").toString("base64");
}
function unb64(text) {
  const s = typeof atob === "function" ? atob(text) : Buffer.from(text, "base64").toString("binary");
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return new Float32Array(u8.buffer);
}

const DOC = { format: "fapmap-peskovnik", version: 1, cell: CELL, chunk: CHUNK };
const ours = (json) => json?.format === DOC.format && json.cell === CELL && json.chunk === CHUNK && !!json.chunks;

export function joinEdits(was, mine, stored) {
  const A = ours(was) ? was.chunks : {}, B = ours(mine) ? mine.chunks : {}, C = ours(stored) ? stored.chunks : {}, out = {};
  const nodes = (t) => (t ? unb64(t) : new Float32Array(CHUNK * CHUNK));
  for (const k of new Set([...Object.keys(C), ...Object.keys(B), ...Object.keys(A)])) {
    let t = C[k];
    if (B[k] !== A[k]) {                                  // touched here
      if (t === A[k] || !t) t = B[k];
      else {
        const a = nodes(A[k]), b = nodes(B[k]), c = nodes(t);
        for (let q = 0; q < c.length; q++) if (b[q] !== a[q]) c[q] = b[q];
        t = c.some((v) => v !== 0) ? b64(c) : null;
      }
    }
    if (t) out[k] = t;
  }
  return { ...DOC, chunks: out };
}

export function createEdits() {
  const chunks = new Map();             // "cx,cy" -> Float32Array(CHUNK * CHUNK): node (i, j) of the chunk
  let box = null, stroke = null;
  const undo = [], redo = [];

  const node = (i, j) => {
    const cx = Math.floor(i / CHUNK), cy = Math.floor(j / CHUNK), c = chunks.get(`${cx},${cy}`);
    return c ? c[(j - cy * CHUNK) * CHUNK + (i - cx * CHUNK)] : 0;
  };
  let full = false;                     // the last brush or shape did not get all its pieces
  function chunkFor(i, j, make) {
    const cx = Math.floor(i / CHUNK), cy = Math.floor(j / CHUNK), key = `${cx},${cy}`;
    let c = chunks.get(key);
    if (!c && make) {
      if (chunks.size >= MAX_CHUNKS) { full = true; return null; }
      c = new Float32Array(CHUNK * CHUNK);
      chunks.set(key, c);
    }
    if (c && stroke && !stroke.has(key)) stroke.set(key, chunks.has(key) && c.some((v) => v !== 0) ? c.slice() : null);
    return c ? { c, at: (j - cy * CHUNK) * CHUNK + (i - cx * CHUNK) } : null;
  }
  function delta(E, N) {
    if (!box || E < box[0] || E > box[2] || N < box[1] || N > box[3]) return 0;
    const x = E / CELL, y = N / CELL, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    return node(i, j) * (1 - fx) * (1 - fy) + node(i + 1, j) * fx * (1 - fy) + node(i, j + 1) * (1 - fx) * fy + node(i + 1, j + 1) * fx * fy;
  }
  function rebox() {
    box = null;
    for (const [key, c] of chunks) {
      if (!c.some((v) => v !== 0)) { chunks.delete(key); continue; }
      const b = boxOf(key);
      box = box ? [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])] : b;
    }
  }
  // the changes into their pieces -> how many went in (none: no more pieces, MAX_CHUNKS)
  function put(updates) {
    let n = 0;
    for (const [i, j, d] of updates) {
      const at = chunkFor(i, j, true);
      if (at) { at.c[at.at] += d; n++; }
    }
    return n;
  }
  const grow = (b) => { box = box ? [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])] : b.slice(); };

  function brush(op, { E, N, r, amount = 1, level = null, shape = "soft" }, heightAt) {
    full = false;
    const fall = shape === "hard" ? hard : soft;
    r = Math.max(CELL, r);
    const i0 = Math.ceil((E - r) / CELL), i1 = Math.floor((E + r) / CELL), j0 = Math.ceil((N - r) / CELL), j1 = Math.floor((N + r) / CELL);
    const s = Math.max(CELL, r / 5);                       // smoothing: the ground this far around each point
    const updates = [];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const e = i * CELL, n = j * CELL, w = fall(Math.hypot(e - E, n - N) / r);
        if (w <= 0) continue;
        let d = 0;
        if (op === "raise") d = amount * w;
        else if (op === "lower") d = -amount * w;
        else {
          const cur = heightAt(e, n);
          if (!Number.isFinite(cur)) continue;
          if (op === "flatten" && Number.isFinite(level)) d = (level - cur) * w * Math.min(1, amount / 5);
          else if (op === "smooth") {
            let sum = 0, k = 0;
            for (const [a, b] of [[s, 0], [-s, 0], [0, s], [0, -s], [s, s], [-s, s], [s, -s], [-s, -s]]) {
              const g = heightAt(e + a, n + b);
              if (Number.isFinite(g)) { sum += g; k++; }
            }
            if (k) d = (sum / k - cur) * w * Math.min(1, amount / 5);
          }
        }
        if (d) updates.push([i, j, d]);
      }
    }
    if (!updates.length) return null;
    if (!put(updates)) return null;
    const b = [i0 * CELL - CELL, j0 * CELL - CELL, i1 * CELL + CELL, j1 * CELL + CELL];
    grow(b);
    return b;
  }

  function shapeTool(op, pts, { width = 4, height = 3, slope = 0, flat = false, level = null } = {}, heightAt) {
    full = false;
    pts = (pts || []).filter((p) => Number.isFinite(p?.E) && Number.isFinite(p?.N));
    if (!pts.length || (op === "pad" && pts.length < 3)) return null;
    const half = Math.max(CELL / 2, width / 2), sl = Math.max(0, slope), reach = op === "pad" ? sl : half + sl;
    const e0 = Math.min(...pts.map((p) => p.E)) - reach - CELL, e1 = Math.max(...pts.map((p) => p.E)) + reach + CELL;
    const n0 = Math.min(...pts.map((p) => p.N)) - reach - CELL, n1 = Math.max(...pts.map((p) => p.N)) + reach + CELL;
    if (((e1 - e0) * (n1 - n0)) / (CHUNK * CELL) ** 2 > MAX_CHUNKS) return null;
    // the level of a flat top / floor / pad: from the ground along the line (every CELL metres) or the points
    let L = Number.isFinite(level) ? level : null;
    if (L === null && (flat || op === "pad")) {
      const gs = [];
      const along = op === "pad" ? pts : pts.flatMap((a, k) => {
        const b = pts[k + 1];
        if (!b) return [a];
        const n = Math.max(1, Math.ceil(Math.hypot(b.E - a.E, b.N - a.N) / CELL));
        return Array.from({ length: n }, (_, q) => ({ E: a.E + ((b.E - a.E) * q) / n, N: a.N + ((b.N - a.N) * q) / n }));
      });
      for (const p of along) { const g = heightAt(p.E, p.N); if (Number.isFinite(g)) gs.push(g); }
      if (!gs.length) return null;
      L = op === "pad" ? gs.reduce((a, b) => a + b, 0) / gs.length
        : op === "wall" ? Math.max(...gs) + height : Math.min(...gs) - height;
    }
    const i0 = Math.ceil(e0 / CELL), i1 = Math.floor(e1 / CELL), j0 = Math.ceil(n0 / CELL), j1 = Math.floor(n1 / CELL);
    const updates = [];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const e = i * CELL, n = j * CELL;
        let w;
        if (op === "pad") {
          const d = inside(e, n, pts) ? 0 : lineDist(e, n, [...pts, pts[0]]);
          w = d === 0 ? 1 : sl > 0 ? soft(d / sl) : d <= CELL * 0.5 ? 1 : 0;
        } else {
          const d = lineDist(e, n, pts);
          w = d <= half ? 1 : sl > 0 ? soft((d - half) / sl) : 0;
        }
        if (w <= 0) continue;
        const cur = heightAt(e, n);
        if (!Number.isFinite(cur)) continue;
        let dz = 0;
        if (op === "wall") dz = Math.max(0, (flat ? L : cur + height) - cur) * w;
        else if (op === "trench") dz = Math.min(0, (flat ? L : cur - height) - cur) * w;
        else if (op === "pad") dz = (L - cur) * w;
        if (dz) updates.push([i, j, dz]);
      }
    }
    if (!updates.length) return null;
    if (!put(updates)) return null;
    const b = [i0 * CELL - CELL, j0 * CELL - CELL, i1 * CELL + CELL, j1 * CELL + CELL];
    grow(b);
    return b;
  }

  // only over the changed pieces: walls far apart make a box of kilometres, and a brush asks for every tile again at every dab
  function apply({ E0, N1, sp, n, h }) {
    const S = CHUNK * CELL, seen = new Set();
    for (const key of chunks.keys()) {
      const [x, y] = key.split(",").map(Number);
      for (const cx of [x - 1, x]) for (const cy of [y - 1, y]) {         // a height between two nodes: the strip before a piece takes from it too
        const id = `${cx},${cy}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const c0 = Math.max(0, Math.ceil((cx * S - E0) / sp)), c1 = Math.min(n - 1, Math.ceil((cx * S + S - E0) / sp) - 1);
        const r0 = Math.max(0, Math.floor((N1 - cy * S - S) / sp) + 1), r1 = Math.min(n - 1, Math.floor((N1 - cy * S) / sp));
        if (c0 > c1 || r0 > r1) continue;
        const four = [chunks.get(id), chunks.get(`${cx + 1},${cy}`), chunks.get(`${cx},${cy + 1}`), chunks.get(`${cx + 1},${cy + 1}`)];
        const at = (i, j) => { const c = four[(i < CHUNK ? 0 : 1) + (j < CHUNK ? 0 : 2)]; return c ? c[(j % CHUNK) * CHUNK + (i % CHUNK)] : 0; };
        for (let r = r0; r <= r1; r++) {
          const v = (N1 - r * sp) / CELL - cy * CHUNK, j = Math.max(0, Math.floor(v)), fy = v - j;
          for (let c = c0; c <= c1; c++) {
            const z = h[r * n + c], u = (E0 + c * sp) / CELL - cx * CHUNK, i = Math.max(0, Math.floor(u)), fx = u - i;
            if (z === z) h[r * n + c] = z + (at(i, j) * (1 - fx) * (1 - fy) + at(i + 1, j) * fx * (1 - fy) + at(i, j + 1) * (1 - fx) * fy + at(i + 1, j + 1) * fx * fy);   // NaN (no data) stays NaN
          }
        }
      }
    }
  }

  function begin() { stroke = new Map(); }
  function end() {
    if (stroke && stroke.size) { undo.push(stroke); redo.length = 0; if (undo.length > UNDO) undo.shift(); }
    stroke = null;
  }
  const boxOf = (key) => { const [cx, cy] = key.split(",").map(Number), S = CHUNK * CELL; return [cx * S - CELL, cy * S - CELL, (cx + 1) * S + CELL, (cy + 1) * S + CELL]; };
  // one stroke back (or forward again): its pieces change places with what is there now, which the other list keeps
  function step(from, to) {
    const s = from.pop();
    if (!s) return null;
    const now = new Map();
    let b = null;
    for (const [key, was] of s) {
      now.set(key, chunks.get(key) || null); if (was) chunks.set(key, was); else chunks.delete(key);
      const k = boxOf(key);
      b = b ? [Math.min(b[0], k[0]), Math.min(b[1], k[1]), Math.max(b[2], k[2]), Math.max(b[3], k[3])] : k;
    }
    to.push(now);
    rebox();
    return b;
  }
  function clear() { const old = box; chunks.clear(); undo.length = redo.length = 0; box = null; return old; }

  // the changed pieces in groups: pieces with at most one untouched piece between them belong together
  function clusters() {
    const left = new Set(chunks.keys()), out = [], S = CHUNK * CELL;
    for (const first of [...left]) {
      if (!left.delete(first)) continue;
      const [x, y] = first.split(",").map(Number), todo = [[x, y]], b = [x, y, x, y];
      while (todo.length) {
        const [cx, cy] = todo.pop();
        b[0] = Math.min(b[0], cx); b[1] = Math.min(b[1], cy); b[2] = Math.max(b[2], cx); b[3] = Math.max(b[3], cy);
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (left.delete(`${cx + dx},${cy + dy}`)) todo.push([cx + dx, cy + dy]);
      }
      out.push([b[0] * S, b[1] * S, (b[2] + 1) * S, (b[3] + 1) * S]);
    }
    return out;
  }
  function each(fn, bbox = null) {
    const S = CHUNK * CELL;
    for (const [key, c] of chunks) {
      const [cx, cy] = key.split(",").map(Number);
      if (bbox && (cx * S > bbox[2] || (cx + 1) * S < bbox[0] || cy * S > bbox[3] || (cy + 1) * S < bbox[1])) continue;
      for (let q = 0; q < c.length; q++) if (Math.abs(c[q]) > 0.05) fn(cx * S + (q % CHUNK) * CELL, cy * S + ((q / CHUNK) | 0) * CELL, c[q]);
    }
  }

  return {
    clusters, each, delta, apply, brush, shapeTool, begin, end, undo: () => step(undo, redo), redo: () => step(redo, undo), clear,
    bbox: () => (box ? box.slice() : null),
    get canUndo() { return undo.length > 0; },
    get canRedo() { return redo.length > 0; },
    toJSON() {
      const out = {};
      for (const [k, c] of chunks) if (c.some((v) => v !== 0)) out[k] = b64(c);
      return { ...DOC, chunks: out };
    },
    load(json) {
      const old = box;
      chunks.clear(); undo.length = redo.length = 0;
      if (ours(json)) {
        for (const [k, t] of Object.entries(json.chunks)) {
          if (!/^-?\d+,-?\d+$/.test(k)) continue;
          const c = unb64(t);
          if (c.length === CHUNK * CHUNK && chunks.size < MAX_CHUNKS) chunks.set(k, c);
        }
      }
      rebox();
      return old && box ? [Math.min(old[0], box[0]), Math.min(old[1], box[1]), Math.max(old[2], box[2]), Math.max(old[3], box[3])] : old || box;
    },
    get full() { return full; },                         // the last brush or shape wanted more pieces than MAX_CHUNKS
    stats() {
      let area = 0, min = 0, max = 0;
      for (const c of chunks.values()) for (const v of c) if (Math.abs(v) > 0.01) { area += CELL * CELL; if (v < min) min = v; if (v > max) max = v; }
      return { chunks: chunks.size, area, min, max };
    },
  };
}
