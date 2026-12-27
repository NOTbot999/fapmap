// Raster tiles that exist only in the D96/TM (EPSG:3794) tile grid of an ArcGIS MapServer cache, e.g. GURS DTK25
// on GeoHub (layer type "arcgis_d96"). Port of the old map's d96tiles.js: for every web-mercator tile the D96 tiles
// under it are laid out edge to edge on a scratch canvas and drawn onto the map tile with one affine transform (three
// tile corners, exact to well under a pixel inside one 256 px tile, no seams). Source tiles come through the app
// (/api/map/fetch, cached), so viewed areas also work offline. A view needs about 40 sheets and the app waits up to 40 s for GeoHub, so they are
// asked through the shared queue (web/shared/net.js, "map-slow"): when it hangs, the clicks and the other layers go past them.
//
// Contract: createD96TileLayer(L, cfg, opacity, bounds) -> L.GridLayer   cfg.params.level pins one cache level
//           the layer has ownTileEvents: true and fires "tilegood" (a tile got its pictures) / "tilegone" (a tile's
//           first try found none, or has none: a 404 is not asked again); every tile is drawn, so Leaflet's tileload / tileerror do not say that (layers.js)

import { wgs84ToD96 } from "../shared/coords.js";
import { bgSlot } from "../shared/net.js";
import { credit } from "./live.js";

const ORIGIN_E = -5122600, ORIGIN_N = 5001100, RES0 = 138718.1441029549, TS = 256;     // GeoHub cache grid
const RETRY_MS = [1500, 5000, 15000, 30000, 60000];      // then every minute while the tile is on the map
const HOLD_MS = 60000;               // a slot of the queue is never held longer than this
const images = new Map();            // url -> Promise<HTMLImageElement|null|GONE>, a small LRU; while it waits in the queue
                                     // .here = [is the tile that needs it still on the map]
const GONE = {};                     // the source has no such tile (404)
const failed = new Set();            // asked again with fetch: an <img> does not say why it failed

function loadImage(url, here) {
  let p = images.get(url);
  if (p) { p.here?.push(here); images.delete(url); images.set(url, p); return p; }
  p = new Promise((resolve) => {
    bgSlot({ priority: 1, group: "map-slow" }).then((release) => {
      const wanted = p.here;
      p.here = null;
      if (!wanted.some((f) => f())) { release(); images.delete(url); resolve(null); return; }     // zoomed / panned away meanwhile
      const late = setTimeout(release, HOLD_MS), end = (x) => { clearTimeout(late); release(); resolve(x); };
      const img = new Image(), no = () => { images.delete(url); if (failed.size > 2000) failed.clear(); failed.add(url); end(null); };
      img.decoding = "async";
      img.onload = () => { failed.delete(url); end(img); };
      img.onerror = no;
      if (!failed.has(url)) { img.src = url; return; }
      fetch(url).then(async (r) => {
        await r.arrayBuffer();
        if (r.ok) img.src = url;                           // from the browser's cache now
        else if (r.status === 404 || r.status === 400) { failed.delete(url); end(GONE); }
        else no();
      }).catch(no);
    });
  });
  p.here = [here];
  images.set(url, p);
  if (images.size > 96) images.delete(images.keys().next().value);
  return p;
}

