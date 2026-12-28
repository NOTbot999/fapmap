// Walking around a place on the real paths, with the climbs, and what stands there. For the mods of the collection »Mesto za ljudi« (docs/NACRT_MESTO.md). © OpenStreetMap (ODbL)
//
// Contract:
//   KINDS = {shop, pharmacy, doctor, post, school, kinder, stop, park, play, cemetery, bench, crossing}      kindsOf(tags) -> [kind …] (pure)
//   askAround(api, box [e0, n0, e1, n1], kinds) -> Promise<[{kind, e, n, name, tags}]>
//   walkable(tags) -> bool;  secs(link, forward, pace = 1) -> seconds by walk.js: 4.5 km/h on a flat street, and the climbs and descents (pure)
//   askFoot(api, box) -> Promise<A>;  footOf(N, z?) -> A (pure)
//   A = {N (network of pathnet.js), gone (share of nodes without a height),
//        near(e, n, most = 250) -> {i, d} | null      the nearest node of a path for people; a loose piece of a path in a yard counts only when nothing of the connected net is near
//        from(starts, limit?) -> r      starts = [[node, seconds] …]: r.cost[node] = seconds from the nearest start to the node
//        to(ends, limit?) -> r          r.cost[node] = seconds from the node to the nearest end (up and down differ)
//        way(r, node) -> {nodes, links (indexes), long, up, down, secs} | null      the way that r.cost tells, in the direction one walks
//        best(cost (link, forward) => number, a, b) -> the same for the cheapest way by another measure}
//   sketch(A, box, {lines: [{nodes, color, width}], links: Map(link index -> colour), dots: [{e, n, text}], px}) -> canvas      a small picture for the proposal
//   ll([e, n]) -> [lat, lon];  emoji(L, [e, n], text, size = 24, tip?) -> a Leaflet marker;  fit(map, [[e, n] …])      small helps for the map
import { askPaths, build, heights, slopes, best as cheapest } from "/shared/pathnet.js";
import { network, reach, wayTo } from "/shared/route.js";
import { d96ToWgs84, wgs84ToD96 } from "/shared/coords.js";
import { hours, STREET } from "/shared/walk.js";

