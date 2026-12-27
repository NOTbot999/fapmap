// Where the sun really shines: the hills and the houses around a place, and the shade they make. For the mods of the collection »Sonce in dom«
// (docs/NACRT_SONCE_IN_DOM.md). Trees are not in it, nor are clouds; every mod says so. Angles in degrees, azimuths from GRID north, clockwise.
//
// Contract (pure but for the two that load):
//   sunAt(ms, lat, lon) -> {az, alt}                     dayPath(lat, lon, y, mo, d, minutes = 10) -> [{ms, az, alt}]   the sun above the level horizon
//   horizon({e, n, z (the eye, m above the sea), ground (e, n) => m | NaN, far? (the same, coarse), houses?: [{ring, base, height}], reach?})
//        -> {hill: Float32Array(360), house: Float32Array(360)}      how high the hills and the houses stand, one value for each degree (−90 = nothing);
//           hill: the hills of a place close by, counted before (then the ground is not looked at);  arc: only these azimuths of the hills
//   covers(H, az, alt) -> null (the sun is seen) | "hill" | "house"                    behind(az, wall) -> bool: the sun is behind the wall that faces `wall`
//   dayOf(H, path, wall?) -> {hours, first, last (ms | null), what: [null | "hill" | "house" | "wall" for each of path]}      a moment of the path stands for half a step before and after it
//   surface(G, houses) -> {z: Float32Array, roof: Uint8Array}      the heights of a grid with the houses on it (G: {e0 (west), n1 (north), step, w, h, z})
//   shade(G, top, az, alt, eye = 0) -> Uint8Array: 1 = in the shade of the ground or the houses of the grid     eye = m above the ground
//   shineHours(G, top, paths, {H?, eye?, alive?}) -> Promise<Float32Array>      hours of sun of every cell, the mean of the days in `paths`; H = the hills beyond
//        the grid; works in pieces, so the window stays alive (alive() false = stops, null)
//   holds(ring, e, n) -> bool: the place is in the ring;   houseAt(houses, e, n) -> the index of the house it lies in | -1
//   around(api, e, n) -> Promise<{ground, far, z, gone}>      loads: the terrain in 10 m within 700 m, in 32 m within 40 km;  z = the ground at the place;
//        gone = the share of the land around without data (over the border), NaN in ground and far
//   houses(api, box) -> Promise<[{ring, base, height, ridge, guess}]>      the buildings of a box, standing on the lowest ground of their corners; guess = nobody knows the height
import { sunPosition, sunTimes, fromLj } from "/terrain3d/sunpos.js";
import { convergence } from "/shared/coords.js";
import { tiles32, sampler } from "/shared/terrain32.js";
import { readGrid } from "/shared/grid.js";
import { buildingsIn } from "/shared/atlas.js";

const RAD = Math.PI / 180, EARTH = 6371000 / 0.87;           // the ray of light bends a little: the usual refraction coefficient 0.13

export function sunAt(ms, lat, lon) {
  const s = sunPosition(ms, lat, lon);
  return { az: (s.azimuth - convergence(lat, lon) + 360) % 360, alt: s.altitude };
}
export function dayPath(lat, lon, y, mo, d, minutes = 10) {
  const noon = fromLj(y, mo, d, 12), { rise, set } = sunTimes(noon, lat, lon), out = [], step = minutes * 60000;
  if (rise === null) return out;
  for (let ms = Math.ceil(rise / step) * step; ms <= set; ms += step) { const s = sunAt(ms, lat, lon); if (s.alt > 0) out.push({ ms, ...s }); }
  return out;
}