let scratch = null;
function scratchCanvas(w, h) {
  scratch ||= document.createElement("canvas");
  if (scratch.width < w || scratch.height < h) { scratch.width = Math.max(w, scratch.width); scratch.height = Math.max(h, scratch.height); }
  const ctx = scratch.getContext("2d");
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

const proxied = (url) => `/api/map/fetch?ttl=2592000&url=${encodeURIComponent(url)}`;

export function createD96TileLayer(L, cfg, opacity, bounds) {
  const level0 = cfg.params?.level ?? null;
  const Layer = L.GridLayer.extend({
    ownTileEvents: true,               // tilegood / tilegone (below) instead of tileload / tileerror
    createTile(coords, done) {
      const canvas = document.createElement("canvas");
      const scale = level0 != null ? 1 : Math.min(2, window.devicePixelRatio || 1);
      canvas.width = canvas.height = TS * scale;
      const key = this._tileCoordsToKey(coords), here = () => this._tiles[key]?.el === canvas;
      const attempt = (n) => this._draw(canvas, coords, here).then(({ missing, later }) => {
        if (n === 0) done(null, canvas);
        if (!here()) return;                                      // its sheets may not have been asked for at all
        if (later) {
          setTimeout(() => { if (here()) attempt(n + 1); }, RETRY_MS[Math.min(n, RETRY_MS.length - 1)]);
        }
        // a drawn tile always "loads" (Leaflet's tileload); these say whether the source gave its pictures
        // (layers.js: "vir ne odgovarja" when none does)
        if (!missing) this.fire("tilegood");
        else if (n === 0) this.fire("tilegone");                  // once per tile (its retries are not counted)
      }, (e) => { if (n === 0) done(e, canvas); });
      attempt(0);
      return canvas;
    },

    async _draw(canvas, coords, here = () => true) {
      const W = canvas.width, z = coords.z;
      const corner = (dx, dy) => {
        const ll = this._map.unproject(L.point((coords.x + dx) * TS, (coords.y + dy) * TS), z);
        return wgs84ToD96(ll.lat, ll.lng);
      };
      const nw = corner(0, 0), ne = corner(1, 0), sw = corner(0, 1), se = corner(1, 1);
      const groundRes = Math.hypot(ne.e - nw.e, ne.n - nw.n) / W;
      const level = level0 ?? Math.min(cfg.params?.maxLevel ?? 17, Math.round(Math.log2(RES0 / groundRes)));
      const res = RES0 / 2 ** level, span = res * TS;
      const es = [nw.e, ne.e, sw.e, se.e], ns = [nw.n, ne.n, sw.n, se.n];
      const c0 = Math.floor((Math.min(...es) - ORIGIN_E) / span), c1 = Math.floor((Math.max(...es) - ORIGIN_E) / span);
      const r0 = Math.floor((ORIGIN_N - Math.max(...ns)) / span), r1 = Math.floor((ORIGIN_N - Math.min(...ns)) / span);
      const cols = c1 - c0 + 1, rows = r1 - r0 + 1;
      if (cols * rows > 36) return { missing: 0, later: 0 };                      // a pinned level far below its zoom: no runaway
      const jobs = [];
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        jobs.push(loadImage(proxied(`${cfg.url}/tile/${level}/${r}/${c}`), here).then((img) => ({ img, r, c })));
      }
      const tiles = await Promise.all(jobs);
      const later = tiles.filter((x) => !x.img).length, missing = later + tiles.filter((x) => x.img === GONE).length;
      if (missing === tiles.length) return { missing, later };
      const sctx = scratchCanvas(cols * TS, rows * TS);
      for (const { img, r, c } of tiles) if (img && img !== GONE) sctx.drawImage(img, (c - c0) * TS, (r - r0) * TS);
      const ux = ne.e - nw.e, uy = ne.n - nw.n, vx = sw.e - nw.e, vy = sw.n - nw.n;
      const det = ux * vy - vx * uy;
      const m00 = W * vy / det, m01 = -W * vx / det, m10 = -W * uy / det, m11 = W * ux / det;
      const dx = ORIGIN_E + c0 * span - nw.e, dy = ORIGIN_N - r0 * span - nw.n;
      const ctx = canvas.getContext("2d");
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, W);
      ctx.imageSmoothingQuality = "high";
      ctx.setTransform(m00 * res, m10 * res, -m01 * res, -m11 * res, m00 * dx + m01 * dy, m10 * dx + m11 * dy);
      ctx.drawImage(scratch, 0, 0, cols * TS, rows * TS, 0, 0, cols * TS, rows * TS);
      return { missing, later };
    },
  });
  return new Layer({
    pane: "overlays", opacity: opacity ?? cfg.opacity ?? 1, minZoom: cfg.zoom?.min || 0, maxZoom: 21,
    maxNativeZoom: level0 != null ? 16 : 18, bounds, keepBuffer: 1, updateWhenIdle: false, updateWhenZooming: false,
    attribution: credit(cfg),
  });
}
