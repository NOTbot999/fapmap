// The paths and roads of a square with their tags and heights, as a network, for the mods of the collection »Na poti« (docs/NACRT_NA_POTI.md). © OpenStreetMap (ODbL).
//
// Contract:
//   askPaths(api, box | {line: [[e, n] …], wide}) -> Promise<ways>      all the highways of a box (at most ~25 km²) or along a line; [{id, tags, nodes: [id], pts: [[e, n] …]}]
//   along(line, wide, most = 1200) -> [box …] (pure)      small squares that together cover the line
//   build(ways, piece = 80) -> N (pure)
//        N = {nodes: [[e, n] …], id: [OSM id | null], links: [{a, b, long, way (index of ways)}], ways, ends: [[links at a node]], junction(i) -> number of links}
//        long ways are cut into pieces, so that a place is never far from a node; the bends between are kept as nodes
//   heights(api, N) -> Promise<Float32Array> (NaN = no data)
//   deck(N, z) -> z      on bridges and in tunnels the height goes evenly from one end to the other: the ground there is the river or the hill
//   slopes(N, z, wide = 12) (pure)      writes the slope of every link (from a to b) into link.g, measured over at least `wide` metres of its way: the nodes are often 5 m apart
//   nearest(N, e, n, ok (link) => bool) -> {i, d} | null
//   best(N, cost (link, from a to b: bool) => number | Infinity, i, j) -> {nodes: [i …], links: [index …], cost} | null      the cheapest way
import { network, reach, wayTo } from "/shared/route.js";
import { d96ToWgs84, wgs84ToD96 } from "/shared/coords.js";

