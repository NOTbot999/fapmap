// Where a raindrop runs (tool »Kaplja« of Teren in voda, docs/PLAN_MODI.md 4): the path of steepest descent over the
// terrain, from one place down to where it stops. Pure numbers (the ground comes from heightAt), so node tests it.
//
// From the current point the ground is looked at on a ring of DIRS directions at `step` metres; the drop goes to the
// steepest lower point. Where nothing around is lower it does what water does: the dip fills and spills over its lowest
// rim ("priority flood": the ground around is visited lowest first, the nearest first on the flat, until a point lower
// than the dip's bottom is reached). The flood starts on the grid of the chosen step (user 23. 12.: "20cm, ne 2 m") and
// goes on to the next of GRIDS when the dip is too big for it, so the way across a flat field follows its furrows and ditches. Until 23. 12. 2026 the ring
// was widened up to 240 m instead: the drop jumped over fields and roads in long straight lines (user's pictures).
//
// Water under a road (user 23. 12.: "kaj pa jarki ki gredo pod cesto"): lidar shows the embankment, not the pipe in it,
// so a ditch ended in a deep pond behind the road. With {pipes} (pipes.js) the water goes through: into a culvert whose
// end is within CATCH metres of the drop or of the rising pond, or, where none is known and the water would stand more
// than GUESS_DEEP metres deep against a road or a railway, straight under it to the nearest lower ground (a guess).
//
// In a stream (user 23. 12.: "preskakujejo jarke ki so jasno nižji od preostalega terena"): the lidar's stream bed has small
// blockages (a tree, a low bridge), and a field beside it is often lower than such a spot, so the water left the bed.
// A drop that comes into a mapped stream or ditch (pipes.streams) stays in it to its mapped end, in the lowest ground
// across the bed. Where the bed stands above the water the drop cuts through (BLOCK metres of way at most: a road
// without a mapped culvert); a line that only climbs is not a way down (mapped the wrong way round) and is left.
//
// A dip with no way out within FLOOD_CELLS grid cells (~4.5 km²) is a real pit: a lake or a karst sink. The drop also
// stops in the sea (at 0 m or lower), at the edge of the known terrain, or after maxLen metres. With »Gladina« showing
// water (view.waterLevel, docs/EXTENSIONS.md) that level is the sea ("water"). With {lakes: true} the filled dips are
// returned as ponds (Kaplja 1.1.0); with a bigger floodCells it also fills big dips (karst fields, lakes).
//
// Far from the start (user 23. 12.: "naredi tako da je prvih 10/20 km 20 cm korak, naprej pa je lahko 50m"): after `fine`
// metres of way a step is FAR_STEP metres (5 m in a mapped stream, which is narrow) and a dip is flooded on the coarsest grid only.
//
// Every step goes at least a little down, so a path never runs in a circle.
//
// Contract:
//   STEP, MAX_LEN, DIRS, FLOOD_CELLS, FILL_CELLS (the flood limit when the dips are filled to the sea), CATCH
//   Wait(promise)   thrown by heightAt or pipes when their data is still coming; the flow goes on after it
//   createFlow(heightAt, E, N, opts) -> {run(ms) -> result, or null when the ms are used up: call it again}
//       a Wait thrown inside run leaves the flow as it was: await its promise, then run again
//   flowPath(heightAt, E, N, opts) -> result   the same in one go (heightAt never waits)
//       heightAt(E, N, grid) -> m or null;  grid = the spacing asked for (coarser tiles are enough for a coarse grid)
//       opts: step (metres a step: 2 m sees a forest road and its ditch, 15 m jumps over it), maxLen, floodCells,
//         fine (metres of way with that step; none = all of it), water (the Gladina level, m) or null, lakes, pipes (pipes.js) or null,
//         joinAt(E, N, z, far) -> {path, index} or null: an earlier result this drop runs into; it ends there
//           (far: the steps are long now, a way near by is enough)
//   result = {points: [{E, N, z, pipe?, ground?}], cum, length, drop, end, spills, lakes, last, pipes, guessed, join}
//       points: only this drop's own way; pipe: "osm" | "guess" when the water came to this point under a road
//       ground: the height of the ground where the bed stands above the water (for drawing)
//       cum = metres along the own way at every point; length, drop, last = to the very end, with the joined path
//       end: "sea" | "water" | "pit" | "edge" | "long";  spills = dips filled and left over their rim
//       pipes = how many culverts the whole way goes through, guessed = how many of them are guesses
//       lakes: [{level, bottom, cells: [{E, N}], step, area}] the dips it filled (none smaller than MIN_POND)
//   createFlood(heightAt, E, N, z, step, maxCells, pipes) -> {run(until) -> way, or undefined when the clock is past
//       `until`; lake}   one flood that can go on later, also after a Wait
//   spillOver(heightAt, E, N, z, step, maxCells, lake, pipes) -> [{E, N, z, pipe?}] the way out of a dip, "edge" when
//       the filling dip reaches unknown ground first, or null (a pit); lake (optional, an object): filled in on the way
//       out with {level, bottom, cells, step, area}
//   spread(E, N, radius, n) -> [{E, N}]   n start points on a disc (a sunflower pattern, even and repeatable)
//   polyArea(poly) -> m²   inPoly(poly, E, N) -> bool   poly: [{E, N}] (a drawn area, not closed)
//   spreadIn(poly, n) -> [{E, N}]   about n start points evenly inside a drawn area (a hexagon grid; at least one)
//   dropsFor(area, perM2, max) -> {n, capped}   how many drops fall on `area` m² at perM2 drops a m² (1 .. max)

