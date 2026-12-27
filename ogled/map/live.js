// Live map layers (layer type "live", by live_kind), ported from the old map (explore/weather.js, stations.js,
// special.js). Every outside service goes through the app (/api/map/fetch, cached), so the last answer also works
// offline.
//   weather        Open-Meteo grid over Slovenia: temperature / cloud cover as a smooth picture, wind as arrows
//   radar          RainViewer precipitation radar tiles (the newest frame, refreshed every 10 min)
//   flights        adsb.lol aircraft around Slovenia (refreshed every minute)
//   devaxis        3. razvojna os: planned route, structures and junctions (+ the H8 section from OSM)
//   arso_stations  ARSO stations (meteo / voda / zrak) from the ARSO XML files, grouped when zoomed out
//   nap            NAP Slovenija live traffic through the app (/api/map/nap/data/{dataset}; the login stays in the
//                  app server, see app/map/nap.py); refreshed by the dataset's own interval, the last copy when NAP fails
//   parcels        javne parcele (parcels.js)
//   roads          Ceste podrobno: tiles the app draws from OpenStreetMap (app/roads, /api/roads/tile/z/x/y.png)
//   drawn          a layer an extension draws itself (app/roads/drawn.py): tiles from its own address (cfg.url)
//
// Contract: createLiveLayer(ctx, cfg, opacity) -> L.Layer with .setOpacity(v)
//   Also exported for Slovenija 3D (web/terrain3d/weather3d.js, the same data and colours): G, WX_REFRESH, loadGrid,
//   sample, tempColor, cloudColor, windColor, dirName, ST_REFRESH, stationList, stTemp, pmColor, MAIN, TIME, TITLE, esc, num
//   ctx = {L, map, toast(msg), bgJson(url, ttl), bgText(url, ttl), bg(url, init), every(fn, ms) -> stop(), t(key, vars)}
//   Every load here is a background load (ctx.bg*: the shared queue of web/shared/net.js) and every refresh timer is
//   ctx.every, which waits while the map is hidden.

import { createParcelsLayer } from "./parcels.js";
import { bgSlot } from "../shared/net.js";
import { scale } from "../shell/uisize.js";

// the source of a layer for Leaflet's corner, which reads it as HTML: the app's own may hold links, a mod's is only text (its
// author could cover the whole app with a page of their own). "preinstalled" = the app's own layers shown as mods
export const credit = (cfg, other = "") => { const a = cfg?.licence?.attribution || other; return cfg?.mod && !cfg.mod.preinstalled ? esc(a) : a; };
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const num = (s) => (s == null || s === "" ? null : (Number.isFinite(+String(s).replace(",", ".")) ? +String(s).replace(",", ".") : null));

export function createLiveLayer(ctx, cfg, opacity) {
  const kind = cfg.live_kind, p = cfg.params || {};
  if (kind === "weather") return weatherGrid(ctx, p.kind, opacity);
  if (kind === "radar") return radar(ctx, opacity);
  if (kind === "flights") return flights(ctx, opacity);
  if (kind === "devaxis") return devAxis(ctx, opacity);
  if (kind === "arso_stations") return stations(ctx, p.kind, opacity);
  if (kind === "nap") return napLayer(ctx, cfg, opacity);
  if (kind === "parcels") return createParcelsLayer(ctx, cfg, opacity);
  if (kind === "roads") return roadsLayer(ctx, opacity);
  if (kind === "drawn") return roadsLayer(ctx, opacity, cfg);
  return notYet(ctx, cfg);
}

