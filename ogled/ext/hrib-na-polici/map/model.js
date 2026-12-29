// »Hrib na polici«: a square of the terrain as a solid for a 3D printer, with a base, a raised name on a lip in front and the walked path cut in.
// Everything is one height field (mm) with walls and a flat bottom, so the solid is always closed.
//
// Contract:
//   field({h, count, step}, {mm (side of the print), base (mm), times (heights × this), path?: [[col, row] …] cells, groove (mm, deep), wide (mm), label?: {w, h, on: Uint8Array}})
//        -> {z: Float64Array (cols × rows, mm, rows from the back), cols, rows, cell (mm), top (mm), depth (mm, front to back)}
//   smooth(h, count, cells) -> Float64Array      evened out over so many cells (it takes bumps away, it adds nothing that is true)
//   withHouses({h, count, step}, {e, n} (the north-west corner, D96), houses [{ring, eaves (m), planes [[A, B, C] …], W}], mm per m) -> {h, shown, thin}      thin: how many are narrower than NOZZLE in the print, or have no point of the grid
//   inside(ring, x, y) -> bool
//   maskOf(ring [[col, row] …], count) -> Uint8Array (count - 1)² of the cells inside; never two that touch only with a corner
//   solid(field, {mask, under}) -> Float32Array of triangles (9 numbers each, mm; x right, y back, z up; outward)      under: Float64Array, how far the bottom is cut in (mm)
//   pieces(field, {w, d} (the plate, mm)) -> [{name "A1", c0, c1, r0, r1}] rows A … from the back;   part(field, piece) -> field;   number(field, "A1") -> under (read from below)
//   filled(field, plate) -> the pieces that are not empty
//   triangles(cols, rows) -> how many (without a mask);   zip([{name, data}]) -> Uint8Array
//   stl(triangles, title) -> Uint8Array (binary STL);  volume(triangles) -> cm³;  scaleOf(size m, mm) -> 1 : this
export const NOZZLE = 0.8;                                    // mm: what is thinner does not print well
const LIP = 0.09;                                             // the lip with the name, share of the side
export const scaleOf = (size, mm) => size * 1000 / mm;

