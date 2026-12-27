// Where the Moon stands, for mods that need no more than that (the whole sky is in the mod »Nočno nebo«, whose code another mod must not use). Pure, tested in
// node against it (tests/test_sonce_in_dom.py): the largest terms of Meeus ch. 47, seen from the place itself (parallax) and through the air: good to about 0.05°.
//
// Contract:
//   moonAt(ms, lat, lon) -> {az (from GRID north), alt (degrees, with refraction), lit: 0 … 1 (the lit part), size (degrees, the width of the disc)}
import { convergence } from "/shared/coords.js";
const RAD = Math.PI / 180, sin = (x) => Math.sin(x * RAD), cos = (x) => Math.cos(x * RAD);
const LON = [[0, 0, 1, 0, 6.288774], [2, 0, -1, 0, 1.274027], [2, 0, 0, 0, 0.658314], [0, 0, 2, 0, 0.213618], [0, 1, 0, 0, -0.185116], [0, 0, 0, 2, -0.114332], [2, 0, -2, 0, 0.058793], [2, -1, -1, 0, 0.057066], [2, 0, 1, 0, 0.053322],
  [2, -1, 0, 0, 0.045758], [0, 1, -1, 0, -0.040923], [1, 0, 0, 0, -0.03472], [0, 1, 1, 0, -0.030383], [2, 0, 0, -2, 0.015327], [0, 0, 1, 2, -0.012528], [0, 0, 1, -2, 0.01098], [4, 0, -1, 0, 0.010675], [0, 0, 3, 0, 0.010034], [4, 0, -2, 0, 0.008548],
  [2, 1, -1, 0, -0.007888], [2, 1, 0, 0, -0.006766], [1, 0, -1, 0, -0.005163]];
const LAT = [[0, 0, 0, 1, 5.128122], [0, 0, 1, 1, 0.280602], [0, 0, 1, -1, 0.277693], [2, 0, 0, -1, 0.173237], [2, 0, -1, 1, 0.055413], [2, 0, -1, -1, 0.046271], [2, 0, 0, 1, 0.032573], [0, 0, 2, 1, 0.017198], [2, 0, 1, -1, 0.009266], [0, 0, 2, -1, 0.008822], [2, -1, 0, -1, 0.008216]];
const FAR = [[0, 0, 1, 0, -20905.355], [2, 0, -1, 0, -3699.111], [2, 0, 0, 0, -2955.968], [0, 0, 2, 0, -569.925], [2, 0, -2, 0, 246.158], [2, -1, 0, 0, -204.586], [2, 0, 1, 0, -170.733], [2, -1, -1, 0, -152.138], [0, 1, -1, 0, -129.62], [1, 0, 0, 0, 108.743], [0, 1, 1, 0, 104.755]];

export function moonAt(ms, lat, lon) {
  const jd = ms / 86400000 + 2440587.5, T = (jd + 70 / 86400 - 2451545) / 36525;
  const L = 218.3164477 + 481267.88123421 * T, a = [297.8501921 + 445267.1114034 * T, 357.5291092 + 35999.0502909 * T, 134.9633964 + 477198.8675055 * T, 93.272095 + 483202.0175233 * T];
  const arg = (t) => t[0] * a[0] + t[1] * a[1] + t[2] * a[2] + t[3] * a[3], sum = (list, f) => list.reduce((s, t) => s + t[4] * f(arg(t)), 0);
  const l = L + sum(LON, sin), b = sum(LAT, sin), km = 385000.56 + sum(FAR, cos), eps = 23.4393 - 0.013 * T;
  const x = cos(b) * cos(l), y = cos(b) * sin(l) * cos(eps) - sin(b) * sin(eps), z = cos(b) * sin(l) * sin(eps) + sin(b) * cos(eps);
  const st = 280.46061837 + 360.98564736629 * (jd - 2451545) + lon, k = 6378.14 / km;
  // to the place on the ground: its own east, north and up, minus the way from the middle of the Earth
  const u = x * cos(st) + y * sin(st), east = -x * sin(st) + y * cos(st), north = z * cos(lat) - u * sin(lat), up = z * sin(lat) + u * cos(lat) - k;
  const h = Math.atan2(up, Math.hypot(east, north)) / RAD, s = 280.46646 + 36000.76983 * T + 1.914602 * sin(a[1]) + 0.019993 * sin(2 * a[1]);
  const air = h > -1 ? 1.02 / Math.tan((h + 10.3 / (h + 5.11)) * RAD) / 60 : 0;
  return { az: ((Math.atan2(east, north) / RAD - convergence(lat, lon)) % 360 + 360) % 360, alt: h + air, lit: (1 - cos(b) * cos(l - s)) / 2, size: 2 * Math.asin(1737.4 / km) / RAD };
}