// Ceste podrobno: lanes, lines, crossings and signs drawn by the app from OSM (from zoom 15; the first look at an
// area waits for OpenStreetMap, 10–40 s for a 2 × 2 km piece, then it is kept)
// The first look at an area can wait up to minutes for OpenStreetMap: each tile waits for a slot of the shared
// background queue (web/shared/net.js) like the other map layers, so these tiles never take every connection to the
// app and clicks keep working; in the group "map-slow", so that the base map does not wait behind them.
const SLOW_MS = 180000;                    // a slot is held as long as its request can last
function roadsLayer(ctx, opacity, cfg = null) {      // cfg: a layer drawn by an extension or by the app (CLSS shading)
  const Queued = ctx.L.TileLayer.extend({
    createTile(coords, done) {
      const tile = document.createElement("img");
      ctx.L.DomEvent.on(tile, "load", ctx.L.Util.bind(this._tileOnLoad, this, done, tile));
      ctx.L.DomEvent.on(tile, "error", ctx.L.Util.bind(this._tileOnError, this, done, tile));
      tile.alt = "";
      this._ask(tile, this.getTileUrl(coords));
      return tile;
    },
    _ask(tile, url) {
      bgSlot({ priority: 1, group: "map-slow" }).then((release) => {
        if (!tile.parentNode || !this._map) { release(); return; }    // dropped (zoomed / panned away) meanwhile
        const free = () => { tile.removeEventListener("load", free); tile.removeEventListener("error", free); release(); };
        tile.addEventListener("load", free);
        tile.addEventListener("error", free);
        setTimeout(free, SLOW_MS);                                    // never kept for good
        tile.src = url;
      });
    },
    // 503 = the server still waits for its source: asked again (in the queue too, at most 15 times), Ceste podrobno as well
    _tileOnError(done, tile, e) {
      tile._tries = (tile._tries || 0) + 1;
      if (tile._tries <= 15) {
        const url = `${tile.src.split("?")[0]}?r=${tile._tries}`;
        setTimeout(() => { if (this._map && tile.parentNode) this._ask(tile, url); }, 8000);
        return;
      }
      ctx.L.TileLayer.prototype._tileOnError.call(this, done, tile, e);
    },
  });
  return new Queued(cfg?.url || "/api/roads/tile/{z}/{x}/{y}.png", {
    pane: "overlays", opacity: opacity ?? 1, minZoom: cfg?.zoom?.min ?? 15, maxZoom: 22, maxNativeZoom: 21, zIndex: cfg ? 379 : 380,
    attribution: credit(cfg, "© OpenStreetMap contributors"), updateWhenZooming: false, keepBuffer: 1,
  });
}

function notYet(ctx, cfg) {
  const g = ctx.L.layerGroup();
  g.on("add", () => ctx.toast(ctx.t("map.live.not_yet", { name: cfg.name })));
  g.setOpacity = () => {};
  return g;
}

// ------------------------------------------------------------------ Open-Meteo grid
export const G = { s: 45.3, n: 46.9, w: 13.3, e: 16.7, rows: 9, cols: 12 };
export const WX_REFRESH = 30 * 60 * 1000;
let gridCache = null;

function gridPoints() {
  const pts = [];
  for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) {
    pts.push([+(G.s + (G.n - G.s) * r / (G.rows - 1)).toFixed(3), +(G.w + (G.e - G.w) * c / (G.cols - 1)).toFixed(3)]);
  }
  return pts;
}

export function loadGrid(ctx) {
  if (gridCache && Date.now() - gridCache.at < WX_REFRESH) return gridCache.promise;
  const pts = gridPoints();
  const url = "https://api.open-meteo.com/v1/forecast?latitude=" + pts.map((x) => x[0]).join(",")
    + "&longitude=" + pts.map((x) => x[1]).join(",")
    + "&current=temperature_2m,wind_speed_10m,wind_direction_10m,cloud_cover&timezone=Europe%2FLjubljana";
  const promise = ctx.bgJson(url, 1800).then((res) => {
    const list = Array.isArray(res) ? res : [res];
    if (list.length !== pts.length) throw new Error("nepopolni podatki");
    return { time: list[0].current?.time || "", cells: list.map((r, i) => ({ lat: pts[i][0], lng: pts[i][1], ...r.current })) };
  });
  gridCache = { at: Date.now(), promise };
  promise.catch(() => { gridCache = null; });
  return promise;
}

export function sample(cells, key, lat, lng) {
  const fr = Math.min(G.rows - 1.0001, Math.max(0, (lat - G.s) / (G.n - G.s) * (G.rows - 1)));
  const fc = Math.min(G.cols - 1.0001, Math.max(0, (lng - G.w) / (G.e - G.w) * (G.cols - 1)));
  const r0 = Math.floor(fr), c0 = Math.floor(fc), dr = fr - r0, dc = fc - c0;
  const v = (r, c) => cells[r * G.cols + c][key];
  return (v(r0, c0) * (1 - dc) + v(r0, c0 + 1) * dc) * (1 - dr) + (v(r0 + 1, c0) * (1 - dc) + v(r0 + 1, c0 + 1) * dc) * dr;
}

