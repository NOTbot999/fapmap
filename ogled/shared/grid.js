// A square piece of the terrain as numbers, for the makers of the collection Atelje Slovenija (3D print, cross stitch, bricks).
//
// Contract:
//   readGrid(api, {e, n (the middle, D96/TM), size (m), count}) -> Promise<{h: Float64Array(count²) by rows from the north-west,
//        count, step (m), holes}>      the height in the middle of every cell; holes = cells without data (they get the lowest height; gridtool.js says so in the window);
//        throws an Error with .empty = true when more than half has no data
//        gaps: true = cells without data stay NaN and only {h, count, step} comes back
//   gridPoints(e, n, size, count) -> [[e, n] …] in that order (pure);  fillHoles(values) -> {h, holes, low, high} | null (pure)

const levelFor = (step) => Math.max(0, Math.min(5, Math.floor(Math.log2(step))));      // the terrain is kept at 1, 2, 4 … 32 m: the one nearest below the cell
const PART = 5000;                                           // the most /api/terrain/heights takes at once

export function gridPoints(e, n, size, count) {
  const step = size / count, out = [];
  for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) out.push([Math.round((e - size / 2 + (c + 0.5) * step) * 100) / 100, Math.round((n + size / 2 - (r + 0.5) * step) * 100) / 100]);
  return out;
}
export function fillHoles(values) {
  let low = Infinity, high = -Infinity, holes = 0;
  for (const v of values) if (Number.isFinite(v) && v !== null) { low = Math.min(low, v); high = Math.max(high, v); } else holes++;
  if (holes > values.length / 2) return null;
  return { h: Float64Array.from(values, (v) => (Number.isFinite(v) && v !== null ? v : low)), holes, low, high };
}
export async function readGrid(api, { e, n, size, count, gaps = false }) {
  const pts = gridPoints(e, n, size, count), all = [];
  for (let i = 0; i < pts.length; i += PART) all.push(...(await api.post("/api/terrain/heights", { points: pts.slice(i, i + PART), finest: levelFor(size / count) })).h);
  if (gaps) return { h: Float32Array.from(all, (v) => (v === null ? NaN : v)), count, step: size / count };
  const g = fillHoles(all);
  if (!g) throw Object.assign(new Error("no terrain here"), { empty: true });
  return { ...g, count, step: size / count };
}
