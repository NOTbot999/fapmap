// Vreme in Slovenija 3D (user 2026-12-14: "Vreme v 3D pogledu ne deluje"): the live weather layers of ▤ Sloji
// (category "vreme", type "live") in 3D, with the same data and colours as the map (web/map/live.js):
//   weather temp / clouds   Open-Meteo grid → a smooth picture draped on the terrain (+ the values as small labels)
//   radar                   RainViewer: the newest frame's z7 tiles → a picture draped on the terrain
//   weather wind            arrows standing on the terrain, turned with the camera (labels.js "arrow"), coloured by speed
//   arso_stations           meteo / voda / zrak stations as markers with their value; a click shows the same rows as
//                           the map's popup (the pin)
// The draped pictures are made here, not by the server's drape (app/terrain/drape.py makes cached map tiles; weather
// changes every 10–30 min): one RGBA texture over Slovenia (BOX, D96/TM, row 0 = north) that the terrain shader
// lays over the ground before lighting (shaders.js fapWx), so the relief shades it. Each layer is rastered into its
// own pixels a few rows per frame inside the engine's build budget (budget.js; the part "weather" of view.js) and the
// layers are then composited in the order of ▤ Sloji with their opacity sliders (only the composite is redone when a
// slider moves).
// Outside services go through the app (/api/map/fetch, cached; with "Brez povezave" the last answer is used); the
// refreshes keep the map's intervals (radar 10 min, Open-Meteo 30 min, ARSO 15 min) and wait while the view is hidden.
//
// Contract:
//   const W = new Weather3D({uniforms, engine, labels, toast})
//   W.setLayers(overlays, layerDoc)   state "overlays" (bottom first) and /api/layers: switches weather layers on/off
//   W.update()                        a build part (view.js _parts): raster work, at most SLICE_MS (3 ms) and not past
//                                     the frame budget (at least 1 ms) -> true when the picture changed
//   W.pause() / W.resume()            the view is hidden / shown (a refresh missed meanwhile runs at once)
//   W.isWeather(layer) -> bool        a layer this module shows in 3D
//   W.radarAt() -> {at: Date, old}    when the rain on the terrain was measured (null: none is shown); old: too long ago to be "now"
//   W.stats                           {layers, rastered, composites, ms}
//   uniforms: uWx (the composite, row 0 = north), uWxBox (vec4: x0, z0 of the north-west corner in scene metres, width,
//             height), uWxOn (0 = nothing drawn, the shader skips it) – made by shaders.js createUniforms

