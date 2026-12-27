// The tour of the collection »Na poti« (docs/NACRT_NA_POTI.md): chosen once, used by all its mods. It stays on this computer.
//
// Contract:
//   tourOf(M, load, {need = true}: the map shows it; false = only for set()) -> {el (a row for M.body), start(), at: () => tour | null, set(tour)}      M of modkit.js (map)
//        load(tour) is called for the kept tour (start) and for every new one, also when another mod has changed it (at its next start)
//   tour = {name, line: [[lat, lon] …], pts: [[e, n] …], s: [m from the start], h: [m | null], long, up, down}      a point every ≥ 20 m, at most 1500
//   askWay(view, [[lat, lon] …]) -> Promise<{line, ways: [{long, tags}]}>      a walk between places (BRouter, hiking-mountain); throws when there is none
//   make(name, line, h) -> tour (pure);  even(line, most) -> the line with steps of the same length (pure)
//   walk(tour, i, j, pace = 1) -> hours from the point i to j (also back), by DIN 33466 as »Umik pred nevihto« (pure);  pace 1.2 = a fifth faster
//        4 km/h on the flat, 300 m up or 500 m down an hour; the longer of the two and half of the other. Descents take time too: without them the hour to turn back was too late
//   steps(tour, i, j) -> [hours after the start of every point between] (pure)
import { btn, row, h, keeper, num } from "/shared/modkit.js";
import { wgs84ToD96 } from "/shared/coords.js";

