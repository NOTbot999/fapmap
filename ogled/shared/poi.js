// One kind of the map's markers for the whole of Slovenia (GET /api/map/poi/{id}): the first time the server is still asking and answers 202. © OpenStreetMap (ODbL)
//   poi(kind) -> Promise<[[e, n, name, sub, info, tags] …]>      rejects when nothing came; kept for this page
//   named(points) -> those with a name of their own (pure): a place without one carries the name of its kind, so that name is on more than 5 % of a long list
import { bgFetch } from "/shared/net.js";
const kept = new Map();
export function poi(kind) {
  if (!kept.has(kind)) kept.set(kind, bgFetch(`/api/map/poi/${kind}`, { priority: 2, group: "map", maxWaitMs: 45000 }).then(async (r) => { const d = r.status === 200 ? await r.json() : null; if (!Array.isArray(d?.points)) throw new Error(`${kind}: ${r.status}`); return d.points; }).catch((e) => { kept.delete(kind); throw e; }));
  return kept.get(kind);
}
export function named(points) {
  const n = new Map(); for (const p of points) n.set(p[2], (n.get(p[2]) || 0) + 1); return points.filter((p) => p[2] && (points.length < 100 || n.get(p[2]) <= points.length * 0.05));
}
