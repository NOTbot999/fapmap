// The ground plan of things that people put on a square (pure): sizes, corners, overlaps, free ways. The things in 3D: things.js; the window: yard.js.
//
// Contract:
//   KINDS = {id: {icon, w, d, h}}      real sizes in metres: width, depth, height;  a thing = {kind, x, z, turn (degrees)}: metres from the middle, x east, z SOUTH
//   corners(thing) -> [[x, z] × 4];  holds(ring, x, z);  clash(a, b) -> bool (they overlap by more than 5 cm)
//   ground({r, step = 0.25, solid (x, z) => bool}) -> Uint8Array of the cells that are full (buildings), for `base`
//   raster({r, step = 0.25, solid | base, things}) -> R {n, step, r, out (outside the circle), full, near: Float32Array (m from the middle of a cell to the nearest obstacle)}
//   flood(R, width, starts?) -> Uint8Array: 1 = one gets there from the edge of the circle by ways at least `width` metres wide (on the safe side: a way up to two cells wider may be refused, a narrower one never passes)
//   doors(R, F, rr) -> how many separate openings of a circle of rr metres in the middle are reached (Infinity = open all round);  touches(R, F, thing, reach) -> bool: a reached cell lies within `reach` of the thing
export const KINDS = {
  tree: { icon: "🌳", w: 4, d: 4, h: 7 }, bench: { icon: "🪑", w: 1.8, d: 0.6, h: 0.85 }, bed: { icon: "🥕", w: 2.4, d: 1.2, h: 0.5 }, lawn: { icon: "🟩", w: 10, d: 10, h: 0.1 }, fountain: { icon: "⛲", w: 3, d: 3, h: 1.6 }, pond: { icon: "🦆", w: 8, d: 5, h: 0.1 },
  play: { icon: "🎠", w: 8, d: 8, h: 3 }, skate: { icon: "🛹", w: 20, d: 12, h: 1.5 }, pitch: { icon: "🏀", w: 28, d: 15, h: 3.9 }, screen: { icon: "🎬", w: 10, d: 1.2, h: 7 }, chairs: { icon: "💺", w: 3, d: 4, h: 0.9 }, bikes: { icon: "🚲", w: 5, d: 2, h: 0.9 },
  cafe: { icon: "⛱️", w: 3, d: 3, h: 2.6 }, lamp: { icon: "💡", w: 0.4, d: 0.4, h: 5 }, stage: { icon: "🎤", w: 8, d: 6, h: 5 }, stall: { icon: "⛺", w: 3, d: 2.5, h: 2.6 }, set: { icon: "🍻", w: 2.2, d: 1.6, h: 0.78 }, toilet: { icon: "🚻", w: 1.1, d: 1.1, h: 2.3 },
};
const RAD = Math.PI / 180;
export function corners({ kind, x, z, turn = 0 }) { const { w, d } = KINDS[kind], c = Math.cos(turn * RAD), s = Math.sin(turn * RAD); return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([a, b]) => [x + a * c - b * s, z + a * s + b * c]); }
export const holds = (ring, x, z) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if ((ring[i][1] > z) !== (ring[j][1] > z) && x < (ring[j][0] - ring[i][0]) * (z - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) c = !c; return c; };
export function clash(a, b) {
  const A = corners(a), B = corners(b); for (const R of [A, B]) for (let i = 0; i < 2; i++) { const dx = R[i + 1][0] - R[i][0], dz = R[i + 1][1] - R[i][1], l = Math.hypot(dx, dz), on = (Q) => { const v = Q.map(([x, z]) => (x * dx + z * dz) / l); return [Math.min(...v), Math.max(...v)]; }, [p, q] = on(A), [r, s] = on(B); if (Math.min(q, s) - Math.max(p, r) < 0.05) return false; } return true;
}
const FLAT = new Set(["lawn"]);                                     // one walks over it
export function ground({ r, step = 0.25, solid }) { const n = Math.ceil(2 * r / step), full = new Uint8Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (solid((i + 0.5) * step - r, (j + 0.5) * step - r)) full[j * n + i] = 1; return full; }
export function raster({ r, step = 0.25, solid, base = ground({ r, step, solid }), things }) {
  const n = Math.ceil(2 * r / step), full = Uint8Array.from(base), out = new Uint8Array(n * n), at = (i) => (i + 0.5) * step - r; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = at(i), z = at(j), k = j * n + i; if (x * x + z * z > r * r) out[k] = 1; }
  for (const t of things) { if (FLAT.has(t.kind)) continue; const c = corners(t), lo = (a) => Math.max(0, Math.floor((Math.min(...c.map((p) => p[a])) + r) / step)), hi = (a) => Math.min(n - 1, Math.floor((Math.max(...c.map((p) => p[a])) + r) / step)); for (let j = lo(1); j <= hi(1); j++) for (let i = lo(0); i <= hi(0); i++) if (holds(c, at(i), at(j))) full[j * n + i] = 1; const i = Math.floor((t.x + r) / step), j = Math.floor((t.z + r) / step); if (i >= 0 && j >= 0 && i < n && j < n) full[j * n + i] = 1; }
  // the exact distance to the nearest full cell, first by columns, then by rows
  const g = new Float32Array(n * n).fill(1e6), near = new Float32Array(n * n), M = Math.ceil(3 / step); for (let i = 0; i < n; i++) { let d = 1e6; for (let j = 0; j < n; j++) { d = full[j * n + i] ? 0 : d + 1; g[j * n + i] = d; } d = 1e6; for (let j = n - 1; j >= 0; j--) { d = full[j * n + i] ? 0 : d + 1; g[j * n + i] = Math.min(g[j * n + i], d); } }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let b = 1e12; for (let k = Math.max(0, i - M); k <= Math.min(n - 1, i + M); k++) { const v = (k - i) ** 2 + g[j * n + k] ** 2; if (v < b) b = v; } near[j * n + i] = Math.min(3, Math.sqrt(b) * step); }
  return { n, step, r, out, full, near };
}
const edge = (R, k) => { const { n, out } = R, i = k % n, j = (k / n) | 0; return !out[k] && (i === 0 || j === 0 || i === n - 1 || j === n - 1 || out[k - 1] || out[k + 1] || out[k - n] || out[k + n]); }, fits = (R, k, width) => !R.out[k] && !R.full[k] && R.near[k] - R.step >= width / 2 - 1e-6;
export function flood(R, width, starts = null) {
  const { n } = R, F = new Uint8Array(n * n), q = starts ? [...starts] : []; if (!starts) for (let k = 0; k < n * n; k++) if (fits(R, k, width) && edge(R, k)) q.push(k); for (const k of q) F[k] = 1;
  for (let h = 0; h < q.length; h++) { const k = q[h], i = k % n, j = (k / n) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, y = j + b, m = y * n + x; if (x < 0 || y < 0 || x >= n || y >= n || F[m] || !fits(R, m, width)) continue; F[m] = 1; q.push(m); } } return F;
}
export function doors(R, F, rr) { const N = 1440, on = Array.from({ length: N }, (_, i) => { const a = i * 2 * Math.PI / N, x = Math.floor((rr * Math.cos(a) + R.r) / R.step), y = Math.floor((rr * Math.sin(a) + R.r) / R.step); return F[y * R.n + x] === 1; }); if (on.every(Boolean)) return Infinity; let c = 0; on.forEach((v, i) => { if (v && !on[(i + N - 1) % N]) c++; }); return c; }
export function touches(R, F, thing, reach) {
  const { w, d } = KINDS[thing.kind], c = Math.cos(-thing.turn * RAD || 0), s = Math.sin(-thing.turn * RAD || 0), { n, step, r } = R, m = Math.hypot(w, d) / 2 + reach, lo = (v) => Math.max(0, Math.floor((v - m + r) / step)), hi = (v) => Math.min(n - 1, Math.floor((v + m + r) / step));
  for (let j = lo(thing.z); j <= hi(thing.z); j++) for (let i = lo(thing.x); i <= hi(thing.x); i++) { if (!F[j * n + i]) continue; const a = (i + 0.5) * step - r - thing.x, b = (j + 0.5) * step - r - thing.z, u = Math.abs(a * c - b * s) - w / 2, v = Math.abs(a * s + b * c) - d / 2; if (Math.hypot(Math.max(0, u), Math.max(0, v)) <= reach) return true; } return false;
}
