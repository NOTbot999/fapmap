// »Nad meglo«: how high does the fog in the basins reach? Pure numbers (no page, no three.js; node tests it).
//
// A sea of fog lies under a lid: above it the air is dry and about as warm as below, or warmer (an inversion). Two
// independent signs are used and compared: the stations of ARSO (one that sees the fog, and the lowest dry one above
// it) and the forecast model's humidity and temperature by height (Open-Meteo). The answer is always a range with a
// word on how sure it is; fog or cloud without a lid (a rain front) is not a sea of fog.
//
// Contract:
//   REGIONS -> [{id, name, lat, lon, sea}]    sea false: the coast side, where version 1 does not judge the fog
//   regionOf(lat, lon) -> the nearest region
//   fromStations(list) -> {lo, hi, lid, fog, clear, known, mixed, wet, dry} | null     list = around(…); wet = the highest station
//       of this basin that sees fog; clear: the height of the lowest station of the basin that sees a clear sky | null; known: the stations can say whether there is fog; mixed: above the dry one there
//       are as many damp ones
//   fromProfile(p) -> {lo, hi, lid, fog} | null (no data)                 p = weather.js parseProfiles
//   overall(est) -> "sea" | "closed" | "unknown" | "none"   est = estimateAll's answer: what the message says
//   estimate({stations, profile}) -> {state: "sea" | "closed" | "none" | "unknown", lo, hi, top, sure: 3 | 2 | 1, by, wet, dry}
//       lo … hi m above the sea, top = the height drawn; sure: 3 good, 2 medium, 1 weak; closed: fog is seen, but
//       no warmer dry air is found above it; by: where the range is from ("both" | "stations" | "model")
//   metres("1.200 m") -> 1200 | null   a height typed by a person
//   around(region, stations, now) -> the stations within NEAR_KM, at most MAX_AGE old, with km and near (of this basin)
//   estimateAll(stations, profiles, now) -> {region id: estimate}       profiles in the order of seaRegions()
//   fieldAt(lat, lon, tops) -> {level, cover}   tops = {region id: m | null}: the smooth height between the regions
//       and how much of the fog is there (0 … 1)
//   targets(points, tops, {lat, lon, radius (km), margin (m), max}) -> the points above the fog, the nearest first

export const NEAR_KM = 45, MAX_AGE = 3 * 3600000, MARGIN = 100;
export const REGIONS = [
  { id: "gorenjska", name: "Gorenjska", lat: 46.29, lon: 14.27, sea: true },
  { id: "bohinj", name: "Bohinj", lat: 46.29, lon: 13.93, sea: true },
  { id: "zgornjesavska", name: "Zgornjesavska dolina", lat: 46.48, lon: 13.78, sea: true },
  { id: "ljubljana", name: "Ljubljanska kotlina", lat: 46.05, lon: 14.50, sea: true },
  { id: "koroska", name: "Koroška", lat: 46.52, lon: 15.03, sea: true },
  { id: "savinjska", name: "Savinjska", lat: 46.25, lon: 15.17, sea: true },
  { id: "podravje", name: "Podravje", lat: 46.45, lon: 15.75, sea: true },
  { id: "pomurje", name: "Pomurje", lat: 46.65, lon: 16.17, sea: true },
  { id: "posavje", name: "Posavje", lat: 45.94, lon: 15.52, sea: true },
  { id: "dolenjska", name: "Dolenjska", lat: 45.83, lon: 15.08, sea: true },
  { id: "belakrajina", name: "Bela krajina", lat: 45.57, lon: 15.20, sea: true },
  { id: "kocevska", name: "Kočevska", lat: 45.63, lon: 14.82, sea: true },
  { id: "notranjska", name: "Notranjska", lat: 45.79, lon: 14.29, sea: true },
  { id: "goriska", name: "Goriška", lat: 45.94, lon: 13.65, sea: false },
  { id: "vipavska", name: "Vipavska dolina", lat: 45.83, lon: 13.97, sea: false },
  { id: "obala", name: "Obala in Kras", lat: 45.60, lon: 13.80, sea: false },
  { id: "posocje", name: "Posočje", lat: 46.21, lon: 13.66, sea: false },
];
export function metres(text) {
  const s = String(text ?? "").trim().replace(/^(\d{1,2})[. ](\d{3})(?!\d)/, "$1$2").replace(",", ".");
  return /^\d/.test(s) ? parseFloat(s) : null;
}
export const seaRegions = () => REGIONS.filter((r) => r.sea);

