// Where the sun is: azimuth and altitude for a moment and a place, and the Slovenian clock (Europe/Ljubljana).
// Pure functions, no DOM and no three.js (run in node by tests/test_sunpos.py).
//
// The solar position follows the NOAA solar calculator (Meeus, "Astronomical Algorithms"): mean anomaly, equation
// of centre, apparent longitude, obliquity, declination and the equation of time. Accurate to about 0.01° between
// 1900 and 2100 – far better than the 0.1–0.5° the 3D light needs. The apparent altitude adds the NOAA refraction.
//
// Contract:
//   sunPosition(ms, lat, lon) -> {azimuth, altitude, trueAltitude, declination, eot}
//       ms: a moment (Date.getTime(), UTC); lat/lon WGS84 degrees (east positive);
//       azimuth: degrees from true north, clockwise (90 = east); altitude: apparent (with refraction), degrees;
//       trueAltitude: without refraction; declination: degrees; eot: equation of time, minutes
//   sunTimes(ms, lat, lon) -> {rise, noon, set, noonAltitude}   for the Ljubljana calendar day of ms; rise/set are
//       ms (upper limb at the horizon with standard refraction, −0.833°) or null (polar day / night)
//   ljOffsetMin(ms) -> 60 (CET) or 120 (CEST): the EU rule, last Sunday of March / October at 01:00 UTC
//   toLj(ms) -> {y, mo, d, h, mi, s, dst}      the Ljubljana wall clock (mo 1–12)
//   fromLj(y, mo, d, h = 0, mi = 0) -> ms      a Ljubljana wall-clock time as a moment
//   ljInputValue(ms) -> "YYYY-MM-DDTHH:MM"     for <input type="datetime-local">; parseLjInput(text) -> ms | null

const D = Math.PI / 180;
const DAY = 86400000;

export function sunPosition(ms, lat, lon) {
  const jd = ms / DAY + 2440587.5;
  const T = (jd - 2451545) / 36525;
  const L0 = mod(280.46646 + T * (36000.76983 + T * 0.0003032), 360);
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = Math.sin(M * D) * (1.914602 - T * (0.004817 + 0.000014 * T))
    + Math.sin(2 * M * D) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * D) * 0.000289;
  const omega = 125.04 - 1934.136 * T;
  const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(omega * D);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * D);
  const decl = Math.asin(Math.sin(eps * D) * Math.sin(lambda * D));
  const y = Math.tan((eps / 2) * D) ** 2;
  const eot = 4 / D * (y * Math.sin(2 * L0 * D) - 2 * e * Math.sin(M * D)
    + 4 * e * y * Math.sin(M * D) * Math.cos(2 * L0 * D)
    - 0.5 * y * y * Math.sin(4 * L0 * D) - 1.25 * e * e * Math.sin(2 * M * D));
  const utcMin = mod(ms, DAY) / 60000;
  const tst = mod(utcMin + eot + 4 * lon, 1440);              // true solar time, minutes
  const ha = (tst / 4 - 180) * D;                             // hour angle: 0 at solar noon, + in the afternoon
  const phi = lat * D;
  const cosZ = Math.max(-1, Math.min(1, Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha)));
  const trueAltitude = 90 - Math.acos(cosZ) / D;
  const azimuth = mod(Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) / D + 180, 360);
  return { azimuth, altitude: trueAltitude + refraction(trueAltitude), trueAltitude, declination: decl / D, eot };
}

// NOAA's approximation of atmospheric refraction, degrees (added to the true altitude)
function refraction(h) {
  if (h > 85) return 0;
  const te = Math.tan(h * D);
  let r;
  if (h > 5) r = 58.1 / te - 0.07 / te ** 3 + 0.000086 / te ** 5;
  else if (h > -0.575) r = 1735 + h * (-518.2 + h * (103.4 + h * (-12.79 + h * 0.711)));
  else r = -20.774 / te;
  return r / 3600;
}

export function sunTimes(ms, lat, lon) {
  const c = toLj(ms), start = fromLj(c.y, c.mo, c.d), end = fromLj(c.y, c.mo, c.d + 1);
  const H = -0.833, alt = (t) => sunPosition(t, lat, lon).trueAltitude;
  const step = 10 * 60000;
  let rise = null, set = null, noon = start, best = -91;
  let t0 = start, a0 = alt(t0);
  for (let t = start + step; t <= end; t += step) {
    const a = alt(t);
    if (a0 < H && a >= H && rise === null) rise = bisect(alt, H, t0, t);
    if (a0 >= H && a < H && set === null) set = bisect(alt, H, t0, t);
    if (a > best) { best = a; noon = t; }
    t0 = t; a0 = a;
  }
  // the highest point: golden-section search around the best sample
  let lo = noon - step, hi = noon + step;
  for (let i = 0; i < 40; i++) {
    const m1 = lo + (hi - lo) * 0.382, m2 = lo + (hi - lo) * 0.618;
    if (alt(m1) < alt(m2)) lo = m1; else hi = m2;
  }
  noon = Math.round((lo + hi) / 2);
  return { rise, noon, set, noonAltitude: alt(noon) };
}

function bisect(f, target, a, b) {
  const up = f(b) > f(a);
  for (let i = 0; i < 30; i++) {
    const m = (a + b) / 2;
    if ((f(m) < target) === up) a = m; else b = m;
  }
  return Math.round((a + b) / 2);
}

// ------------------------------------------------------------------ the Slovenian clock
// last Sunday of a month (0-based month) at 01:00 UTC, the EU summer-time switch moment
function lastSunday(y, m) {
  const last = new Date(Date.UTC(y, m + 1, 0));
  return Date.UTC(y, m + 1, 0 - last.getUTCDay(), 1);
}

export function ljOffsetMin(ms) {
  const y = new Date(ms).getUTCFullYear();
  return ms >= lastSunday(y, 2) && ms < lastSunday(y, 9) ? 120 : 60;
}

export function toLj(ms) {
  const off = ljOffsetMin(ms), d = new Date(ms + off * 60000);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(),
    s: d.getUTCSeconds(), dst: off === 120 };
}

export function fromLj(y, mo, d, h = 0, mi = 0) {
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  // the offset that holds an hour before; then once more with the found moment (switch nights)
  let t = wall - ljOffsetMin(wall - 3600000) * 60000;
  t = wall - ljOffsetMin(t) * 60000;
  return t;
}

const p2 = (n) => String(n).padStart(2, "0");

export function ljInputValue(ms) {
  const c = toLj(ms);
  return `${c.y}-${p2(c.mo)}-${p2(c.d)}T${p2(c.h)}:${p2(c.mi)}`;
}

export function parseLjInput(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(String(text || "").trim());
  return m ? fromLj(+m[1], +m[2], +m[3], +m[4], +m[5]) : null;
}

function mod(a, b) { return ((a % b) + b) % b; }
