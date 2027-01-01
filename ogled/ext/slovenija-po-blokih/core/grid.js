// The grid of »Slovenija po blokih« (docs/NACRT_BLOKI.md): blocks of 10 cm in D96/TM, kept in pieces of 256 × 256 columns. Pure numbers, tested in node.
//
// Contract:
//   CELL = 0.1 m;  SIDE = 256 columns of a piece;  PIECE = 25.6 m
//   cellOf(E, N) -> [x, y];  levelOf(h) -> z;  keyOf(x, y) -> "cx_cy" of the piece;  cornerOf(key) -> [x0, y0];  boxOf(key) -> [e0, n0, e1, n1] m
//   groundLevel(tile, x, y) -> z of the ground under a column, or null (no terrain)      tile = {E0, N1, sp, n, h}: the 8 m heights, the same for everybody
//   pack(blocks) -> {v, n, who: [names], b: base64};  unpack(doc, key) -> [{x, y, z, c, w, t}]      12 bytes a block; [] = nothing stored yet, null = damaged or from a newer version: it must not be written over
//   A block: x, y, z of the grid, c = colour (0 … 255), w = who, t = minute (since 1970)

export const CELL = 0.1, SIDE = 256, PIECE = 25.6;
const LOW = 1000, SIZE = 12;                                       // z is kept from −100 m on

// (a corner given in metres, 462000.3 · 10 = 4620002.9999…, is the cell it names)
const down = (v) => Math.floor(v * 10 + 1e-4);
export const cellOf = (E, N) => [down(E), down(N)];
export const levelOf = (h) => down(h);
export const keyOf = (x, y) => `${Math.floor(x / SIDE)}_${Math.floor(y / SIDE)}`;
export const cornerOf = (key) => key.split("_").map((v) => v * SIDE);
export const boxOf = (key) => { const [x, y] = cornerOf(key); return [x / 10, y / 10, (x + SIDE) / 10, (y + SIDE) / 10]; };

export function heightIn({ E0, N1, sp, n, h }, E, N) {
  const c = Math.max(0, Math.min(n - 1.000001, (E - E0) / sp)), r = Math.max(0, Math.min(n - 1.000001, (N1 - N) / sp)), i = Math.floor(c), j = Math.floor(r), u = c - i, v = r - j, k = j * n + i;
  const z = (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + n] * (1 - u) + h[k + n + 1] * u) * v;
  return Number.isFinite(z) ? z : null;
}
export function groundLevel(tile, x, y) {
  const z = heightIn(tile, (x + 0.5) / 10, (y + 0.5) / 10);
  return z === null ? null : Math.round(z * 10);                   // the lowest block shows at least half of itself
}

const toText = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const toBytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export function pack(blocks) {
  const who = [...new Set(blocks.map((b) => b.w))], at = new Map(who.map((w, i) => [w, i])), u8 = new Uint8Array(blocks.length * SIZE), d = new DataView(u8.buffer);
  blocks.forEach((b, i) => {
    const o = i * SIZE;
    u8[o] = ((b.x % SIDE) + SIDE) % SIDE; u8[o + 1] = ((b.y % SIDE) + SIDE) % SIDE;
    d.setUint16(o + 2, b.z + LOW, true); u8[o + 4] = b.c; d.setUint16(o + 6, at.get(b.w), true); d.setUint32(o + 8, b.t, true);
  });
  return { v: 1, n: blocks.length, who, b: toText(u8) };
}
export function unpack(doc, key) {
  if (!doc || !Object.keys(doc).some((k) => k !== "rev")) return [];
  if (doc.v !== 1 || typeof doc.b !== "string" || !Array.isArray(doc.who)) return null;
  let u8;
  try { u8 = toBytes(doc.b); } catch { return null; }
  if (u8.length % SIZE) return null;
  const [x0, y0] = cornerOf(key), d = new DataView(u8.buffer), out = [];
  for (let o = 0; o + SIZE <= u8.length; o += SIZE) {
    const w = doc.who[d.getUint16(o + 6, true)];
    if (typeof w !== "string") return null;
    out.push({ x: x0 + u8[o], y: y0 + u8[o + 1], z: d.getUint16(o + 2, true) - LOW, c: u8[o + 4], w, t: d.getUint32(o + 8, true) });
  }
  return out;
}