export function horizon({ e, n, z, ground, far = null, houses = [], reach = 40000, hill: known = null, arc = [0, 359] }) {
  const hill = known || new Float32Array(360).fill(-90), house = new Float32Array(360).fill(-90);
  if (!known) for (let a = arc[0]; a <= arc[1]; a++) {
    const de = Math.sin(a * RAD), dn = Math.cos(a * RAD);
    let top = -90;
    for (let d = 15; d <= reach; d *= d < 700 ? 1.06 : 1.025) {
      let h = d < 650 ? ground(e + de * d, n + dn * d) : NaN;
      if (!Number.isFinite(h) && far) h = far(e + de * d, n + dn * d);
      if (Number.isFinite(h)) top = Math.max(top, Math.atan2(h - z - d * d / (2 * EARTH), d) / RAD);
    }
    hill[a] = top;
  }
  for (const b of houses) {
    const up = b.base + b.height - z;
    if (up <= 0) continue;
    for (let i = 0; i < b.ring.length; i++) {
      const p = b.ring[i], q = b.ring[(i + 1) % b.ring.length], x0 = p[0] - e, y0 = p[1] - n, dx = q[0] - p[0], dy = q[1] - p[1];
      const a0 = Math.atan2(x0, y0) / RAD, turn = ((Math.atan2(x0 + dx, y0 + dy) / RAD - a0 + 540) % 360) - 180, from = Math.ceil(Math.min(a0, a0 + turn)), to = Math.floor(Math.max(a0, a0 + turn));
      for (let a = from; a <= to; a++) {
        const de = Math.sin(a * RAD), dn = Math.cos(a * RAD), det = de * dy - dn * dx;          // the ray meets the wall:  t·(de, dn) = (x0, y0) + s·(dx, dy)
        if (Math.abs(det) < 1e-9) continue;
        const t = (x0 * dy - y0 * dx) / det, k = (a + 720) % 360;
        if (t > 0.3) house[k] = Math.max(house[k], Math.atan2(up, t) / RAD);
      }
    }
  }
  return { hill, house };
}
const at = (list, az) => { const a = ((az % 360) + 360) % 360, i = Math.floor(a), f = a - i, p = list[i], q = list[(i + 1) % 360]; return p < -80 || q < -80 ? (f < 0.5 ? p : q) : p + (q - p) * f; };
export function covers(H, az, alt) {
  if (at(H.hill, az) >= alt) return "hill";
  return at(H.house, az) >= alt ? "house" : null;
}
export const behind = (az, wall) => Math.cos((az - wall) * RAD) <= 0.02;
export function dayOf(H, path, wall = null) {
  const what = path.map((s) => (wall !== null && behind(s.az, wall) ? "wall" : covers(H, s.az, s.alt))), step = path.length > 1 ? (path[1].ms - path[0].ms) / 3600000 : 0;
  const lit = path.filter((_, i) => !what[i]);
  return { hours: lit.length * step, first: lit.length ? lit[0].ms - step * 1800000 : null, last: lit.length ? lit.at(-1).ms + step * 1800000 : null, what };
}