const NOT = '"highway"!~"^(construction|proposed|raceway|abandoned|razed|via_ferrata|motorway|motorway_link|trunk|trunk_link|corridor|elevator|platform|rest_area|services)$"';
const GROUP = 60;                                              // the server takes a question of 20 000 letters
export async function askPaths(api, area) {
  const ll = ([e, n]) => { const p = d96ToWgs84(e, n); return `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`; };
  const boxes = Array.isArray(area) ? [area] : along(area.line, area.wide);
  const got = new Map(); for (let q = 0; q < boxes.length; q += GROUP) { const d = await api.post("/api/map/overpass", { query: `[out:json][timeout:60];(${boxes.slice(q, q + GROUP).map((b) => `way["highway"][${NOT}](${ll([b[0], b[1]])},${ll([b[2], b[3]])});`).join("")});out body geom;` });
  if (!Array.isArray(d?.elements) || /error|timed out/i.test(d.remark || "")) throw new Error(d?.remark || "overpass"); for (const w of d.elements) got.set(`${w.type}${w.id}`, w); }
  return [...got.values()].filter((w) => w.type === "way" && w.geometry?.length > 1).map((w) => ({ id: w.id, tags: w.tags || {}, nodes: w.nodes || [], pts: w.geometry.map((g) => { if (!g) return null; const p = wgs84ToD96(g.lat, g.lon); return [p.e, p.n]; }) }));
}
export function along(line, wide, most = 1200) {
  const out = []; let b = null; const dense = line.flatMap((p, i) => { const o = line[i - 1]; if (!o) return [p]; const k = Math.max(1, Math.ceil(Math.max(Math.abs(p[0] - o[0]), Math.abs(p[1] - o[1])) / most)); return Array.from({ length: k }, (_, j) => [o[0] + (p[0] - o[0]) * (j + 1) / k, o[1] + (p[1] - o[1]) * (j + 1) / k]); }); for (const [e, n] of dense) { const q = b && [Math.min(b[0], e), Math.min(b[1], n), Math.max(b[2], e), Math.max(b[3], n)]; if (q && q[2] - q[0] <= most && q[3] - q[1] <= most) b = q; else { if (b) out.push(b); b = b ? [Math.min(b[4], e), Math.min(b[5], n), Math.max(b[4], e), Math.max(b[5], n)] : [e, n, e, n]; } b[4] = e; b[5] = n; } if (b) out.push(b);
  return out.map((q) => [q[0] - wide, q[1] - wide, q[2] + wide, q[3] + wide]);
}
export function build(ways, piece = 80) {
  const at = new Map(), N = { nodes: [], id: [], links: [], ways, ends: [], junction: (i) => N.ends[i].length };
  const add = (p, id = null) => { N.nodes.push(p); N.id.push(id); N.ends.push([]); return N.nodes.length - 1; };
  ways.forEach((w, k) => {
    let was = -1;
    w.pts.forEach((p, i) => {
      if (!p) { was = -1; return; }
      const id = w.nodes[i] ?? `${k}_${i}`; if (!at.has(id)) at.set(id, add(p, id)); const now = at.get(id);
      if (was >= 0 && was !== now) {
        const q = N.nodes[was], d = Math.hypot(p[0] - q[0], p[1] - q[1]), n = Math.max(1, Math.ceil(d / piece)); let a = was;
        for (let j = 1; j <= n; j++) { const b = j === n ? now : add([q[0] + (p[0] - q[0]) * j / n, q[1] + (p[1] - q[1]) * j / n]), l = N.links.push({ a, b, long: Math.max(d / n, 0.01), way: k }) - 1; N.ends[a].push(l); N.ends[b].push(l); a = b; }
      }
      was = now;
    });
  });
  return N;
}
export async function heights(api, N) {
  const z = new Float32Array(N.nodes.length).fill(NaN), jobs = [];
  for (let i = 0; i < z.length; i += 4000) jobs.push(api.post("/api/terrain/heights", { points: N.nodes.slice(i, i + 4000).map((p) => [+p[0].toFixed(1), +p[1].toFixed(1)]), finest: 1 }).then((r) => r.h.forEach((v, k) => { if (v !== null) z[i + k] = v; })));
  await Promise.all(jobs); return deck(N, z);
}
export function deck(N, z) {
  const over = (l) => { const t = N.ways[l.way].tags; return (t.bridge && t.bridge !== "no") || (t.tunnel && !/^(no|building_passage)$/.test(t.tunnel)); }, on = [];
  N.ends.forEach((e, i) => { if (e.length > 1 && e.every((k) => over(N.links[k]))) on.push(i); }); if (!on.length) return z;
  for (const i of on) z[i] = NaN;
  // first a height from the nearest end, then the level line between the ends
  for (let more = true; more;) { more = false; for (const i of on) if (z[i] !== z[i]) for (const k of N.ends[i]) { const l = N.links[k], o = l.a === i ? l.b : l.a; if (z[o] === z[o]) { z[i] = z[o]; more = true; break; } } }
  for (let r = 0; r < 400; r++) { let move = 0; for (const i of r % 2 ? on : [...on].reverse()) { let s = 0, w = 0; for (const k of N.ends[i]) { const l = N.links[k], o = l.a === i ? l.b : l.a; if (z[o] === z[o]) { s += z[o] / l.long; w += 1 / l.long; } } if (w) { const v = s / w; move = Math.max(move, Math.abs(v - z[i])); z[i] = v; } } if (move < 0.005) break; }
  return z;
}
export function slopes(N, z, wide = 12) {
  N.links.forEach((l, k) => {
    let i = k, j = k, long = l.long; const same = (p, q) => p && q && p.way === q.way && p.b === q.a;
    while (long < wide) { const u = same(N.links[i - 1], N.links[i]), v = same(N.links[j], N.links[j + 1]); if (!u && !v) break; if (u) long += N.links[--i].long; if (v && long < wide) long += N.links[++j].long; }
    l.g = (z[N.links[j].b] - z[N.links[i].a]) / Math.max(long, 6);
  });
}
export function nearest(N, e, n, ok = () => true) {
  let b = null; N.nodes.forEach((p, i) => { const d = Math.hypot(p[0] - e, p[1] - n); if ((!b || d < b.d) && N.ends[i].some((l) => ok(N.links[l]))) b = { i, d }; }); return b;
}
export function best(N, cost, i, j) {
  const list = []; N.links.forEach((l) => { list.push(l.a, l.b, cost(l, true), l.b, l.a, cost(l, false)); });
  const G = network(N.nodes.length, list), r = reach(G, i), nodes = wayTo(G, r, j); if (!nodes) return null;
  return { nodes, links: nodes.slice(1).map((v) => r.by[v] >> 1), cost: r.cost[j] };
}
