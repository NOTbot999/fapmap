// »Razglednica«: what is in the square of a place, from the addresses the app already has (web/shared/atlas.js): roads, waters, railway, houses, forest, lakes.
//
// Contract: load({e, n, size}, go = () => true) -> Promise<{roads, water, rails, houses, forest, lakes, late, lost: [names]} | null>      null: go() said that nobody waits any more; late: roads that did not come
import { buildingsIn, waysWhole, waterCells, forestCells, tileKeys } from "/shared/atlas.js";
import { bgFetch } from "/shared/net.js";

async function railsIn(box) {
  const parts = await Promise.all(tileKeys(box, 1000).map((k) => bgFetch(`/api/terrain/rails/${k}.json`, { priority: 2, group: "map" }).then((r) => { if (r.status === 404) return null; if (!r.ok || r.status === 202) throw new Error(`rails ${k}: ${r.status}`); return r.json(); })));
  return parts.flatMap((p) => p?.rails || []).filter((r) => r.pts?.length > 1);
}
// web: in the viewer of the site the roads come straight from OpenStreetMap (osm.js)
export async function load({ e, n, size }, go = () => true, web = null) {
  const box = [e - size / 2, n - size / 2, e + size / 2, n + size / 2], lost = [], or = (name, p, none) => p.catch((err) => { console.warn("razglednica", name, err); lost.push(name); return none; });
  // no picture of the ground: the app has none (404), or it did not come; only then is something lost
  const cover = async (name, read) => { const c = await or(name, read(box), null); if (!c && !lost.includes(name) && (await bgFetch("/api/terrain/landcover/classes?e0=0&n0=0&s=256&px=16", { priority: 2, group: "map" }).then((r) => r.status !== 404, () => true))) lost.push(name); return c; };
  const [ways, rails, houses, forest, lakes] = await Promise.all([web ? or("roads", web, { roads: [], water: [], rails: [], late: true }) : or("roads", waysWhole(box, { bridges: true }, go), { roads: [], water: [], late: true }), web ? [] : or("rails", railsIn(box), []), or("houses", buildingsIn(box), []),
    cover("forest", forestCells), cover("lakes", waterCells)]);
  return ways && go() ? { roads: ways.roads, water: ways.water, late: !!ways.late, rails: ways.rails || rails, houses, forest, lakes, lost } : null;
}
