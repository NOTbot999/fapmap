// Water under roads and railways for »Kaplja« (user 23. 12. 2026: "kaj pa jarki ki gredo pod cesto"). The lidar ground
// has the road's embankment but not the pipe in it. OSM knows many culverts and covered streams (waterways with a tunnel
// tag: "culverts" of GET /api/terrain/roads/{x}_{y}.json, app/terrain/roads.py; 4000+ in Slovenia's cached part); for the
// others the roads and railways themselves tell where one must be: flow.js asks across() when water would stand deep
// against one, and the way goes straight under it to the nearest lower ground.
//
// Contract:
//   const P = createPipes(fetchJson)   fetchJson(url) -> Promise<doc | null> (default: the app's API, asks again on 202)
//   P.ends(E, N, r) -> [{from: {E, N}, to: {E, N}, via: [[e, n], ...], kind: "osm"}]   culverts with an end within r m
//   P.streams(E, N) -> [{line, i, u, d}]   the mapped streams and ditches this place lies in, the nearest first: line = {pts, reach},
//       pts in the direction of the flow, the place is on segment i -> i + 1 at u (0..1), d metres away (at most reach)
//   P.next(line) -> the stream line that starts where this one ends, or null
//   P.across(E, N, z, heightAt) -> {to: {E, N, z}, via: [], kind: "guess"} or null   under the nearest road or railway
//       to ground lower than z (at most REACH metres of the kind of road; the road must stand higher than the water)
//       all throw Wait (flow.js) while the 2 km tile of the place is loading; a tile that cannot be had is empty
//   P.missing -> how many tiles could not be had (offline): the culverts there are not known

import { Wait } from "./flow.js";

const TILE = 2000, GRID = 25;              // m: the tiles of roads.py; the squares the culverts' ends are sorted into
const REACH = { main: 110, minor: 45, service: 30, track: 30, rail: 60 };   // m from the water to the ground beyond
const NEAR_ROAD = 0.6 * REACH.main;        // m a road is looked for around the water
const STREAM = { river: 12, canal: 8 };    // m from the mapped middle that still are in the water (others: 6)
const RISE = 0.4;                          // m the road must stand over the water
const WAIT_S = 8;                          // seconds a block of OSM data is waited for (Overpass, the first time)
const WAIT_ALL = 20000;                    // ms of waiting (over QUICK) all blocks together (a long way crosses many); the app goes on asking, the
                                           // next drop has them
const QUICK = 500;                         // ms an answer may take that is not waiting: many quick ones must not use WAIT_ALL up
const TURNS = [0, 0.35, -0.35, 0.7, -0.7]; // rad: straight across the road first, then slanted

async function fromApi(url) {
  for (let i = 0; i < WAIT_S; i++) {
    let r = null;
    try { r = await fetch(url); } catch { return null; }
    if (r.status !== 202) return r.ok ? r.json().catch(() => null) : null;
    await new Promise((ok) => setTimeout(ok, 1000));
  }
  return null;
}

