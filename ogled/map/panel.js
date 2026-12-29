// A side panel of the map (drawing, route, tracks, offline, settings, compare) and small shared tools.
//
// Contract:
//   makePanel({id, title, exclusive = true, onOpen, onClose}) -> {el, body, open(), close(), isOpen(), exclusive}
//   distance(a, b) metres between [lat, lon] points (great circle) · pathLength(pts) · polygonArea(pts) m²
//   fmtLen(m), fmtArea(m2)                    Slovenian number formats (m / km, m² / ha / km²)
//   profile(api, pts, maxPoints) -> [{d, h, ll}]   lidar heights along a line, at most maxPoints + 1 of them, evenly spaced (POST /api/terrain/heights)
//   climb(prof, gps) -> {up, down}             metres up and down along [{d, h}]; gps: the heights were measured on the way, not read from the lidar
//   drawProfile(canvas, prof, gps)             a small height chart; returns {min, max, up, down}, null when there is nothing to draw
//   showProfile(host, t, read, gps) -> bool    the chart of read() with its numbers in host, or a line that says why there is none
//   download(name, text, type)
//   failed({view, t}) -> (error) => the message that a click did not work (for .catch)

import { h, clear } from "../shell/dom.js";
import { wgs84ToD96 } from "../shared/coords.js";

export function makePanel({ id, title, exclusive = true, onOpen = () => {}, onClose = () => {} }) {
  const body = h("div", { class: "m-panel-body" });
  const el = h("section", { class: "m-panel", id: `m-panel-${id}`, hidden: true },
    h("h3", {}, title, h("button", { type: "button", title: "Zapri (Esc)", onclick: () => p.close() }, "×")), body);
  const p = {
    el, body, exclusive,
    open(arg) { el.hidden = false; onOpen(arg); },
    close() { if (el.hidden) return; el.hidden = true; onClose(); },
    isOpen() { return !el.hidden; },
  };
  return p;
}

// a click whose work fails says so; an error without a status = the app itself gave no answer
export const failed = ({ view, t }) => (e) => view.toast(t("map.settings.failed", { error: e.status ? e.message : t("map.no_reply") }), 9000);

const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;