// ------------------------------------------------------------------ a whole field
export const holds = (ring, e, n) => { let on = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if ((b > n) !== (d > n) && e < (c - a) * (n - b) / (d - b) + a) on = !on; } return on; };
export function surface(G, houses) {
  const z = Float32Array.from(G.z), roof = new Uint8Array(z.length);
  for (const b of houses) {
    const es = b.ring.map((p) => p[0]), ns = b.ring.map((p) => p[1]), top = b.base + b.height;
    const c0 = Math.max(0, Math.floor((Math.min(...es) - G.e0) / G.step)), c1 = Math.min(G.w - 1, Math.floor((Math.max(...es) - G.e0) / G.step)), r0 = Math.max(0, Math.floor((G.n1 - Math.max(...ns)) / G.step)), r1 = Math.min(G.h - 1, Math.floor((G.n1 - Math.min(...ns)) / G.step));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (holds(b.ring, G.e0 + (c + 0.5) * G.step, G.n1 - (r + 0.5) * G.step)) { const i = r * G.w + c; z[i] = Math.max(z[i], top); roof[i] = 1; }
  }
  return { z, roof };
}
export function shade(G, top, az, alt, eye = 0) {
  const { w, h, step } = G, out = new Uint8Array(w * h), z = top.z;
  if (alt <= 0) return out.fill(1);
  let high = -Infinity; for (const v of z) if (v > high) high = v;
  const de = Math.sin(az * RAD), dn = Math.cos(az * RAD), rise = Math.tan(alt * RAD) * step;
  for (let r = 0, i = 0; r < h; r++) for (let c = 0; c < w; c++, i++) {
    let line = (top.roof[i] ? z[i] : G.z[i]) + eye, x = c, y = r;
    if (Number.isNaN(line)) continue;
    for (;;) {
      x += de; y -= dn; line += rise;
      const cx = Math.round(x), cy = Math.round(y);
      if (line > high || cx < 0 || cy < 0 || cx >= w || cy >= h) break;
      if (z[cy * w + cx] > line) { out[i] = 1; break; }
    }
  }
  return out;
}
export async function shineHours(G, top, paths, { H = null, eye = 0, alive = () => true } = {}) {
  const sum = new Float32Array(G.w * G.h);
  let since = performance.now();
  for (const path of paths) {
    const part = path.length > 1 ? (path[1].ms - path[0].ms) / 3600000 / paths.length : 0;
    for (const s of path) {
      if (H && at(H.hill, s.az) >= s.alt) continue;
      const dark = shade(G, top, s.az, s.alt, eye);
      for (let i = 0; i < sum.length; i++) if (!dark[i]) sum[i] += part;
      if (performance.now() - since > 40) { await new Promise((go) => setTimeout(go)); since = performance.now(); if (!alive()) return null; }
    }
  }
  return sum;
}

export const houseAt = (houses, e, n) => houses.findIndex((b) => holds(b.ring, e, n));

// ------------------------------------------------------------------ what is there
export async function around(api, e, n) {
  const count = 141, step = 10, [near, tiles] = await Promise.all([readGrid(api, { e, n, size: count * step, count, gaps: true }), tiles32([e - 40000, n - 40000, e + 40000, n + 40000])]);
  const e0 = e - count * step / 2, n1 = n + count * step / 2, far = sampler(tiles);
  const ground = (x, y) => {                                   // between the middles of the cells
    const c = (x - e0) / step - 0.5, r = (n1 - y) / step - 0.5, i = Math.floor(c), j = Math.floor(r);
    if (i < 0 || j < 0 || i >= count - 1 || j >= count - 1) return far(x, y);
    const u = c - i, v = r - j, k = j * count + i, h = near.h;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + count] * (1 - u) + h[k + count + 1] * u) * v;
  };
  let gone = 0;                                                // over the border there is no terrain: its hills make no shade here
  for (let a = 0; a < 360; a += 10) for (const d of [600, 2000, 5000]) if (!Number.isFinite(far(e + Math.sin(a * RAD) * d, n + Math.cos(a * RAD) * d))) gone++;
  return { ground, far, z: ground(e, n), gone: gone / 108 };
}
// the footprints (OpenStreetMap) mostly have only a filler for the height; the cadastre (GURS) knows the ridge. Half of an ordinary roof stands lower than it.
const UNKNOWN = 6, wallTop = (b) => (b.ridge === null ? b.height : b.ridge < 14 ? b.ridge * 0.88 : b.ridge);
export async function houses(api, box) {
  const list = (await buildingsIn(box, { ridges: true })).map((b) => ({ ...b, height: wallTop(b), guess: b.ridge === null && b.height === UNKNOWN })), pts = list.flatMap((b) => b.ring);
  const z = [];
  for (let i = 0; i < pts.length; i += 5000) z.push(...(await api.post("/api/terrain/heights", { points: pts.slice(i, i + 5000), finest: 1 })).h);
  let k = 0;
  return list.map((b) => { const own = z.slice(k, k += b.ring.length).filter((v) => Number.isFinite(v) && v !== null); return { ...b, base: own.length ? Math.min(...own) : NaN }; }).filter((b) => Number.isFinite(b.base));
}
