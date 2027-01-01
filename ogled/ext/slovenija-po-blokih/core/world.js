// The placed blocks (pieces of grid.js) and what the two views read from them. Pure, tested in node.
//
// Contract:
//   const W = createWorld()
//   W.fill(key, blocks)          a piece as it was read;  W.has(key)  is it here;  W.drop(key)
//   W.get(x, y, z) -> block | undefined;  W.top(x, y) -> z of the highest block of the column, or null
//   W.put(block);  W.take(x, y, z)
//   W.blocks(key) -> [block];  W.tops(key) -> Map(column -> block)   column = (y − y0) · 256 + (x − x0)
//   W.sum(key) -> [n, r, g, b, z] for the list of pieces (mean colour, middle height), null when empty
import { SIDE, cornerOf, keyOf } from "./grid.js";
import { COLOURS } from "./palette.js";

const col = (x, y) => (((y % SIDE) + SIDE) % SIDE) * SIDE + (((x % SIDE) + SIDE) % SIDE);

export function createWorld() {
  const pieces = new Map();                                          // key -> Map(column -> Map(z -> block))
  const column = (x, y) => pieces.get(keyOf(x, y))?.get(col(x, y));
  const put = (b) => {
    const key = keyOf(b.x, b.y), k = col(b.x, b.y);
    if (!pieces.has(key)) pieces.set(key, new Map());
    const p = pieces.get(key);
    if (!p.has(k)) p.set(k, new Map());
    p.get(k).set(b.z, b);
  };
  const highest = (c) => { let z = null; for (const v of c.keys()) if (z === null || v > z) z = v; return z; };
  const blocks = (key) => { const out = []; for (const c of pieces.get(key)?.values() || []) out.push(...c.values()); return out; };
  return {
    fill(key, list) { pieces.set(key, new Map()); for (const b of list) if (keyOf(b.x, b.y) === key) put(b); },
    has: (key) => pieces.has(key), drop: (key) => pieces.delete(key), put, blocks,
    get: (x, y, z) => column(x, y)?.get(z),
    top(x, y) { const c = column(x, y); return c?.size ? highest(c) : null; },
    take(x, y, z) { const c = column(x, y); if (!c?.delete(z)) return false; if (!c.size) pieces.get(keyOf(x, y)).delete(col(x, y)); return true; },
    tops(key) { const out = new Map(); for (const [k, c] of pieces.get(key) || []) out.set(k, c.get(highest(c))); return out; },
    sum(key) {
      const list = blocks(key), s = [0, 0, 0, 0];
      if (!list.length) return null;
      for (const b of list) { const p = COLOURS[b.c] || COLOURS[0]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3] += b.z; }
      return [list.length, ...s.map((v) => Math.round(v / list.length))];
    },
    corner: cornerOf,
  };
}