export function field({ h, count, step }, { mm, base = 3, times = 1, path = null, groove = 0.8, wide = 1.6, label = null, mask = null }) {
  const cell = mm / (count - 1), k = cell / step * times;     // the corners of the solid are the middles of the outer cells
  let low = Infinity;
  if (mask) for (let i = 0; i < mask.length; i++) { if (mask[i]) { const a = Math.floor(i / (count - 1)) * count + i % (count - 1); low = Math.min(low, h[a], h[a + 1], h[a + count], h[a + count + 1]); } }
  else for (const v of h) low = Math.min(low, v);
  const lip = label && !mask ? Math.max(6, Math.round(count * LIP)) : 0, rows = count + lip, z = new Float64Array(count * rows).fill(base);
  for (let i = 0; i < h.length; i++) z[i] = base + Math.max(0, h[i] - low) * k;
  // wide enough for the nozzle, and never only corner to corner: then the walls between the cells would close it
  const R = Math.max(1, wide / 2 / cell), cut = new Set();
  for (const [c0, r0] of path || []) for (let r = Math.max(0, Math.ceil(r0 - R)); r <= Math.min(count - 1, r0 + R); r++) for (let c = Math.max(0, Math.ceil(c0 - R)); c <= Math.min(count - 1, c0 + R); c++) if (Math.hypot(c - c0, r - r0) <= R) cut.add(r * count + c);
  for (const i of cut) {
    const ground = base + (h[i] - low) * k;
    z[i] = Math.max(base / 2, ground - groove);
  }
  if (lip) for (let r = 0; r < lip; r++) for (let c = 0; c < count; c++) {
    const x = Math.floor(c / count * label.w), y = Math.floor(r / lip * label.h);
    if (label.on[y * label.w + x]) z[(count + r) * count + c] = base + 0.8;
  }
  let top = 0;
  if (mask) { for (let i = 0; i < mask.length; i++) if (mask[i]) { const a = Math.floor(i / (count - 1)) * count + i % (count - 1); top = Math.max(top, z[a], z[a + 1], z[a + count], z[a + count + 1]); } }
  else for (const v of z) top = Math.max(top, v);
  return { z, cols: count, rows, cell, top, depth: (rows - 1) * cell, mask };
}
export function smooth(h, count, cells, rows = count) {
  const R = Math.round(cells);
  let a = Float64Array.from(h);
  if (R < 1) return a;
  for (let pass = 0; pass < 3; pass++) for (const [one, next, lines, long] of [[1, count, rows, count], [count, 1, count, rows]]) {      // three even means one after another are nearly a bell
    const b = new Float64Array(a.length);
    for (let l = 0; l < lines; l++) {
      const at = (i) => a[l * next + Math.max(0, Math.min(long - 1, i)) * one];
      let sum = 0;
      for (let i = -R; i <= R; i++) sum += at(i);
      for (let i = 0; i < long; i++) { b[l * next + i * one] = sum / (2 * R + 1); sum += at(i + R + 1) - at(i - R); }
    }
    a = b;
  }
  return a;
}
export const inside = (ring, x, y) => { let on = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if (b > y !== d > y && x < (c - a) * (y - b) / (d - b) + a) on = !on; } return on; };
export function withHouses({ h, count, rows = count, step }, { e, n }, houses, k) {
  const out = Float64Array.from(h), cl = (v) => Math.max(0, Math.min(count - 1, v));
  let shown = 0, thin = 0;
  for (const o of houses) {
    const xs = o.ring.map((p) => (p[0] - e) / step), ys = o.ring.map((p) => (n - p[1]) / step), ground = xs.reduce((s, x, i) => s + h[Math.max(0, Math.min(rows - 1, Math.round(ys[i]))) * count + cl(Math.round(x))], 0) / xs.length;
    let cells = 0;
    for (let r = Math.max(0, Math.ceil(Math.min(...ys))); r <= Math.min(rows - 1, Math.max(...ys)); r++) for (let c = Math.max(0, Math.ceil(Math.min(...xs))); c <= Math.min(count - 1, Math.max(...xs)); c++) {
      const x = e + c * step, y = n - r * step;
      if (!inside(o.ring, x, y)) continue;
      const i = r * count + c, roof = o.planes.length ? Math.max(0, Math.min(...o.planes.map(([A, B, C]) => A * x + B * y + C))) : 0;
      out[i] = Math.max(out[i], ground + o.eaves + roof);
      cells++;
    }
    if (cells) shown++;
    if (!cells || o.W * k < NOZZLE) thin++;
  }
  return { h: out, shown, thin };
}
// a piece of a large model with a grid of its own, finer by `s` in each direction. The neighbours have the same points on the edge between them, so they fit.
//   finerBy(f, most = MOST_BYTES) -> s: the points stay 0.4 mm apart or more and all files together under `most` bytes
//   around({c0, c1, r0, r1}, {step, count}, {e, n}, s, edge) -> {e, n (its north-west corner), step, cols, rows, m}: the points to read, with a strip of m points (edge metres) around, so that a house on the seam stands the same in both
//   finePiece(f, g, p, a, h (heights of the points, houses included), {low, k, base}) -> as part(): the way and the name come from the coarse model
export const MOST_BYTES = 300e6;
export const finerBy = (f, most = MOST_BYTES) => Math.max(1, Math.floor(Math.min(f.cell / 0.4, Math.sqrt(most / (100 * f.cols * f.rows)))));
export function around({ c0, c1, r0, r1 }, { step, count }, { e, n }, s, edge) {
  const fine = step / s, m = Math.ceil(edge / fine), last = Math.min(r1, count - 1);
  return { e: e + c0 * step - m * fine, n: n - r0 * step + m * fine, step: fine, cols: (c1 - c0) * s + 1 + 2 * m, rows: Math.max(0, last - r0) * s + 1 + 2 * m, m, s };
}
export function finePiece(f, g, { c0, c1, r0, r1 }, a, h, { low, k, base }) {
  const cols = (c1 - c0) * a.s + 1, rows = (r1 - r0) * a.s + 1, z = new Float64Array(cols * rows), end = (g.count - 1 - r0) * a.s;
  let top = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const C = c0 + Math.round(c / a.s), R = r0 + Math.round(r / a.s), was = f.z[R * f.cols + C];
    let v = was;
    if (r <= end) {
      const cut = R < g.count ? Math.min(0, was - (base + Math.max(0, g.h[R * g.count + C] - low) * k)) : 0;
      v = base + Math.max(0, h[(r + a.m) * a.cols + c + a.m] - low) * k;
      if (cut < -1e-6) v = Math.max(base / 2, v + cut);
    }
    top = Math.max(top, z[r * cols + c] = v);
  }
  return { z, cols, rows, cell: f.cell / a.s, top, depth: (rows - 1) * f.cell / a.s, mask: null, any: true };
}
export function maskOf(ring, count) {
  const n = count - 1, m = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) m[r * n + c] = inside(ring, c + 0.5, r + 0.5) ? 1 : 0;
  for (let again = true; again;) {
    again = false;
    for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) {
      const i = r * n + c, a = m[i], b = m[i + 1], d = m[i + n], e = m[i + n + 1];
      if (a === e && b === d && a !== b) { m[a ? i + 1 : i] = 1; again = true; }
    }
  }
  return m;
}
export const triangles = (cols, rows) => 2 * (cols - 1) * (rows - 1) + 6 * (cols - 1 + rows - 1);
export function solid({ z, cols, rows, cell, mask: own }, { mask = own, under = null } = {}) {
  const w = cols - 1, d = rows - 1, on = (c, r) => c >= 0 && r >= 0 && c < w && r < d && (!mask || mask[r * w + c] === 1), whole = !mask && !under;
  const X = (c) => c * cell, Y = (r) => (d - r) * cell, Z = (c, r) => z[r * cols + c], U = (c, r) => (under ? under[r * cols + c] : 0);
  let n = 0, o = 0;
  if (whole) n = triangles(cols, rows);
  else for (let r = 0; r < d; r++) for (let c = 0; c < w; c++) if (on(c, r)) n += 4 + 2 * (!on(c - 1, r) + !on(c + 1, r) + !on(c, r - 1) + !on(c, r + 1));
  const out = new Float32Array(n * 9);
  const tri = (ax, ay, az, bx, by, bz, cx, cy, cz) => { out[o] = ax; out[o + 1] = ay; out[o + 2] = az; out[o + 3] = bx; out[o + 4] = by; out[o + 5] = bz; out[o + 6] = cx; out[o + 7] = cy; out[o + 8] = cz; o += 9; };
  const wall = (c0, r0, c1, r1) => {                          // seen from outside the first point is on the left
    tri(X(c0), Y(r0), U(c0, r0), X(c1), Y(r1), U(c1, r1), X(c1), Y(r1), Z(c1, r1)); tri(X(c0), Y(r0), U(c0, r0), X(c1), Y(r1), Z(c1, r1), X(c0), Y(r0), Z(c0, r0));
  };
  for (let r = 0; r < d; r++) for (let c = 0; c < w; c++) {
    if (!on(c, r)) continue;
    const x = X(c), y = Y(r), x1 = X(c + 1), y1 = Y(r + 1);
    tri(x, y, Z(c, r), x, y1, Z(c, r + 1), x1, y1, Z(c + 1, r + 1)); tri(x, y, Z(c, r), x1, y1, Z(c + 1, r + 1), x1, y, Z(c + 1, r));
    if (!whole) { tri(x, y, U(c, r), x1, y1, U(c + 1, r + 1), x, y1, U(c, r + 1)); tri(x, y, U(c, r), x1, y, U(c + 1, r), x1, y1, U(c + 1, r + 1)); }
    if (!on(c, r + 1)) wall(c, r + 1, c + 1, r + 1);
    if (!on(c, r - 1)) wall(c + 1, r, c, r);
    if (!on(c - 1, r)) wall(c, r, c, r + 1);
    if (!on(c + 1, r)) wall(c + 1, r + 1, c + 1, r);
  }
  if (whole) {                                                // a flat bottom needs only one point in the middle
    const mx = X(w) / 2, my = Y(0) / 2, fan = (c0, r0, c1, r1) => tri(mx, my, 0, X(c1), Y(r1), 0, X(c0), Y(r0), 0);
    for (let c = 0; c < w; c++) { fan(c, d, c + 1, d); fan(c + 1, 0, c, 0); }
    for (let r = 0; r < d; r++) { fan(0, r, 0, r + 1); fan(w, r + 1, w, r); }
  }
  return out;
}

