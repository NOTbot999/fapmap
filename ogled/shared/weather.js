// The weather for the tools of the mods: one reader, so that every mod does not write its own (docs/NACRT_22_MODOV.md,
// part E). Pure numbers and texts (node tests it); the caller fetches the addresses through the app (/api/map/fetch).
// Sources: Agencija RS za okolje (ARSO), the last observations of its stations; Open-Meteo.com (CC BY 4.0, free only
// for non-commercial use), the forecast model's temperature and humidity at several heights.
//
// Contract:
//   ARSO_URLS                 the two XML files of ARSO (automatic stations, main stations)
//   parseArso(xml) -> [{id, name, lat, lon, alt (m), t (°C), rh (%), cloud (text), fog (bool), at (ms) | null}]
//       only stations with a place; a value the station does not give is null; fog: "megla" (not "meglica" = mist)
//   mergeStations(a, b) -> list   the same place (0.5 km) in both files once: what one lacks comes from the other,
//       when they are of about the same time; else the newer one counts
//   profileUrl([{lat, lon}]) -> address of the profile of all the places in one question (two hours back, three ahead)
//   parseProfiles(doc, ms) -> [{at, ground, t, rh, visibility, cloudLow, levels: [{z, t, rh}]} | null]
//       in the order of the places, for the full hour nearest to ms; null = no such hour (an old saved answer)
//   WARNING_URLS              ARSO's official warnings (CAP), one file for each of the five regions
//   parseWarnings(xml) -> {sent (ms), area, rings: [[[lat, lon] ...]], items: [{what, level 1..4 (2 yellow, 3 orange, 4 red), from, to, text}]} | null
//   warningsAt(regions, lat, lon, now) -> {state: "known" | "unknown" | "outside", area, sent, old, partial, items (level 2 and more, not ended, the worst first; with their area)}
//       near a border of the roughly drawn regions the warnings of both count
//       regions: the five parsed files, null for one that did not answer. "unknown" must never look like "no warnings"; old: issued over a day and a half ago, or
//       a region with saved: true (the answer kept from before); partial: near a border and a region is silent
//   RIVERS_URL, parseRivers(xml) -> [{id, river, name, lat, lon, at, level (cm), flow (m³/s), temp, usual (text), limits, marked, high: 0..3 | null}]
//       limits: the three marks of high water (of the flow, else of the level: byLevel); high = how many are reached, null = not known;
//       marked = the station has such marks (high null then: it does not send what they are for)
//   nearest(list, lat, lon) -> [{...item, km}] by distance
//   forecastUrl([{lat, lon}]); parseForecast(doc, now) -> [{now: hour, next: {min, max, rain, gust, storm: ms | null}, days: [{at, min, max, rain, gust, code}], hours: [hour]} | null]
//       hour = {at, t, rain, wind, gust, code (WMO)}; next = the 24 hours ahead; null = the answer does not reach now (an old saved one)
//   STORM(code) -> a thunderstorm

export const ARSO_URLS = [
  "https://meteo.arso.gov.si/uploads/probase/www/observ/surface/text/sl/observationAms_si_latest.xml",
  "https://meteo.arso.gov.si/uploads/probase/www/observ/surface/text/sl/observation_si_latest.xml",
];
const LEVELS = [1000, 975, 950, 925, 900, 850, 800];
const HOUR = 3600000, SAME_TIME = 1.5 * HOUR;

const num = (s) => { const v = parseFloat(String(s ?? "").replace(",", ".")); return Number.isFinite(v) ? v : null; };
const decode = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, n) => String.fromCodePoint(n[0].toLowerCase() === "x" ? parseInt(n.slice(1), 16) : +n))
  .replace(/&amp;/g, "&").trim();

// "23.12.2026 22:00 UTC" -> ms
function utc(s) {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4}) (\d{1,2}):(\d{2})/.exec(String(s || ""));
  return m ? Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]) : null;
}

