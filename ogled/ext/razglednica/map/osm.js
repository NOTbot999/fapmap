// »Razglednica« in the viewer of the site, where no app answers: roads, waters and railway straight from OpenStreetMap (Overpass API). Only servers whose rules allow
// a public page to ask (wiki.openstreetmap.org/wiki/Overpass_API, 29. 12. 2026): private.coffee »in any project«, dresel.systems »free to use, no API key«; not overpass-api.de, which is kept for the
// OSM community and discourages pages, nor openstreetmap.fr, which has no published rules. One question for a chosen place, with a strip around it (ROUND), so the square can be moved a little or made smaller without another one; the answer stays in this browser for a month.
//
// Contract: question([lat0, lon0, lat1, lon1]) -> text;   sort(doc, toD96) -> {roads, water, rails};   ask({e, n, size}, turn) -> Promise<{roads, water, rails}>      turn: how many times in a row it did not go: every other time the
//           other server, first the one that answered the last time. Error .busy: the server has too much work;   MOST = the largest square (m)
import { wgs84ToD96, d96ToWgs84 } from "/shared/coords.js";
export const MOST = 10000;
const SERVERS = ["https://ovp.dresel.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter"], GOOD = "razglednica-osm-server", KEPT = "razglednica-osm-2", OLD = "razglednica-osm-1", ROUND = 1.3, LEAST = 1500, WHOLE = 10500, DAYS = 30, PLACES = 15;
const WIDE = { river: 8, canal: 6, stream: 2.5 };
export const question = (b) => { const q = b.map((x) => x.toFixed(5)).join(","); return `[out:json][timeout:25][maxsize:67108864];(way["highway"~"^((motorway|trunk|primary|secondary|tertiary)(_link)?|unclassified|residential|living_street|service|track)$"](${q});way["waterway"~"^(river|canal|stream)$"](${q});way["railway"~"^(rail|light_rail|narrow_gauge|funicular)$"](${q}););out tags geom qt;`; };
export function sort(doc, toD96 = wgs84ToD96) {
  const out = { roads: [], water: [], rails: [] };
  for (const w of Array.isArray(doc?.elements) ? doc.elements : []) {
    const pts = (w.geometry || []).filter(Boolean).map((p) => { const d = toD96(p.lat, p.lon); return [d.e, d.n]; }), t = w.tags || {};
    if (pts.length < 2 || t.tunnel && t.tunnel !== "no" && t.waterway) continue;
    if (t.highway) { if (!["parking_aisle", "drive-through"].includes(t.service)) out.roads.push({ pts, type: t.highway }); }
    else if (t.railway) out.rails.push({ pts });
    else if (t.waterway) out.water.push({ pts, k: (WIDE[t.waterway] || 2.5) / 2.5 });
  }
  return out;
}
let last = null;                             // {e, n, half, data}: what was read, larger than the square
const holds = (sq) => last && Math.abs(sq.e - last.e) + sq.size / 2 <= last.half && Math.abs(sq.n - last.n) + sq.size / 2 <= last.half;
let now = null;                              // the question on its way (AbortController)
const WAIT = 500;                            // ms: a hand that is still moving the square asks nothing
const coming = new Map();                    // a question on its way: the same place asked again meanwhile waits for the same answer
export function ask(sq, turn = 0) {
  if (holds(sq)) return Promise.resolve(last.data);
  const k = `${Math.round(sq.e)}_${Math.round(sq.n)}_${sq.size}`;
  // a square chosen meanwhile makes the older question needless: it is stopped, never two at once
  if (!coming.has(k)) now?.abort();
  if (!coming.has(k)) coming.set(k, bring(sq, turn).finally(() => coming.delete(k)));
  return coming.get(k);
}
async function bring({ e, n, size }, turn) {
  const mine = now = new AbortController(), clock = setTimeout(() => mine.abort(), 40000);
  const wide = Math.max(LEAST, Math.min(WHOLE, size * ROUND)), keep = (doc) => { const data = sort(doc); last = { e, n, half: wide / 2, data }; return data; };
  globalThis.caches?.delete?.(OLD);
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => d96ToWgs84(e + x * wide / 2, n + y * wide / 2)), la = corners.map((p) => p.lat), lo = corners.map((p) => p.lon);
  const key = `${location.origin}/razglednica-osm/${Math.round(e)}_${Math.round(n)}_${size}`, store = await globalThis.caches?.open(KEPT).catch(() => null), had = await store?.match(key);
  if (had && Date.now() - Number(had.headers.get("x-day")) < DAYS * 86400e3) return keep(await had.json());
  const first = (() => { try { return Number(localStorage.getItem(GOOD)) || 0; } catch { return 0; } })(), which = (first + turn) % SERVERS.length;
  await new Promise((ok) => setTimeout(ok, WAIT));
  if (mine !== now || mine.signal.aborted) { clearTimeout(clock); throw Object.assign(new Error("another square"), { old: true }); }
  const r = await fetch(SERVERS[which], { method: "POST", body: new URLSearchParams({ data: question([Math.min(...la), Math.min(...lo), Math.max(...la), Math.max(...lo)]) }), signal: mine.signal }).catch(() => null);
  if (mine !== now) { clearTimeout(clock); throw Object.assign(new Error("another square"), { old: true }); }
  if (!r?.ok) throw Object.assign(new Error(`overpass ${r?.status ?? "no answer"}`), { busy: true });
  const text = await r.text().finally(() => clearTimeout(clock)), doc = JSON.parse(text);
  if (doc.remark) throw Object.assign(new Error("overpass remark"), { busy: true });      // it ran out of time or place: a part of the roads would look like all of them
  try { localStorage.setItem(GOOD, String(which)); } catch { /* it starts with the first one again */ }
  if (store) try {
    await store.put(key, new Response(text, { headers: { "content-type": "application/json", "x-day": String(Date.now()) } }));
    const all = await store.keys(); for (const old of all.slice(0, Math.max(0, all.length - PLACES))) await store.delete(old);
  } catch { /* no room: it is only asked again another time */ }
  return keep(doc);
}