// ------------------------------------------------------------------ in pieces, as large as the plate of the printer
export function pieces({ cols, rows, cell }, { w, d }) {
  const cuts = (n, most) => { const k = Math.ceil((n - 1) / Math.max(1, Math.floor(most / cell + 1e-6))); return Array.from({ length: k + 1 }, (_, i) => Math.round(i * (n - 1) / k)); }, C = cuts(cols, w), R = cuts(rows, d), out = [];
  const letters = (i) => (i > 25 ? letters(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + i % 26);
  for (let r = 0; r + 1 < R.length; r++) for (let c = 0; c + 1 < C.length; c++) out.push({ name: `${letters(r)}${c + 1}`, c0: C[c], c1: C[c + 1], r0: R[r], r1: R[r + 1] });
  return out;
}
// (only those with something of the outline in them)
export const filled = (f, plate) => pieces(f, plate).filter((p) => { if (!f.mask) return true; for (let r = p.r0; r < p.r1; r++) for (let c = p.c0; c < p.c1; c++) if (f.mask[r * (f.cols - 1) + c]) return true; return false; });
export function part({ z, cols, cell, mask }, { c0, c1, r0, r1 }) {
  const w = c1 - c0 + 1, d = r1 - r0 + 1, out = new Float64Array(w * d), m = mask ? new Uint8Array((w - 1) * (d - 1)) : null;
  let top = 0, any = !mask;
  for (let r = 0; r < d; r++) for (let c = 0; c < w; c++) { top = Math.max(top, out[r * w + c] = z[(r + r0) * cols + c + c0]); if (m && r < d - 1 && c < w - 1 && (m[r * (w - 1) + c] = mask[(r + r0) * (cols - 1) + c + c0])) any = true; }
  return { z: out, cols: w, rows: d, cell, top, depth: (d - 1) * cell, mask: m, any };
}
const SIGNS = { A: "2555755", B: "6556556", C: "3444443", D: "6555556", E: "7446447", F: "7446444", G: "3445553", H: "5557555", 1: "2622227", 2: "6112447", 3: "6112116", 4: "1355711", 5: "7446116", 6: "3446552", 7: "7112222", 8: "2552552", 9: "2553116", 0: "2555552" };
export function number({ cols, rows, cell, mask }, text) {      // cut into the bottom, to be read when the piece is turned over
  const wide = text.length * 4 - 1, px = Math.max(1.2, cell * 2);
  if ([...text].some((s) => !SIGNS[s]) || wide * px > (cols - 1) * cell * 0.8 || 7 * px > (rows - 1) * cell * 0.8) return null;
  const out = new Float64Array(cols * rows), x0 = ((cols - 1) * cell + wide * px) / 2, y0 = ((rows - 1) * cell - 7 * px) / 2;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = Math.floor((x0 - c * cell) / px), y = Math.floor((r * cell - y0) / px), s = x >= 0 && x < wide && y >= 0 && y < 7 && x % 4 < 3 ? SIGNS[text[x >> 2]] : "";
    if (!(s && +s[y] >> (2 - x % 4) & 1)) continue;
    // with an outline: only where the whole number has material above it
    if (mask) for (const [a, b] of [[c - 1, r - 1], [c, r - 1], [c - 1, r], [c, r]]) if (!mask[b * (cols - 1) + a]) return null;
    out[r * cols + c] = 0.6;
  }
  return out;
}
// STL files in one download, without packing. zipper(keep) takes them one after another: keep(bytes) puts a file away (a Blob, which a browser may keep on the disk), so not all of them lie in the memory at once
//   -> {add(name, data), end() -> [parts of the zip in order], count}
export function zipper(keep = (x) => x) {
  const T = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; }), enc = new TextEncoder(), out = [], end = [];
  let at = 0, count = 0;
  const add = (name, data) => {
    let crc = 0xffffffff; for (const b of data) crc = T[(crc ^ b) & 255] ^ crc >>> 8;
    const nm = enc.encode(name), head = (sig, more) => { const v = new DataView(new ArrayBuffer(more ? 46 : 30)), k = more ? 2 : 0; v.setUint32(0, sig, true); if (more) v.setUint16(4, 20, true); v.setUint16(4 + k, 20, true); v.setUint16(6 + k, 0x800, true); v.setUint16(12 + k, 0x5c21, true);
      v.setUint32(14 + k, (crc ^ 0xffffffff) >>> 0, true); v.setUint32(18 + k, data.length, true); v.setUint32(22 + k, data.length, true); v.setUint16(26 + k, nm.length, true); if (more) v.setUint32(42, at, true); return new Uint8Array(v.buffer); };
    end.push(head(0x02014b50, true), nm); out.push(head(0x04034b50, false), nm, keep(data));
    at += 30 + nm.length + data.length; count++;
  };
  const finish = () => {
  const size = end.reduce((n, x) => n + x.length, 0), v = new DataView(new ArrayBuffer(22));
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, count, true); v.setUint16(10, count, true); v.setUint32(12, size, true); v.setUint32(16, at, true);
  return [...out, ...end, new Uint8Array(v.buffer)];
  };
  return { add, end: finish, get count() { return count; } };
}
export function zip(files) {
  const z = zipper(); for (const { name, data } of files) z.add(name, data);
  const parts = z.end(), all = new Uint8Array(parts.reduce((n, x) => n + x.length, 0)); let i = 0;
  for (const x of parts) { all.set(x, i); i += x.length; }
  return all;
}
export function volume(t) {
  let v = 0;
  for (let i = 0; i < t.length; i += 9) v += t[i] * (t[i + 4] * t[i + 8] - t[i + 5] * t[i + 7]) - t[i + 1] * (t[i + 3] * t[i + 8] - t[i + 5] * t[i + 6]) + t[i + 2] * (t[i + 3] * t[i + 7] - t[i + 4] * t[i + 6]);
  return v / 6000;
}
export function stl(t, title) {
  const n = t.length / 9, b = new DataView(new ArrayBuffer(84 + n * 50));
  [...title.normalize("NFD").replace(/[^\x20-\x7e]/g, "")].slice(0, 79).forEach((c, i) => b.setUint8(i, c.charCodeAt(0)));
  b.setUint32(80, n, true);
  for (let i = 0; i < n; i++) {
    const p = t.subarray(i * 9, i * 9 + 9), u = [p[3] - p[0], p[4] - p[1], p[5] - p[2]], v = [p[6] - p[0], p[7] - p[1], p[8] - p[2]];
    const m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...m) || 1, at = 84 + i * 50;
    m.forEach((x, k) => b.setFloat32(at + k * 4, x / l, true));
    p.forEach((x, k) => b.setFloat32(at + 12 + k * 4, x, true));
  }
  return new Uint8Array(b.buffer);
}
