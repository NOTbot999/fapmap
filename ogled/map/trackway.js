// What of a recorded track counts as walked (tracks.js; user 29. 12. 2026 »Način za pot«). Pure; tests/test_nacin_pot.py.
// Two marks on a point, only on tracks recorded since then; a track without them is measured, drawn and exported as before.
//   gap: true    nothing was recorded before it (a call, another app, a locked phone): the straight line to it is not walked, the GPX gets a new <trkseg>
//   loose: true  the phone knew the place only to LOOSE_M or worse: it is kept while recording, but not measured, and it is not in the saved track
//
// Contract:
//   mark(pts, {lat, lon, time}, accuracy) -> {gap?} | {loose?} | {}      for the point that comes after pts
//   counted(pts) -> the points that count (all of them when there would be fewer than two)
//   segments(pts) -> [[point …] …] without the gaps between
//   heights(pts) -> [{d, h}] along the way, a gap adds no way
//   join([profile …], gps) -> one profile of parts with gaps between, .rise = {up, down} of the parts alone (panel.js showProfile): the jump over a gap is no climb
//   measure(pts) -> without the inexact ones: {len, up, down, secs, gaps}     up null without heights, secs null without times
//   speedNow(pts, now, given) -> km/h | null        given = coords.speed (m/s); null when the last good point is older than STALE_MS
//   fresh(pts, now) -> the recording was cut off so lately that it goes on by itself
import { climb, distance, pathLength } from "./panel.js";

export const GAP_MS = 60000, GAP_M = 50, LOOSE_M = 60, STALE_MS = 15000, GO_ON_MS = 30 * 60000;
const at = (p) => Date.parse(p?.time || ""), ll = (p) => [p.lat, p.lon];

export function mark(pts, p, accuracy) {
  if (accuracy > LOOSE_M) return { loose: true };
  let last = null;
  for (let i = pts.length - 1; i >= 0 && !last; i--) if (!pts[i].loose) last = pts[i];
  // a rest gives no points either, but one gets up where one sat down
  return last && at(p) - at(last) > GAP_MS && distance(ll(last), ll(p)) > Math.max(GAP_M, 2 * (accuracy || 0)) ? { gap: true } : {};
}
export function counted(pts) { const good = pts.filter((p) => !p.loose); return good.length > 1 ? good : pts; }
export function segments(pts) {
  const out = [];
  for (const p of pts) if (p.gap || !out.length) out.push([p]); else out.at(-1).push(p);
  return out;
}
export function heights(pts) {
  let d = 0;
  return pts.map((p, i) => { if (i && !p.gap) d += distance(ll(pts[i - 1]), ll(p)); return { d, h: p.ele }; }).filter((p) => p.h != null);
}
export function join(parts, gps) {
  const out = [], rise = { up: 0, down: 0 }; let d = 0;
  for (const p of parts) { if (!p.length) continue; const r = climb(p, gps); rise.up += r.up; rise.down += r.down; for (const x of p) out.push({ d: d + x.d, h: x.h }); d += p.at(-1).d; }
  return Object.assign(out, { rise });
}
export function measure(all) {
  const pts = all.filter((p) => !p.loose), parts = segments(pts), rise = parts.map((s) => climb(heights(s), true)), sum = (list) => list.reduce((a, b) => a + b, 0);
  const times = parts.map((s) => at(s.at(-1)) - at(s[0])), secs = times.every(Number.isFinite) ? sum(times) / 1000 : NaN;
  return { len: sum(parts.map((s) => pathLength(s.map(ll)))), up: pts.some((p) => p.ele != null) ? sum(rise.map((r) => r.up)) : null, down: sum(rise.map((r) => r.down)), secs: secs > 0 ? secs : null, gaps: parts.length - 1 };
}
export function speedNow(pts, now, given) {
  const good = pts.filter((p) => !p.loose), b = good.at(-1);
  if (!b || now - at(b) > STALE_MS) return null;
  if (Number.isFinite(given) && given >= 0) return given * 3.6;
  let i = good.length - 1;
  while (i > 0 && !good[i].gap && at(b) - at(good[i - 1]) <= 20000) i--;
  const secs = (at(b) - at(good[i])) / 1000;
  return secs > 0 ? pathLength(good.slice(i).map(ll)) / secs * 3.6 : null;
}
export const fresh = (pts, now) => { const t = at(pts.at(-1)); return now - t >= -60000 && now - t < GO_ON_MS; };
