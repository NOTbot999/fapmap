// The water level of the mod »Gladina« (docs/PLAN_MODI.md 1): pure numbers, no three.js and no page, so node tests it.
//
// Contract:
//   MIN, MAX                      the level's range in metres above sea level (the Adriatic is 0 m)
//   SPEEDS                        the rise speeds offered, m/s
//   clampLevel(x) -> number       a level in range (not rounded: 1 m/s rising adds ~0.02 m a frame); NaN -> 0
//   PRESETS                       [{id, level}] the sea presets (sea level + 1 / 10 / 100 m)
//   rise(level, speed, dt) -> number          the level after dt seconds of rising (stops at MAX)
//   describe(level, ground, camZ) -> {ground, depth, flooded, under}
//       ground: height of the ground under the camera or null; depth: level - ground (> 0 = under water);
//       flooded: the ground is under water; under: the camera itself is under the water surface
//   sliderToLevel(t), levelToSlider(x)   0..1 slider <-> level, finer near the sea (most questions are low levels)
//   parseLevel(text) -> number | null    "12,5" or "12.5 m" -> 12.5 (slider and typed levels: 0.1 m steps)

export const MIN = -50;
export const MAX = 3000;
export const SPEEDS = [1, 10, 50];
export const PRESETS = [
  { id: "sea1", level: 1 },
  { id: "sea10", level: 10 },
  { id: "sea100", level: 100 },
];

export function clampLevel(x) {
  const v = Number(x);
  if (!Number.isFinite(v)) return 0;
  return Math.min(MAX, Math.max(MIN, v));
}

export function rise(level, speed, dt) {
  const s = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const t = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 2)) : 0;        // a long pause (hidden tab) is not a jump
  return Math.min(MAX, level + s * t);
}

export function describe(level, ground, camZ) {
  const g = Number.isFinite(ground) ? ground : null;
  const depth = g === null ? null : Math.round((level - g) * 10) / 10;
  return {
    ground: g,
    depth,
    flooded: depth !== null && depth > 0,
    under: Number.isFinite(camZ) && camZ < level,
  };
}

// the slider: a square curve, so the first quarter of it covers 0–190 m (the sea and the valleys) finely
const SPAN = MAX - MIN;
export function sliderToLevel(t) {
  const u = Math.min(1, Math.max(0, Number(t) || 0));
  return Math.round(clampLevel(MIN + SPAN * u * u) * 10) / 10;
}
export function levelToSlider(x) {
  return Math.sqrt((clampLevel(x) - MIN) / SPAN);
}

export function parseLevel(text) {
  const m = String(text ?? "").replace(",", ".").match(/-?\d+(\.\d+)?/);
  if (!m) return null;
  return Math.round(clampLevel(parseFloat(m[0])) * 10) / 10;
}