export function parseArso(xml) {
  const out = [];
  for (const b of String(xml || "").match(/<metData>[\s\S]*?<\/metData>/g) || []) {
    const p = {};
    for (const m of b.matchAll(/<([A-Za-z_][\w.-]*)>([^<]*)<\/\1>/g)) p[m[1]] = decode(m[2]);
    const lat = num(p.domain_lat), lon = num(p.domain_lon);
    if (lat == null || lon == null) continue;
    const cloud = p.nn_shortText || "", now = p.wwsyn_shortText || "";
    out.push({ id: p.domain_meteosiId || p.domain_title || "", name: p.domain_longTitle || p.domain_title || "?", lat, lon,
      alt: num(p.domain_altitude), t: num(p.t), rh: num(p.rh), cloud, fog: /\bmegla\b/i.test(`${cloud} ${now}`),
      at: utc(p.tsValid_issued_UTC) });
  }
  return out;
}

const km = (a, b) => Math.hypot((a.lat - b.lat) * 111.2, (a.lon - b.lon) * 111.2 * Math.cos((a.lat * Math.PI) / 180));

export function mergeStations(a, b) {
  const out = a.map((s) => ({ ...s }));
  for (const s of b) {
    const same = out.find((x) => km(x, s) < 0.5 && Math.abs((x.alt ?? 0) - (s.alt ?? 0)) < 60);
    if (!same) { out.push({ ...s }); continue; }
    const later = (s.at ?? -Infinity) - (same.at ?? -Infinity);        // NaN: both without a time
    if (later > SAME_TIME) { Object.assign(same, s); continue; }        // the first one is old: the second counts alone
    if (later < -SAME_TIME) continue;                                   // an old sky is not today's
    same.cloud ||= s.cloud;
    same.fog ||= s.fog;
    for (const k of ["alt", "t", "rh"]) same[k] ??= s[k];
  }
  return out;
}

export function profileUrl(places) {
  const vars = ["temperature_2m", "relative_humidity_2m", "visibility", "cloud_cover_low",
    ...["temperature", "relative_humidity", "geopotential_height"].flatMap((v) => LEVELS.map((l) => `${v}_${l}hPa`))];
  return `https://api.open-meteo.com/v1/forecast?latitude=${places.map((p) => p.lat.toFixed(2)).join(",")}`
    + `&longitude=${places.map((p) => p.lon.toFixed(2)).join(",")}&hourly=${vars.join(",")}&past_hours=2&forecast_hours=3&timezone=UTC`;
}

export function parseProfiles(doc, ms) {
  return (Array.isArray(doc) ? doc : [doc]).map((d) => {
    const h = d?.hourly, times = h?.time || [];
    let i = -1, best = HOUR;                               // farther than an hour from the wanted time: not this weather
    times.forEach((t, k) => { const far = Math.abs(Date.parse(`${t}Z`) - ms); if (far < best) { best = far; i = k; } });
    if (i < 0) return null;
    const v = (name) => { const x = h[name]?.[i]; return Number.isFinite(x) ? x : null; };
    const levels = LEVELS.map((l) => ({ z: v(`geopotential_height_${l}hPa`), t: v(`temperature_${l}hPa`), rh: v(`relative_humidity_${l}hPa`) }))
      .filter((l) => l.z !== null && l.t !== null && l.rh !== null).sort((x, y) => x.z - y.z);
    return { at: Date.parse(`${times[i]}Z`), ground: Number.isFinite(d.elevation) ? d.elevation : null, t: v("temperature_2m"),
      rh: v("relative_humidity_2m"), visibility: v("visibility"), cloudLow: v("cloud_cover_low"), levels };
  });
}

// ------------------------------------------------------------------ warnings, rivers, forecast
export const WARNING_URLS = ["MIDDLE", "NORTH-WEST", "SOUTH-WEST", "NORTH-EAST", "SOUTH-EAST"]
  .map((r) => `https://meteo.arso.gov.si/uploads/probase/www/warning/text/sl/warning_SLOVENIA_${r}_latest_CAP.xml`);
export const RIVERS_URL = "https://www.arso.gov.si/xml/vode/hidro_podatki_zadnji.xml";
const tag = (s, name) => { const m = new RegExp(`<${name}>([^<]*)</${name}>`).exec(s); return m ? decode(m[1]) : ""; };
const time = (s) => { const v = Date.parse(s); return Number.isFinite(v) ? v : null; };

