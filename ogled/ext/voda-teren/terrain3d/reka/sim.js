// The numbers of the mod »Reka« (user 21. 12. 2026: "simulate river flow and the rise of water as it hits a barrier
// and tries to find a new exit"; "simple form with lines, and heavy with blue water, the user chooses for his PC").
// Pure numbers (the ground comes from heightAt), so node tests it.
//
// Lines (light): a grid over the area flooded from its edge lowest first ("priority flood"). Every cell gets the level
// its water stands at (the lowest rim between it and the edge) and the neighbour it drains to, so a path never stops
// in a dip: it fills the dip to its rim (a lake) and runs on over the rim, out of the area. Still water, no time.
//
// Water (heavy): shallow water on the grid in the inertial form (Bates, Horritt and Fewtrell 2010, with the smoothing of
// de Almeida and others 2012): between every two neighbours the water is driven by the difference of their surfaces and
// the depth over the higher ground and held back by the friction of the bed (Manning, ROUGH); a cell never gives more
// water than it has. Until 24. 12. 2026 the flow did not know the depth nor friction (virtual pipes): rivers were 6 to 38
// times too shallow. A source pours Q m³/s in; water leaves over the area's edge. Behind a new barrier the water rises until it
// finds the lowest way out – over the barrier or around it.
//
// Contract:
//   sampleGrid(heightAt, [e0, n0], side, cell) -> grid {nx, ny, E0, N0, cell, z: Float32Array}   (j = 0 is the south row)
//   resample(grid, heightAt) -> the same grid with z read again (a barrier was built)
//   closeUnknown(grid) -> grid   unknown ground (NaN) becomes a high wall
//   drainage(grid) -> {lvl: Float32Array, to: Int32Array}   to = the cell the water goes to, -1 = out over the edge
//   tracePath(grid, dr, i, j) -> {cells: [k], exit: bool}   lakesOn(grid, dr, cells, minDepth) -> [[k]] (one list a lake)
//   (a grid with .tops, teren/fill.js raiseCells: the way never slips between two corners of a wall)
//   const S = createSim(grid, {Q, src: [i, j], walls, sparse, rough, shut}); shut: cells of the edge water does not leave over; sparse: only the wet part of every row is counted – the
//     same numbers, many times faster (then nobody else may write S.d)
//     S.advance(seconds, budgetMs) -> seconds it kept up with (less than asked: too slow; under one step waits for the next call); S.d (depths, m)
//     S.time, S.volume (m³ in the area), S.outQ (m³/s out over the edge, last step), S.maxDepth, S.wet (cells > WET)
//     S.exitK (the edge cell most water left the area over, last step; -1 = none), S.exitQ (its m³/s)
//     S.velocity(k) -> [east, north] m/s of the water in cell k

export const G = 9.81;
export const WET = 0.02;          // m: a cell this deep is shown as water
export const MIN_DEPTH = 0.05;    // m: a filled dip this deep is a lake (lines)
export const ROUGH = 0.04;        // Manning's n of the bed (s/m^⅓), one for all: Chow 1959 as in HEC-RAS (normal values): a winding
                                  // river 0.040, short grass 0.030, high grass 0.035, fields 0.030–0.040, brush 0.050–0.100, forest 0.100–0.120 (https://ponce.sdsu.edu/alamarhecrasmanningsntable.html)
const THIN = 1e-5;                // m: a thinner film does not flow
const KEEP = 0.8;                 // de Almeida and others 2012: a fifth of the flow is the mean of its neighbours (no ripples from cell to cell)
const COURANT = 0.6;              // a step is so much of the time a wave needs over a cell (Bates: 0.2–0.7)
const EDGE_FALL = 0.0005;         // the river falls at least so much behind the area's edge

export function sampleGrid(heightAt, [e0, n0], side, cell) {
  const nx = Math.max(3, Math.round(side / cell) + 1), ny = nx;
  const g = { nx, ny, E0: e0, N0: n0, cell, z: new Float32Array(nx * ny) };
  return resample(g, heightAt);
}

export function resample(g, heightAt) {
  const { nx, ny, E0, N0, cell, z } = g;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v = heightAt(E0 + i * cell, N0 + j * cell);
    z[j * nx + i] = Number.isFinite(v) ? v : NaN;
  }
  return closeUnknown(g);
}

