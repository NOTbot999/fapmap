// River flows of »Teren in voda« (user 21. 12. 2026: "reke naj bodo realistične z približnim pretokom"; "povprečni
// pretok iz tabele glavnih slovenskih rek + z internetom trenutni pretok z ARSO"). Pure numbers and text, node tests it.
//
// A click near a river: the nearest OSM waterway (app/terrain/roads.py, kind "water", with its name) gives the river.
// Its flow comes from the nearest ARSO station on a river of that name (flows.json: the stations, an approximate
// long-term mean Qs of the main ones, tools/make_voda_flows.py); online the station's current flow from ARSO's XML
// (https://www.arso.gov.si/xml/vode/hidro_podatki_zadnji.xml, through the app's /api/map/fetch; Vir: ARSO).
// Without a station: an estimate by the kind of waterway. Approximate, FOR LEARNING AND SHOWING ONLY.
//
// Contract:
//   normName(s) -> lower case, no diacritics, no word "potok": "Sava Dolinka" -> "sava dolinka", "Reka" -> "reka"
//   parseArso(xmlText) -> Map(id -> {now: m³/s | null, state: text, q1: m³/s | null, time: text})
//   nearestWay(ways, E, N) -> {way, dist, at: {E, N}} | null       ways: [{pts: [[E, N], ...], type, name}]
//   flowFor({E, N, name, type}, stations, now = null) -> {mean, now, Q, station, dist, how, state}
//         stations: [{id, river, place, E, N, mean}]  (E, N: D96/TM)   how: "station" | "near" | "estimate"
//         "near" (a station within NEAR_M) only for a river or canal without a name in OSM: a named stream without a
//         station of its own, or a ditch, is never given a big river's flow
//   ESTIMATE: m³/s by waterway type when nothing better is known

export const ESTIMATE = { river: 15, canal: 5, stream: 0.5, ditch: 0.05, drain: 0.05 };
const NEAR_M = 1500;          // a station this close to a waterway without a name is taken as its own

export function normName(s) {
  const t = String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  // "Kobiljski potok" = "kobiljski", but the river Reka stays "reka" and "Idrijca-kanal" is not the Idrijca
  const short = t.replace(/\b(potok|rio|fiume|torrente)\b/g, " ").replace(/\s+/g, " ").trim();
  return short || t;
}

const num = (v) => { const x = parseFloat(String(v ?? "").replace(",", ".")); return Number.isFinite(x) ? x : null; };
const unxml = (s) => String(s || "").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'");

export function parseArso(xml) {
  const out = new Map();
  const tag = (body, t) => { const m = body.match(new RegExp(`<${t}>([^<]*)</${t}>`)); return m ? unxml(m[1]).trim() : ""; };
  for (const m of String(xml || "").matchAll(/<postaja\s+([^>]*)>([\s\S]*?)<\/postaja>/g)) {
    const id = m[1].match(/sifra="(\d+)"/);
    if (!id) continue;
    out.set(+id[1], { now: num(tag(m[2], "pretok")), state: tag(m[2], "pretok_znacilni"), q1: num(tag(m[2], "prvi_vv_pretok")),
      time: tag(m[2], "datum") });
  }
  return out;
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  const x = ax + t * dx, y = ay + t * dy;
  return [Math.hypot(px - x, py - y), x, y];
}

export function nearestWay(ways, E, N) {
  let best = null;
  for (const w of ways || []) {
    const p = w.pts || [];
    for (let i = 1; i < p.length; i++) {
      const [d, x, y] = segDist(E, N, p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]);
      if (!best || d < best.dist) best = { way: w, dist: d, at: { E: x, N: y } };
    }
  }
  return best;
}

export function flowFor({ E, N, name = "", type = "river" }, stations, now = null) {
  const key = normName(name);
  let best = null, how = "station";
  if (key) {
    for (const s of stations || []) {
      if (normName(s.river) !== key) continue;
      const d = Math.hypot(s.E - E, s.N - N);
      if (!best || d < best.d) best = { s, d };
    }
  }
  if (!best && !key && (type === "river" || type === "canal")) {
    how = "near";
    for (const s of stations || []) {
      const d = Math.hypot(s.E - E, s.N - N);
      if (d <= NEAR_M && (!best || d < best.d)) best = { s, d };
    }
  }
  const est = ESTIMATE[type] ?? ESTIMATE.stream;
  if (!best) return { mean: null, now: null, Q: est, station: null, dist: null, how: "estimate", state: "" };
  const live = now?.get(best.s.id) || null;
  const mean = best.s.mean ?? null, cur = live?.now ?? null;
  return { mean, now: cur, Q: cur ?? mean ?? est, station: best.s, dist: best.d, how: cur == null && mean == null ? "estimate" : how,
    state: live?.state || "" };
}
