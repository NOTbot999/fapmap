// What stands and runs in a square of the country, as plain numbers, for the makers of the collection Atelje Slovenija: buildings, roads,
// streams, water. All from addresses the app already has.
//
// Contract:
//   box = [e0, n0, e1, n1] (D96/TM, m)
//   buildingsIn(box, {ridges: false}) -> Promise<[{ring: [[e, n] …], height (m), ridge (m) | null}]>    the middle of the footprint is in the box;
//        ridges: also ask the cadastre for the height of the ridge (slow the first time; null = not known)
//   waysIn(box, {bridges: false}) -> Promise<{roads: [{pts, type, k}], water: [{pts, k}], late: bool}>    late = a part has not come yet (Overpass): ask
//        again (waysWhole(box, opts, go, tries) does it);  bridges: also the road bridges (bridge: true; the roads have gaps there)
//   yearsIn(box) -> Promise<{list: [{e, n (the middle of the house), year (0 = not known)}], lost: bool}>    from the cadastre; slow the first time; lost = a part did not come
//   waterCells(box) -> Promise<{px, on: Uint8Array (rows from the north)} | null>    lakes and wide rivers of the land cover;
//   forestCells(box): the same for the forest (null = no land cover in this app)
//   readBuildings(buffer, x, y) -> [{ring, height}];  tileKeys(box, pad) -> ["x_y" …]   (pure)
//   clipLine(pts, box) -> [pts …];  clipRing(ring, box) -> ring | null   (pure)
import { bgFetch } from "/shared/net.js";

const TILE = 2000, WATER = 4, FOREST = 3;                                  // the class of water in the land cover's index.json

export function readBuildings(buf, x, y) {
  const d = new DataView(buf), n = d.getUint32(0, true), out = [], e0 = x * TILE - 1000, n0 = y * TILE - 1000;
  for (let i = 0, o = 4; i < n; i++) {
    const height = d.getUint16(o, true) / 10, k = d.getUint16(o + 4, true), ring = [];
    o += 6;
    for (let j = 0; j < k; j++, o += 4) ring.push([e0 + d.getUint16(o, true) / 10, n0 + d.getUint16(o + 2, true) / 10]);
    out.push({ ring, height });
  }
  return out;
}
export function tileKeys([e0, n0, e1, n1], shift = 0) {
  const out = [];
  for (let x = Math.floor((e0 + shift) / TILE); x <= Math.floor((e1 + shift) / TILE); x++) for (let y = Math.floor((n0 + shift) / TILE); y <= Math.floor((n1 + shift) / TILE); y++) out.push(`${x}_${y}`);
  return out;
}
export function clipLine(pts, [x0, y0, x1, y1]) {
  const out = [];
  let run = null;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], dx = pts[i][0] - ax, dy = pts[i][1] - ay;
    let a = 0, b = 1;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
      if (p === 0) { if (q < 0) b = -1; } else if (p < 0) a = Math.max(a, q / p); else b = Math.min(b, q / p);
    }
    if (a > b) { run = null; continue; }
    if (!run || a > 0) out.push(run = [[ax + dx * a, ay + dy * a]]);
    run.push([ax + dx * b, ay + dy * b]);
    if (b < 1) run = null;
  }
  return out;
}
export function clipRing(ring, [x0, y0, x1, y1]) {
  let r = ring;
  for (const [i, v, s] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]]) {
    const inside = (p) => (p[i] - v) * s >= 0, out = [];
    r.forEach((p, k) => {
      const q = r[(k + 1) % r.length], a = inside(p), b = inside(q);
      if (a) out.push(p);
      if (a !== b) { const t = (v - p[i]) / (q[i] - p[i]); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    });
    r = out;
    if (r.length < 3) return null;
  }
  return r;
}