export function distance(a, b) {
  const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

// the direction from a to b, degrees from north clockwise (0–360)
export function bearing(a, b) {
  const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
  const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// a circle of radius metres around [lat, lon] as a ring of n points ([[lat, lon], …], not closed)
export function circleRing(center, radius, n = 64) {
  const [lat, lon] = center, d = radius / R, p1 = rad(lat), l1 = rad(lon), out = [];
  for (let i = 0; i < n; i++) {
    const brg = (2 * Math.PI * i) / n;
    const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(brg));
    const l2 = l1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    out.push([(p2 * 180) / Math.PI, (l2 * 180) / Math.PI]);
  }
  return out;
}

export function pathLength(pts) {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += distance(pts[i - 1], pts[i]);
  return s;
}

// area in D96/TM metres (the national grid; scale error 1e-4): exact enough for Slovenia
export function polygonArea(pts) {
  if (pts.length < 3) return 0;
  const xy = pts.map(([la, lo]) => wgs84ToD96(la, lo));
  let a = 0;
  for (let i = 0, j = xy.length - 1; i < xy.length; j = i++) a += (xy[j].e + xy[i].e) * (xy[j].n - xy[i].n);
  return Math.abs(a / 2);
}

const nf = (v, d) => v.toLocaleString("sl-SI", { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmtLen = (m) => (m < 1000 ? `${nf(m, m < 10 ? 2 : 1)} m` : `${nf(m / 1000, m < 10000 ? 3 : 2)} km`);
export const fmtArea = (a) => (a < 10000 ? `${nf(a, 1)} m²` : a < 1e6 ? `${nf(a / 10000, 3)} ha` : `${nf(a / 1e6, 3)} km²`);

// evenly spaced points along the whole line (1 m apart or more, at most maxPoints + 1), with lidar heights. The points of the line
// itself are not asked for: a recorded track has more of them than the server takes at once (5000)
export async function profile(api, pts, maxPoints = 600) {
  const len = pathLength(pts);
  if (!len) return [];
  const n = Math.max(1, Math.min(Math.floor(maxPoints), Math.ceil(len))), samples = [];
  let i = 1, before = 0, seg = distance(pts[0], pts[1]);
  for (let k = 0; k < n; k++) {
    const d = (k * len) / n;
    while (i < pts.length - 1 && before + seg <= d) { before += seg; i++; seg = distance(pts[i - 1], pts[i]); }
    const a = pts[i - 1], b = pts[i], f = seg ? Math.min(1, (d - before) / seg) : 0;
    samples.push({ d, ll: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f] });
  }
  samples.push({ d: len, ll: pts.at(-1) });
  const r = await api.post("/api/terrain/heights", { points: samples.map((s) => { const p = wgs84ToD96(s.ll[0], s.ll[1]); return [+p.e.toFixed(2), +p.n.toFixed(2)]; }) });
  return samples.map((s, i) => ({ d: s.d, h: r.h[i], ll: s.ll })).filter((s) => s.h !== null && s.h !== undefined);
}

// Metres up and down. The heights are first averaged over 50 m of the way, then a rise or fall counts once it is over a threshold:
// without that the noise of a GPS height made a climb of 800-1000 m out of a flat walk of an hour. That noise wanders by several
// metres, so for heights measured on the way the threshold is 10 m; the lidar needs only a small one (the bank beside the road).
const SMOOTH_M = 25, RISE_M = { lidar: 3, gps: 10 };
export function climb(prof, gps = false) {
  const n = prof.length, min = gps ? RISE_M.gps : RISE_M.lidar, sum = new Float64Array(n), cur = [0, 0];
  if (n < 2) return { up: 0, down: 0 };
  for (let i = 1; i < n; i++) sum[i] = sum[i - 1] + (prof[i].d - prof[i - 1].d) * (prof[i].h + prof[i - 1].h) / 2;      // the area under the line
  const area = (k, d) => {                                        // up to d; both ends of the window only move forward
    let j = cur[k];
    while (j < n - 2 && prof[j + 1].d < d) j++;
    cur[k] = j;
    const a = prof[j], b = prof[j + 1], w = b.d - a.d, s = d - a.d;
    return sum[j] + (w > 0 ? s * (a.h + ((b.h - a.h) * s) / w / 2) : 0);
  };
  let up = 0, down = 0, lo = Infinity, hi = -Infinity, dir = 0;
  for (const p of prof) {
    const r = Math.min(SMOOTH_M, p.d - prof[0].d, prof[n - 1].d - p.d);      // narrower at the ends: they keep their height
    const v = r > 0 ? (area(1, p.d + r) - area(0, p.d - r)) / (2 * r) : p.h;
    if (dir > 0) { if (v > hi) hi = v; else if (hi - v >= min) { up += hi - lo; dir = -1; lo = v; } }
    else if (dir < 0) { if (v < lo) lo = v; else if (v - lo >= min) { down += hi - lo; dir = 1; hi = v; } }
    else { lo = Math.min(lo, v); hi = Math.max(hi, v); dir = v - lo >= min ? 1 : hi - v >= min ? -1 : 0; }
  }
  if (dir > 0) up += hi - lo; else if (dir < 0) down += hi - lo;
  return { up, down };
}

export async function showProfile(host, t, read, gps = false) {
  const say = (k, v) => { clear(host).append(h("small", { class: "muted" }, t(`map.draw.${k}`, v))); return false; };
  let prof;
  try { prof = await read(); } catch (e) { return say("profile_failed", { error: e.status ? e.message : t("map.no_reply") }); }
  const cv = h("canvas", { class: "m-profile" });
  clear(host).append(cv);
  const st = drawProfile(cv, prof, gps);
  if (!st) return say("profile_none");
  host.append(h("div", { class: "muted m-stat" }, t("map.draw.profile_stats", { min: Math.round(st.min), max: Math.round(st.max), up: Math.round((prof.rise || st).up), down: Math.round((prof.rise || st).down) })));      // rise: of a track with gaps (trackway.js join)
  return true;
}

export function drawProfile(canvas, prof, gps = false) {
  const ctx = canvas.getContext("2d"), dpr = (window.devicePixelRatio || 1) * Math.max(1, canvas.currentCSSZoom || 1);      // sharp with larger text (uisize.js)
  const W = canvas.clientWidth || 300, H = canvas.clientHeight || 110;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, W, H);
  if (prof.length < 2) return null;
  const hs = prof.map((p) => p.h), D = prof.at(-1).d || 1;
  let min = Infinity, max = -Infinity;                            // a loop: a long track has too many points for Math.min(...)
  for (const v of hs) { if (v < min) min = v; if (v > max) max = v; }
  const pad = 22, span = Math.max(5, max - min);
  const X = (d) => pad + (d / D) * (W - pad - 6), Y = (v) => H - 14 - ((v - min) / span) * (H - 26);
  ctx.beginPath();
  ctx.moveTo(X(0), H - 14);
  for (const p of prof) ctx.lineTo(X(p.d), Y(p.h));
  ctx.lineTo(X(D), H - 14);
  ctx.closePath();
  ctx.fillStyle = "rgba(245,158,11,.25)"; ctx.fill();
  ctx.beginPath();
  prof.forEach((p, i) => (i ? ctx.lineTo(X(p.d), Y(p.h)) : ctx.moveTo(X(p.d), Y(p.h))));
  ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.fillStyle = "#cbd5e1"; ctx.font = "10px system-ui, sans-serif";   // on the dark panel (2.0 look)
  ctx.fillText(`${Math.round(max)} m`, 2, 10);
  ctx.fillText(`${Math.round(min)} m`, 2, H - 16);
  ctx.fillText(fmtLen(D), W - 50, H - 2);
  return { min, max, ...climb(prof, gps) };
}

export function download(name, text, type = "application/octet-stream") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function pickFile(accept) {
  return new Promise((resolve) => {
    const input = h("input", { type: "file", accept, multiple: true });
    input.addEventListener("change", () => resolve([...input.files]));
    input.click();
  });
}