export const STEP = 15;
export const FAR_STEP = 50;
export const MAX_LEN = 150000;
export const DIRS = 24;
export const FLOOD_CELLS = 20000;
export const FILL_CELLS = 150000;       // ~34 km² at 15 m: a karst field fills too (Kaplja 1.1.0)
export const CATCH = 6;                 // m: a culvert's end this close takes the water (OSM is a few metres off)
const GRIDS = [1, 2, 5, 15];            // m: the flood's grids after the step's own
const FINE_CELLS = 12000;               // cells on every grid but the last (0.2 m: ~480 m², 1 m: ~1 ha, 2 m: ~5 ha)
const GUESS_DEEP = 0.5;                 // m of water against a road before a culvert is guessed
const MIN_POND = { area: 60, depth: 0.15 };   // smaller dips are the ground's roughness, not ponds
const DOWN = 1e-3;
const BLOCK = 120;                      // m a stream's bed may stand above the water
const SINK = 1e-6;                      // m the water goes down at least from point to point in a stream (a river is flat)
const OVER = 1.5;                       // m of ground over the water: a road or a bridge, drawn as a pipe

export class Wait { constructor(promise) { this.promise = promise; } }

const RING = Array.from({ length: DIRS }, (_, i) => {
  const a = (i / DIRS) * 2 * Math.PI;
  return [Math.sin(a), Math.cos(a)];
});

// the lowest ground within CATCH metres of a culvert's end (the mapped end often lies on the road's slope)
function lowest(heightAt, E, N) {
  let best = null;
  for (let e = -CATCH; e <= CATCH; e += 1) {
    for (let n = -CATCH; n <= CATCH; n += 1) {
      if (e * e + n * n > CATCH * CATCH) continue;
      const z = heightAt(E + e, N + n, 1);
      if (Number.isFinite(z) && (!best || z < best.z)) best = { E: E + e, N: N + n, z };
    }
  }
  return best;
}

// the points of a way through a pipe: down evenly from z0 to the outlet
function through(pipe, z0, out) {
  const n = pipe.via.length + 1;
  return [...pipe.via.map((q, i) => ({ E: q[0], N: q[1], z: z0 + ((out.z - z0) * (i + 1)) / n, pipe: pipe.kind })), { ...out, pipe: pipe.kind }];
}

