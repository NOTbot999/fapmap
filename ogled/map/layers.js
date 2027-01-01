// Map layers from the shared layer file (data/layers/layers.json via /api/layers) and the shared state
// (base, overlays [{id, opacity, visible?}]): the same list the 3D view drapes.
//   xyz, wms, arcgis_export  through the app's tile proxy /api/layers/tile/{id}/{z}/{x}/{y} (cache, retries,
//                            offline); a tile that failed is asked again up to 3 times
//   arcgis_d96               DTK25 sheets in the D96 tile grid (d96tiles.js)
//   local                    the app's own WMS (land cover, /api/terrain/landcover/wms)
//   computed                 the 1 km D96/TM grid (grid.js), or an extension's kind (params.kind, sources.js layerKind)
//   live                     live.js
//   "<id>@<version>"         an old version of a layer (app/core/versions.py): the same layer from
//                            /api/layers/vtile/{id}/{version}/{z}/{x}/{y}, only what was kept (never the network)
//   geojson                  a layer mod's GeoJSON (🧩 Modi, app/workshop/modlayers.py): drawn here with the mod's
//                            style (colour, weight, fill, point radius); names as tooltips, a click shows name and
//                            description (as text, never HTML). Raster layer mods are xyz / wms through the tile proxy
//                            with ?v=<mod version> (an update never shows tiles the browser kept from the old one).
// The base map cross-fades: the old one stays until the new one has loaded (never an empty screen).
//
// Contract:
//   const M = new MapLayers(ctx)       ctx = {L, map, toast, t, fetchJson, fetchText}
//   await M.load()                     reads /api/layers
//   await M.reload()                   reads it again (a mod was installed, switched or deleted): a layer that is
//                                      gone or changed leaves the map, sync() then shows what is wanted now
//   M.sync(base, overlays)             shows exactly these (base: id, overlays: in draw order, last on top)
//                                      LIDAR senčenje as an overlay is cut along the border (border.js)
//   M.cfg(id), M.list, M.categories, M.setBaseOpacity(v)     cfg("id@2026-12-11") -> the version as a layer
//   M.layerAt(id) -> the Leaflet layer of an active overlay
//   M.owned() -> the base map and the active overlays; M.retiringLayers() -> old base maps still fading out

import { tagRows } from "../shared/osmtags.js";
import { tagList } from "../shared/markinfo.js";
import { createD96TileLayer } from "./d96tiles.js";
import { createGridLayer } from "./grid.js";
import { cutAtBorder } from "./border.js";
import { createLiveLayer, credit } from "./live.js";
import { h } from "../shell/dom.js";
import { bgSlot } from "../shared/net.js";
import { layerKind } from "../shared/sources.js";

const SI_BOUNDS = [[45.2, 13.2], [47.0, 16.8]];
const DOWN_AFTER = 8;                 // this many failed tiles and not one loaded: the source is down
const LOST_AFTER = 16;                // the same for a source that has answered on this page: this many in a row
const WHITE_OUTSIDE = new Set(["lidar_hillshade"]);   // GURS draws opaque white past the border: as an overlay it is cut there (border.js)
const VERSION_ID = /^([a-z0-9_]{1,64})@(\d{4}-\d{2}-\d{2}(?:-m)?)$/;

// "lidar_hillshade@2026-12-11" -> {of: "lidar_hillshade", version: "2026-12-11"} or null
export function versionOf(id) {
  const m = VERSION_ID.exec(id || "");
  return m ? { of: m[1], version: m[2] } : null;
}

// "Vidnost podlage" over 100 %: more contrast around a middle tone that stays as it is (a photo is darker than a map). Slovenija 3D draws the same
// (app/terrain/drape.py stronger): colour -> mid + (colour - mid) * (1 + 0.8 * (v - 1))
export const BASE_MAX = 2;
export function strongFilter(id, v) {
  if (!(v > 1)) return "";
  const k = 1 + 0.8 * (Math.min(BASE_MAX, v) - 1), mid = String(id).split("@")[0] === "gurs_dof" ? 0.33 : 0.75;
  const c = 1 + 2 * mid * (k - 1);                         // CSS contrast turns around 0.5: with the brightness before it, around mid
  return `brightness(${(k / c).toFixed(4)}) contrast(${c.toFixed(4)})`;
}

export class MapLayers {
  constructor(ctx) {
    this.ctx = ctx;
    this.byId = new Map();
    this.active = new Map();              // overlay id -> leaflet layer
    this.base = null;
    this.baseId = null;
    this.baseOpacity = 1;
    this.retiring = new Set();
    this.downSaid = new Set();            // layers whose source answered no tile (said once)
  }

