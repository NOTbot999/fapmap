// The whole of Slovenia as numbers, in cells of 250 m: the mean height (GURS lidar) and the shares of the land cover (OpenStreetMap). For mods that
// look over the whole country at once, without asking the server. Made by tools/make_detektiv_data.py.
//
// Contract:
//   country() -> Promise<C> (read once);  unpack(ArrayBuffer) -> C (pure)
//   C = {w, h, e0, n1 (the north-west corner, D96/TM), step, z: Int16Array by rows from the north (NONE = no data), cover: [Uint8Array ×5] 0 … 15 of 15}
//        cover: 0 meadow, 1 fields, 2 forest, 3 water, 4 asphalt
//   cellAt(C, e, n) -> index | -1;  heightAt(C, e, n) -> m | null (between the middles of the cells);  middle(C, i) -> [e, n]
export const NONE = -32768;
const MAGIC = 0x35324953;                                       // "SI25"
export function unpack(buf) {
  const v = new DataView(buf);
  if (buf.byteLength < 18 || v.getUint32(0, true) !== MAGIC) throw new Error("slovenia250: not the file");
  const w = v.getUint16(4, true), h = v.getUint16(6, true), e0 = v.getInt32(8, true), n0 = v.getInt32(12, true), step = v.getUint16(16, true), n = w * h, z = new Int16Array(n);
  for (let r = 0, i = 0, at = 18; r < h; r++) for (let c = 0, was = 0; c < w; c++, i++, at += 2) { was = (was + v.getInt16(at, true)) << 16 >> 16; z[i] = was; }
  const u = new Uint8Array(buf, 18 + n * 2), cover = Array.from({ length: 5 }, () => new Uint8Array(n));
  for (let i = 0; i < n; i++) { cover[0][i] = u[i] & 15; cover[1][i] = u[i] >> 4; cover[2][i] = u[n + i] & 15; cover[3][i] = u[n + i] >> 4; cover[4][i] = u[2 * n + i]; }
  return { w, h, e0, n1: n0 + h * step, step, z, cover };
}
export function cellAt(C, e, n) {
  const c = Math.floor((e - C.e0) / C.step), r = Math.floor((C.n1 - n) / C.step);
  return c < 0 || r < 0 || c >= C.w || r >= C.h ? -1 : r * C.w + c;
}
export const middle = (C, i) => [C.e0 + (i % C.w + 0.5) * C.step, C.n1 - (Math.floor(i / C.w) + 0.5) * C.step];
export function heightAt(C, e, n) {
  const x = (e - C.e0) / C.step - 0.5, y = (C.n1 - n) / C.step - 0.5, c = Math.floor(x), r = Math.floor(y);
  if (c < 0 || r < 0 || c + 1 >= C.w || r + 1 >= C.h) return null;
  const i = r * C.w + c, a = C.z[i], b = C.z[i + 1], d = C.z[i + C.w], f = C.z[i + C.w + 1];
  if (a === NONE || b === NONE || d === NONE || f === NONE) { const near = C.z[Math.round(y) * C.w + Math.round(x)]; return near === NONE ? null : near; }
  const u = x - c, v = y - r;
  return (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + f * u) * v;
}
let once = null;
export const country = () => (once ||= fetch("/shared/data/slovenia250.bin.gz").then(async (r) => {
  if (!r.ok) throw new Error(`slovenia250: ${r.status}`);
  let buf = await r.arrayBuffer();
  if (new Uint8Array(buf, 0, 1)[0] === 0x1f) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();     // not yet unpacked on the way
  return unpack(buf);
}).catch((e) => { once = null; throw e; }));
