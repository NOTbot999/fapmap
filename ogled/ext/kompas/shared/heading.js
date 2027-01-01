// The numbers of the compass, without the page (tests/test_kompas.py).
//
// Every heading is in degrees clockwise from TRUE (geographic) north. The 3D world lies on the D96/TM grid (x = east, z = -north), whose north
// differs from the true one by the convergence of the meridians: true = grid + convergence (at most about 1.2° in Slovenia).
//
// Contract:
//   gridHeading(quaternion) -> degrees from grid north; also when the camera looks straight down (then what is at the top of the picture)
//   trueHeading(gridDeg, E, N) -> degrees from true north at that place
//   marks(heading, half) -> [{at, deg, side}]   the 15° marks within ±half degrees: at = degrees right of the middle, side = 0 … 7 (S, SV, V …) or null
//   sideOf(deg) -> 0 … 7, the nearest side of the sky;   turn(a, b) -> the shortest turn from a to b, -180 … 180
import { convergence, d96ToWgs84 } from "/shared/coords.js";

const DEG = 180 / Math.PI, STEP = 15;
export const norm = (d) => ((d % 360) + 360) % 360;
export const turn = (a, b) => norm(b - a + 180) - 180;
export const sideOf = (deg) => Math.round(norm(deg) / 45) % 8;

export function gridHeading({ x, y, z, w }) {
  let e = -2 * (x * z + w * y), n = 1 - 2 * (x * x + y * y);                     // the look (0, 0, -1), turned: its east and north
  if (Math.hypot(e, n) < 0.2) {                                                 // nearly straight down or up: the top (0, 1, 0) of the picture
    const down = 2 * (y * z - w * x) > 0 ? 1 : -1;
    e = down * 2 * (x * y - w * z); n = -down * 2 * (y * z + w * x);
  }
  return norm(Math.atan2(e, n) * DEG);
}

export function trueHeading(gridDeg, E, N) {
  const { lat, lon } = d96ToWgs84(E, N), c = convergence(lat, lon);
  return norm(gridDeg + (Number.isFinite(c) ? c : 0));
}

export function marks(heading, half) {
  const out = [];
  for (let k = Math.ceil((heading - half) / STEP); k * STEP <= heading + half; k++) {
    const deg = norm(k * STEP);
    out.push({ at: k * STEP - heading, deg, side: deg % 45 === 0 ? deg / 45 : null });
  }
  return out;
}