  async load() {
    const doc = await this.ctx.api.get("/api/layers");
    this.list = doc.layers;
    this.support = doc.support || [];      // layers without a row in Sloji: the lines of "Samo prva pomoč" (firstaid.js)
    this.categories = doc.categories;
    this.byId = new Map(doc.layers.map((l) => [l.id, l]));
  }

  async reload() {
    const old = this.byId;
    await this.load();                      // failed: the list so far stays
    for (const [id, layer] of this.active) {
      const now = this.byId.get(id) || this.cfg(id);
      if (!now || JSON.stringify(now) !== JSON.stringify(old.get(id))) { this.ctx.map.removeLayer(layer); this.active.delete(id); }
    }
  }

  cfg(id) {
    const hit = this.byId.get(id);
    if (hit) return hit;
    const v = versionOf(id), of = v && this.byId.get(v.of);
    if (!of) return undefined;
    const cfg = { ...of, id, role: "overlay", name: `${of.name} (${v.version})`, versionOf: v.of, version: v.version, noBulk: true };
    this.byId.set(id, cfg);
    return cfg;
  }

  _retryTiles() {
    const { L } = this.ctx;
    return L.TileLayer.extend({
      options: { maxRetries: 3 },
      // Leaflet's createTile, but the image is asked only when the shared background queue has a slot
      // (web/shared/net.js): a screen of 30 slow tiles must not take every connection a click needs
      createTile(coords, done) {
        const tile = document.createElement("img");
        L.DomEvent.on(tile, "load", L.Util.bind(this._tileOnLoad, this, done, tile));
        L.DomEvent.on(tile, "error", L.Util.bind(this._tileOnError, this, done, tile));
        tile.alt = "";
        tile._tries = 0;
        tile._url0 = this.getTileUrl(coords);
        this._ask(tile, tile._url0);
        return tile;
      },
      _ask(tile, url) {
        bgSlot({ priority: this.options.pane === "tilePane" ? 0 : 1, group: "map" }).then((release) => {
          const free = () => { tile.removeEventListener("load", free); tile.removeEventListener("error", free); release(); };
          if (!tile.parentNode || !this._map) { release(); return; }     // dropped (zoomed / panned away) meanwhile
          tile.addEventListener("load", free);
          tile.addEventListener("error", free);
          setTimeout(free, 30000);                                       // never kept for good
          tile.src = url;
        });
      },
      // asked again with fetch: an <img> does not say why it failed, and a tile the source does not have (404) is not
      // asked a third time (25. 12. 2026)
      _askAgain(done, tile, url) {
        bgSlot({ priority: this.options.pane === "tilePane" ? 0 : 1, group: "map" }).then(async (release) => {
          let r = null;
          const free = setTimeout(release, 30000), here = () => tile.parentNode && this._map;
          try { if (here()) { r = await fetch(url); await r.arrayBuffer(); } } catch { r = null; }
          clearTimeout(free);
          release();
          if (!here()) return;
          if (r?.ok) this._ask(tile, url);                                // from the browser's cache now
          else if (r?.status !== 404 && r?.status !== 400) this._tileOnError(done, tile, r);
          else if (tile._tries < this.options.maxRetries) L.TileLayer.prototype._tileOnError.call(this, done, tile, r);
        });
      },
      // three quick tries, then the tile counts as failed (_watch); while it stays on the map it is asked on, after 5, 10,
      // 20 … 60 s: after an outage the screen fills by itself (24. 12. 2026)
      _tileOnError(done, tile, e) {
        const n = ++tile._tries, late = n - this.options.maxRetries;
        if (late === 1) L.TileLayer.prototype._tileOnError.call(this, done, tile, e);
        setTimeout(() => { if (this._map && tile.parentNode) this._askAgain(done, tile, `${tile._url0}${tile._url0.includes("?") ? "&" : "?"}r=${n}`); },
          late < 1 ? 600 * n : Math.min(60000, 5000 * 2 ** (late - 1)));
      },
    });
  }

