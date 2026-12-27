// A piece of the real land as the field of a game: heights, slopes, forest, water, roads, and its picture. x to the right, y down, in metres from the corner.
//
// Contract:
//   loadField(api, {e, n (the middle), w, h (m), step, az = 0 (the bearing that is UP on the field, degrees from grid north), roads: bool, go: () => alive}) -> Promise<F | null>
//        throws an Error with .empty = true when over a third has no data
//   makeField({e, n, w, h, step, az, z, wood?, water?, road?}) -> F (pure);  F = {…, cols, rows, holes (share without data), late (the roads are not there yet), later: Promise<bool> (true = the roads are now in the field), bare (no land cover)}
//   F.at(x, y) -> height;  F.slope(x, y) -> [dz/dx, dz/dy];  F.is("wood" | "water" | "road", x, y) -> bool;  F.en(x, y) -> [e, n];  F.xy(e, n) -> [x, y];  F.in(x, y, edge = 0)
//   paintField(F, canvas, {snow, fine = 1 (pixels for a cell), lines = 0 (m between contour lines)}) -> the shaded picture
import { coverCells, waysWhole } from "/shared/atlas.js";
export function makeField(o) {
  const cols = Math.round(o.w / o.step), rows = Math.round(o.h / o.step), a = (o.az || 0) * Math.PI / 180, s = Math.sin(a), c = Math.cos(a), z = Float32Array.from(o.z), F = { ...o, cols, rows, z };
  // cells without data take the height of the nearest known one in their row, then of the row before
  let gone = 0; for (let r = 0; r < rows; r++) { let last = NaN; for (let k = 0; k < cols; k++) { const i = r * cols + k; if (z[i] === z[i]) last = z[i]; else { gone++; z[i] = last; } } last = NaN; for (let k = cols - 1; k >= 0; k--) { const i = r * cols + k; if (z[i] === z[i]) last = z[i]; else z[i] = last; } }
  for (let r = 1; r < rows; r++) for (let k = 0; k < cols; k++) if (z[r * cols + k] !== z[r * cols + k]) z[r * cols + k] = z[(r - 1) * cols + k]; for (let r = rows - 2; r >= 0; r--) for (let k = 0; k < cols; k++) if (z[r * cols + k] !== z[r * cols + k]) z[r * cols + k] = z[(r + 1) * cols + k];
  F.holes = gone / z.length; const cell = (x, y) => Math.max(0, Math.min(rows - 1, Math.floor(y / o.step))) * cols + Math.max(0, Math.min(cols - 1, Math.floor(x / o.step)));
  F.at = (x, y) => { const u = Math.max(0, Math.min(cols - 1.001, x / o.step - 0.5)), v = Math.max(0, Math.min(rows - 1.001, y / o.step - 0.5)), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, q = j * cols + i; return (z[q] * (1 - f) + z[q + 1] * f) * (1 - g) + (z[q + cols] * (1 - f) + z[q + cols + 1] * f) * g; };
  F.slope = (x, y) => { const d = o.step; return [(F.at(x + d, y) - F.at(x - d, y)) / (2 * d), (F.at(x, y + d) - F.at(x, y - d)) / (2 * d)]; };
  F.is = (k, x, y) => !!o[k]?.[cell(x, y)]; F.in = (x, y, m = 0) => x >= m && y >= m && x <= o.w - m && y <= o.h - m;
  F.en = (x, y) => { const u = x - o.w / 2, v = o.h / 2 - y; return [o.e + u * c + v * s, o.n - u * s + v * c]; }; F.xy = (e, n) => { const u = e - o.e, v = n - o.n; return [o.w / 2 + u * c - v * s, o.h / 2 - (u * s + v * c)]; }; return F;
}
export async function loadField(api, { e, n, w, h, step, az = 0, roads = true, go = () => true }) {
  const cols = Math.round(w / step), rows = Math.round(h / step), G = makeField({ e, n, w, h, step, az, z: new Float32Array(cols * rows) }), mid = Array.from({ length: cols * rows }, (_, i) => G.en((i % cols + 0.5) * step, (Math.floor(i / cols) + 0.5) * step)), z = new Float32Array(cols * rows).fill(NaN), jobs = [], R = Math.hypot(w, h) / 2, side = 256 * Math.pow(2, Math.ceil(Math.log2(2 * R / 256))), x0 = Math.round(e - side / 2), y0 = Math.round(n - side / 2), box = [x0, y0, x0 + side, y0 + side];
  for (let i = 0; i < mid.length; i += 5000) jobs.push(api.post("/api/terrain/heights", { points: mid.slice(i, i + 5000).map((p) => [+p[0].toFixed(1), +p[1].toFixed(1)]), finest: step >= 24 ? 4 : step >= 12 ? 3 : step >= 6 ? 2 : 1 }).then((r) => r.h.forEach((v, k) => { if (v !== null) z[i + k] = v; })));
  const near = [e - R, n - R, e + R, n + R], later = roads ? waysWhole(near, { bridges: true }, go, 6).catch(() => null) : null, [, wood, wet] = await Promise.all([Promise.all(jobs), coverCells(box, 3), coverCells(box, 4)]); if (!go()) return null;
  const pick = (g) => g && Uint8Array.from(mid, ([a, b]) => g.on[Math.max(0, Math.min(g.px - 1, Math.floor((box[3] - b) / side * g.px))) * g.px + Math.max(0, Math.min(g.px - 1, Math.floor((a - x0) / side * g.px)))]), road = new Uint8Array(cols * rows);
  const line = (into, pts) => { for (let i = 1; i < pts.length; i++) { const [a, b] = [G.xy(...pts[i - 1]), G.xy(...pts[i])], d = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.ceil(d / step * 2); for (let q = 0; q <= k; q++) { const x = a[0] + (b[0] - a[0]) * q / (k || 1), y = a[1] + (b[1] - a[1]) * q / (k || 1); if (G.in(x, y, 0.01)) into[Math.floor(y / step) * cols + Math.floor(x / step)] = 1; } } };
  const water = pick(wet) || new Uint8Array(cols * rows);
  const F = makeField({ e, n, w, h, step, az, z, wood: pick(wood) || new Uint8Array(cols * rows), water, road }); F.bare = !wood || !wet; F.late = roads;
  // the roads may take long: the field is ready before them and gets them when they come
  F.later = later && later.then((w) => { if (!w || w.late) return false; for (const o of w.roads) if (!/path|foot|track|steps|cycle|bridle/.test(o.type)) line(road, o.pts); F.late = false; return true; }); if (F.holes > 0.34) throw Object.assign(new Error("no terrain"), { empty: true }); return F;
}
export function paintField(F, canvas, { snow = false, fine = 1, lines = 0 } = {}) {
  const w = canvas.width = F.cols * fine, h = canvas.height = F.rows * fine, g = canvas.getContext("2d"), im = g.createImageData(w, h), turn = (F.az || 0) * Math.PI / 180, d = F.step / fine;
  // the light comes from the north-west of the map, also when the field is turned
  const lx = -Math.sin(Math.PI / 4 + turn), ly = -Math.cos(Math.PI / 4 + turn), before = new Float32Array(w);
  for (let r = 0; r < h; r++) for (let c = 0, left = 0; c < w; c++) {
    const x = (c + 0.5) * d, y = (r + 0.5) * d, i = Math.floor(r / fine) * F.cols + Math.floor(c / fine), [dx, dy] = F.slope(x, y), k = Math.max(0.45, Math.min(1.25, (1 - (dx * lx + dy * ly) * 0.9) / Math.sqrt(1 + dx * dx + dy * dy))), col = F.water?.[i] ? [84, 150, 200] : F.road?.[i] ? [128, 122, 116] : F.wood?.[i] ? (snow ? [96, 128, 110] : [92, 132, 82]) : snow ? [206, 218, 234] : [170, 196, 128];
    let q = k; if (lines) { const b = Math.floor(F.at(x, y) / lines); if ((c && b !== left) || (r && b !== before[c])) q *= b % 5 ? 0.86 : 0.7; left = b; before[c] = b; } const p = 4 * (r * w + c); for (let e = 0; e < 3; e++) im.data[p + e] = Math.min(255, col[e] * q); im.data[p + 3] = 255;
  }
  g.putImageData(im, 0, 0); return canvas;
}
