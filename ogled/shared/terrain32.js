// The terrain in 32 m (level 5 of the app's own tiles) for sums that look far around: the server is asked for whole tiles, once.
//
// Contract:
//   tiles32([e0, n0, e1, n1]) -> Promise<[{x, y, h: Int16Array(1001²) rows from the north, NONE = no data}]>    at most MOST tiles, the ones kept are used again
//   sampler(tiles) -> (e, n) => m | NaN        the nearest node (pure)
export const NONE = -32768, SIDE = 32000, MOST = 60;
const N = 1001, kept = new Map();
let worker = null, next = 1;
const waiting = new Map();
function tile(x, y) {
  const key = `${x}_${y}`;
  if (!kept.has(key)) kept.set(key, new Promise((done, fail) => {
    if (!worker) {
      worker = new Worker("/terrain3d/fmdt-worker.js");
      worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); w?.(data); };
    }
    const id = next++;
    waiting.set(id, (d) => {
      if (d.missing) return done(null);
      if (!d.h) { kept.delete(key); return fail(new Error(`terrain ${key}: ${d.error}`)); }
      done({ x, y, h: Int16Array.from(d.h, (v) => (Number.isNaN(v) ? NONE : Math.round(v))) });
    });
    worker.postMessage({ id, url: `/api/terrain/tile/5/${key}` });
  }));
  return kept.get(key);
}
export async function tiles32([e0, n0, e1, n1]) {
  const list = [], has = new Set((await fetch("/api/terrain/index").then((r) => { if (!r.ok) throw new Error(`terrain index: ${r.status}`); return r.json(); })).levels?.["5"] || []);
  for (let x = Math.floor(e0 / SIDE); x <= Math.floor(e1 / SIDE); x++) for (let y = Math.floor(n0 / SIDE); y <= Math.floor(n1 / SIDE); y++) if (has.has(`${x}_${y}`)) list.push([x, y]);
  return (await Promise.all(list.slice(0, MOST).map(([x, y]) => tile(x, y)))).filter(Boolean);
}
export function sampler(tiles) {
  const by = new Map(tiles.map((t) => [t.x * 1000 + t.y, t.h]));
  return (e, n) => {
    const x = Math.floor(e / SIDE), y = Math.floor(n / SIDE), h = by.get(x * 1000 + y);
    if (!h) return NaN;
    const v = h[Math.round(((y + 1) * SIDE - n) / 32) * N + Math.round((e - x * SIDE) / 32)];
    return v === NONE ? NaN : v;
  };
}