const MOST = 1500, KMH = 4, UP = 300, DOWN = 500;
const flat = (a, b) => Math.hypot((b[0] - a[0]) * 111320, (b[1] - a[1]) * 111320 * Math.cos(a[0] * Math.PI / 180));
export function even(line, most = MOST) {
  const s = [0]; for (let i = 1; i < line.length; i++) s.push(s[i - 1] + flat(line[i - 1], line[i])); const long = s.at(-1), n = Math.max(1, Math.min(most - 1, Math.ceil(long / 20))), out = []; let k = 0;
  for (let i = 0; i <= n; i++) { const d = long * i / n; while (k < line.length - 2 && s[k + 1] < d) k++; const f = Math.max(0, Math.min(1, (d - s[k]) / (s[k + 1] - s[k] || 1))); out.push([line[k][0] + (line[k + 1][0] - line[k][0]) * f, line[k][1] + (line[k + 1][1] - line[k][1]) * f]); }
  return out;
}
export function make(name, line, z) {
  const s = [0], g = z.map((v) => (Number.isFinite(v) ? v : null)); for (let i = 1; i < line.length; i++) s.push(s[i - 1] + flat(line[i - 1], line[i]));
  // the lidar sees every stone: climbs are summed over a line smoothed over ~100 m
  const w = Math.max(1, Math.round(50 / (s.at(-1) / Math.max(1, line.length - 1) || 1))), soft = g.map((v, i) => { let a = 0, n = 0; for (let j = Math.max(0, i - w); j <= Math.min(g.length - 1, i + w); j++) if (g[j] !== null) { a += g[j]; n++; } return v === null || !n ? null : a / n; });
  let up = 0, down = 0; for (let i = 1; i < soft.length; i++) if (soft[i] !== null && soft[i - 1] !== null) { const d = soft[i] - soft[i - 1]; if (d > 0) up += d; else down -= d; }
  return { name, line, pts: line.map(([a, b]) => { const p = wgs84ToD96(a, b); return [p.e, p.n]; }), s, h: soft, long: s.at(-1), up, down, gaps: g.filter((v) => v === null).length / g.length };
}
export function steps(t, i, j, pace = 1) {
  const out = [0], d = j >= i ? 1 : -1; let x = 0; for (let k = i; k !== j; k += d) { const dh = t.h[k + d] === null || t.h[k] === null ? 0 : t.h[k + d] - t.h[k], flat = Math.abs(t.s[k + d] - t.s[k]) / 1000 / KMH, steep = dh > 0 ? dh / UP : -dh / DOWN; x += (Math.max(flat, steep) + Math.min(flat, steep) / 2) / pace; out.push(x); } return out;
}
export const walk = (t, i, j, pace = 1) => steps(t, i, j, pace).at(-1);
export async function askWay(view, places) {
  const g = await view.fetchJson(`https://brouter.de/brouter?lonlats=${places.map((p) => `${p[1].toFixed(6)},${p[0].toFixed(6)}`).join("|")}&profile=hiking-mountain&alternativeidx=0&format=geojson`, 30 * 86400), f = g?.features?.[0]; if (!f) throw new Error("no way");
  const m = f.properties.messages || [], iD = m[0]?.indexOf("Distance") ?? -1, iT = m[0]?.indexOf("WayTags") ?? -1;
  return { line: f.geometry.coordinates.map((c) => [c[1], c[0]]), ways: iD < 0 || iT < 0 ? [] : m.slice(1).map((r) => ({ long: +r[iD] || 0, tags: String(r[iT] || "") })) };
}
let shared = null;
export function tourOf(M, load, { need = true } = {}) {
  const { t, api, bus, view, L } = M.host, W = (k, v) => t(`napoti.${k}`, v); shared ||= { keep: keeper(api, "na-poti", "tura"), at: undefined };
  let mine = null, job = 0; const name = h("div", { class: "mk-note" }), layer = L.layerGroup();
  function show(tour, fit = true) { mine = tour; layer.clearLayers(); if (!need) { load(tour); return; } M.say(tour.gaps > 0.03 ? W("gaps", { p: num(tour.gaps * 100) }) : "", tour.gaps > 0.03); layer.addTo(M.layer); L.polyline(tour.line, { color: "#fff", weight: 7, opacity: 0.8, interactive: false }).addTo(layer); L.polyline(tour.line, { color: "#e11d48", weight: 4, interactive: false }).addTo(layer); name.textContent = `🥾 ${tour.name}: ${num(tour.long / 1000, 1)} km, ↗ ${num(tour.up)} m, ↘ ${num(tour.down)} m`; if (fit) M.host.map.fitBounds(tour.line, { animate: false, paddingTopLeft: [380, 50], paddingBottomRight: [50, 50] }); load(tour); }
  async function set(title, line, keep = true) {
    const my = ++job; M.say(W("reading")); const l = even(line);
    try {
      const pts = l.map(([a, b]) => { const p = wgs84ToD96(a, b); return [+p.e.toFixed(1), +p.n.toFixed(1)]; }), r = await api.post("/api/terrain/heights", { points: pts, finest: 1 }); if (my !== job) return false;
      const tour = make(title, l, r.h); if (tour.gaps > 0.5) { M.say(W("no_heights"), true); return false; } shared.at = tour; if (!need) M.say(); show(tour);
      if (keep && !(await shared.keep.save({ name: title, line: l.map((p) => p.map((v) => +v.toFixed(6))) }))) M.host.toast(W("unsaved")); return true;
    } catch (e) { if (my === job) { console.error("tour", e); M.say(W("failed"), true); } return false; }
  }
  async function fromNavigation() {
    const d = bus?.last("route:shown") || (await view.ensurePanel?.("route").catch(() => null), bus?.last("route:shown")), a = d?.alts?.[d.sel]; if (!(a?.pts?.length > 1)) { M.say(W("no_route"), true); return; } set(W("nav"), a.pts);
  }
  async function draw() {
    const places = [], my = ++job, dots = L.layerGroup().addTo(layer); layer.addTo(M.layer); try { await clicks(places, my, dots); } finally { layer.removeLayer(dots); }
  }
  async function clicks(places, my, dots) {
    for (;;) { const p = await M.pick(W(places.length ? "next" : "first", { n: places.length })); if (!p || my !== job) break; places.push(p); L.circleMarker(p, { radius: 5, color: "#e11d48", interactive: false }).addTo(dots); }
    if (my !== job) return; if (places.length < 2) { if (places.length) M.say(W("two"), true); return; } M.say(W("asking"));
    try { const w = await askWay(view, places); if (my !== job) return; await set(W("own"), w.line); } catch (e) { if (my === job) { console.error("tour", e); M.say(W("no_way"), true); } }
  }
  async function start() {
    if (shared.at === undefined) { const k = await shared.keep.load(), good = Array.isArray(k?.line) && k.line.length > 1 && k.line.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])); if (shared.at === undefined) { if (!good) shared.at = null; else { if (M.isOpen()) { if (M.wiped) { if (need) M.say(W("hidden")); } else if (await set(String(k.name || W("own")), k.line, false)) M.drawn = true; } return; } } }
    if (!M.isOpen()) return; if (!shared.at) { if (need) M.say(W("choose")); return; } if (M.wiped) { if (need) M.say(W("hidden")); return; } if (mine !== shared.at) { M.drawn = true; show(shared.at); }
  }
  return { el: h("div", {}, row(btn(W("draw"), draw, { primary: true }), btn(W("take"), fromNavigation)), name), start, set, at: () => mine, stop: () => { job++; } };
}
