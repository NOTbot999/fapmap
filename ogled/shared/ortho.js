// Pieces of the orthophoto (GURS) for small pictures in the mods.
//
// Contract:
//   photo(e0, n0, s) -> Promise<ImageBitmap | null>      a square of the terrain's own net (e0, n0 are multiples of s: 500, 1000, 2000 … m); null = not to be had now
//   around(e, n, half) -> {s, list: [[e0, n0] …]}                    the pieces that cover a square with its middle in e, n    (pure)
//   paintPhoto(canvas, e, n, half, alive = () => true) -> Promise<number of missing pieces>      north is up; one canvas shows only its last request
import { bgFetch } from "/shared/net.js";

const KEEP = 160, pics = new Map(), asked = new WeakMap();
export function photo(e0, n0, s) {
  const k = `${e0}_${n0}_${s}`;
  if (pics.has(k)) return pics.get(k);
  while (pics.size >= KEEP) pics.delete(pics.keys().next().value);
  const p = bgFetch(`/api/terrain/ortho?e0=${e0}&n0=${n0}&s=${s}&px=512`, { priority: 1, group: "map" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); }).then(createImageBitmap)
    .catch((e) => { console.warn("orthophoto", k, e.message); pics.delete(k); return null; });
  pics.set(k, p);
  return p;
}
export function around(e, n, half) {
  const s = [500, 1000, 2000, 4000].find((v) => half * 2 / v <= 1.6) || 4000, list = [];
  for (let e0 = Math.floor((e - half) / s) * s; e0 < e + half; e0 += s) for (let n0 = Math.floor((n - half) / s) * s; n0 < n + half; n0 += s) list.push([e0, n0]);
  return { s, list };
}
export async function paintPhoto(c, e, n, half, alive = () => true) {
  const g = c.getContext("2d"), { s, list } = around(e, n, half), mine = {}, k = c.width / (2 * half);
  asked.set(c, mine);
  g.fillStyle = "#0f1822"; g.fillRect(0, 0, c.width, c.height);
  const got = await Promise.all(list.map(([a, b]) => photo(a, b, s).then((im) => {
    if (im && asked.get(c) === mine && alive()) g.drawImage(im, (a - e + half) * k, (n + half - b - s) * k, s * k + 0.5, s * k + 0.5);
    return im;
  })));
  return got.filter((im) => !im).length;
}