function fieldImage(cells, key, color) {
  const W = 220, H = 160, merc = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
  const ys = merc(G.s), yn = merc(G.n), cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const c2 = cv.getContext("2d"), img = c2.createImageData(W, H);
  for (let py = 0; py < H; py++) {
    const y = yn - (py + 0.5) / H * (yn - ys), lat = (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI;
    for (let px = 0; px < W; px++) {
      const lng = G.w + (px + 0.5) / W * (G.e - G.w), [r, g, b, a] = color(sample(cells, key, lat, lng));
      const edge = Math.min(1, Math.min(px, W - 1 - px) / (W * 0.07), Math.min(py, H - 1 - py) / (H * 0.07)), o = (py * W + px) * 4;
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = Math.round(a * edge);
    }
  }
  c2.putImageData(img, 0, 0);
  return cv.toDataURL("image/png");
}

export const TEMP_STOPS = [[-20, [91, 33, 182]], [-10, [37, 99, 235]], [0, [56, 189, 248]], [8, [52, 211, 153]],
  [15, [163, 230, 53]], [22, [250, 204, 21]], [28, [249, 115, 22]], [35, [220, 38, 38]], [42, [127, 29, 29]]];
export function tempColor(t) {
  if (t <= TEMP_STOPS[0][0]) return [...TEMP_STOPS[0][1], 190];
  for (let i = 1; i < TEMP_STOPS.length; i++) {
    const [t1, c1] = TEMP_STOPS[i];
    if (t <= t1) { const [t0, c0] = TEMP_STOPS[i - 1], f = (t - t0) / (t1 - t0); return [0, 1, 2].map((k) => Math.round(c0[k] + (c1[k] - c0[k]) * f)).concat(190); }
  }
  return [...TEMP_STOPS.at(-1)[1], 190];
}
export const cloudColor = (c) => [236, 241, 247, Math.round(Math.max(0, Math.min(100, c)) / 100 * 215)];
const DIRS = ["S", "SV", "V", "JV", "J", "JZ", "Z", "SZ"];
export const dirName = (deg) => DIRS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
export const WIND_STEPS = [[10, "#22c55e"], [20, "#84cc16"], [30, "#eab308"], [45, "#f97316"], [65, "#dc2626"], [Infinity, "#7e22ce"]];
export const windColor = (kmh) => WIND_STEPS.find(([v]) => kmh < v)[1];

function weatherGrid(ctx, kind, opacity) {
  const { L } = ctx, g = L.layerGroup(), marks = [];
  let op = opacity, stop = null, image = null;
  async function refresh() {
    let data;
    try { data = await loadGrid(ctx); } catch (e) { ctx.toast(ctx.t("map.live.failed", { name: "Open-Meteo", error: e.message })); return; }
    g.clearLayers(); marks.length = 0; image = null;
    const when = data.time.replace("T", " ");
    if (kind === "temp" || kind === "clouds") {
      image = L.imageOverlay(fieldImage(data.cells, kind === "temp" ? "temperature_2m" : "cloud_cover", kind === "temp" ? tempColor : cloudColor),
        [[G.s, G.w], [G.n, G.e]], { opacity: op, pane: "overlays", interactive: false }).addTo(g);
    }
    data.cells.forEach((c, i) => {
      const row = Math.floor(i / G.cols), col = i % G.cols;
      if (kind === "temp" && (row + col) % 2) return;
      if (kind === "clouds" && ((row % 2) || (col % 2))) return;
      let html, tip;
      if (kind === "wind") {
        html = `<svg width="26" height="26" viewBox="0 0 24 24" style="transform:rotate(${c.wind_direction_10m + 180}deg)"><path d="M12 3 7 11h3.5v10h3V11H17Z" fill="${windColor(c.wind_speed_10m)}" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
        tip = `<b>💨 ${Math.round(c.wind_speed_10m)} km/h</b><br>iz smeri ${dirName(c.wind_direction_10m)} (${Math.round(c.wind_direction_10m)}°)`;
      } else if (kind === "temp") {
        html = `<div class="m-wx">${Math.round(c.temperature_2m)}°</div>`;
        tip = `<b>🌡️ ${c.temperature_2m.toFixed(1)} °C</b>`;
      } else {
        html = `<div class="m-wx cloud">${Math.round(c.cloud_cover)}%</div>`;
        tip = `<b>☁️ oblačnost ${Math.round(c.cloud_cover)} %</b>`;
      }
      const m = L.marker([c.lat, c.lng], { pane: "top", opacity: Math.max(op, 0.6), keyboard: false,
        icon: L.divIcon({ html, className: "", iconSize: kind === "wind" ? [26, 26] : [40, 18], iconAnchor: kind === "wind" ? [13, 13] : [20, 9] }) })
        .bindTooltip(`${tip}<br><span class="muted">Open-Meteo · ${esc(when)}</span>`, { direction: "top", offset: [0, -8] });
      marks.push(m);
      g.addLayer(m);
    });
  }
  g.on("add", () => { refresh(); stop = ctx.every(refresh, WX_REFRESH); });
  g.on("remove", () => stop?.());
  g.setOpacity = (v) => { op = v; image?.setOpacity(v); marks.forEach((m) => m.setOpacity(Math.max(v, 0.6))); };
  g.getAttribution = () => "Vreme: Open-Meteo (CC BY 4.0)";
  return g;
}

// ------------------------------------------------------------------ RainViewer radar
function radar(ctx, opacity) {
  const { L } = ctx, g = L.layerGroup();
  let op = opacity, tiles = null, stop = null;
  async function refresh() {
    try {
      const j = await ctx.bgJson("https://api.rainviewer.com/public/weather-maps.json", 300);
      const frame = j.radar?.past?.at(-1);
      if (!frame) throw new Error("ni posnetka");
      const when = new Date(frame.time * 1000).toLocaleString("sl-SI", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric" });
      const next = L.tileLayer(`${j.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`, { opacity: op, pane: "overlays", maxZoom: 21,
        maxNativeZoom: 7, zIndex: 50, attribution: `RainViewer (${esc(when)})` });
      g.addLayer(next);
      if (tiles) { const old = tiles; setTimeout(() => g.removeLayer(old), 1500); }
      tiles = next;
    } catch (e) { ctx.toast(ctx.t("map.live.failed", { name: "RainViewer", error: e.message })); }
  }
  g.on("add", () => { refresh(); stop = ctx.every(refresh, 10 * 60 * 1000); });
  g.on("remove", () => stop?.());
  g.setOpacity = (v) => { op = v; tiles?.setOpacity(v); };
  return g;
}

// ------------------------------------------------------------------ flights (adsb.lol)
const OLD_PLANES_MS = 3 * 60 * 1000;       // one missed answer is no harm, then they are far from where they are drawn
const SLO = { lamin: 45.0, lomin: 12.8, lamax: 47.0, lomax: 17.2 };
function planeIcon(L, heading, onGround) {
  const color = onGround ? "#94a3b8" : "#2563eb";
  return L.divIcon({ className: "", iconSize: [20, 20], iconAnchor: [10, 10],
    html: `<div class="m-plane" style="background:${color}"><svg width="12" height="12" viewBox="0 0 24 24" fill="#fff" style="transform:rotate(${heading || 0}deg)"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5Z"/></svg></div>` });
}

function flights(ctx, opacity) {
  const { L } = ctx, g = L.layerGroup(), markers = new Map();
  let stop = null, op = opacity, from = 0, told = false;           // from: when the planes on the map were there
  const old = () => {                                              // they are not there any more: gone from the map
    if (Date.now() - from < OLD_PLANES_MS) return false;
    markers.forEach((m) => g.removeLayer(m));
    markers.clear();
    return true;
  };
  async function refresh() {
    try {
      // the app gives its last answer, of any age, when the service is silent or »Brez povezave« is on (X-Fetched, by the server's clock)
      const r = await ctx.bg(`/api/map/fetch?ttl=45&url=${encodeURIComponent("https://api.adsb.lol/v2/lat/46.15/lon/14.99/dist/200")}`);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
      const data = await r.json(), now = Date.parse(r.headers.get("Date")) || Date.now(), at = r.headers.get("X-Fetched") * 1000 || now, seen = new Set();
      from = Date.now() - (now - at);
      if (old()) {
        const time = new Date(from).toLocaleString("sl-SI", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric" });
        if (!told) { told = true; ctx.toast(ctx.t("map.live.planes_old", { time })); }
        return;
      }
      told = false;
      for (const a of data.ac || []) {
        if (a.lat == null || a.lon == null || a.lat < SLO.lamin || a.lat > SLO.lamax || a.lon < SLO.lomin || a.lon > SLO.lomax) continue;
        seen.add(a.hex);
        const onGround = a.alt_baro === "ground";
        const alt = onGround ? "na tleh" : Number.isFinite(a.alt_baro) ? `${Math.round(a.alt_baro * 0.3048).toLocaleString("sl-SI")} m` : "ni znana", spd = a.gs != null ? Math.round(a.gs * 1.852) : null;
        const cs = (a.flight || "").trim() || a.hex;
        const tip = `<b>✈️ ${esc(cs)}</b><br>${a.t ? esc(a.t) + " · " : ""}${a.r ? esc(a.r) : ""}<br>Višina: ${alt}${spd != null ? "<br>Hitrost: " + spd + " km/h" : ""}`;
        let m = markers.get(a.hex);
        if (m) m.setLatLng([a.lat, a.lon]).setIcon(planeIcon(L, a.track, onGround)).setTooltipContent(tip);
        else {
          m = L.marker([a.lat, a.lon], { icon: planeIcon(L, a.track, onGround), pane: "top", opacity: op }).bindTooltip(tip, { direction: "top", offset: [0, -10] });
          markers.set(a.hex, m);
          g.addLayer(m);
        }
      }
      for (const [id, m] of markers) if (!seen.has(id)) { g.removeLayer(m); markers.delete(id); }
    } catch (e) { old(); ctx.toast(ctx.t("map.live.failed", { name: "adsb.lol", error: e.message })); }
  }
  g.on("add", () => { refresh(); stop = ctx.every(refresh, 60000); });
  g.on("remove", () => stop?.());
  g.setOpacity = (v) => { op = v; markers.forEach((m) => m.setOpacity(v)); };
  g.getAttribution = () => "Letala: adsb.lol (ODbL)";
  return g;
}

// ------------------------------------------------------------------ 3. razvojna os
const NORTH_ODSEK1 = [[46.270, 15.030], [46.285, 15.045], [46.305, 15.065], [46.325, 15.085], [46.340, 15.095]];
const SOUTH_ODSEK1 = [[45.803, 15.168], [45.790, 15.180], [45.775, 15.195], [45.760, 15.210], [45.745, 15.225], [45.730, 15.240], [45.710, 15.265], [45.695, 15.280], [45.685, 15.290]];
const SOUTH_ODSEK2 = [[45.685, 15.290], [45.660, 15.280], [45.620, 15.250], [45.585, 15.215], [45.560, 15.195], [45.555, 15.190], [45.500, 15.190], [45.440, 15.185], [45.390, 15.180], [45.350, 15.175]];
const STRUCTURES = [
  [[46.38, 15.09], "🚇", "Predor H8 (1/6)"], [[46.42, 15.09], "🚇", "Predor H8 (2/6)"], [[46.45, 15.09], "🚇", "Predor H8 (3/6)"],
  [[46.40, 15.09], "🌉", "Vijadukt H8 (1/26)"], [[46.43, 15.10], "🌉", "Vijadukt H8 (2/26)"], [[46.48, 15.10], "🌉", "Vijadukt H8 (3/26)"],
  [[45.720, 15.252], "🚇", "Predor Gorjanci (2341 m)"], [[45.785, 15.185], "🌉", "Most čez Krko"],
  [[45.740, 15.225], "🌉", "Viadukt Gorjanci (vhod)"], [[45.600, 15.220], "🌉", "Most pri Metliki"],
];
const JUNCTIONS = [
  [[46.270, 15.030], "Šentrupert (A1)"], [[46.340, 15.095], "Velenje jug"], [[46.505, 15.090], "Slovenj Gradec jug"],
  [[45.803, 15.168], "Novo mesto (A2)"], [[45.745, 15.225], "Osredek"], [[45.685, 15.290], "Maline"],
  [[45.560, 15.195], "Metlika sever"], [[45.555, 15.190], "MMP Metlika"], [[45.350, 15.175], "Črnomelj jug"],
];
const SECTIONS = [
  [[46.40, 15.09], "🚧", "SEVERNI KRAK — Odsek 2", "Velenje → Slovenj Gradec (17,5 km, v gradnji)"],
  [[46.30, 15.06], "📐", "SEVERNI KRAK — Odsek 1", "Šentrupert → Velenje (14 km, v načrtovanju)"],
  [[45.745, 15.225], "🚧", "JUŽNI KRAK — Odsek 1", "Novo mesto → Maline (17,9 km, v načrtovanju)"],
  [[45.480, 15.190], "📐", "JUŽNI KRAK — Odsek 2", "Maline → Metlika → Črnomelj (26,7 km, v načrtovanju)"],
];
const H8_QUERY = '[out:json][timeout:25];(way["highway"="construction"]["construction"="trunk"]["opening_date"="2029"](45.0,13.0,47.0,17.0);way["name"="H8"]["highway"="construction"](45.0,13.0,47.0,17.0););out geom;';

function devAxis(ctx, opacity) {
  const { L } = ctx, g = L.featureGroup(), lines = L.featureGroup().addTo(g);
  const emoji = (em, size) => L.divIcon({ html: `<div class="m-emoji" style="font-size:${size}px">${em}</div>`, className: "", iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
  const draw = (pts, color, weight, dash) => {
    L.polyline(pts, { pane: "vectors", color: "#fff", weight: weight + 3, opacity: 0.35, lineCap: "round" }).addTo(lines);
    L.polyline(pts, { pane: "vectors", color, weight, dashArray: dash, lineCap: "round" }).addTo(lines);
  };
  draw(NORTH_ODSEK1, "#f87171", 3, "6,8");
  draw(SOUTH_ODSEK1, "#7c3aed", 3.5, "8,6");
  draw(SOUTH_ODSEK2, "#a78bfa", 3, "6,8");
  for (const [pos, em, name] of STRUCTURES) L.marker(pos, { icon: emoji(em, 17), pane: "top" }).bindTooltip(esc(name), { direction: "top" }).addTo(g);
  for (const [pos, name] of JUNCTIONS) L.marker(pos, { icon: emoji("🚏", 14), pane: "top" }).bindTooltip(esc(name), { direction: "top" }).addTo(g);
  for (const [pos, em, t, d] of SECTIONS) L.marker(pos, { icon: emoji(em, 20), pane: "top" }).bindTooltip(`<b>${esc(t)}</b><br><span class="muted">${esc(d)}</span>`, { direction: "top" }).addTo(g);
  g.once("add", () => {
    ctx.bg("/api/map/overpass", { method: "POST", headers: { "Content-Type": "application/json", "X-FAP": "1" }, body: JSON.stringify({ query: H8_QUERY }) })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
      .then((json) => { if (json.partial) ctx.toast(ctx.t("map.live.devaxis_part")); for (const w of (json.elements || []).filter((e) => e.type === "way" && e.geometry)) draw(w.geometry.map((q) => [q.lat, q.lon]), "#dc2626", 4.5); })
      .catch(() => ctx.toast(ctx.t("map.live.devaxis_osm")));
  });
  g.setOpacity = (v) => lines.eachLayer((l) => l.setStyle({ opacity: v }));
  g.setOpacity(opacity);
  return g;
}

// ------------------------------------------------------------------ ARSO stations
const ARSO = {
  meteoMain: { kind: "meteo", url: "https://meteo.arso.gov.si/uploads/probase/www/observ/surface/text/sl/observation_si_latest.xml" },
  meteoAms: { kind: "meteo", url: "https://meteo.arso.gov.si/uploads/probase/www/observ/surface/text/sl/observationAms_si_latest.xml" },
  hidro: { kind: "voda", url: "https://www.arso.gov.si/xml/vode/hidro_podatki_zadnji.xml" },
  zrak: { kind: "zrak", url: "https://www.arso.gov.si/xml/zrak/ones_zrak_urni_podatki_zadnji.xml" },
};
export const ST_REFRESH = 15 * 60 * 1000, CLUSTER_BELOW = 10, CLUSTER_PX = 64;
const val = (s) => { const t = (s ?? "").trim(); return t === "" ? null : t; };

function parseMeteo(doc) {
  return [...doc.getElementsByTagName("metData")].map((m) => {
    const p = {};
    for (const c of m.children) p[c.tagName] = val(c.textContent);
    return { id: p.domain_meteosiId || p.domain_title, lat: num(p.domain_lat), lng: num(p.domain_lon), name: p.domain_longTitle || p.domain_title, props: p };
  }).filter((s) => s.lat != null && s.lng != null);
}
function parsePostaja(doc) {
  return [...doc.getElementsByTagName("postaja")].map((el) => {
    const p = {};
    for (const a of el.attributes) p[a.name] = val(a.value);
    for (const c of el.children) p[c.tagName] = val(c.textContent);
    return { id: p.sifra, lat: num(p.wgs84_sirina), lng: num(p.wgs84_dolzina), name: p.merilno_mesto || p.sifra, props: p };
  }).filter((s) => s.lat != null && s.lng != null);
}

export async function stationList(ctx, kind) {
  const keys = Object.keys(ARSO).filter((k) => ARSO[k].kind === kind), out = new Map();
  const filled = (s) => Object.values(s.props).filter((v) => v != null).length;
  const res = await Promise.allSettled(keys.map(async (k) => {
    const doc = new DOMParser().parseFromString(await ctx.bgText(ARSO[k].url, 600), "application/xml");
    if (doc.querySelector("parsererror")) throw new Error("neveljaven XML");
    return kind === "meteo" ? parseMeteo(doc) : parsePostaja(doc);
  }));
  if (res.every((r) => r.status === "rejected")) throw res[0].reason;
  for (const r of res) if (r.status === "fulfilled") for (const s of r.value) {
    const prev = out.get(s.id);
    if (!prev || filled(s) > filled(prev)) out.set(s.id, s);
  }
  return [...out.values()];
}

export const stTemp = (t) => (t == null ? "#94a3b8" : t < 0 ? "#2563eb" : t < 20 ? "#16a34a" : t <= 30 ? "#f97316" : "#dc2626");
export const pmColor = (v) => (v == null ? "#94a3b8" : v < 20 ? "#16a34a" : v <= 50 ? "#eab308" : "#dc2626");
export const MAIN = {
  meteo: [["t", "Temperatura", "°C"], ["rh", "Vlažnost", "%"], ["ff_val", "Veter", "m/s"], ["ffmax_val", "Sunki vetra", "m/s"], ["dd_longText", "Smer vetra", ""], ["td", "Rosišče", "°C"], ["msl", "Tlak (morje)", "hPa"], ["snow", "Snežna odeja", "cm"], ["rr_val", "Padavine", "mm"], ["nn_shortText", "Oblačnost", ""], ["wwsyn_shortText", "Pojavi", ""]],
  voda: [["reka", "Reka", ""], ["vodostaj", "Vodostaj", "cm"], ["pretok", "Pretok", "m³/s"], ["prvi_vv_pretok", "1. visokovodni pretok", "m³/s"], ["temp_vode", "Temperatura vode", "°C"]],
  zrak: [["pm10", "PM10", "µg/m³"], ["pm2.5", "PM2,5", "µg/m³"], ["o3", "O₃", "µg/m³"], ["no2", "NO₂", "µg/m³"], ["so2", "SO₂", "µg/m³"], ["co", "CO", "mg/m³"]],
};
export const TIME = { meteo: (p) => p.tsValid_issued || p.valid, voda: (p) => p.datum, zrak: (p) => p.datum_do || p.datum_od };
export const TITLE = { meteo: "🌡️ Meteorološka postaja", voda: "💧 Hidrološka postaja", zrak: "🌫️ Kakovost zraka" };

function stationIcon(L, kind, s) {
  const p = s.props;
  if (kind === "meteo") { const t = num(p.t); return L.divIcon({ className: "", iconSize: [34, 34], iconAnchor: [17, 17], html: `<div class="m-st" style="background:${stTemp(t)}">${t == null ? "–" : Math.round(t) + "°"}</div>` }); }
  if (kind === "voda") {
    const q = num(p.pretok), vv = num(p.prvi_vv_pretok), high = q != null && vv != null && q >= vv;
    return L.divIcon({ className: "", iconSize: [22, 28], iconAnchor: [11, 26], html: `<svg width="22" height="28" viewBox="0 0 22 28"><path d="M11 1C11 1 2 12 2 18a9 9 0 0 0 18 0C20 12 11 1 11 1Z" fill="${high ? "#dc2626" : "#2563eb"}" stroke="#fff" stroke-width="2"/></svg>` });
  }
  const pm = num(p.pm10);
  return L.divIcon({ className: "", iconSize: [32, 32], iconAnchor: [16, 16], html: `<div class="m-st" style="background:${pmColor(pm)}">${pm == null ? "–" : Math.round(pm)}</div>` });
}

function stationPopup(kind, s) {
  const p = s.props;
  const main = MAIN[kind].filter(([k]) => p[k] != null).map(([k, label, unit]) => `<dt>${esc(label)}</dt><dd>${esc(p[k])}${unit ? " " + unit : ""}</dd>`).join("");
  return `<div class="m-pop"><b>${esc(s.name)}</b><div class="muted">${TITLE[kind]}${s.id ? ` · ${esc(s.id)}` : ""}</div>
    ${main ? `<dl class="m-kv">${main}</dl>` : `<div class="muted">Ni trenutnih meritev.</div>`}
    <div class="muted">Meritev: ${esc(TIME[kind](p) || "—")} · Vir: ARSO</div></div>`;
}

function stations(ctx, kind, opacity) {
  const { L, map } = ctx, g = L.layerGroup();
  let op = opacity, list = [], stop = null;
  const redraw = () => {
    g.clearLayers();
    const z = map.getZoom(), groups = new Map();
    for (const s of list) {
      if (z >= CLUSTER_BELOW) { groups.set(`${s.id}|${s.lat}`, [s]); continue; }
      const pt = map.project([s.lat, s.lng], z).divideBy(scale()), k = `${Math.floor(pt.x / CLUSTER_PX)},${Math.floor(pt.y / CLUSTER_PX)}`;
      (groups.get(k) || groups.set(k, []).get(k)).push(s);
    }
    for (const grp of groups.values()) {
      if (grp.length === 1) {
        const s = grp[0];
        g.addLayer(L.marker([s.lat, s.lng], { icon: stationIcon(L, kind, s), pane: "top", opacity: op, keyboard: false })
          .bindPopup(() => stationPopup(kind, s), { maxWidth: 340 }).bindTooltip(esc(s.name), { direction: "top", offset: [0, -14] }));
      } else {
        const lat = grp.reduce((a, s) => a + s.lat, 0) / grp.length, lng = grp.reduce((a, s) => a + s.lng, 0) / grp.length;
        const c = L.marker([lat, lng], { pane: "top", opacity: op, keyboard: false,
          icon: L.divIcon({ className: "", iconSize: [34, 34], iconAnchor: [17, 17], html: `<div class="m-cluster m-st-${kind}">${grp.length}</div>` }) });
        c.on("click", () => map.fitBounds(L.latLngBounds(grp.map((s) => [s.lat, s.lng])), { padding: [60, 60], maxZoom: CLUSTER_BELOW + 1 }));
        g.addLayer(c);
      }
    }
  };
  const load = async () => {
    try { list = await stationList(ctx, kind); redraw(); } catch (e) { ctx.toast(ctx.t("map.live.failed", { name: "ARSO", error: e.message })); }
  };
  g.on("add", () => { map.on("zoomend", redraw); load(); stop = ctx.every(load, ST_REFRESH); });
  g.on("remove", () => { map.off("zoomend", redraw); stop?.(); });
  g.setOpacity = (v) => { op = v; g.eachLayer((l) => l.setOpacity?.(v)); };
  g.getAttribution = () => "Vir: Agencija RS za okolje (ARSO)";
  return g;
}

// ------------------------------------------------------------------ NAP (Promet v živo)
const NAP_COLOURS = { dogodki: "#dc2626", dela: "#ea580c", stevci: "#2563eb", kamere: "#0f766e", veter: "#0891b2", meja: "#7c3aed", pocivalisca: "#16a34a" };
const IMG_RE = /^https?:\/\/\S+\.(jpe?g|png|gif|webp)(\?\S*)?$/i;

function napPopup(name, props) {
  const rows = [], imgs = [];
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === "" || (Array.isArray(v) && !v.length)) continue;
    const s = typeof v === "object" ? JSON.stringify(v) : String(v);
    if (typeof v === "string" && IMG_RE.test(v)) imgs.push(v);
    rows.push(`<dt>${esc(k)}</dt><dd>${esc(s.length > 400 ? s.slice(0, 400) + " …" : s)}</dd>`);
  }
  return `<div class="m-pop"><b>🚦 ${esc(name)}</b>${imgs.map((u) => `<img src="${esc(u)}" alt="" style="max-width:100%;margin-top:4px">`).join("")}
    <dl class="m-kv">${rows.join("") || "<dd class='muted'>Ni podatkov.</dd>"}</dl><div class="muted">Promet: NAP Slovenija (CC BY-SA 4.0)</div></div>`;
}

function napLayer(ctx, cfg, opacity) {
  const { L } = ctx, key = cfg.params?.dataset, g = L.featureGroup(), colour = NAP_COLOURS[key] || "#475569";
  let stop = null, op = opacity, warned = false;
  const draw = (data) => {
    g.clearLayers();
    g.addLayer(L.geoJSON(data, {
      pane: "vectors",
      style: () => ({ color: colour, weight: 4, opacity: op }),
      pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 7, color: "#fff", weight: 2, fillColor: colour, fillOpacity: op, pane: "top" }),
      onEachFeature: (f, l) => l.bindPopup(() => napPopup(cfg.name, f.properties), { maxWidth: 360 }),
    }));
  };
  const refresh = async () => {
    try {
      const r = await ctx.bg(`/api/map/nap/data/${encodeURIComponent(key)}`);
      const body = await r.json();
      if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
      draw(body);
      if (r.headers.get("X-Cache") === "stale" && !warned) { warned = true; ctx.toast(ctx.t("map.nap.stale", { name: cfg.name })); }
    } catch (e) {
      if (!warned) { warned = true; ctx.toast(ctx.t("map.nap.failed", { name: cfg.name, error: e.message })); }
    }
  };
  g.on("add", async () => {
    refresh();
    let sec = 300;
    try { sec = (await (await ctx.bg("/api/map/nap/status")).json()).datasets?.[key]?.refresh || 300; } catch { /* default */ }
    stop?.();
    if (g._map) stop = ctx.every(() => { if (document.visibilityState === "visible") refresh(); }, Math.max(30, sec) * 1000);
  });
  g.on("remove", () => { stop?.(); stop = null; });
  g.setOpacity = (v) => { op = v; g.eachLayer((l) => l.eachLayer?.((x) => x.setStyle?.({ opacity: v, fillOpacity: v }))); };
  g.getAttribution = () => "Promet: NAP Slovenija (CC BY-SA 4.0)";
  return g;
}
