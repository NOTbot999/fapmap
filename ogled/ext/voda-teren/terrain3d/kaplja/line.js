// The line of a way for drawing (tool »Kaplja«): points the eye does not miss are left out.
// Before, a way was drawn with at most 2000 points: 111 km had one every 56 m, so the bends became straight lines.
//
// Contract: simplify(points, tol = 0.3, gap = 20) -> [{E, N, z, pipe?, i}]   i = the point's index in `points`; a point is
//   left out when it lies within tol metres of the line (TOL_Z in height) and the kept ones stay at most ~gap metres apart;
//   the first, the last and both ends of every pipe always stay

const TOL_Z = 0.4;                         // m

export function simplify(points, tol = 0.3, gap = 20) {
  const n = points.length, keep = new Uint8Array(n);
  if (!n) return [];
  keep[0] = keep[n - 1] = 1;
  const fixed = [0];
  for (let i = 1; i < n - 1; i++) if (points[i].pipe || points[i + 1].pipe) { keep[i] = 1; fixed.push(i); }
  if (n > 1) fixed.push(n - 1);
  const stack = fixed.slice(1).map((b, k) => [fixed[k], b]);
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a < 2) continue;
    const p = points[a], dE = points[b].E - p.E, dN = points[b].N - p.N, dz = points[b].z - p.z, l2 = dE * dE + dN * dN;
    let worst = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const e = points[i].E - p.E, m = points[i].N - p.N, u = l2 ? Math.min(1, Math.max(0, (e * dE + m * dN) / l2)) : 0;
      const off = Math.max(Math.hypot(e - u * dE, m - u * dN) / tol, Math.abs(points[i].z - p.z - u * dz) / TOL_Z);
      if (off > worst) { worst = off; at = i; }
    }
    if (worst <= 1) { if (l2 <= gap * gap) continue; at = (a + b) >> 1; }
    keep[at] = 1;
    stack.push([a, at], [at, b]);
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push({ ...points[i], i });
  return out;
}