export function parseWarnings(xml) {
  const x = String(xml || ""), infos = (x.match(/<info>[\s\S]*?<\/info>/g) || []).filter((i) => tag(i, "language").startsWith("sl"));
  const sent = time(tag(x, "sent"));
  const rings = [...new Set([...x.matchAll(/<polygon>([^<]+)<\/polygon>/g)].map((m) => m[1].trim()))].filter(Boolean)
    .map((p) => p.split(/\s+/).map((c) => c.split(",").map(Number))).filter((r) => r.length > 3 && r.every((c) => Number.isFinite(c[0]) && Number.isFinite(c[1])));
  if (!infos.length || sent == null || !rings.length) return null;
  const items = infos.map((i) => ({
    what: tag(i, "event").split(" - ")[0], level: +(/<valueName>awareness_level<\/valueName>\s*<value>\s*(\d)/.exec(i)?.[1] ?? NaN),
    from: time(tag(i, "onset") || tag(i, "effective")), to: time(tag(i, "expires")), text: tag(i, "description") }));
  if (items.some((i) => !(i.level >= 1 && i.level <= 4) || i.to == null)) return null;      // not the form we know: better "not known" than "none"
  return { sent, area: tag(infos[0], "areaDesc").replace(/^Slovenija \/ /, ""), rings, items: tag(x, "msgType") === "Cancel" ? [] : items };
}

function inRing(ring, lat, lon) {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, o] = ring[i], [b, p] = ring[j];
    if ((a > lat) !== (b > lat) && lon < o + ((lat - a) * (p - o)) / (b - a)) odd = !odd;
  }
  return odd;
}
// the borders of the regions are drawn roughly: a place in a gap belongs to the nearest one, and near a border the warnings of both count
const EDGE_KM = 5;
function kmToRing(ring, lat, lon) {
  const kx = 111.2 * Math.cos((lat * Math.PI) / 180), P = ring.map(([a, o]) => [(o - lon) * kx, (a - lat) * 111.2]);
  let best = Infinity;
  for (let i = 0; i < P.length; i++) {
    const [x, y] = P[i], [u, v] = P[(i + 1) % P.length], dx = u - x, dy = v - y, t = Math.min(1, Math.max(0, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x + dx * t, y + dy * t));
  }
  return best;
}
export function warningsAt(regions, lat, lon, now = Date.now()) {
  const far = regions.filter(Boolean).map((r) => ({ r, d: r.rings.some((g) => inRing(g, lat, lon)) ? 0 : Math.min(...r.rings.map((g) => kmToRing(g, lat, lon))) })).sort((a, b) => a.d - b.d);
  const none = (state) => ({ state, area: "", sent: null, old: false, partial: false, items: [] });
  if (far[0]?.d !== 0 && regions.some((r) => !r)) return none("unknown");      // it may lie in the silent one
  if (!far.length || far[0].d > EDGE_KM) return none("outside");
  const mine = far.filter((x, i) => !i || x.d <= EDGE_KM).map((x) => x.r), sent = Math.min(...mine.map((r) => r.sent)), items = [];
  for (const r of mine) for (const i of r.items) {
    if (i.level < 2 || i.to <= now) continue;
    const same = items.find((x) => x.what === i.what && x.level === i.level && x.from === i.from && x.to === i.to);
    if (same) same.area += ` / ${r.area}`; else items.push({ ...i, area: r.area });
  }
  return { state: "known", area: mine.map((r) => r.area).join(" / "), sent,
    partial: regions.some((r) => !r) && Math.min(...mine[0].rings.map((g) => kmToRing(g, lat, lon))) <= EDGE_KM,
    old: mine.some((r) => r.saved || now - r.sent > 36 * HOUR || (r.items.length > 0 && r.items.every((i) => i.to <= now))),
    items: items.sort((a, b) => b.level - a.level || a.from - b.from) };
}