export const km = (lat1, lon1, lat2, lon2) =>
  Math.hypot((lat1 - lat2) * 111.2, (lon1 - lon2) * 111.2 * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180));
const by = (list, f) => list.reduce((b, x) => (b === null || f(x) < f(b) ? x : b), null);
export const regionOf = (lat, lon) => by(REGIONS, (r) => km(lat, lon, r.lat, r.lon));

const SUMMIT = 1500;                           // m: fog reported higher up is a cloud
const WET = 95, DRY = 85;                      // % at a station
const M_WET = 92, M_DRY = 80;                  // % in the model (its layers are thicker, its edges softer)
const LID = -0.003;                            // °C per m: mixed air cools by 0.0065 a metre and more, under a lid it does not

// Damp air alone is not fog (on a clear night every valley has 98 %), so the lower edge comes only from a station that
// sees the fog in this very basin; the upper edge from the lowest dry station above it.
export function fromStations(list) {
  const s = (list || []).filter((x) => x.alt != null).sort((a, b) => a.alt - b.alt);
  if (!s.length) return null;
  const near = s.filter((x) => x.near), foggy = near.filter((x) => x.fog && x.alt <= SUMMIT);
  // the dry air is looked for from the lowest fog up; fog reported higher than that is a cloud on a mountain
  const floor = foggy[0]?.alt ?? -Infinity, dry = s.find((x) => x.alt > floor + 30 && x.rh != null && x.rh <= DRY) || null;
  const wet = foggy.filter((x) => !dry || x.alt < dry.alt - 30).pop() || null;
  const above = s.filter((x) => x.rh != null);
  const clear = wet ? null : near.find((x) => /jasno|delno|zmerno/i.test(x.cloud || ""))?.alt ?? null;
  const known = near.some((x) => x.cloud || x.fog) || (near[0]?.rh != null && near[0].rh < WET);
  const out = { lo: null, hi: null, lid: false, fog: !!wet, clear, known, mixed: false, wet, dry };
  if (!wet || !dry) return out;
  const high = above.filter((x) => x.alt >= dry.alt);
  out.mixed = high.filter((x) => x.rh >= WET).length >= high.filter((x) => x.rh <= DRY).length;
  out.lid = wet.t != null && dry.t != null && (dry.t - wet.t) / (dry.alt - wet.alt) > LID;
  out.lo = wet.alt; out.hi = dry.alt;
  return out;
}

export function fromProfile(p) {
  if (!p || p.ground == null || p.t == null || p.rh == null || !p.levels?.length) return null;
  const col = [{ z: p.ground, t: p.t, rh: p.rh }, ...p.levels.filter((l) => l.z > p.ground + 40)];
  const fog = (p.visibility != null && p.visibility < 1000) || (p.cloudLow != null && p.cloudLow >= 70);
  if (col.length < 2 || col[0].rh < M_WET) return { lo: null, hi: null, lid: false, fog: false };
  if (p.visibility == null && p.cloudLow == null) return null;            // damp air, and nothing that tells fog from no fog
  let i = 0;
  while (i + 1 < col.length && col[i + 1].rh >= M_WET) i++;
  const over = col.slice(i + 1).filter((l) => l.z <= col[i].z + 700), dry = over.find((l) => l.rh <= M_DRY);
  if (!over.length || !dry) return { lo: null, hi: null, lid: false, fog };
  return { lo: col[i].z, hi: dry.z, lid: (dry.t - col[i].t) / (dry.z - col[i].z) > LID, fog };
}