export const ll = (p) => { const q = d96ToWgs84(p[0], p[1]); return [q.lat, q.lon]; };
export function emoji(L, p, text, size = 24, tip = null) { const m = L.marker(ll(p), { icon: L.divIcon({ className: "", html: `<div style="font-size:${size}px;line-height:1;filter:drop-shadow(0 0 2px #fff) drop-shadow(0 0 2px #fff)">${text}</div>`, iconSize: [size + 4, size + 4] }), interactive: !!tip }); if (tip) m.bindTooltip(document.createTextNode(tip).textContent.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]), { className: "mk-tip", direction: "top" }); return m; }
export const fit = (map, list) => map.fitBounds(list.map(ll), { animate: false, maxZoom: 18, paddingTopLeft: [380, 50], paddingBottomRight: [50, 50] });
export const KINDS = { shop: '["shop"~"^(supermarket|convenience|general)$"]', pharmacy: '["amenity"="pharmacy"]', doctor: '["amenity"~"^(doctors|clinic|hospital)$"]', post: '["amenity"="post_office"]', school: '["amenity"="school"]', kinder: '["amenity"="kindergarten"]', stop: '["highway"="bus_stop"]', park: '["leisure"~"^(park|garden)$"]["access"!~"^(private|no)$"]', play: '["leisure"="playground"]["access"!~"^(private|no)$"]', cemetery: '["landuse"="cemetery"]', bench: '["amenity"="bench"]', crossing: '["highway"="crossing"]' };
export function kindsOf(t = {}) {
  const out = [], open = !/^(private|no)$/.test(t.access || ""), put = (k, on) => { if (on) out.push(k); };
  put("shop", /^(supermarket|convenience|general)$/.test(t.shop || "")); put("pharmacy", t.amenity === "pharmacy"); put("doctor", /^(doctors|clinic|hospital)$/.test(t.amenity || "")); put("post", t.amenity === "post_office"); put("school", t.amenity === "school"); put("kinder", t.amenity === "kindergarten");
  put("stop", t.highway === "bus_stop"); put("park", /^(park|garden)$/.test(t.leisure || "") && open); put("play", t.leisure === "playground" && open); put("cemetery", t.landuse === "cemetery"); put("bench", t.amenity === "bench"); put("crossing", t.highway === "crossing"); return out;
}
export async function askAround(api, box, kinds) {
  const a = d96ToWgs84(box[0], box[1]), b = d96ToWgs84(box[2], box[3]), q = `(${a.lat.toFixed(5)},${a.lon.toFixed(5)},${b.lat.toFixed(5)},${b.lon.toFixed(5)})`;
  const d = await api.post("/api/map/overpass", { query: `[out:json][timeout:60];(${kinds.map((k) => `nwr${KINDS[k]}${q};`).join("")});out tags center;` });
  if (!Array.isArray(d?.elements) || /error|timed out/i.test(d.remark || "")) throw new Error(d?.remark || "overpass");
  return d.elements.flatMap((o) => { const lat = o.lat ?? o.center?.lat, lon = o.lon ?? o.center?.lon; if (!Number.isFinite(lat)) return []; const p = wgs84ToD96(lat, lon); return kindsOf(o.tags).filter((k) => kinds.includes(k)).map((kind) => ({ kind, e: p.e, n: p.n, name: o.tags.name || "", tags: o.tags })); });
}
export const walkable = (t) => /^(yes|designated|permissive)$/.test(t.foot || "") || !/^(private|no)$/.test(t.foot || t.access || "");
export function secs(l, forward, pace = 1) { const dh = Number.isFinite(l.g) ? l.g * (forward ? 1 : -1) * l.long : 0; return hours(l.long, Math.max(0, dh), Math.max(0, -dh), STREET) * 3600 / pace; }
export function footOf(N, z = null) {
  const ok = N.links.map((l) => walkable(N.ways[l.way].tags)), open = N.ends.map((e) => e.some((k) => ok[k])), out = [], back = []; N.links.forEach((l, k) => { const f = ok[k] ? secs(l, true) : Infinity, b = ok[k] ? secs(l, false) : Infinity; out.push(l.a, l.b, f, l.b, l.a, b); back.push(l.b, l.a, f, l.a, l.b, b); });
  // pieces that hang together
  const part = new Int32Array(N.nodes.length).fill(-1), sizes = []; N.nodes.forEach((_, i) => { if (part[i] >= 0 || !open[i]) return; const q = [i], id = sizes.length; part[i] = id; for (let h = 0; h < q.length; h++) for (const k of N.ends[q[h]]) { if (!ok[k]) continue; const l = N.links[k], o = l.a === q[h] ? l.b : l.a; if (part[o] < 0) { part[o] = id; q.push(o); } } sizes.push(q.length); }); const least = 0.2 * sizes.reduce((a, b) => Math.max(a, b), 0);
  const G = network(N.nodes.length, out), B = network(N.nodes.length, back), CELL = 60, grid = new Map(); N.nodes.forEach((p, i) => { if (!open[i]) return; const k = `${Math.floor(p[0] / CELL)} ${Math.floor(p[1] / CELL)}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
  const tell = (nodes, links) => { let long = 0, up = 0, down = 0, t = 0; links.forEach((k, q) => { const l = N.links[k], f = l.a === nodes[q], g = (Number.isFinite(l.g) ? l.g : 0) * (f ? 1 : -1) * l.long; long += l.long; if (g > 0) up += g; else down -= g; t += secs(l, f); }); return { nodes, links, long, up, down, secs: t }; };
  return { N, gone: z ? z.filter((v) => v !== v).length / Math.max(1, z.length) : 0,
    near(e, n, most = 250) { return this.seek(e, n, most, true) || this.seek(e, n, most, false); },
    seek(e, n, most, joined) { let b = null; const cx = Math.floor(e / CELL), cy = Math.floor(n / CELL), R = Math.ceil(most / CELL) + 1; for (let r = 0; r <= R; r++) { if (b && b.d < (r - 1) * CELL) break; for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { if (Math.max(Math.abs(x), Math.abs(y)) !== r) continue; for (const i of grid.get(`${cx + x} ${cy + y}`) || []) { if (joined && sizes[part[i]] < least) continue; const d = Math.hypot(N.nodes[i][0] - e, N.nodes[i][1] - n); if (d <= most && (!b || d < b.d)) b = { i, d }; } } } return b; },
    from: (starts, limit = Infinity) => reach(G, starts, { limit }), to: (ends, limit = Infinity) => Object.assign(reach(B, ends, { limit }), { back: true }),
    way(r, node) { const w = wayTo(r.back ? B : G, r, node); if (!w) return null; const links = w.slice(1).map((v) => r.by[v] >> 1); return r.back ? tell([...w].reverse(), links.reverse()) : tell(w, links); },
    best(cost, a, b) { const r = cheapest(N, (l, f) => (walkable(N.ways[l.way].tags) ? cost(l, f) : Infinity), a, b); return r && { ...tell(r.nodes, r.links), cost: r.cost }; } };
}
export async function askFoot(api, box) { const N = build(await askPaths(api, box)); if (!N.links.length) throw Object.assign(new Error("no paths"), { empty: true }); const z = await heights(api, N); slopes(N, z); return footOf(N, z); }
export function sketch(A, box, { lines = [], links = new Map(), dots = [], px = 900 } = {}) {
  const c = document.createElement("canvas"), g = c.getContext("2d"), k = px / (box[2] - box[0]), X = (e) => (e - box[0]) * k, Y = (n) => (box[3] - n) * k, P = A.N.nodes; c.width = px; c.height = Math.round((box[3] - box[1]) * k); g.fillStyle = "#f8fafc"; g.fillRect(0, 0, c.width, c.height); g.lineCap = g.lineJoin = "round";
  A.N.links.forEach((l, i) => { const own = links.get(i); g.strokeStyle = own || "#cbd5e1"; g.lineWidth = own ? 5 : 2; g.beginPath(); g.moveTo(X(P[l.a][0]), Y(P[l.a][1])); g.lineTo(X(P[l.b][0]), Y(P[l.b][1])); g.stroke(); });
  for (const o of lines) { g.strokeStyle = o.color; g.lineWidth = o.width || 7; g.beginPath(); o.nodes.forEach((i, q) => (q ? g.lineTo(X(P[i][0]), Y(P[i][1])) : g.moveTo(X(P[i][0]), Y(P[i][1])))); g.stroke(); }
  g.textAlign = "center"; g.textBaseline = "middle"; g.font = `${Math.round(px / 26)}px system-ui`; for (const d of dots) g.fillText(d.text, X(d.e), Y(d.n)); return c;
}