  make(cfg, opacity, pane = "overlays", zIndex) {
    const { L } = this.ctx;
    const look = (id) => [pane === "tilePane" && "m-base", id === "lidar_hillshade" && "m-enhance"].filter(Boolean).join(" ");
    const bounds = L.latLngBounds(SI_BOUNDS);
    const z = cfg.zoom || {};
    const regional = cfg.type !== "xyz";
    if (cfg.version) {                    // an old version: only kept tiles, a missing one stays empty
      return L.tileLayer(`/api/layers/vtile/${cfg.versionOf}/${cfg.version}/{z}/{x}/{y}`, {
        maxZoom: 21, maxNativeZoom: z.maxNative || (cfg.type === "xyz" ? 19 : 20), minZoom: z.min || 0,
        opacity, pane, zIndex, keepBuffer: 1, bounds: regional ? bounds : undefined,
        attribution: credit(cfg), className: look(cfg.versionOf),
      });
    }
    if (["xyz", "wms", "arcgis_export"].includes(cfg.type)) {
      this._Retry ??= this._retryTiles();
      const v = cfg.mod ? `?v=${encodeURIComponent(cfg.mod.version)}${cfg.shown_day ? `&d=${cfg.shown_day}` : ""}` : "";      // d: the day this page says (core/layers.py of_day)
      return new this._Retry(`/api/layers/tile/${cfg.id}/{z}/{x}/{y}${v}`, {
        maxZoom: 21, maxNativeZoom: z.maxNative || (cfg.type === "xyz" ? 19 : 20), minZoom: z.min || 0,
        opacity, pane, zIndex, keepBuffer: 1, updateWhenIdle: false, updateWhenZooming: false,
        bounds: regional ? bounds : undefined, attribution: credit(cfg),
        className: look(cfg.id),
      });
    }
    if (cfg.type === "arcgis_d96") return createD96TileLayer(L, cfg, opacity, bounds);
    if (cfg.type === "local") {
      return L.tileLayer.wms(cfg.url, { layers: cfg.params?.layers || "", format: "image/png", transparent: true,
        version: "1.1.1", opacity, pane, maxZoom: 21, bounds, attribution: credit(cfg) });
    }
    const kind = cfg.type === "computed" && layerKind(cfg.params?.kind);       // an extension's kind (sources.js)
    if (kind) return kind.map(this.ctx, cfg, opacity);
    if (cfg.type === "computed") return createGridLayer(L, opacity);
    if (cfg.type === "geojson" && cfg.mod) return this._geojson(cfg, opacity);
    if (cfg.type === "live") return createLiveLayer(this.ctx, cfg, opacity);
    return this._note(cfg, "map.layers.unknown");
  }