const round10 = (m) => Math.round(m / 10) * 10;

export function estimate({ stations, profile }) {
  const s = fromStations(stations), m = fromProfile(profile);
  const no = (state, sure) => ({ state, lo: null, hi: null, top: null, sure, wet: s?.wet || null, dry: s?.dry || null });
  if (!m && !s?.known) return no("unknown", 1);                  // damp air at stations that do not report the sky says nothing
  // a clear sky seen from the bottom ends it; seen from above the fog of the model it does not
  if ((s?.clear != null && !(m?.lid && s.clear >= m.hi)) || !(s?.fog || m?.fog)) return no("none", s && m ? 2 : 1);
  const sIn = s?.lid ? s : null, mIn = m?.lid ? m : null;
  if (!sIn && !mIn) return no(s?.fog ? "closed" : "none", 1);
  let { lo, hi } = sIn || mIn, agree = false;
  const clash = !!(sIn && mIn);
  if (sIn && mIn && Math.max(sIn.lo, mIn.lo) < Math.min(sIn.hi, mIn.hi)) {
    lo = Math.max(sIn.lo, mIn.lo); hi = Math.min(sIn.hi, mIn.hi); agree = true;
  } else if (!sIn && s?.fog) {                                    // seen, but no dry station above: at least up to there
    if (s.wet.alt >= hi) return no("closed", 1);
    lo = Math.max(lo, s.wet.alt);
  }
  // the model alone is a weak sign: at Brnik in the winter 2025/26 it had about 7 of 10 foggy mornings, but also about
  // every sixth clear one (docs/STATUS.md), so without a station that sees the fog the answer is never better than weak
  const wide = hi - lo, sure = !s?.fog || s.mixed || (clash && !agree) ? 1 : agree && wide <= 350 ? 3 : wide <= 650 ? 2 : 1;
  return { state: "sea", lo: round10(lo), hi: round10(hi), top: round10((lo + hi) / 2), sure, by: agree ? "both" : sIn ? "stations" : "model", wet: s?.wet || null, dry: s?.dry || null };
}

export const around = (r, stations, now) => (stations || []).map((s) => ({ ...s, km: km(r.lat, r.lon, s.lat, s.lon), at_: regionOf(s.lat, s.lon) }))
  .filter((s) => s.km <= NEAR_KM && s.at != null && now - s.at <= MAX_AGE && s.at_.sea)
  .map(({ at_, ...s }) => ({ ...s, near: at_.id === r.id }));

export function estimateAll(stations, profiles, now) {
  const out = {};
  seaRegions().forEach((r, i) => { out[r.id] = estimate({ stations: around(r, stations, now), profile: profiles?.[i] || null }); });
  return out;
}

export function fieldAt(lat, lon, tops) {
  let w = 0, on = 0, sum = 0;
  for (const r of REGIONS) {
    const k = 1 / Math.max(1, km(lat, lon, r.lat, r.lon)) ** 4, top = tops?.[r.id];
    w += k;
    if (Number.isFinite(top)) { on += k; sum += k * top; }
  }
  return { level: on ? sum / on : null, cover: on / w };
}

export function targets(points, tops, { lat, lon, radius, margin = MARGIN, max = 12 }) {
  const out = [];
  for (const p of points || []) {
    const d = km(lat, lon, p.lat, p.lon);
    if (d > radius || !Number.isFinite(p.h)) continue;
    const f = fieldAt(p.lat, p.lon, tops);
    if (f.cover < 0.5 || p.h < f.level + margin) continue;
    out.push({ ...p, km: d, over: p.h - f.level });
  }
  return out.sort((a, b) => a.km - b.km).slice(0, max);
}

// the whole country in one word: "sea" somewhere, else fog without a known top ("closed"), else a region without data
// ("unknown"), else no fog at all ("none")
export function overall(est) {
  const all = Object.values(est || {}).map((e) => e.state);
  return ["sea", "closed", "unknown"].find((s) => all.includes(s)) || "none";
}