export function parseRivers(xml) {
  const out = [];
  for (const m of String(xml || "").matchAll(/<postaja([^>]*)>([\s\S]*?)<\/postaja>/g)) {
    const attr = (k) => decode(new RegExp(`${k}="([^"]*)"`).exec(m[1])?.[1] ?? ""), v = (k) => num(tag(m[2], k));
    const lat = num(attr("wgs84_sirina")), lon = num(attr("wgs84_dolzina"));
    if (lat == null || lon == null) continue;
    const level = v("vodostaj"), flow = v("pretok"), marks = (k) => ["prvi", "drugi", "tretji"].map((n) => v(`${n}_vv_${k}`));
    const byFlow = flow != null && marks("pretok").some((x) => x != null), limits = marks(byFlow ? "pretok" : "vodostaj"), is = byFlow ? flow : level;
    const known = is != null && limits.some((x) => x != null), when = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/.exec(tag(m[2], "datum_cet"));
    out.push({ id: attr("sifra"), river: tag(m[2], "reka"), name: tag(m[2], "merilno_mesto"), lat, lon, at: when ? Date.UTC(+when[1], +when[2] - 1, +when[3], +when[4] - 1, +when[5]) : null,
      level, flow, temp: v("temp_vode"), usual: [tag(m[2], "pretok_znacilni"), tag(m[2], "vodostaj_znacilni")].find((s) => s && !s.includes("!!")) || "",
      limits, byLevel: !byFlow, marked: [...marks("pretok"), ...marks("vodostaj")].some((x) => x != null), high: known ? limits.filter((x) => x != null && is >= x).length : null });
  }
  return out;
}

export const nearest = (list, lat, lon) => list.map((s) => ({ ...s, km: km(s, { lat, lon }) })).sort((a, b) => a.km - b.km);

export const STORM = (code) => code >= 95;
export function forecastUrl(places) {
  return `https://api.open-meteo.com/v1/forecast?latitude=${places.map((p) => p.lat.toFixed(3)).join(",")}&longitude=${places.map((p) => p.lon.toFixed(3)).join(",")}`
    + "&hourly=temperature_2m,precipitation,weather_code,wind_speed_10m,wind_gusts_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_gusts_10m_max"
    + "&forecast_days=4&past_hours=1&timeformat=unixtime&timezone=Europe%2FLjubljana";
}
export function parseForecast(doc, now) {
  return (Array.isArray(doc) ? doc : [doc]).map((d) => {
    const h = d?.hourly, y = d?.daily, fin = (x) => (Number.isFinite(x) ? x : null);
    const hours = (h?.time || []).map((t, i) => ({ at: t * 1000, t: fin(h.temperature_2m?.[i]), rain: fin(h.precipitation?.[i]), wind: fin(h.wind_speed_10m?.[i]),
      gust: fin(h.wind_gusts_10m?.[i]), code: fin(h.weather_code?.[i]) }));
    const at = hours.reduce((a, b) => (Math.abs(b.at - now) < Math.abs((a?.at ?? Infinity) - now) ? b : a), null);
    const ahead = hours.filter((x) => x.at > now && x.at <= now + 24 * HOUR), all = (k) => ahead.map((x) => x[k]).filter((x) => x != null);
    if (!at || Math.abs(at.at - now) > HOUR || at.t == null || ahead.length < 23) return null;
    const some = (k, f) => { const v = all(k); return v.length ? f(v) : null; };
    return { now: at, hours, next: { min: some("t", (v) => Math.min(...v)), max: some("t", (v) => Math.max(...v)), rain: some("rain", (v) => v.reduce((a, b) => a + b, 0)),
      gust: some("gust", (v) => Math.max(...v)), storm: ahead.find((x) => x.code != null && STORM(x.code))?.at ?? null },
      days: (y?.time || []).map((t, i) => ({ at: t * 1000, min: fin(y.temperature_2m_min?.[i]), max: fin(y.temperature_2m_max?.[i]), rain: fin(y.precipitation_sum?.[i]),
        gust: fin(y.wind_gusts_10m_max?.[i]), code: fin(y.weather_code?.[i]) })).filter((x) => x.at > now) };
  });
}