  // a layer mod's GeoJSON (already cleaned by the library and the app: geometry, short text and numbers only)
  _geojson(cfg, opacity) {
    const { L } = this.ctx, st = cfg.style || {}, pane = "vectors";
    const g = L.layerGroup([], { pane });
    let op = opacity, gj = null;
    const style = () => ({ color: st.colour || "#2563eb", weight: st.weight ?? 2, opacity: (st.opacity ?? 0.9) * op,
      fillColor: st.fill_colour || st.colour || "#2563eb", fillOpacity: (st.fill_opacity ?? 0.25) * op, pane });
    g.setOpacity = (v) => { op = v; gj?.setStyle(style()); };
    g.setZIndex = () => {};
    if (!/^\/api\/workshop\/installed\/[a-z0-9-]+\/files\//.test(cfg.url || "")) return g;
    fetch(cfg.url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.statusText)))).then((doc) => {
      const field = cfg.label_field || "name";
      const more = (p, title) => {                     // everything else the mod knows about it, drawn as every marker (markinfo.js)
        const d = tagRows(Object.fromEntries(Object.entries(p).filter(([k, v]) => k !== "description" && k !== (p[title] != null ? title : "name") && v !== null && typeof v !== "object")), "", true);
        return d.signs.length + d.rows.length + d.more.length ? tagList(h, d) : null;
      };
      gj = L.geoJSON(doc, { style, pane,
        pointToLayer: (f, ll) => L.circleMarker(ll, { ...style(), radius: st.radius ?? 5 }),
        onEachFeature: (f, layer) => {
          const p = f.properties || {}, name = p[field] ?? p.name;
          if (name != null && name !== "") layer.bindTooltip(h("span", {}, String(name)), { sticky: true });
          layer.on("click", (e) => L.DomEvent.stopPropagation(e) && this.ctx.popup(e.latlng, h("div", { class: "m-pop m-pop-big" }, h("b", {}, String(name ?? cfg.name)),
            h("div", { class: "muted" }, `🧩 ${cfg.name}`), p.description ? h("div", { class: "m-pop-info" }, String(p.description)) : null, more(p, field))));
        } });
      g.addLayer(gj);
    }).catch(() => this.ctx.toast(this.ctx.t("map.layers.mod_failed", { name: cfg.name })));
    return g;
  }

  _note(cfg, key) {
    const g = this.ctx.L.layerGroup();
    g.on("add", () => this.ctx.toast(this.ctx.t(key, { name: cfg.name })));
    g.setOpacity = () => {};
    return g;
  }

  setBase(id) {
    const cfg = this.cfg(id) || this.list.find((l) => l.role === "base");
    if (!cfg || cfg.id === this.baseId) return;
    const { map } = this.ctx;
    const drop = (l) => { this.retiring.delete(l); map.removeLayer(l); };
    if (this.base) {                       // the old one stays under the new one until that is drawn, but only one that has
      const old = this.base;               // a picture: without a connection quick switches left 17 of them (22. 12. 2026)
      if (this.baseDrawn) for (const l of [...this.retiring]) drop(l);
      if (this.baseDrawn || !this.retiring.size) { this.retiring.add(old); old.setZIndex?.(0); } else map.removeLayer(old);
    }
    this.baseDrawn = false;
    const next = this.make(cfg, Math.min(1, this.baseOpacity), "tilePane", 1);
    this._watch(cfg, next);
    this.base = next;
    this.baseId = cfg.id;
    next.on?.(next.ownTileEvents ? "tilegood" : "tileload", () => { if (this.base === next) this.baseDrawn = true; });
    const retire = () => { if (this.base === next) for (const l of [...this.retiring]) drop(l); };
    next.once?.("load", retire);
    setTimeout(retire, 10000);
    next.addTo(map);
    this._strong();
    this.onBase?.(cfg.id);                                     // view.js: the frame around Slovenia (frame.js)
  }

  // 0 = no base, 1 = as it is, up to 2 = stronger (more contrast)
  setBaseOpacity(v) {
    this.baseOpacity = Number.isFinite(+v) ? Math.max(0, Math.min(BASE_MAX, +v)) : 1;
    this.base?.setOpacity?.(Math.min(1, this.baseOpacity));
    this._strong();
  }

  _strong() { this.base?.getContainer?.()?.style.setProperty("--m-strong", strongFilter(this.baseId, this.baseOpacity)); }

  sync(base, overlays) {
    this.setBase(base);
    const { map } = this.ctx;
    const want = new Map(overlays.filter((o) => o.visible !== false && this.cfg(o.id) && this.cfg(o.id).in2d !== false)   // 3D-only rows stay off the map
      .map((o, i) => [o.id, { ...o, z: 10 + i }]));
    for (const [id, layer] of this.active) if (!want.has(id)) { map.removeLayer(layer); this.active.delete(id); }
    for (const [id, o] of want) {
      let layer = this.active.get(id);
      const cfg = this.cfg(id);
      if (!layer) {
        layer = this.make(cfg, o.opacity ?? cfg.opacity ?? 1, "overlays", o.z);
        this._watch(cfg, layer);
        if (WHITE_OUTSIDE.has(cfg.versionOf || id)) cutAtBorder(layer, this.ctx.api);
        this.active.set(id, layer);
        layer.addTo(map);
      } else {
        layer.setOpacity?.(o.opacity ?? 1);
      }
      layer.setZIndex?.(o.z);
    }
  }

  // a source that answers no tile at all (2026-12-14 test: GeoHub 403 for every DTK25 tile, ARSO 502): one short
  // line instead of an empty map without a word. Counted in a row (2026-12-24): the connection may also go while the
  // map is open, then the tiles that came before do not hide it; said again only after the source has answered
  _watch(cfg, layer) {
    if (!layer?.on) return;
    let bad = 0, good = false, said = 0;
    const own = !!layer.ownTileEvents;                // DTK25 (d96tiles.js) draws every tile, pictures or not
    layer.on(own ? "tilegood" : "tileload", () => { bad = 0; good = true; });
    layer.on(own ? "tilegone" : "tileerror", () => {
      if (++bad < (good ? LOST_AFTER : DOWN_AFTER)) return;      // a few empty tiles at the edge of a source are normal
      if (this.downSaid.has(cfg.id) && (!good || Date.now() - said < 300000)) return;
      good = false;
      said = Date.now();
      this.downSaid.add(cfg.id);
      this._sayDown(cfg).then((app) => { if (app) { bad = 0; this.downSaid.delete(cfg.id); } });
    });
  }

  // -> true when it is the app itself that does not answer: said once for all layers, not as a fault of the source
  async _sayDown(cfg) {
    const { api, toast, t } = this.ctx;
    const app = await api.get("/api/core/status").then(() => false, (e) => !e.status);
    if (!app) toast(t("map.layers.source_down", { name: cfg.name }));
    else if (!(Date.now() - this.appSaid < 60000)) { this.appSaid = Date.now(); toast(t("map.layers.app_down")); }
    return app;
  }

  layerAt(id) { return this.active.get(id); }

  owned() { return [this.base, ...this.active.values()].filter(Boolean); }
  retiringLayers() { return [...this.retiring]; }
}
