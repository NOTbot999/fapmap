// How long a walk takes: the one formula of the app, for 🧭 Navigacija (web/map/route.js), tour.js and foot.js. No imports: also for node.
//
// DIN 33466 (the signs on mountain paths): 4 km/h on the flat, 300 m up or 500 m down an hour; the longer of the two times and half of the other.
// Descents take time too (user 27. 12. 2026, also in Navigacija): without them the hour to turn back was too late and a defibrillator down a slope too near.
// The mods umik-nevihta and zadnji-zarek have a copy of their own, so that they also run in an older app; tests/test_mesto.py holds them to the same numbers.
//
// Contract: hours(long, up, down (m), kmh = PATH) -> hours (pure);   PATH = 4 km/h, a path;   STREET = 4.5 km/h, a street or a pavement
//   whole(z, s) -> the heights with every gap (null) filled in evenly between its ends; all of them unknown: null stays      s = [m from the start]
//   smooth(z, s) -> the heights as a mean over ~100 m (the lidar sees every stone), gaps stay null;   for points at even steps
//   steps(s, z, i, j, pace = 1) -> [hours after the start of every point from i to j] (also back)
//   lineHours(s, z) -> hours along a line with points anywhere, as a tour of the same line would take; null when over 5 % of the heights are unknown
export const PATH = 4, STREET = 4.5, UP = 300, DOWN = 500;
export function hours(long, up, down, kmh = PATH) {
  const flat = long / 1000 / kmh, steep = up / UP + down / DOWN; return Math.max(flat, steep) + Math.min(flat, steep) / 2;
}
export function whole(z, s) {
  const out = [...z]; let a = -1; for (let i = 0; i < z.length; i++) { if (z[i] === null) continue; for (let j = a + 1; j < i; j++) out[j] = a < 0 ? z[i] : z[a] + (z[i] - z[a]) * (s[j] - s[a]) / (s[i] - s[a] || 1); a = i; }
  if (a >= 0) out.fill(z[a], a + 1); return out;
}
export function smooth(z, s) {
  const w = Math.max(1, Math.round(50 / (s.at(-1) / Math.max(1, s.length - 1) || 1)));
  return z.map((v, i) => { let a = 0, n = 0; for (let j = Math.max(0, i - w); j <= Math.min(z.length - 1, i + w); j++) if (z[j] !== null) { a += z[j]; n++; } return v === null || !n ? null : a / n; });
}
export function steps(s, z, i, j, pace = 1) {
  const out = [0], d = j >= i ? 1 : -1, h = whole(z, s); let x = 0; for (let k = i; k !== j; k += d) { const dh = h[k + d] - h[k]; x += hours(Math.abs(s[k + d] - s[k]), Math.max(0, dh), Math.max(0, -dh)) / pace; out.push(x); } return out;
}
export function lineHours(s, z) {
  const known = z.map((v) => (Number.isFinite(v) ? v : null)), long = s.at(-1); if (!(long > 0) || known.filter((v) => v === null).length > z.length * 0.05) return null;
  const h = whole(known, s), n = Math.max(1, Math.min(1499, Math.ceil(long / 20))), at = [], up = []; let k = 0;
  for (let i = 0; i <= n; i++) { const d = long * i / n; while (k < s.length - 2 && s[k + 1] < d) k++; at.push(d); up.push(h[k] + (h[k + 1] - h[k]) * Math.max(0, Math.min(1, (d - s[k]) / (s[k + 1] - s[k] || 1)))); }
  return steps(at, smooth(up, at), 0, n).at(-1);
}
