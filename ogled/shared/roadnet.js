// The main roads of the country as a network (web/shared/data/ceste.json, © OpenStreetMap, ODbL): ways between places without the server.
//
// Contract (pure, tested in node; the document comes from data("ceste") of detective.js):
//   roads(doc) -> {e0, n0, xy, count, far: G (metres), fast: G (seconds)}      the links are straight, their bends are an estimate
//   between(R, [e, n], [e, n]) -> the same as route, but from the place itself: straight to the nearest node and from the last one (30 km/h)
//   nodeAt(R, e, n) -> the nearest node;   route(R, a, b) -> {pts: [[e, n] …], long (m), car (minutes)} | null      the shortest way
//   carWay(fetchJson (url, seconds to keep), [lat, lon], [lat, lon]) -> Promise<{pts: [[lat, lon] …], long (m)} | null>      the real way along the road, from the
//        servers Navigacija asks too (BRouter, else OSRM); null = none of them answers. Both ends leave the computer, so a mod must say so
import { network, reach, wayTo } from "/shared/route.js";
export function roads(doc) {
  const metres = doc.links.slice(), at = (i) => [doc.nodes[2 * i], doc.nodes[2 * i + 1]];
  for (let i = 0; i < metres.length; i += 3) { const a = at(metres[i]), b = at(metres[i + 1]); const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    metres[i + 2] = Math.max(1, d, Math.min(d * 1.7, doc.links[i + 2] / 3.6 * 50)); }          // the links are straight; a slow one is a road with bends (50 km/h)
  const count = doc.nodes.length / 2;
  return { e0: doc.e0, n0: doc.n0, xy: doc.nodes, count, far: network(count, metres), fast: network(count, doc.links) };
}
export function nodeAt(R, e, n) {
  let best = 0, d = Infinity;
  for (let i = 0; i < R.count; i++) { const q = Math.hypot(R.e0 + R.xy[2 * i] - e, R.n0 + R.xy[2 * i + 1] - n); if (q < d) { d = q; best = i; } }
  return best;
}
export function route(R, a, b) {
  const r = reach(R.far, a), way = wayTo(R.far, r, b); if (!way) return null;
  return { pts: way.map((i) => [R.e0 + R.xy[2 * i], R.n0 + R.xy[2 * i + 1]]), long: r.cost[b], car: reach(R.fast, a).cost[b] / 60 };
}
export async function carWay(fetchJson, a, b) {
  const at = [a, b].map((p) => `${p[1].toFixed(4)},${p[0].toFixed(4)}`), flip = (l) => l.map((c) => [c[1], c[0]]), keep = 30 * 86400;
  const ask = [async () => { const f = (await fetchJson(`https://brouter.de/brouter?lonlats=${at.join("|")}&profile=car-fast&alternativeidx=0&format=geojson`, keep))?.features?.[0]; return f && { pts: flip(f.geometry.coordinates), long: +f.properties["track-length"] || 0 }; },
    async () => { const r = (await fetchJson(`https://router.project-osrm.org/route/v1/driving/${at.join(";")}?overview=full&geometries=geojson`, keep))?.routes?.[0]; return r && { pts: flip(r.geometry.coordinates), long: r.distance }; }];
  for (const one of ask) { try { const r = await one(); if (r?.pts.length > 1) return r; } catch (e) { console.warn("carWay", e.message); } }
  return null;
}
export function between(R, a, b) {
  const r = route(R, nodeAt(R, ...a), nodeAt(R, ...b)); if (!r) return null;
  const add = Math.hypot(r.pts[0][0] - a[0], r.pts[0][1] - a[1]) + Math.hypot(r.pts.at(-1)[0] - b[0], r.pts.at(-1)[1] - b[1]);
  return { pts: [a, ...r.pts, b], long: r.long + add, car: r.car + add / 500 };
}
