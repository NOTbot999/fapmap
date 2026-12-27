// Contour lines and filled shapes from a grid of numbers (marching squares). Pure; node tests it (tests/test_atelje.py).
//
// Contract:
//   contour(values, count, level) -> [[[x, y] …] …]     lines of the level in cells: x to the right, y down, 0 … count, values in the middle of their
//        cells; the higher side is on the right of the way they run; a closed line ends where it began
//   shapes(on: Uint8Array, count) -> [{ring, hole: bool}]    the outlines of the cells with 1, the biggest first, so holes are drawn over what they are in
//   thin(line, tol) -> the line with fewer points (Douglas–Peucker);  area(ring) -> signed;  steps(low, high, about) -> [level …] at round heights

export function contour(v, count, level) {
  const next = new Map(), out = [], at = (r, c) => v[r * count + c];
  const mix = (a, b) => { const t = (level - a) / (b - a); return Math.min(0.999, Math.max(0.001, t)); };
  // the crossing on the edge between two cells: its key and its place
  const across = (r, c) => [`h${r},${c}`, c + 0.5 + mix(at(r, c), at(r, c + 1)), r + 0.5], down = (r, c) => [`v${r},${c}`, c + 0.5, r + 0.5 + mix(at(r, c), at(r + 1, c))];
  const place = new Map(), into = new Set(), link = (a, b) => { place.set(a[0], [a[1], a[2]]); place.set(b[0], [b[1], b[2]]); next.set(a[0], b[0]); into.add(b[0]); };
  for (let r = 0; r + 1 < count; r++) for (let c = 0; c + 1 < count; c++) {
    const a = at(r, c), b = at(r, c + 1), d = at(r + 1, c + 1), e = at(r + 1, c), k = (a >= level ? 1 : 0) | (b >= level ? 2 : 0) | (d >= level ? 4 : 0) | (e >= level ? 8 : 0);
    if (!k || k === 15) continue;
    const N = () => across(r, c), S = () => across(r + 1, c), W = () => down(r, c), E = () => down(r, c + 1), mid = (a + b + d + e) / 4 >= level;
    // from … to: the high corners stay on the right
    if (k === 1) link(N(), W()); else if (k === 2) link(E(), N()); else if (k === 4) link(S(), E()); else if (k === 8) link(W(), S());
    else if (k === 3) link(E(), W()); else if (k === 6) link(S(), N()); else if (k === 12) link(W(), E()); else if (k === 9) link(N(), S());
    else if (k === 14) link(W(), N()); else if (k === 13) link(N(), E()); else if (k === 11) link(E(), S()); else if (k === 7) link(S(), W());
    else if (k === 5) { if (mid) { link(N(), E()); link(S(), W()); } else { link(N(), W()); link(S(), E()); } }
    else if (mid) { link(W(), N()); link(E(), S()); } else { link(E(), N()); link(W(), S()); }
  }
  const walk = (k) => { const line = [place.get(k)]; let q = next.get(k); next.delete(k); while (q !== undefined) { line.push(place.get(q)); const n = next.get(q); next.delete(q); q = n; } return line; };
  for (const k of [...next.keys()]) if (!into.has(k)) out.push(walk(k));       // the open ones from their beginning, then the closed ones
  for (const k of [...next.keys()]) if (next.has(k)) out.push(walk(k));
  return out;
}
export const area = (ring) => ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
export function shapes(on, count) {
  const c = count + 2, v = new Uint8Array(c * c);
  for (let r = 0; r < count; r++) v.set(on.subarray(r * count, (r + 1) * count), (r + 1) * c + 1);
  return contour(v, c, 0.5).map((l) => l.map(([x, y]) => [x - 1, y - 1])).map((ring) => ({ ring, a: area(ring) })).sort((p, q) => Math.abs(q.a) - Math.abs(p.a)).map(({ ring, a }) => ({ ring, hole: a < 0 }));
}
export function thin(line, tol) {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length), todo = [[0, line.length - 1]];
  keep[0] = keep[line.length - 1] = 1;
  while (todo.length) {
    const [i, j] = todo.pop(), a = line[i], b = line[j], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let far = tol, m = -1;
    for (let k = i + 1; k < j; k++) { const p = line[k], d = L > 1e-9 ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / L : Math.hypot(p[0] - a[0], p[1] - a[1]); if (d > far) { far = d; m = k; } }
    if (m > 0) { keep[m] = 1; todo.push([i, m], [m, j]); }
  }
  return line.filter((_, i) => keep[i]);
}
export function steps(low, high, about) {
  const every = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200].find((s) => (high - low) / s <= about) || 200, out = [];
  for (let v = Math.ceil(low / every + 1e-9) * every; v < high; v += every) out.push(v);
  return out;
}
