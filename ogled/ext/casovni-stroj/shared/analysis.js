// Gozd in pozidava, prej in zdaj (mod »Časovni stroj«): for one square of the D96/TM grid the old orthophoto, today's
// photo, the land cover and the GURS buildings are fetched from the app (/api/terrain/drape, /landcover/classes),
// counted in a worker (worker.js -> count.js; on the main thread when the page has no workers) and given back with
// a picture of the change.
//
// The square is a terrain patch of the app (500 m … 4 km, e0/n0 multiples of its size), so the server's drape cache
// serves it again at once. "lahko" counts 256 × 256 cells, "zahtevno" 512 × 512.
//
// Contract:
//   boxAt(E, N, size, quality) -> {e0, n0, s, px}
//   await analyse({E, N, size, quality, year, by}) -> {box, year, by, result, canvas, at}   throws Error with .code:
//       "offline" (no old picture: no internet, or GURS is down), "outside" (not in Slovenia)
//   SIZES, QUALITY

import { count } from "./count.js";

export const SIZES = [500, 1000, 2000, 4000];
export const QUALITY = { lahko: 256, zahtevno: 512 };
const BOX_E = [300000, 700000], BOX_N = [-10000, 250000];

export function boxAt(E, N, size = 1000, quality = "lahko") {
  const s = SIZES.includes(size) ? size : 1000;
  return { e0: Math.floor(E / s) * s, n0: Math.floor(N / s) * s, s, px: QUALITY[quality] || 256 };
}

const fail = (code, msg) => Object.assign(new Error(msg || code), { code });

async function pixels(url, px) {
  const r = await fetch(url);
  if (!r.ok) return null;
  const bmp = await createImageBitmap(await r.blob());
  const c = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(px, px) : Object.assign(document.createElement("canvas"), { width: px, height: px });
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(bmp, 0, 0, px, px);
  bmp.close?.();
  return g.getImageData(0, 0, px, px).data;
}

async function classes(box) {
  const r = await fetch(`/api/terrain/landcover/classes?e0=${box.e0}&n0=${box.n0}&s=${box.s}&px=${box.px}`);
  return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
}

let worker = null, jobs = 0;
const waiting = new Map();
function getWorker() {
  if (worker !== null) return worker;
  try {
    worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    worker.onmessage = (e) => { const w = waiting.get(e.data.job); if (w) { waiting.delete(e.data.job); w(e.data); } };
    worker.onerror = () => { worker = false; for (const w of waiting.values()) w({ fallback: true }); waiting.clear(); };
  } catch { worker = false; }
  return worker;
}
// the mod goes off: no worker is left, a count in progress ends with an error (its panel is closed by then)
export function stopAnalysis() {
  if (worker) worker.terminate();
  worker = null;
  for (const w of waiting.values()) w({ error: "off" });
  waiting.clear();
}

async function run(msg) {
  const w = getWorker();
  if (w) {
    const job = ++jobs;
    const out = await new Promise((done) => { waiting.set(job, done); w.postMessage({ ...msg, job }); });
    if (!out.fallback) {
      if (out.error) throw new Error(out.error);
      return out.result;
    }
  }
  return count(msg);
}

export async function analyse({ E, N, size = 1000, quality = "lahko", year, by = "posnetek" }) {
  const box = boxAt(E, N, size, quality);
  if (box.e0 < BOX_E[0] || box.e0 > BOX_E[1] || box.n0 < BOX_N[0] || box.n0 > BOX_N[1]) throw fail("outside");
  const q = `e0=${box.e0}&n0=${box.n0}&s=${box.s}&px=${box.px}`;
  const drape = (id) => pixels(`/api/terrain/drape?${q}&layers=${encodeURIComponent(`${id}:1.00`)}`, box.px).catch(() => null);
  const [old, now, lc, bld] = await Promise.all([drape(year.id), drape("gurs_dof"), classes(box).catch(() => null),
    by === "pokrovnost" ? drape("gurs_buildings") : Promise.resolve(null)]);
  if (!old) throw fail("offline");
  const cellM2 = (box.s / box.px) ** 2;
  const result = await run({ w: box.px, h: box.px, cellM2, by, old, now, lc, bld });
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = box.px;
  canvas.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(result.rgba), box.px, box.px), 0, 0);
  // the square's edge, so it can be seen where nothing changed
  const g = canvas.getContext("2d");
  g.strokeStyle = "rgba(255, 224, 138, 0.95)";
  g.lineWidth = Math.max(3, box.px / 64);
  g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, box.px - g.lineWidth, box.px - g.lineWidth);
  // noBuildings: today comes from the map, but the picture of the buildings did not: what is built now is counted too low
  return { box, year: { id: year.id, label: year.label }, by: result.by, noBuildings: result.by === "pokrovnost" && !bld, result: { ...result, rgba: undefined }, canvas, at: Date.now() };
}