export function closeUnknown(g) {
  const { z } = g;
  let top = -Infinity;
  for (let k = 0; k < z.length; k++) if (z[k] > top) top = z[k];
  for (let k = 0; k < z.length; k++) if (Number.isNaN(z[k])) z[k] = (Number.isFinite(top) ? top : 0) + 500;   // unknown: a wall
  return g;
}

// a binary heap of (key, cell) in typed arrays: the flood of a 500 × 500 grid stays quick
function heap(cap) {
  let key = new Float64Array(cap), val = new Int32Array(cap), n = 0;
  const grow = () => { const k2 = new Float64Array(key.length * 2), v2 = new Int32Array(val.length * 2); k2.set(key); v2.set(val); key = k2; val = v2; };
  return {
    get size() { return n; },
    push(k, v) {
      if (n === key.length) grow();
      let i = n++;
      while (i) { const p = (i - 1) >> 1; if (key[p] <= k) break; key[i] = key[p]; val[i] = val[p]; i = p; }
      key[i] = k; val[i] = v;
    },
    pop() {   // -> the cell; the key is left in .top
      const v0 = val[0]; this.top = key[0];
      const k = key[--n], v = val[n];
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = -1, mk = k;
        if (l < n && key[l] < mk) { m = l; mk = key[l]; }
        if (r < n && key[r] < mk) { m = r; }
        if (m < 0) break;
        key[i] = key[m]; val[i] = val[m]; i = m;
      }
      key[i] = k; val[i] = v;
      return v0;
    },
    top: 0,
  };
}

const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export function drainage(g) {
  const { nx, ny, z } = g, n = nx * ny, wall = g.tops?.size ? g.tops : null;
  const lvl = new Float32Array(n), to = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  const H = heap(4 * (nx + ny) + 64);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (i === 0 || j === 0 || i === nx - 1 || j === ny - 1) { const k = j * nx + i; done[k] = 1; lvl[k] = z[k]; H.push(z[k], k); }
  }
  while (H.size) {
    const c = H.pop(), hz = H.top, i = c % nx, j = (c / nx) | 0;
    for (const [di, dj] of N8) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
      const q = jj * nx + ii;
      if (done[q]) continue;
      if (wall && di && dj && wall.has(c + di) && wall.has(c + dj * nx)) continue;      // between two corners of a wall
      done[q] = 1;
      lvl[q] = Math.max(z[q], hz);
      to[q] = c;
      H.push(lvl[q], q);
    }
  }
  return { lvl, to };
}

export function tracePath(g, dr, i, j) {
  const { nx, ny } = g;
  i = Math.min(nx - 1, Math.max(0, Math.round(i))); j = Math.min(ny - 1, Math.max(0, Math.round(j)));
  const cells = [];
  let k = j * nx + i;
  for (let guard = nx * ny; guard-- > 0 && k >= 0;) { cells.push(k); k = dr.to[k]; }
  return { cells, exit: k < 0 };
}

export function lakesOn(g, dr, cells, minDepth = MIN_DEPTH) {
  const { nx, ny, z } = g, { lvl } = dr, seen = new Uint8Array(nx * ny), out = [];
  for (const s of cells) {
    if (seen[s] || lvl[s] - z[s] <= minDepth) continue;
    const lake = [], stack = [s], L = lvl[s];
    seen[s] = 1;
    while (stack.length) {
      const c = stack.pop(), i = c % nx, j = (c / nx) | 0;
      lake.push(c);
      for (const [di, dj] of N8) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
        const q = jj * nx + ii;
        if (seen[q] || Math.abs(lvl[q] - L) > 1e-3 || lvl[q] - z[q] <= 0) continue;
        seen[q] = 1; stack.push(q);
      }
    }
    out.push(lake);
  }
  return out;
}

