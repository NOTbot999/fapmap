// The best order of the stops of a round (Navigacija, "Najboljši vrstni red"): the shortest way through all the points, by straight
// distances (asking the route server for every pair would be far too many questions).
//
// Contract: bestOrder(pts [[lat, lon] …], end = "last" | "any" | "start") -> the order as numbers of pts; the first point stays first
//   "last": the last point stays last · "any": it may end anywhere · "start": back to the first point (which is not repeated in the answer)
//   orderLength(pts, order, end) -> metres.   Exact up to EXACT points, above that a very good order (2-opt and moved stretches).

const EXACT = 11;
const dist = (p, q) => Math.hypot((p[0] - q[0]) * 111320, (p[1] - q[1]) * 111320 * Math.cos(((p[0] + q[0]) * Math.PI) / 360));

export function orderLength(pts, order, end = "last") {
  let s = end === "start" ? dist(pts[order[order.length - 1]], pts[order[0]]) : 0;
  for (let i = 1; i < order.length; i++) s += dist(pts[order[i - 1]], pts[order[i]]);
  return s;
}

export function bestOrder(pts, end = "last") {
  const n = pts.length, same = pts.map((_, i) => i);
  if (n < 4 && !(n === 3 && end === "any")) return same;
  const D = pts.map((p) => pts.map((q) => dist(p, q)));
  return n <= EXACT ? exact(D, n, end) : near(D, n, end, pts);
}

// Held–Karp: the shortest way over every set of points
function exact(D, n, end) {
  const m = n - 1, full = (1 << m) - 1, cost = new Float64Array((full + 1) * m).fill(Infinity), from = new Int8Array((full + 1) * m).fill(-1);
  for (let j = 0; j < m; j++) cost[(1 << j) * m + j] = D[0][j + 1];
  for (let set = 1; set <= full; set++) for (let j = 0; j < m; j++) {
    const c = cost[set * m + j];
    if (c === Infinity) continue;
    for (let k = 0; k < m; k++) if (!(set & (1 << k))) {
      const at = (set | (1 << k)) * m + k, v = c + D[j + 1][k + 1];
      if (v < cost[at]) { cost[at] = v; from[at] = j; }
    }
  }
  let j = m - 1;
  if (end !== "last") for (let k = 0, best = Infinity; k < m; k++) { const v = cost[full * m + k] + (end === "start" ? D[k + 1][0] : 0); if (v < best) { best = v; j = k; } }
  const out = [];
  for (let set = full; j >= 0;) { out.push(j + 1); const p = from[set * m + j]; set ^= 1 << j; j = p; }
  return [0, ...out.reverse()];
}

function near(D, n, end, pts) {
  const stop = end === "last" ? n - 1 : -1, left = new Set(pts.map((_, i) => i).filter((i) => i && i !== stop));
  let o = [0];
  while (left.size) { const a = o[o.length - 1]; let b = -1; for (const i of left) if (b < 0 || D[a][i] < D[a][b]) b = i; o.push(b); left.delete(b); }
  if (stop > 0) o.push(stop);
  const last = stop > 0 ? n - 2 : n - 1, next = (i) => (i + 1 < n ? o[i + 1] : end === "start" ? o[0] : -1), d = (a, b) => (b < 0 ? 0 : D[a][b]);
  for (let better = true, round = 0; better && round < 200; round++) {
    better = false;
    for (let i = 1; i <= last; i++) for (let j = i; j <= last; j++) {
      const a = o[i - 1], b = o[i], c = o[j], e = next(j);
      if (j > i && d(a, c) + d(b, e) < d(a, b) + d(c, e) - 1e-6) { o = [...o.slice(0, i), ...o.slice(i, j + 1).reverse(), ...o.slice(j + 1)]; better = true; continue; }
      if (j - i > 2) continue;                                 // up to three stops moved to a better place, either way round
      const gone = d(a, b) + d(c, e) - d(a, e), rest = [...o.slice(0, i), ...o.slice(j + 1)], part = o.slice(i, j + 1);
      for (let k = 1; k <= rest.length - (stop > 0 ? 1 : 0); k++) {
        const p = rest[k - 1], q = k < rest.length ? rest[k] : end === "start" ? rest[0] : -1;
        const one = d(p, b) + d(c, q), two = d(p, c) + d(b, q), add = Math.min(one, two) - d(p, q);
        if (add < gone - 1e-6) { o = [...rest.slice(0, k), ...(two < one ? part.reverse() : part), ...rest.slice(k)]; better = true; break; }
      }
      if (better) break;
    }
  }
  return o;
}