export function createPipes(fetchJson = fromApi) {
  const tiles = new Map();                 // "x_y" -> {promise} | {lines: [{pts, kind}]}
  const squares = new Map(), known = new Set(), beds = new Map(), starts = new Map();   // beds: square -> [[line, i], ...]
  const slow = new Set();                  // kind + 16 km block that did not come in time: its other tiles are not waited for
  let missing = 0, waited = 0, lastX = null, lastY = null, lastT = null;
  const tileOf = (v) => Math.floor((v + TILE / 2) / TILE);
  const square = (i, j) => i * 1048576 + j;

  function addCulvert(c) {
    if (known.has(c.id) || !(c.pts?.length > 1)) return;
    known.add(c.id);
    const a = c.pts[0], b = c.pts[c.pts.length - 1], via = c.pts.slice(1, -1);
    const put = (p, q, way) => {
      const k = square(Math.floor(p[0] / GRID), Math.floor(p[1] / GRID));
      if (!squares.has(k)) squares.set(k, []);
      squares.get(k).push({ from: { E: p[0], N: p[1] }, to: { E: q[0], N: q[1] }, via: way, kind: "osm" });
    };
    put(a, b, via);
    put(b, a, [...via].reverse());
  }
  function addStream(w) {
    const line = { pts: w.pts, reach: STREAM[w.type] || 6 }, m = line.reach, s0 = square(Math.round(w.pts[0][0]), Math.round(w.pts[0][1]));
    if (!starts.has(s0)) starts.set(s0, line);
    for (let i = 0; i + 1 < w.pts.length; i++) {
      const [a, b] = w.pts[i], [c, d] = w.pts[i + 1], len = Math.hypot(c - a, d - b), n = Math.ceil(len / GRID), done = new Set();
      for (let k = 0; k <= n; k++) {       // every square within reach of the segment
        const e = a + ((c - a) * k) / (n || 1), f = b + ((d - b) * k) / (n || 1), r = m + GRID / 2;
        for (let x = Math.floor((e - r) / GRID); x <= Math.floor((e + r) / GRID); x++) {
          for (let y = Math.floor((f - r) / GRID); y <= Math.floor((f + r) / GRID); y++) {
            const s = square(x, y);
            if (done.has(s)) continue;
            done.add(s);
            if (!beds.has(s)) beds.set(s, []);
            beds.get(s).push([line, i]);
          }
        }
      }
    }
  }
  async function load(key, x, y) {
    const block = `${x >> 3},${y >> 3}`;
    const get = async (kind) => {
      const k = `${kind} ${block}`, t0 = performance.now();
      if (slow.has(k) || waited > WAIT_ALL) return null;
      const doc = await fetchJson(`/api/terrain/${kind}/${key}.json?culverts=1`);     // the query: not an older cached answer
      if (!doc) slow.add(k);
      return { doc, ms: performance.now() - t0 };
    };
    const [a, b] = await Promise.all([get("roads"), get("rails")]), roads = a?.doc, rails = b?.doc;
    waited += Math.max(0, Math.max(a?.ms || 0, b?.ms || 0) - QUICK);
    if (!roads || !rails) missing++;
    for (const c of roads?.culverts || []) addCulvert(c);
    for (const w of roads?.roads || []) if (w.kind === "water") addStream(w);
    tiles.set(key, { lines: [...(roads?.roads || []).filter((w) => REACH[w.kind]).map((w) => ({ pts: w.pts, reach: REACH[w.kind] })),
      ...(rails?.rails || []).filter((w) => !w.bridge).map((w) => ({ pts: w.pts, reach: REACH.rail }))] });
  }
  function tile(x, y) {
    if (x === lastX && y === lastY) return lastT;
    const key = `${x}_${y}`;
    let t = tiles.get(key);
    if (!t) { t = {}; tiles.set(key, t); t.promise = load(key, x, y); }
    if (!t.lines) throw new Wait(t.promise);
    lastX = x; lastY = y; lastT = t.lines;
    return t.lines;
  }
  function need(E, N, r) {                 // the lines of every tile within r metres (they are cut at the tiles' edges)
    const x0 = tileOf(E - r), x1 = tileOf(E + r), y0 = tileOf(N - r), y1 = tileOf(N + r);
    if (x0 === x1 && y0 === y1) return tile(x0, y0);
    const out = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(...tile(x, y));
    return out;
  }

  function ends(E, N, r) {
    need(E, N, r);
    const out = [], i = Math.floor(E / GRID), j = Math.floor(N / GRID), k = Math.ceil(r / GRID);
    for (let a = -k; a <= k; a++) {
      for (let b = -k; b <= k; b++) {
        for (const p of squares.get(square(i + a, j + b)) || []) if (Math.hypot(p.from.E - E, p.from.N - N) <= r) out.push(p);
      }
    }
    return out;
  }

  function streams(E, N) {
    need(E, N, STREAM.river);
    const got = new Map();
    for (const [line, i] of beds.get(square(Math.floor(E / GRID), Math.floor(N / GRID))) || []) {
      const [a, b] = line.pts[i], dx = line.pts[i + 1][0] - a, dy = line.pts[i + 1][1] - b, l2 = dx * dx + dy * dy;
      const u = l2 ? Math.min(1, Math.max(0, ((E - a) * dx + (N - b) * dy) / l2)) : 0, d = Math.hypot(a + u * dx - E, b + u * dy - N);
      if (d <= line.reach && !(got.get(line)?.d <= d)) got.set(line, { line, i, u, d });
    }
    return [...got.values()].sort((p, q) => p.d - q.d);
  }

  function next(line) {                    // the ways are cut at the tiles' edges, and OSM cuts them where a name changes
    const [e, n] = line.pts[line.pts.length - 1];
    need(e, n, STREAM.river);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) { const l = starts.get(square(Math.round(e) + i, Math.round(n) + j)); if (l && l !== line) return l; }
    }
    return null;
  }

  // the nearest point of a line: {E, N, d}
  function foot(pts, E, N) {
    let best = { d: Infinity };
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], dx = pts[i][0] - ax, dy = pts[i][1] - ay, l2 = dx * dx + dy * dy;
      const u = l2 ? Math.min(1, Math.max(0, ((E - ax) * dx + (N - ay) * dy) / l2)) : 0;
      const e = ax + u * dx, n = ay + u * dy, d = Math.hypot(e - E, n - N);
      if (d < best.d) best = { E: e, N: n, d, along: Math.atan2(dx, dy) };
    }
    return best;
  }

  function across(E, N, z, heightAt) {
    const near = [];
    for (const { pts, reach } of need(E, N, NEAR_ROAD)) {
      const f = foot(pts, E, N);
      if (f.d < reach * 0.6) near.push({ ...f, reach });
    }
    let best = null;
    for (const f of near) {
      // square to the road, to its far side (from the water's own side also when it lies on the road's axis)
      let dir = f.along + Math.PI / 2;
      if (f.d > 0.5 && Math.sin(dir) * (f.E - E) + Math.cos(dir) * (f.N - N) < 0) dir += Math.PI;
      for (const turn of TURNS) {
        const dx = Math.sin(dir + turn), dy = Math.cos(dir + turn), axis = f.d / Math.cos(turn);
        let top = -Infinity;
        for (let s = 2; s <= f.reach && (!best || s < best.s); s += 2) {
          const e = E + dx * s, n = N + dy * s, g = heightAt(e, n, 2);
          if (!Number.isFinite(g)) break;
          if (s > axis && top > z + RISE && g < z - 0.02) { best = { s, to: { E: e, N: n, z: g } }; break; }
          top = Math.max(top, g);
        }
      }
    }
    return best ? { to: best.to, via: [], kind: "guess" } : null;
  }

  return { ends, streams, next, across, get missing() { return missing; } };
}
