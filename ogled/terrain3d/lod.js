// Level-of-detail choices for Slovenija 3D (phase 11 piece 11). Pure code (no scene, no DOM): used by
// buildings.js and workshop3d.js, tested in node (tests/test_lod.py).
//
// Contract:
//   pickLevel(d, cur, limits, band = 0.1) -> level      limits = ascending upper distances of the levels (m);
//       level i is shown up to limits[i], level limits.length = nothing (beyond the last limit). With hysteresis:
//       the current level `cur` (null = none yet) is kept while d stays within its range widened by `band`
//       (a share of the limit), so a camera on a border does not make the level flicker.
//   workshopLimits(model, lods) -> [{model, max}]   the levels of a workshop object: the full model (url), then lods
//       ({model: url, max_distance_m}) sorted by max_distance_m; the full model is shown up to a quarter of the
//       first LOD's max_distance_m (at least 30 m), each LOD up to its own max_distance_m, nothing beyond the last;
//       no LODs: the full model at every distance. Wrong entries (no url, no positive distance) are skipped.
//       Every distance is multiplied by k (default: the factor set with setWorkshopScale, 1 until then).
//   setWorkshopScale(k)   the 🖥 Zmogljivost računalnika factor on workshop LOD distances (quality.js workshopK);
//       workshop3d.js picks it up at its next load()
//   caveLimits(model, lods, k = 1) -> [{model, max}]   the same levels for a workshop cave's shell (caves3d.js),
//       except that the last one stays at every distance (a cave never disappears; its far version is a simplified
//       shell) and that the full shell's distance is multiplied by k (quality.js caveFullK), the rest kept ascending
//   groupByLevel(levels, n) -> [[instance index, …] per level]   (levels[i] = level of instance i; n levels)
//   boxDistance(x, y, z, box) -> metres from a point to an axis-aligned box [x0, y0, z0, x1, y1, z1] (0 inside)
//   BUILDING_LIMITS: full building meshes up to 1.5 km, the coarse ones beyond

export const BUILDING_LIMITS = [1500, Infinity];
export const BUILDING_BAND = 0.12;
const FULL_SHARE = 0.25;
const FULL_MIN = 30;

function plainLevel(d, limits) {
  for (let i = 0; i < limits.length; i++) if (d <= limits[i]) return i;
  return limits.length;
}

export function pickLevel(d, cur, limits, band = 0.1) {
  const plain = plainLevel(d, limits);
  if (cur === null || cur === undefined || cur === plain || cur < 0 || cur > limits.length) return plain;
  const lo = cur > 0 ? limits[cur - 1] * (1 - band) : -Infinity;
  const hi = cur < limits.length ? limits[cur] * (1 + band) : Infinity;
  return d >= lo && d <= hi ? cur : plain;
}

let workshopK = 1;

export function setWorkshopScale(k) { workshopK = Number.isFinite(k) && k > 0 ? k : 1; }

export function workshopLimits(model, lods, k = workshopK) {
  const list = (Array.isArray(lods) ? lods : [])
    .filter((l) => l && typeof l.model === "string" && l.model && Number(l.max_distance_m) > 0)
    .map((l) => ({ model: l.model, max: Number(l.max_distance_m) }))
    .sort((a, b) => a.max - b.max);
  if (!list.length) return [{ model, max: Infinity }];
  const levels = [{ model, max: Math.min(list[0].max, Math.max(FULL_MIN, list[0].max * FULL_SHARE)) }, ...list];
  return k === 1 ? levels : levels.map((l) => ({ ...l, max: l.max * k }));
}

export function caveLimits(model, lods, k = 1) {
  const list = workshopLimits(model, lods, 1);
  if (list.length > 1 && Number.isFinite(k) && k > 0) {
    list[0] = { ...list[0], max: list[0].max * k };
    for (let i = 1; i < list.length; i++) list[i] = { ...list[i], max: Math.max(list[i].max, list[i - 1].max) };
  }
  list[list.length - 1] = { ...list[list.length - 1], max: Infinity };
  return list;
}

export function groupByLevel(levels, n) {
  const out = Array.from({ length: n }, () => []);
  for (let i = 0; i < levels.length; i++) {
    const l = levels[i];
    if (l >= 0 && l < n) out[l].push(i);
  }
  return out;
}

export function boxDistance(x, y, z, box) {
  const [x0, y0, z0, x1, y1, z1] = box;
  return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1), Math.max(z0 - z, 0, z - z1));
}
