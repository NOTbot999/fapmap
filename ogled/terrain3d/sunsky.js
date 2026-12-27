// The sun in the sky of Slovenija 3D ("☀ Sonce na nebu" and "Pot sonca", ⛰ 3D teren → Sonce): pure helpers, no DOM
// and no three.js (run in node by tests/test_sunsky.py). sunsky3d.js draws with them.
//
// The scene: x east, y up, z south (north is -z), azimuth from north clockwise – the same as engine.setSunPosition.
// Everything in the sky is drawn at one large distance from the camera (just inside the far plane), so it never
// clips, keeps its size on the screen and is hidden by nearer mountains through the depth test.
//
// Contract:
//   SUN_DEG                         the apparent size of the whole drawing (rays included), degrees
//   skyDir(az, alt) -> [x, y, z]    unit vector towards that azimuth / altitude (degrees)
//   skyDistance(far) -> distance    where the sky is drawn for a camera far plane
//   spriteSize(dist, deg) -> size   world size that looks deg degrees wide at dist
//   sunFade(alt) -> 0..1            1 above the horizon, 0 once the disc has sunk below it (hidden)
//   sunTint(alt) -> [r, g, b]       0..1: white by day, orange low, red at the horizon (like the light)
//   glowStrength(alt) -> 0..1       the halo: strong by day, softer and wider-looking at sunset
//   sunPath(ms, lat, lon, stepMin = 5) -> {points: [{ms, azimuth, altitude, hour}], rise, set}
//       today's path (the Ljubljana calendar day of ms) from sunrise to sunset; samples on whole stepMin marks of
//       the clock, plus the rise and the set themselves; hour = a whole hour (bigger dot). Polar day: the whole day;
//       no sunrise at all: no points.
//   lerpDir(a, b, k) -> [x, y, z]   from direction a towards b by k (0..1), unit length (smooth moves)

import { sunPosition, sunTimes, fromLj, toLj } from "./sunpos.js";

const D = Math.PI / 180;
export const SUN_DEG = 3.6;

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

export function skyDir(az, alt) {
  const a = az * D, e = alt * D;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
}

export function skyDistance(far) { return far * 0.97; }

export function spriteSize(dist, deg) { return 2 * dist * Math.tan((deg * D) / 2); }

// the body of the drawn sun is ~55 % of the drawing: its edge is ~1° from the centre
export function sunFade(alt) { return smooth(-1, 0.6, alt); }

const WHITE = [1, 1, 1], ORANGE = [1, 0.74, 0.45], RED = [1, 0.42, 0.24];
export function sunTint(alt) {
  return mix(mix(WHITE, ORANGE, 1 - smooth(5, 18, alt)), RED, 1 - smooth(-0.5, 5, alt));
}

export function glowStrength(alt) { return 0.55 + 0.45 * smooth(-1, 8, alt); }

export function sunPath(ms, lat, lon, stepMin = 5) {
  const st = sunTimes(ms, lat, lon), step = stepMin * 60000;
  const c = toLj(ms), start = fromLj(c.y, c.mo, c.d), end = fromLj(c.y, c.mo, c.d + 1);
  let a = st.rise, b = st.set;
  if (a === null && b === null) {
    if (st.noonAltitude <= 0) return { points: [], rise: null, set: null };
    a = start; b = end;                                          // the sun never sets
  } else {
    if (a === null) a = start;                                   // risen before midnight / sets after it
    if (b === null || b < a) b = end;
  }
  const at = (t, hour = false) => { const p = sunPosition(t, lat, lon); return { ms: t, azimuth: p.azimuth, altitude: p.altitude, hour }; };
  const points = [at(a)];
  for (let t = Math.ceil((a + 1) / step) * step; t < b; t += step) points.push(at(t, t % 3600000 === 0));
  points.push(at(b));
  return { points, rise: st.rise, set: st.set };
}

export function lerpDir(a, b, k) {
  const v = mix(a, b, Math.max(0, Math.min(1, k))), l = Math.hypot(...v) || 1;
  return v.map((x) => x / l);
}