// what lies in the app (houses, land cover) goes past the roads, which may wait for the internet: Snežna kepa waited half a minute for its forest
// behind the roads of the hill before (29. 12. 2026)
const HERE = /\/(buildings\/\d|landcover\/)/;
async function ask(url, as, group = "map") {
  const r = await bgFetch(url, { priority: HERE.test(url) ? 1 : 2, group });
  if (r.status === 404) return null;
  if (!r.ok || r.status === 202) throw Object.assign(new Error(`${url}: ${r.status}`), { late: r.status === 202 || r.status === 503 });
  return r[as]();
}
export async function buildingsIn(box, { ridges = false } = {}) {
  const parts = await Promise.all(tileKeys(box).map(async (key) => {
    const [x, y] = key.split("_").map(Number), buf = await ask(`/api/terrain/buildings/${key}.bin`, "arrayBuffer");
    if (!buf) return [];
    const top = ridges ? await ask(`/api/terrain/buildings/kataster/${key}.bin`, "arrayBuffer").then((b) => b && new Float32Array(b), () => null) : null;
    return readBuildings(buf, x, y).map((b, i) => ({ ...b, ridge: top && Number.isFinite(top[i]) && top[i] > 1 ? top[i] : null }));
  }));
  const mid = (r, i) => r.reduce((s, p) => s + p[i], 0) / r.length;
  return parts.flat().filter(({ ring }) => { const e = mid(ring, 0), n = mid(ring, 1); return ring.length > 2 && e >= box[0] && e <= box[2] && n >= box[1] && n <= box[3]; });
}
export async function waysIn(box, { bridges = false } = {}) {
  let late = false;
  const roads = [], water = [];
  await Promise.all(tileKeys(box, 1000).map(async (key) => {
    const get = (what) => ask(`/api/terrain/${what}/${key}.json`, "json").catch((e) => { late = true; console.warn(e.message); return null; });
    const [d, b] = await Promise.all([get("roads"), bridges ? get("bridges") : null]);
    for (const r of b?.bridges || []) if (r.kind === "highway") roads.push({ pts: r.pts, type: r.type, k: 1, bridge: true });
    for (const r of d?.roads || []) for (const pts of clipLine(r.pts, box)) (r.kind === "water" ? water : roads).push({ pts, type: r.type, k: r.k || 1 });
  }));
  return { roads, water, late };
}
// the same, asked again until everything is there (or `tries` are over: late); go() = false ends it (null)
export async function waysWhole(box, opts = {}, go = () => true, tries = 9) {
  for (let i = 1; ; i++) { const w = await waysIn(box, opts); if (!go()) return null; if (!w.late || i >= tries) return w; await new Promise((ok) => setTimeout(ok, 2500)); if (!go()) return null; }
}
export async function coverCells([e0, n0, e1], kind) {
  // the server gives squares from 256 m on: of a smaller one the south-west corner of such a square is taken
  const PX = 512, side = e1 - e0, wide = Math.max(256, side), buf = await ask(`/api/terrain/landcover/classes?e0=${e0}&n0=${n0}&s=${wide}&px=${PX}`, "arrayBuffer").catch(() => null);
  if (!buf) return null; const all = new Uint8Array(buf), px = Math.round(PX * side / wide), on = new Uint8Array(px * px);
  for (let r = 0; r < px; r++) for (let c = 0; c < px; c++) if (all[(PX - px + r) * PX + c] === kind) on[r * px + c] = 1;
  return { px, on };
}
export const waterCells = (box) => coverCells(box, WATER);
export const forestCells = (box) => coverCells(box, FOREST);
export async function yearsIn(box) {
  let lost = false;
  const parts = await Promise.all(tileKeys(box).map(async (key) => {
    const r = await fetch(`/api/terrain/buildings/${key}.bin`); if (r.status === 404) return []; if (!r.ok) { lost = true; return []; }
    const [x, y] = key.split("_").map(Number), list = readBuildings(await r.arrayBuffer(), x, y), a = await bgFetch(`/api/terrain/buildings/years/${key}.bin`, { priority: 2, group: "map", maxWaitMs: 60000 }).catch(() => null);
    const years = a?.status === 200 ? new Int16Array(await a.arrayBuffer()) : null; if (years?.length !== list.length) { lost = true; return []; }
    return list.map((o, i) => ({ e: o.ring.reduce((s, q) => s + q[0], 0) / o.ring.length, n: o.ring.reduce((s, q) => s + q[1], 0) / o.ring.length, year: years[i] }));
  }));
  return { list: parts.flat().filter((o) => o.e >= box[0] && o.e <= box[2] && o.n >= box[1] && o.n <= box[3]), lost };
}