export function createSim(g, { Q = 20, src = [0, 0], walls = [], sparse = false, rough = ROUGH, shut = [] } = {}) {
  const { nx, ny, z, cell: l } = g, n = nx * ny, A = l * l;
  const d = new Float32Array(n);
  // the flow over a metre of the face between two cells (m²/s): qx[k] from k to k + 1, qy[k] from k to k + nx; eo[k] over the area's edge
  let qx = new Float32Array(n), qy = new Float32Array(n), qx2 = new Float32Array(n), qy2 = new Float32Array(n);
  const eo = new Float32Array(n), share = new Float32Array(n).fill(1), gn2 = G * rough * rough;
  // walls: edges ("E", "W", "N", "S") water does not leave over (the upstream edge of an area down the valley)
  const wE = walls.includes("E") ? 0 : 1, wW = walls.includes("W") ? 0 : 1, wN = walls.includes("N") ? 0 : 1, wS = walls.includes("S") ? 0 : 1;
  // the part of each row that is counted: from the first to the last cell with water or a flow (sparse), else all of it
  const lo = new Int32Array(ny).fill(sparse ? nx : 0), hi = new Int32Array(ny).fill(sparse ? -1 : nx - 1);
  const lo2 = lo.slice(), hi2 = hi.slice();
  const S = { d, time: 0, volume: 0, outQ: 0, inQ: Q, maxDepth: 0, wet: 0, steps: 0, Q, src };
  // the source: the 3 × 3 cells around src (a river is wider than one cell)
  const srcCells = [];
  const placeSrc = () => {
    srcCells.length = 0;
    const [si, sj] = S.src;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const i = Math.round(si) + di, j = Math.round(sj) + dj;
      if (i > 0 && j > 0 && i < nx - 1 && j < ny - 1) srcCells.push(j * nx + i);
    }
  };
  placeSrc();
  S.setSource = (i, j) => { S.src = [i, j]; placeSrc(); };

  // the flow after dt over the faces k0 … k1 of a row, each between the cells k and k + s (s = 1: to the east, nx: to the north), other = the flow in
  // the other direction, o its step. q is smoothed along the flow; h = the depth of the water over the higher ground. The friction is counted
  // with the flow that comes out (a thin film would swing otherwise); no faster than a wave (Froude 1), as steep rivers do. One loop
  // without calls: a function called for each face took much longer
  const lastX = new Uint8Array(n), lastY = new Uint8Array(n);
  let stepNow = 0;
  const F = new Float32Array(1), I = new Int32Array(F.buffer), rest = (1 - KEEP) / 2;
  // Shallow water moves slower, so it is counted more seldom: a face where a step 2, 4 or 8 times as long is still short enough (CFL) keeps its flow
  // in between (late[k] = how seldom: 1, 3, 7 are the masks of the steps; at[] = when the last eight steps began).
  // Safe for any order of short and long steps: the classes hold for steps up to `base` and no longer; a longer step counts every face and
  // sets a new base, and no face waits for more steps than its class now allows, however deep its class was before
  const late = new Uint8Array(n).fill(7), at = new Float64Array(8);
  let base = 0, every = true, owed = 0;
  const faces = (k0, k1, s, o, q, next, other, last) => {
    const gl = G / l, now = S.steps, t1 = S.time + stepNow;
    for (let k = k0; k <= k1; k++) {
      const m = k + s;
      const seldom = late[k] & late[m];
      if (now & seldom && !every && ((now - last[k]) & 7) < seldom) { next[k] = q[k]; continue; }
      const dk = d[k], dm = d[m], zk = z[k], zm = z[m], a = zk + dk, b = zm + dm, h = (a > b ? a : b) - (zk > zm ? zk : zm);
      if (h <= THIN || (dk <= 0 && dm <= 0)) { next[k] = 0; continue; }
      // what has just begun to flow gets this step only
      const dt = q[k] === 0 ? stepNow : t1 - at[last[k]], push = gl * dt, drag = gn2 * dt;
      last[k] = (now + 1) & 7;
      // c = h^(−1/3): a first guess from the bits of the number and two steps of Newton (to 1e-5), without a division
      F[0] = h; I[0] = 1419967116 - ((I[0] * 0.3333333333) | 0);
      let c = F[0]; c *= (4 - h * c * c * c) * 0.3333333333333333; c *= (4 - h * c * c * c) * 0.3333333333333333;
      const c2 = c * c;
      const r = KEEP * q[k] + rest * ((k >= s ? q[k - s] : 0) + q[m]) + push * h * (a - b), f = drag * c2 * c2 * c2 * c;
      const cross = (other[k] + other[m] + (k >= o ? other[k - o] + other[m - o] : 0)) * 0.25;
      let v = (2 * r) / (1 + Math.sqrt(1 + 4 * f * (r < 0 ? -r : r)));
      if (cross !== 0) v = r / (1 + f * Math.sqrt(v * v + cross * cross));
      if (v * v > G * h * h * h) v = v > 0 ? h * Math.sqrt(G * h) : -h * Math.sqrt(G * h);
      next[k] = (v > 0 ? dk : dm) > 0 ? v : 0;          // a dry cell gives nothing
    }
  };
  // out over the area's edge: the river goes on with the slope it came with (the ground over the last cells)
  const REACH = Math.min(3, nx - 1, ny - 1);
  const closed = new Set(shut);
  const leave = (k, inward) => {
    const dk = d[k];
    if (dk <= THIN || closed.has(k)) return 0;
    const s = Math.max(EDGE_FALL, (z[k + inward * REACH] - z[k]) / (REACH * l));
    return Math.min((dk * Math.cbrt(dk * dk) * Math.sqrt(s)) / rough, dk * Math.sqrt(G * dk));
  };

  function step(dt) {
    stepNow = dt; at[S.steps & 7] = S.time;
    // the longest step the classes hold for: a little over what the waves allow now; new when this step is longer or the steps got much shorter
    const allowed = Math.max(dt, S.dt());
    every = allowed > base || allowed < base * 0.8;
    if (every) base = allowed * 1.05;
    // the depths under which 2, 4, 8 such steps together are still short enough
    const lim = (COURANT * l / base) ** 2 / G, l1 = lim / 4, l2 = lim / 16, l3 = lim / 64;
    const px = qx, py = qy, fx = qx2, fy = qy2;
    // 1. the flow between the cells. Rows are counted from lo to hi: outside there is no water
    for (let j = 0; j < ny; j++) {
      const row = j * nx;
      faces(row + Math.max(0, lo[j] - 1), row + Math.min(nx - 2, hi[j]), 1, nx, px, fx, py, lastX);
      if (j < ny - 1) faces(row + Math.min(lo[j], lo[j + 1]), row + Math.max(hi[j], hi[j + 1]), nx, 1, py, fy, px, lastY);
    }
    qx = fx; qx2 = px; qy = fy; qy2 = py;
    let out = 0, exitF = 0, exitK = -1;
    for (let i = 0; i < nx; i++) eo[i] = eo[(ny - 1) * nx + i] = 0;
    for (let j = 0; j < ny; j++) {
      eo[j * nx] = eo[j * nx + nx - 1] = 0;
      if (wW) eo[j * nx] += leave(j * nx, 1);
      if (wE) eo[j * nx + nx - 1] += leave(j * nx + nx - 1, -1);
    }
    for (let i = 0; i < nx; i++) {
      if (wS) eo[i] += leave(i, nx);
      if (wN) eo[(ny - 1) * nx + i] += leave((ny - 1) * nx + i, -nx);
    }
    // a cell never gives more water than it has
    let short = false;
    for (let j = 0; j < ny; j++) {
      const row = j * nx, south = j > 0 ? nx : 0;
      let w = lo[j] > 0 ? fx[row + lo[j] - 1] : 0;
      for (let k = row + lo[j], e = row + hi[j]; k <= e; k++) {
        const x = fx[k], y = fy[k], s = south ? fy[k - south] : 0;
        let give = eo[k];
        if (x > 0) give += x;
        if (w < 0) give -= w;
        if (y > 0) give += y;
        if (s < 0) give -= s;
        w = x; give *= dt;
        if (give > d[k] * l) { share[k] = (d[k] * l) / give; short = true; } else share[k] = 1;
      }
    }
    if (short) for (let j = 0; j < ny; j++) {
      const row = j * nx, e = j < ny - 1 ? Math.max(hi[j], hi[j + 1]) : hi[j];
      for (let i = Math.max(0, Math.min(lo[j] - 1, j < ny - 1 ? lo[j + 1] : nx)); i <= e; i++) {
        const k = row + i;
        if (fx[k]) fx[k] *= share[fx[k] > 0 ? k : k + 1];
        if (fy[k]) fy[k] *= share[fy[k] > 0 ? k : k + nx];
        if (eo[k]) eo[k] *= share[k];
      }
    }
    // 2. the depths: what came in minus what went out
    let vol = 0, md = 0, wet = 0;
    const f = dt / l;
    for (let j = 0; j < ny; j++) {
      const row = j * nx;
      const a = Math.max(0, Math.min(lo[j] - 1, j > 0 ? lo[j - 1] : nx, j < ny - 1 ? lo[j + 1] : nx));
      const b = Math.min(nx - 1, Math.max(hi[j] + 1, j > 0 ? hi[j - 1] : -1, j < ny - 1 ? hi[j + 1] : -1));
      let first = lo[j], last = hi[j];
      let w = a > 0 ? fx[row + a - 1] : 0;
      for (let i = a; i <= b; i++) {
        const k = row + i, edge = eo[k], x = fx[k];
        if (edge) { out += edge * l; if (edge * l > exitF) { exitF = edge * l; exitK = k; } }
        let v = d[k] + f * (w - x + (j > 0 ? fy[k - nx] : 0) - fy[k] - edge);
        w = x;
        if (v < 0) v = 0;
        d[k] = v;
        late[k] = v > l1 ? 0 : v > l2 ? 1 : v > l3 ? 3 : 7;
        if (v > 0) { if (i < first) first = i; if (i > last) last = i; }
        vol += v;
        if (v > md) md = v;
        if (v > WET) wet++;
      }
      lo2[j] = first; hi2[j] = last;
    }
    lo.set(lo2); hi.set(hi2);         // the rows only grow: a face that was counted is counted again
    // 3. the source
    const add = (S.Q * dt) / (A * Math.max(1, srcCells.length));
    for (const k of srcCells) {
      d[k] += add; late[k] = 0;
      if (sparse) { const i = k % nx, j = (k / nx) | 0; if (i < lo[j]) lo[j] = i; if (i > hi[j]) hi[j] = i; }
    }
    S.volume = vol * A + S.Q * dt;
    S.maxDepth = md; S.wet = wet; S.outQ = out; S.inQ = S.Q;
    S.exitK = exitK; S.exitQ = exitF;
    S.time += dt; S.steps++;
  }
  // the speed of the water in a cell (m/s east, north) from the flow over its faces; 0 where (nearly) dry
  S.velocity = (k) => {
    const dk = d[k];
    if (dk < WET) return [0, 0];
    const i = k % nx, j = (k / nx) | 0, den = 2 * Math.max(0.1, dk);
    return [((i > 0 ? qx[k - 1] : 0) + qx[k]) / den, ((j > 0 ? qy[k - nx] : 0) + qy[k]) / den];
  };
  // a step as long as the waves allow (CFL), at most 5 s
  S.dt = () => Math.min(5, (COURANT * l) / Math.sqrt(G * Math.max(0.3, S.maxDepth + (S.Q > 0 ? (S.Q / (l * 3)) ** 0.6 * 0.5 : 0))));
  S.step = step;
  // whole steps only (a picture asks for 0.02 s or for 5 s): what is left waits for the next call; what the budget cannot do is given up
  S.advance = (seconds, budgetMs = 12) => {
    const t0 = performance.now();
    let lost = 0;
    owed += seconds;
    for (let dt = S.dt(); dt <= owed; dt = S.dt()) {
      if (performance.now() - t0 >= budgetMs) { lost = owed; owed = 0; break; }
      step(dt); owed -= dt;
    }
    return Math.max(0, seconds - lost);
  };
  S.reset = () => { d.fill(0); qx.fill(0); qy.fill(0); qx2.fill(0); qy2.fill(0); eo.fill(0); late.fill(7); base = owed = 0; if (sparse) { lo.fill(nx); hi.fill(-1); } Object.assign(S, { time: 0, volume: 0, outQ: 0, maxDepth: 0, wet: 0, steps: 0 }); };
  return S;
}

// the next area down the valley (Teren in voda 1.0.0): the water left grid g over its edge at cell k; the next area of
// the same size starts there, reaching downstream (the exit a few cells inside its upstream edge)
//   -> {E0, N0, src: {E, N}, walls} (the corner of the new area, the place its water comes in, its closed upstream edges)
export function downstreamArea(g, k, margin = 4) {
  const { nx, ny, cell } = g, i = k % nx, j = (k / nx) | 0, s = (nx - 1) * cell;
  const E = g.E0 + i * cell, N = g.N0 + j * cell;
  let nE = (i === nx - 1 ? 1 : 0) - (i === 0 ? 1 : 0), nN = (j === ny - 1 ? 1 : 0) - (j === 0 ? 1 : 0);
  const L = Math.hypot(nE, nN) || 1;
  nE /= L; nN /= L;
  const reach = s / 2 - margin * cell;
  const cE = E + nE * reach, cN = N + nN * reach;
  const walls = [nE > 0 ? "W" : nE < 0 ? "E" : null, nN > 0 ? "S" : nN < 0 ? "N" : null].filter(Boolean);
  return { E0: cE - s / 2, N0: cN - s / 2, src: { E, N }, walls };
}
