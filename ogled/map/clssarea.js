// Pure helpers of the "📥 Lidar 0,5 m (CLSS)" section (phase 11 piece 10): which area to ask for and which part of a
// downloaded area to search. Areas are D96/TM boxes {e0, n0, e1, n1} in metres. No DOM, no map: tested in node.
//
// Contract:
//   MAX_KM2 = 25, SEARCH_SIDE = 3000
//   km2(a) -> square kilometres
//   fitArea(view, maxKm2 = MAX_KM2) -> the view, or its middle square of maxKm2 when the view is bigger (whole metres)
//   searchArea(clss, pick) -> the part of a downloaded area to search at 0.5 m: pick ∩ clss when they overlap by at
//                            least 20 m, else the middle of clss; at most SEARCH_SIDE a side
//   sizeText(mb) -> "350 MB" / "1,2 GB"
//   inRing([[e, n]…], e, n) -> bool; areaOf(ring) -> m²
//   clip(ring, "x_y") -> the part of the ring inside that 1 km sheet (areaOf of it is right for any simple ring)
//   pickSheets(keys, side, e, n) -> {keys, area}: the sheets to download at once, in one box of side × side km near (e, n)

export const MAX_KM2 = 25;
export const SEARCH_SIDE = 3000;

export const km2 = (a) => ((a.e1 - a.e0) * (a.n1 - a.n0)) / 1e6;

function round(a) {
  return { e0: Math.floor(a.e0), n0: Math.floor(a.n0), e1: Math.ceil(a.e1), n1: Math.ceil(a.n1) };
}

export function fitArea(view, maxKm2 = MAX_KM2) {
  const a = round(view);
  if (km2(a) <= maxKm2) return a;
  const W = a.e1 - a.e0, H = a.n1 - a.n0, M = maxKm2 * 1e6, ce = (a.e0 + a.e1) / 2, cn = (a.n0 + a.n1) / 2;
  let w, h;                                       // the narrow side stays whole when it can
  if (W <= H) { w = Math.min(W, Math.sqrt(M)); h = Math.min(H, M / w); }
  else { h = Math.min(H, Math.sqrt(M)); w = Math.min(W, M / h); }
  return { e0: Math.ceil(ce - w / 2), n0: Math.ceil(cn - h / 2), e1: Math.floor(ce + w / 2), n1: Math.floor(cn + h / 2) };
}

export function searchArea(clss, pick) {
  let a = null;
  if (pick) {
    const e0 = Math.max(clss.e0, pick.e0), n0 = Math.max(clss.n0, pick.n0), e1 = Math.min(clss.e1, pick.e1), n1 = Math.min(clss.n1, pick.n1);
    if (e1 - e0 >= 20 && n1 - n0 >= 20) a = { e0, n0, e1, n1 };
  }
  if (!a) a = { ...clss };
  const ce = (a.e0 + a.e1) / 2, cn = (a.n0 + a.n1) / 2, half = SEARCH_SIDE / 2;
  if (a.e1 - a.e0 > SEARCH_SIDE) { a.e0 = Math.ceil(ce - half); a.e1 = a.e0 + SEARCH_SIDE; }
  if (a.n1 - a.n0 > SEARCH_SIDE) { a.n0 = Math.ceil(cn - half); a.n1 = a.n0 + SEARCH_SIDE; }
  return round(a);
}

export function sizeText(mb) {
  const n = Number(mb) || 0;
  const f = (v, d) => v.toLocaleString("sl-SI", { maximumFractionDigits: d, minimumFractionDigits: d });
  return n >= 1024 ? `${f(n / 1024, 1)} GB` : `${f(n, n < 10 ? 1 : 0)} MB`;
}

export function inRing(ring, e, n) {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ae, an] = ring[i], [be, bn] = ring[j];
    if ((an > n) !== (bn > n) && e < (be - ae) * (n - an) / (bn - an) + ae) odd = !odd;
  }
  return odd;
}

export const areaOf = (r) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

export function clip(ring, key) {
  const [x, y] = key.split("_").map((v) => v * 1000);
  let out = ring;
  for (const [i, m, s] of [[0, x, 1], [0, x + 1000, -1], [1, y, 1], [1, y + 1000, -1]]) {
    const src = out, ok = (p) => (p[i] - m) * s >= 0;
    out = [];
    src.forEach((p, k) => {
      const q = src[(k + 1) % src.length];
      if (ok(p)) out.push(p);
      if (ok(p) !== ok(q)) { const f = (m - p[i]) / (q[i] - p[i]); out.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]); }
    });
  }
  return out;
}

export function pickSheets(all, side, e, n) {
  const at = all.map((k) => k.split("_").map(Number)), far = ([x, y]) => Math.hypot(x * 1000 + 500 - e, y * 1000 + 500 - n);
  const [nx, ny] = at.reduce((a, b) => (far(b) < far(a) ? b : a));
  let best = [];
  for (let x = nx - side + 1; x <= nx; x++) for (let y = ny - side + 1; y <= ny; y++) {
    const got = at.filter((k) => k[0] >= x && k[0] < x + side && k[1] >= y && k[1] < y + side);
    if (got.length > best.length) best = got;
  }
  const xs = best.map((k) => k[0]), ys = best.map((k) => k[1]);         // 1 m inside, so that no neighbouring square comes along
  return { keys: best.map((k) => k.join("_")), area: { e0: Math.min(...xs) * 1000 + 1, n0: Math.min(...ys) * 1000 + 1, e1: Math.max(...xs) * 1000 + 999, n1: Math.max(...ys) * 1000 + 999 } };
}