import { CanvasTexture, ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from "./three.js";
import { d96ToWgs84, wgs84ToD96 } from "../shared/coords.js";
import { bgFetch } from "../shared/net.js";
import { G, WX_REFRESH, loadGrid, tempColor, cloudColor, windColor, dirName, ST_REFRESH, stationList, stTemp,
  pmColor, MAIN, TIME, TITLE, num } from "../map/live.js";

export const BOX = { e0: 330000, n0: 0, w: 350000, h: 230000 };     // D96/TM metres: the weather grid and more
export const W = 1024, H = 672;                                        // ≈ 342 m a pixel
const RADAR_REFRESH = 10 * 60 * 1000;
const AGAIN_MS = [30000, 60000, 120000];                               // after a failed read, before the usual refresh
const RADAR_OLD_MS = 30 * 60 * 1000;                                   // RainViewer has a new picture every 10 min
const RADAR_Z = 7;                                                     // RainViewer's highest zoom (the map: maxNativeZoom 7)
// light rain is almost see-through in RainViewer's colours (alpha ≈ 85): on the shaded relief it vanished, so in 3D
// every rain pixel is at least this opaque (the opacity slider still scales the whole picture)
const RADAR_MIN_ALPHA = 170;
const RADAR_BOX = { s: 44.9, n: 47.3, w: 12.6, e: 17.4 };
const STEP = 16;                                                       // lat/lon exact every STEP pixels, bilinear between
const SLICE_MS = 3;                                                    // raster work in one frame at most
const KINDS = new Set(["weather", "radar", "arso_stations"]);
const STATION_STYLE = { meteo: { rank: 5, dist: 25000 }, voda: { rank: 5, dist: 20000 }, zrak: { rank: 5, dist: 25000 } };

// the weather texture: a canvas the layers are composited into (the shader's uWx; shaders.js starts with an empty one)
function wxTexture() {
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const tex = new CanvasTexture(c);
  Object.assign(tex, { flipY: false, colorSpace: SRGBColorSpace, wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping,
    minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
  return tex;
}

// ------------------------------------------------------------------ pure helpers (node tests: tests/test_weather3d.py)
// web mercator pixel of a point at zoom z (256 px tiles)
export function mercPx(lat, lon, z) {
  const n = 256 * 2 ** z, s = Math.sin(lat * Math.PI / 180);
  return [(lon + 180) / 360 * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
}

// the screen rows of the station popup (stationPopup of the map, as lines for the pin)
export function stationLines(kind, s) {
  const p = s.props, out = [`${TITLE[kind]}${s.id ? ` · ${s.id}` : ""}`];
  for (const [k, label, unit] of MAIN[kind]) if (p[k] != null) out.push(`${label}: ${p[k]}${unit ? " " + unit : ""}`);
  if (out.length === 1) out.push("Ni trenutnih meritev.");
  out.push(`Meritev: ${TIME[kind](p) || "—"} · Vir: ARSO`);
  return out;
}

// the marker of a station: its main value and colour (stationIcon of the map)
export function stationMark(kind, s) {
  const p = s.props;
  if (kind === "meteo") { const t = num(p.t); return { text: t == null ? "–" : `${Math.round(t)}°`, color: stTemp(t) }; }
  if (kind === "voda") {
    const q = num(p.pretok), vv = num(p.prvi_vv_pretok), lvl = num(p.vodostaj), high = q != null && vv != null && q >= vv;
    const text = lvl != null ? `💧 ${Math.round(lvl)} cm` : q != null ? `💧 ${q.toLocaleString("sl-SI")} m³/s` : "💧";
    return { text, color: high ? "#dc2626" : "#2563eb" };
  }
  const pm = num(p.pm10);
  return { text: pm == null ? "PM10 –" : `PM10 ${Math.round(pm)}`, color: pmColor(pm) };
}

// ------------------------------------------------------------------ the module
export class Weather3D {
  constructor({ uniforms, engine, labels, toast = () => {} }) {
    Object.assign(this, { u: uniforms, eng: engine, labels, toast });
    this.on = new Map();             // layer id -> {id, cfg, kind, sub, opacity, order, px, row, data, stop, warned}
    this.paused = false;
    this.ll = null;                  // Float32Array lat, lon of every pixel (made once, row by row)
    this.llRow = 0;
    this.dirty = false;              // the composite is to be made again
    this.stats = { layers: 0, rastered: 0, composites: 0, ms: 0 };
    this.u.uWx.value = wxTexture();
    this.canvas = this.u.uWx.value.image;
    this.scratch = document.createElement("canvas");
    this.scratch.width = W; this.scratch.height = H;
  }

  isWeather(l) { return !!l && l.type === "live" && l.in3d && KINDS.has(l.live_kind); }

  setLayers(overlays, doc) {
    const byId = new Map((doc?.layers || []).map((l) => [l.id, l]));
    const want = new Map();
    overlays.forEach((o, i) => {
      const l = byId.get(o.id);
      if (o.visible !== false && this.isWeather(l)) want.set(o.id, { l, opacity: +(o.opacity ?? l.opacity ?? 0.8), order: i });
    });
    for (const [id, L] of this.on) if (!want.has(id)) this._off(L);
    for (const [id, w] of want) {
      const L = this.on.get(id);
      if (!L) { this._start(id, w); continue; }
      if (L.opacity !== w.opacity || L.order !== w.order) {
        Object.assign(L, { opacity: w.opacity, order: w.order });
        if (L.px) this.dirty = true;
        this._labelsOpacity(L);
      }
    }
    this.stats.layers = this.on.size;
    this.eng.markDirty();
  }

  _start(id, { l, opacity, order }) {
    const L = { id, cfg: l, kind: l.live_kind, sub: l.params?.kind || "", opacity, order, px: null, row: 0, data: null, warned: false };
    this.on.set(id, L);
    const ms = L.kind === "radar" ? RADAR_REFRESH : L.kind === "weather" ? WX_REFRESH : ST_REFRESH;
    const run = () => this._load(L);
    L.timer = { missed: false, id: setInterval(() => { if (this.paused) L.timer.missed = true; else run(); }, ms), run };
    run();
  }

  _off(L) {
    clearInterval(L.timer?.id);
    clearTimeout(L.again);
    this.on.delete(L.id);
    this.labels.removeGroup(`wx:${L.id}`);
    if (L.px) this.dirty = true;
  }

  pause() { this.paused = true; }
  resume() {
    this.paused = false;
    for (const L of this.on.values()) if (L.timer?.missed) { L.timer.missed = false; L.timer.run(); }
  }

  // ---------------------------------------------------------------- loading
  _ctx() {
    const get = async (url, ttl) => {
      const r = await bgFetch(`/api/map/fetch?ttl=${Math.round(ttl)}&url=${encodeURIComponent(url)}`, { group: "3d", priority: 6 });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
      return r;
    };
    return { bgJson: (url, ttl) => get(url, ttl).then((r) => r.json()), bgText: (url, ttl) => get(url, ttl).then((r) => r.text()), get };
  }

  _failed(L, name, e) {
    if (this.on.get(L.id) !== L) return;
    clearTimeout(L.again);
    L.fails = (L.fails || 0) + 1;
    const ms = AGAIN_MS[L.fails - 1];
    if (ms) L.again = setTimeout(() => { if (this.paused) L.timer.missed = true; else L.timer.run(); }, ms);
    if (!L.warned) { L.warned = true; this.toast(`${L.cfg.name}: podatki trenutno niso na voljo (${name}: ${e.message}).`); }
  }

  async _load(L) {
    const ctx = this._ctx();
    try {
      if (L.kind === "weather") {
        const data = await loadGrid(ctx);
        if (!this.on.has(L.id)) return;
        L.data = data;
        if (L.sub === "wind") this._windLabels(L); else { this._gridLabels(L); this._raster(L); }
      } else if (L.kind === "radar") {
        const img = await this._radar(ctx);
        if (!this.on.has(L.id)) return;
        L.data = img;
        this._raster(L);
        const { at, old } = this.radarAt() || {};              // the app gives its last answer when the service is silent or »Brez povezave« is on
        if (old && !L.old) this.toast(`${L.cfg.name}: novejše slike ni, kažem staro (${at.toLocaleString("sl-SI", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric" })}).`);
        L.old = !!old;
      } else {
        const list = await stationList(ctx, L.sub);
        if (!this.on.has(L.id)) return;
        this._stationLabels(L, list);
      }
      L.warned = false;
      L.fails = 0;
      clearTimeout(L.again);
    } catch (e) {
      this._failed(L, L.kind === "radar" ? "RainViewer" : L.kind === "weather" ? "Open-Meteo" : "ARSO", e);
    }
  }

  // the newest radar frame as one picture: the z7 tiles over RADAR_BOX (a 4 × 3 tile mosaic) -> {data, x0, y0, w, h}
  async _radar(ctx) {
    const j = await ctx.bgJson("https://api.rainviewer.com/public/weather-maps.json", 300);
    const frame = j.radar?.past?.at(-1);
    if (!frame) throw new Error("ni posnetka");
    const [ax, ay] = mercPx(RADAR_BOX.n, RADAR_BOX.w, RADAR_Z), [bx, by] = mercPx(RADAR_BOX.s, RADAR_BOX.e, RADAR_Z);
    const tx0 = Math.floor(ax / 256), ty0 = Math.floor(ay / 256), tx1 = Math.floor(bx / 256), ty1 = Math.floor(by / 256);
    const c = document.createElement("canvas");
    c.width = (tx1 - tx0 + 1) * 256; c.height = (ty1 - ty0 + 1) * 256;
    const g = c.getContext("2d", { willReadFrequently: true });
    const jobs = [];
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const url = `${j.host}${frame.path}/256/${RADAR_Z}/${tx}/${ty}/2/1_1.png`;
      jobs.push(ctx.get(url, 7 * 86400).then((r) => r.blob()).then((b) => createImageBitmap(b))
        .then((bm) => { g.drawImage(bm, (tx - tx0) * 256, (ty - ty0) * 256); bm.close?.(); }));
    }
    const res = await Promise.allSettled(jobs);
    const lost = res.find((r) => r.status === "rejected");                  // a hole in the picture would say "no rain" there
    if (lost) throw lost.reason;
    return { data: g.getImageData(0, 0, c.width, c.height).data, x0: tx0 * 256, y0: ty0 * 256, w: c.width, h: c.height,
      time: new Date(frame.time * 1000) };
  }

  radarAt() {
    for (const L of this.on.values()) if (L.kind === "radar" && L.data?.time) return { at: L.data.time, old: Date.now() - L.data.time > RADAR_OLD_MS };
    return null;
  }

  // ---------------------------------------------------------------- labels (markers)
  _labelsOpacity(L) { this.labels.setOpacity(`wx:${L.id}`, Math.max(0.6, L.opacity)); }      // like the map's markers

  _setLabels(L, items, style) {
    this.labels.setGroup(`wx:${L.id}`, items, { cls: `wx wx-${L.sub || L.kind}`, icon: "", ...style });
    this._labelsOpacity(L);
  }

  _gridItems(L, pick) {
    const out = [];
    L.data.cells.forEach((c, i) => {
      const row = Math.floor(i / G.cols), col = i % G.cols, it = pick(c, row, col);
      if (!it) return;
      const { e, n } = wgs84ToD96(c.lat, c.lng);
      out.push({ E: e, N: n, ...it });
    });
    return out;
  }

  _gridLabels(L) {
    const when = L.data.time.replace("T", " ");
    const temp = L.sub === "temp";
    const items = this._gridItems(L, (c, row, col) => {
      if (temp ? (row + col) % 2 : (row % 2) || (col % 2)) return null;
      return temp
        ? { name: `${Math.round(c.temperature_2m)}°`, title: `🌡️ ${c.temperature_2m.toFixed(1).replace(".", ",")} °C`, info: [`Open-Meteo · ${when}`] }
        : { name: `${Math.round(c.cloud_cover)} %`, title: `☁️ oblačnost ${Math.round(c.cloud_cover)} %`, info: [`Open-Meteo · ${when}`] };
    });
    this._setLabels(L, items, { rank: 7, dist: 30000 });
  }

  _windLabels(L) {
    const when = L.data.time.replace("T", " ");
    const items = this._gridItems(L, (c) => ({
      name: `${Math.round(c.wind_speed_10m)} km/h`, color: windColor(c.wind_speed_10m),
      arrow: (c.wind_direction_10m + 180) % 360,              // where it blows to (the map turns its arrow the same)
      title: `💨 ${Math.round(c.wind_speed_10m)} km/h`,
      info: [`iz smeri ${dirName(c.wind_direction_10m)} (${Math.round(c.wind_direction_10m)}°)`, `Open-Meteo · ${when}`],
    }));
    this._setLabels(L, items, { rank: 6, dist: 40000 });
  }

  _stationLabels(L, list) {
    const items = list.map((s) => {
      const { e, n } = wgs84ToD96(s.lat, s.lng), m = stationMark(L.sub, s);
      return { E: e, N: n, name: m.text, sub: s.name, color: m.color, title: s.name, info: stationLines(L.sub, s) };
    });
    this._setLabels(L, items, STATION_STYLE[L.sub] || STATION_STYLE.meteo);
  }

  // ---------------------------------------------------------------- the draped picture
  // a layer's pixels: radar at the texture's size (its own pixels are about as big), the smooth grid fields at half
  // (the canvas scales them up smoothly when composited)
  _raster(L) {
    const res = L.kind === "radar" ? 1 : 2;
    if (!L.px || L.res !== res) Object.assign(L, { res, w: W / res, h: H / res, px: new Uint8ClampedArray((W / res) * (H / res) * 4) });
    L.row = 0;
    L.next = L.data;                 // rastered into L.px from row 0; the composite takes it when all rows are done
    if (L.kind === "weather") {      // the field's values once (bilinear in _rows, like live.js sample)
      const key = L.sub === "temp" ? "temperature_2m" : "cloud_cover";
      L.grid = Float32Array.from(L.data.cells, (c) => c[key]);
    }
  }

  _latlon(until) {                     // lat/lon of every pixel: exact on a STEP grid, bilinear between
    const gw = Math.ceil(W / STEP) + 1, gh = Math.ceil(H / STEP) + 1;
    if (!this.ll) this.ll = { lat: new Float32Array(W * H), lon: new Float32Array(W * H), node: new Float64Array(gw * gh * 2), gw, nodeRow: 0 };
    const ll = this.ll, { lat, lon, node } = ll;
    while (ll.nodeRow < gh) {
      if (performance.now() >= until) return false;
      const j = ll.nodeRow++;
      for (let i = 0; i < gw; i++) {
        const p = d96ToWgs84(BOX.e0 + (i * STEP) / W * BOX.w, BOX.n0 + BOX.h - (j * STEP) / H * BOX.h);
        node[(j * gw + i) * 2] = p.lat; node[(j * gw + i) * 2 + 1] = p.lon;
      }
    }
    while (this.llRow < H) {
      if (performance.now() >= until) return false;
      const y = this.llRow + 0.5, j = Math.min(Math.floor(y / STEP), gh - 2), fy = y / STEP - j;
      for (let x = 0; x < W; x++) {
        const xx = x + 0.5, i = Math.min(Math.floor(xx / STEP), gw - 2), fx = xx / STEP - i;
        const k00 = (j * gw + i) * 2, k10 = k00 + 2, k01 = k00 + gw * 2, k11 = k01 + 2, o = this.llRow * W + x;
        lat[o] = (node[k00] * (1 - fx) + node[k10] * fx) * (1 - fy) + (node[k01] * (1 - fx) + node[k11] * fx) * fy;
        lon[o] = (node[k00 + 1] * (1 - fx) + node[k10 + 1] * fx) * (1 - fy) + (node[k01 + 1] * (1 - fx) + node[k11 + 1] * fx) * fy;
      }
      this.llRow++;
    }
    return true;
  }

  _rows(L, until) {
    const { lat, lon } = this.ll, px = L.px, d = L.next, res = L.res, w = L.w;
    if (L.kind === "radar") {
      const zn = 256 * 2 ** RADAR_Z, K = Math.PI / 180;
      while (L.row < L.h && performance.now() < until) {
        for (let x = 0, p = L.row * w * 4, o = L.row * W; x < w; x++, p += 4, o++) {
          const s = Math.sin(lat[o] * K);
          const ix = Math.floor((lon[o] + 180) / 360 * zn - d.x0), iy = Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * zn - d.y0);
          if (ix < 0 || iy < 0 || ix >= d.w || iy >= d.h) { px[p + 3] = 0; continue; }
          const q = (iy * d.w + ix) * 4;
          const al = d.data[q + 3];
          px[p] = d.data[q]; px[p + 1] = d.data[q + 1]; px[p + 2] = d.data[q + 2]; px[p + 3] = al ? Math.max(al, RADAR_MIN_ALPHA) : 0;
        }
        L.row++;
      }
      return L.row >= L.h;
    }
    const color = L.sub === "temp" ? tempColor : cloudColor, g = L.grid, R = G.rows - 1, C = G.cols - 1;
    const lut = new Map(), col = (v) => {             // colours by 0.25 steps: no array made for every pixel
      const k = Math.round(v * 4);
      let c = lut.get(k);
      if (!c) { c = color(k / 4); lut.set(k, c); }
      return c;
    };
    while (L.row < L.h && performance.now() < until) {
      for (let x = 0, p = L.row * w * 4, o = L.row * res * W; x < w; x++, p += 4, o += res) {
        const la = lat[o], lo = lon[o];
        if (la < G.s || la > G.n || lo < G.w || lo > G.e) { px[p + 3] = 0; continue; }
        const fx = (lo - G.w) / (G.e - G.w), fy = (G.n - la) / (G.n - G.s);
        const edge = Math.min(1, Math.min(fx, 1 - fx) / 0.07, Math.min(fy, 1 - fy) / 0.07);
        const fr = Math.min(R - 0.0001, (1 - fy) * R), fc = Math.min(C - 0.0001, fx * C);
        const r0 = Math.floor(fr), c0 = Math.floor(fc), dr = fr - r0, dc = fc - c0, k = r0 * G.cols + c0;
        const v = (g[k] * (1 - dc) + g[k + 1] * dc) * (1 - dr) + (g[k + G.cols] * (1 - dc) + g[k + G.cols + 1] * dc) * dr;
        const c = col(v);
        px[p] = c[0]; px[p + 1] = c[1]; px[p + 2] = c[2]; px[p + 3] = Math.round(c[3] * edge);
      }
      L.row++;
    }
    return L.row >= L.h;
  }

  _done(L) {                           // all rows: the layer's own canvas, used by every composite from now on
    if (!L.cv || L.cv.width !== L.w) { L.cv = document.createElement("canvas"); L.cv.width = L.w; L.cv.height = L.h; }
    L.cv.getContext("2d").putImageData(new ImageData(L.px, L.w, L.h), 0, 0);
    Object.assign(L, { next: null, ready: true });
    this.dirty = true;
    this.stats.rastered++;
  }

  _composite() {
    const g = this.canvas.getContext("2d");
    g.clearRect(0, 0, W, H);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    const shown = [...this.on.values()].filter((L) => L.ready && L.cv).sort((a, b) => a.order - b.order);
    for (const L of shown) {
      g.globalAlpha = Math.max(0, Math.min(1, L.opacity));
      g.drawImage(L.cv, 0, 0, W, H);
    }
    g.globalAlpha = 1;
    this.u.uWx.value.needsUpdate = true;
    this.u.uWxOn.value = shown.length ? 1 : 0;
    this.stats.composites++;
    this.dirty = false;
  }

  _box() {                              // the box in scene metres (the scene's origin may move)
    const f = this.eng.frame;
    this.u.uWxBox.value.set(BOX.e0 - f.cE, -(BOX.n0 + BOX.h - f.cN), BOX.w, BOX.h);
  }

  // one run in a frame: at most SLICE_MS and not past the frame's build budget (so its measured cost stays small
  // and it runs in most frames, a little each time); at least 1 ms, so a run the scheduler lets through late still
  // moves on
  update() {
    if (!this.on.size && !this.dirty) {
      if (this.u.uWxOn.value) { this.u.uWxOn.value = 0; return true; }
      return false;
    }
    this._box();
    const t0 = performance.now(), until = t0 + Math.max(1, Math.min(SLICE_MS, this.eng.budget.until("weather") - t0));
    let changed = false;
    const work = [...this.on.values()].filter((L) => L.next);
    if (work.length && this._latlon(until)) {
      for (const L of work) if (this._rows(L, until)) this._done(L);
    }
    if (this.dirty && !work.some((L) => L.next && !L.ready)) { this._composite(); changed = true; }
    this.stats.ms = Math.round((performance.now() - t0) * 10) / 10;
    return changed;
  }
}