export function createFlow(ground, E, N, { step = STEP, fine = Infinity, maxLen = MAX_LEN, floodCells = FLOOD_CELLS, water = null, lakes = false,
  pipes = null, joinAt = null } = {}) {
  const sea = Number.isFinite(water) ? water : 0, seaEnd = Number.isFinite(water) ? "water" : "sea";
  let grids = [step, ...GRIDS.filter((g) => g > step)], far = false;
  let guessFrom = Math.max(0, grids.findIndex((g) => g >= 2));   // on a finer grid a dip is too soon "too big"
  const points = [], cum = [0], ponds = [], left = new Set();   // left: streams that do not lead down
  // after the switch every part reads the same coarse heights: 1 m and 4 m ground mixed would make false dips
  const heightAt = (e, n, grid) => ground(e, n, far ? Math.max(grid, GRIDS[GRIDS.length - 1]) : grid);
  let z = null, length = 0, end = null, spills = 0, join = null, nPipes = 0, nGuess = 0;

  function go(q) {
    length += Math.hypot(q.E - E, q.N - N, q.z - z);
    E = q.E; N = q.N; z = q.z;
    points.push(q);
    cum.push(length);
  }
  function take(way) {
    for (let i = 0; i < way.length; i++) {
      if (way[i].pipe && !way[i + 1]?.pipe) { nPipes++; if (way[i].pipe === "guess") nGuess++; }
      go(way[i]);
    }
  }
  function culvert() {
    for (const p of pipes.ends(E, N, CATCH)) {
      const a = lowest(heightAt, p.from.E, p.from.N), b = lowest(heightAt, p.to.E, p.to.N);
      if (a && b && b.z < z - DOWN && Math.abs(z - a.z) < 1.5) return through(p, z, b);
    }
    return null;
  }
  // the way down the mapped stream this place lies in, or null
  function inStream() {
    for (const s of pipes.streams(E, N)) {
      if (left.has(s.line)) continue;
      const way = alongStream(s);
      if (way) return way;
    }
    return null;
  }
  function alongStream({ line, i, u }) {
    const { reach } = line, by = Math.min(step, 5), bed = [], pts = [...line.pts];
    // a little of the next line too: a road may stand just where this one ends
    for (let more = pipes.next(line), left = BLOCK + 20; more && left > 0; more = pipes.next(more)) {
      for (let k = 1; k < more.pts.length && left > 0; k++) {
        const [a, b] = pts[pts.length - 1], [c, d] = more.pts[k], len = Math.hypot(c - a, d - b), u2 = Math.min(1, left / (len || 1));
        pts.push([a + (c - a) * u2, b + (d - b) * u2]);
        left -= len || 1;
      }
      if (more.pts.length < 2) break;
    }
    let off = null;                                         // metres beside the mapped line, to its left
    for (let k = i; k + 1 < pts.length; k++) {
      const [a, b] = pts[k], len = Math.hypot(pts[k + 1][0] - a, pts[k + 1][1] - b);
      if (!len) continue;
      const dx = (pts[k + 1][0] - a) / len, dy = (pts[k + 1][1] - b) / len;
      for (let s = k === i ? u * len : by / 2; s < len; s += by) {
        const e = a + dx * s, n = b + dy * s, at = (o) => heightAt(e - dy * o, n + dx * o, 1);
        const own = off === null ? (N - n) * dx - (E - e) * dy : off;
        let best = null;                                    // the lowest ground across the bed, near the point before
        for (const o of [own, own - by / 2, own + by / 2, own - by, own + by]) {
          if (Math.abs(o) > reach) continue;
          const g = at(o);
          if (Number.isFinite(g) && (!best || g < best.g - DOWN)) best = { o, g };
        }
        if (!best) return cut(line, bed);
        if (off === null) {                                 // is the bed itself lower, and no bank before it?
          let bedZ = Infinity, bank = -Infinity;
          for (let o = -2; o <= 2; o++) bedZ = Math.min(bedZ, at(o) ?? Infinity);
          for (let q = 0; q <= 4; q++) bank = Math.max(bank, at((own * q) / 4) ?? -Infinity);
          if (bedZ > z + 0.1 || bank > z + 0.3) return null;
        }
        off = best.o;
        bed.push({ E: e - dy * off, N: n + dx * off, g: best.g });
      }
    }
    return cut(line, bed);
  }
  function cut(line, bed) {
    const way = [];
    let level = z, s = 0;
    for (let k = 0; k < bed.length; k++) {
      if (bed[k].g > level + 0.4) {                         // a blockage: does the bed come down again behind it?
        let m = k, high = 0;
        for (s = 0; m < bed.length && bed[m].g > level + 0.4 && s < BLOCK; m++) {
          high = Math.max(high, bed[m].g - level);
          if (m) s += Math.hypot(bed[m].E - bed[m - 1].E, bed[m].N - bed[m - 1].N);
        }
        if (m >= bed.length || s >= BLOCK) { left.add(line); break; }
        for (; k < m; k++) {
          level -= SINK;
          way.push({ E: bed[k].E, N: bed[k].N, z: level, ...(high > OVER ? { pipe: "osm" } : { ground: bed[k].g }) });
        }
      }
      const g = bed[k].g;
      level = Math.min(level - SINK, g);
      way.push({ E: bed[k].E, N: bed[k].N, z: level, ...(g > level + 0.05 ? { ground: g } : {}) });
    }
    const last = way[way.length - 1];
    if (last && Math.hypot(last.E - E, last.N - N) + way.length * 0.01 > 1) return way;
    left.add(line);                                         // its end: go on over the ground
    return null;
  }
  function downhill() {
    let best = null, unknown = 0;
    for (const [dx, dy] of RING) {
      const e = E + dx * step, n = N + dy * step, g = heightAt(e, n, step);
      if (!Number.isFinite(g)) { unknown++; continue; }
      if (g < z - DOWN && (!best || g < best.z)) best = { E: e, N: n, z: g };
    }
    return best || (unknown >= DIRS / 3 ? "edge" : null);
  }
  // -> {way, lake} | "edge" | null (a pit) | undefined (the time is up). `dip` keeps where it is, also over a Wait.
  let dip = null;
  function outOfDip(until) {
    dip ||= { i: 0, flood: null, way: undefined };
    for (;;) {
      if (dip.way === undefined) {
        dip.flood ||= createFlood(heightAt, E, N, z, grids[dip.i], dip.i === grids.length - 1 ? floodCells : FINE_CELLS, pipes);
        const way = dip.flood.run(until);
        if (way === undefined) return undefined;
        dip.way = way;
      }
      const { way, flood } = dip, out = Array.isArray(way);
      // no culvert is known on the way out and the water stands deep: is there a road it must go under?
      if (pipes && (out ? flood.lake.level - z > GUESS_DEEP && !way.some((q) => q.pipe) : dip.i === guessFrom)) {
        const p = pipes.across(E, N, z, heightAt);
        if (p) { dip = null; return { way: through(p, z, p.to), lake: null }; }
      }
      if (way || dip.i === grids.length - 1) { dip = null; return out ? { way, lake: flood.lake } : way; }
      dip = { i: dip.i + 1, flood: null, way: undefined };
    }
  }
  function advance(until) {
    if (z === null) {
      const z0 = heightAt(E, N, step);
      if (!Number.isFinite(z0)) { end = "edge"; return; }
      z = z0;
      points.push({ E, N, z });
    }
    if (z <= sea) { end = seaEnd; return; }
    if (length >= maxLen) { end = "long"; return; }
    if (!far && length >= fine) {
      far = true;
      step = Math.max(step, FAR_STEP); grids = [GRIDS[GRIDS.length - 1]]; guessFrom = 0;
    }
    if (joinAt && (join = joinAt(E, N, z, far))) { end = join.path.end; return; }
    const pipe = pipes ? culvert() : null;
    if (pipe) { take(pipe); return; }
    const bed = pipes ? inStream() : null;
    if (bed) {                                              // only as far as an earlier drop's way
      let n = bed.length;
      if (joinAt) for (let i = 0; i < n; i++) if (!bed[i].pipe && joinAt(bed[i].E, bed[i].N, bed[i].z, far)) n = i + 1;
      const low = bed.findIndex((q) => q.z <= sea);
      take(bed.slice(0, low < 0 ? n : Math.min(n, low + 1)));
      return;
    }
    const next = downhill();
    if (next === "edge") { end = "edge"; return; }
    if (next) { go(next); return; }
    const out = outOfDip(until);
    if (out === undefined) return;
    if (!out || out === "edge") { end = out || "pit"; return; }
    spills++;
    const l = out.lake;
    if (lakes && l && l.area >= MIN_POND.area && l.level - l.bottom >= MIN_POND.depth) ponds.push(l);
    take(out.way);
  }
  function result() {
    const own = points[points.length - 1] || null, p = join?.path, last = p ? p.last : own;
    return { points, cum, length: length + (p ? p.length - p.cum[join.index] : 0), drop: own ? points[0].z - last.z : 0, end, spills,
      lakes: ponds, last, join, pipes: nPipes + (p ? p.pipesAfter(join.index).all : 0), guessed: nGuess + (p ? p.pipesAfter(join.index).guess : 0),
      pipesAfter(from) {
        let all = 0, guess = 0;
        for (let i = from + 1; i < points.length; i++) {
          if (points[i].pipe && !points[i + 1]?.pipe) { all++; if (points[i].pipe === "guess") guess++; }
        }
        const more = p ? p.pipesAfter(join.index) : { all: 0, guess: 0 };
        return { all: all + more.all, guess: guess + more.guess };
      } };
  }
  return {
    run(ms = Infinity) {
      const until = ms < Infinity ? performance.now() + ms : Infinity;
      while (!end) {
        advance(until);
        if (until < Infinity && !end && performance.now() > until) return null;
      }
      return result();
    },
  };
}

export function flowPath(heightAt, E, N, opts = {}) { return createFlow(heightAt, E, N, opts).run(); }

// a small binary heap of [height, distance, key]: the lowest first, the nearest first at the same height
function heap() {
  const a = [];
  const less = (x, y) => x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]);
  return {
    get size() { return a.length; },
    push(x) {
      let i = a.length;
      a.push(x);
      while (i) { const p = (i - 1) >> 1; if (!less(x, a[p])) break; a[i] = a[p]; i = p; }
      a[i] = x;
    },
    pop() {
      const top = a[0], x = a.pop(), n = a.length;
      if (n) {
        let i = 0;
        for (;;) {
          let m = 2 * i + 1;
          if (m >= n) break;
          if (m + 1 < n && less(a[m + 1], a[m])) m++;
          if (!less(a[m], x)) break;
          a[i] = a[m]; i = m;
        }
        a[i] = x;
      }
      return top;
    },
  };
}

const NEIGH = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const HALF = 1 << 20, WIDE = 1 << 21;                       // a cell (i, j) as one number

export function createFlood(heightAt, E, N, z, step, maxCells, pipes = null) {
  const H = heap(), seen = new Map(), popped = [], lake = {};   // key -> {i, j, z, from, pipe, out}
  const keyOf = (i, j) => (i + HALF) * WIDE + (j + HALF);
  const start = { i: 0, j: 0, z, from: null, pipe: null };
  let unknown = false, now = null;                          // now: the cell being looked around from (kept over a Wait)
  seen.set(keyOf(0, 0), start);
  H.push([z, 0, start]);
  const visit = (i, j, cell, level, dist) => {
    seen.set(keyOf(i, j), cell);
    H.push([Math.max(cell.z, level), dist, cell]);          // under the water level the way is flat
  };
  function out(level, c) {
    // the pond: every cell under the rim the water spilled over
    const cells = popped.filter((q) => q.z < level - DOWN).map((q) => ({ E: E + q.i * step, N: N + q.j * step }));
    Object.assign(lake, { level, bottom: z, cells, step, area: cells.length * step * step });
    const way = [];
    for (let q = c; q.from; q = q.from) {
      if (q.pipe) way.push(...through(q.pipe, q.from.z, q.out).reverse());
      else way.push({ E: E + q.i * step, N: N + q.j * step, z: q.z });
    }
    return way.reverse();
  }
  function around([level, dist, c]) {                       // every part may be done again after a Wait
    for (const [di, dj] of NEIGH) {
      const i = c.i + di, j = c.j + dj;
      if (seen.has(keyOf(i, j))) continue;
      const g = heightAt(E + i * step, N + j * step, step);
      if (!Number.isFinite(g)) { unknown = true; continue; }
      visit(i, j, { i, j, z: g, from: c, pipe: null }, level, dist + (di && dj ? Math.SQRT2 : 1));
    }
    if (!pipes) return;
    for (const p of pipes.ends(E + c.i * step, N + c.j * step, Math.max(CATCH, step))) {
      const inlet = lowest(heightAt, p.from.E, p.from.N), end = lowest(heightAt, p.to.E, p.to.N);
      if (!inlet || !end) continue;                         // the pond rose to a culvert: its other end is a neighbour
      const i = Math.round((end.E - E) / step), j = Math.round((end.N - N) / step), was = seen.get(keyOf(i, j));
      if (!was || was.z > end.z) visit(i, j, { i, j, z: end.z, from: c, pipe: p, out: end }, Math.max(level, inlet.z), dist + 1);
    }
  }
  return {
    lake,
    run(until = Infinity) {
      for (let k = 1; now || H.size; k++) {
        if (!now) {
          const top = H.pop();
          if (top[2].z < z - DOWN) return out(top[0], top[2]);   // lower than the dip's bottom
          if (unknown) return "edge";                       // the water level reached ground we do not know
          if (seen.size > maxCells) return null;            // a real pit (a lake, a karst sink)
          popped.push(top[2]);
          now = top;
        }
        around(now);
        now = null;
        if (!(k % 200) && until < Infinity && performance.now() > until) return undefined;
      }
      return unknown ? "edge" : null;
    },
  };
}

export function spillOver(heightAt, E, N, z, step = STEP, maxCells = FLOOD_CELLS, lake = null, pipes = null) {
  const flood = createFlood(heightAt, E, N, z, step, maxCells, pipes), way = flood.run();
  if (lake) Object.assign(lake, flood.lake);
  return way;
}

export function spread(E, N, radius, n) {
  const out = [], golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const r = radius * Math.sqrt((i + 0.5) / n), a = i * golden;
    out.push({ E: E + r * Math.sin(a), N: N + r * Math.cos(a) });
  }
  return out;
}

export function polyArea(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j].E + poly[i].E) * (poly[j].N - poly[i].N);
  return Math.abs(a) / 2;
}

export function inPoly(poly, E, N) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.N > N) !== (b.N > N) && E < ((b.E - a.E) * (N - a.N)) / (b.N - a.N) + a.E) inside = !inside;
  }
  return inside;
}

export function spreadIn(poly, n) {
  const area = polyArea(poly);
  if (poly.length < 3 || !(area > 0) || n < 1) return [];
  const d = Math.sqrt(area / (n * 0.866));                // hexagon grid: one point a d × 0.866 d
  const Es = poly.map((p) => p.E), Ns = poly.map((p) => p.N);
  const e0 = Math.min(...Es), e1 = Math.max(...Es), n0 = Math.min(...Ns), n1 = Math.max(...Ns);
  const out = [];
  for (let row = 0, y = n0 + d * 0.433; y < n1; row++, y += d * 0.866) {
    for (let x = e0 + (row % 2 ? d : d / 2); x < e1; x += d) if (inPoly(poly, x, y)) out.push({ E: x, N: y });
  }
  if (!out.length) {                                      // a sliver: one drop in its middle
    const c = { E: Es.reduce((a, b) => a + b, 0) / Es.length, N: Ns.reduce((a, b) => a + b, 0) / Ns.length };
    out.push(inPoly(poly, c.E, c.N) ? c : { E: poly[0].E, N: poly[0].N });
  }
  return out;
}

export function dropsFor(area, perM2, max) {
  const want = Math.round(area * (Number.isFinite(perM2) && perM2 > 0 ? perM2 : 0));
  return { n: Math.max(1, Math.min(max, want)), capped: want > max };
}
