// Fast point layer: thousands of markers drawn on one canvas (the cave register has 16,221). Ported from the old
// map's pointlayer.js, plus clusters: zoomed out, points closer than CLUSTER_PX on screen are drawn as one circle
// with their count (click = zoom in); close in, each point is a round emoji badge with its category's colour rim;
// in between, plain dots. Hover shows a tooltip, click calls onClick(point).
//
// Contract:
//   const P = createPointLayer(L, points, {tooltip(p) -> text, onClick(p), clusterBelow: 11, clusterMin: 60, emoji: true, pane})
//     clusters only below zoom clusterBelow and when more than clusterMin points are on screen
//   P.setPoints(points)      points: [{lat, lng, fill, r?, emoji?, sprite?, ...anything}]
//                            sprite(R, dpr) -> a canvas with ._s (its size in CSS px) drawn instead of the emoji badge
//   P.list()                 -> the points it holds (printing)
//   P.hit(containerPoint)    -> the point under a screen point (tests)
//   badge(emoji, rim, R, dpr) -> the round badge as a canvas with ._s
//   byLook(points) -> [[point, …]]   the dots of one colour and size together (how plain dots are drawn)
// With larger text (web/shell/uisize.js) the marks grow too: everything on the canvas is counted in px of that size (this._k of the map's).

import { scale } from "../shell/uisize.js";

const CELL = 32;
const EMOJI_MIN_ZOOM = 13;
const EMOJI_MAX_VISIBLE = 2500;
const CLUSTER_PX = 46;
const EMOJI_FONT = '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
const sprites = new Map();

// points of one colour and size together, in their order (one canvas path each): [[pt, …], …]   pure, node test
export function byLook(pts) {
  const groups = new Map();
  for (const pt of pts) {
    const k = `${pt.fill}|${pt.r}`;
    (groups.get(k) || groups.set(k, []).get(k)).push(pt);
  }
  return [...groups.values()];
}

export function badge(emoji, rim, R, dpr) {
  const key = `${emoji}|${rim}|${R}|${dpr}`;
  let c = sprites.get(key);
  if (c) return c;
  const S = Math.ceil((R + 3) * 2);
  c = document.createElement("canvas");
  c.width = c.height = S * dpr;
  const x = c.getContext("2d");
  x.scale(dpr, dpr);
  x.shadowColor = "rgba(0,0,0,.35)"; x.shadowBlur = 3; x.shadowOffsetY = 1;
  x.beginPath(); x.arc(S / 2, S / 2, R, 0, Math.PI * 2);
  x.fillStyle = "#ffffff"; x.fill();
  x.shadowColor = "transparent";
  x.lineWidth = Math.max(2, R / 5); x.strokeStyle = rim; x.stroke();
  x.font = `${Math.round(R * 1.15)}px ${EMOJI_FONT}`;
  x.textAlign = "center"; x.textBaseline = "middle";
  x.fillText(emoji, S / 2, S / 2 + R * 0.08);
  c._s = S;
  sprites.set(key, c);
  return c;
}

export function createPointLayer(L, points, opts = {}) {
  const Layer = L.Layer.extend({
    options: { pane: "vectors", padding: 0.4, emojiSize: 12, clusterBelow: 11, clusterMin: 60, emoji: true },

    initialize(pts, o) { L.setOptions(this, o); this.setPoints(pts); },

    setPoints(pts) {
      this._pts = pts.slice().sort((a, b) => (a.r || 4) - (b.r || 4));
      for (const p of this._pts) {
        const s = Math.sin(p.lat * Math.PI / 180);
        p._wx = (p.lng + 180) / 360 * 256;
        p._wy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256;
        p.r ||= 4;
      }
      if (this._map) this._reset();
      return this;
    },

    list() { return this._pts; },

    onAdd(map) {
      const c = this._canvas = L.DomUtil.create("canvas", "m-points");
      c.style.pointerEvents = "none";
      if (map.options.zoomAnimation) L.DomUtil.addClass(c, "leaflet-zoom-animated");
      this.getPane().appendChild(c);
      this._ctx = c.getContext("2d");
      const el = map.getContainer();
      this._onMoveDom = (e) => this._hover(e);
      this._onClickDom = (e) => this._click(e);
      this._onLeave = () => this._hideTip();
      el.addEventListener("mousemove", this._onMoveDom, { passive: true });
      el.addEventListener("click", this._onClickDom, true);
      el.addEventListener("mouseleave", this._onLeave);
      this._reset();
    },

    onRemove(map) {
      const el = map.getContainer();
      el.removeEventListener("mousemove", this._onMoveDom);
      el.removeEventListener("click", this._onClickDom, true);
      el.removeEventListener("mouseleave", this._onLeave);
      this._hideTip();
      L.DomUtil.remove(this._canvas);
      this._canvas = this._ctx = this._grid = null;
    },

    getEvents() {
      // zoomend and moveend come together after every zoom: one drawing per frame, not two (2026-12-14 test: 8 layers
      // and 10 marker sets, ~86,000 points, stalled 220–360 ms at each zoom)
      const ev = { moveend: this._queue, zoomend: this._queue, resize: this._queue, viewreset: this._queue, zoom: this._onZoom };
      if (this._map.options.zoomAnimation) ev.zoomanim = this._onZoomAnim;
      return ev;
    },

    _onZoomAnim(e) { this._transform(e.center, e.zoom); },
    _onZoom() { this._transform(this._map.getCenter(), this._map.getZoom()); },
    _transform(center, zoom) {
      if (!this._center) return;
      const map = this._map, scale = map.getZoomScale(zoom, this._zoom);
      const viewHalf = map.getSize().multiplyBy(0.5 + this.options.padding);
      const off = viewHalf.multiplyBy(-scale).add(map.project(this._center, zoom)).subtract(map._getNewPixelOrigin(center, zoom));
      L.DomUtil.setTransform(this._canvas, off, scale);
    },

    _queue() {
      if (this._queued) return;
      this._queued = requestAnimationFrame(() => { this._queued = 0; this._reset(); });
    },

    _reset() {
      if (this._queued) { cancelAnimationFrame(this._queued); this._queued = 0; }
      const map = this._map;
      if (!map || !this._canvas) return;
      const p = this.options.padding, size = map.getSize();
      const min = map.containerPointToLayerPoint(size.multiplyBy(-p)).round(), dim = size.multiplyBy(1 + p * 2).round();
      this._min = min; this._center = map.getCenter(); this._zoom = map.getZoom();
      const dpr = window.devicePixelRatio || 1, c = this._canvas;
      L.DomUtil.setPosition(c, min);
      if (c.width !== Math.round(dim.x * dpr) || c.height !== Math.round(dim.y * dpr)) {
        c.width = Math.round(dim.x * dpr); c.height = Math.round(dim.y * dpr);
        c.style.width = dim.x + "px"; c.style.height = dim.y + "px";
      }
      const k = this._k = scale();
      this._draw(k === 1 ? dim : dim.divideBy(k), dpr * k);
    },
    textSized() { this._queue(); },

    _cellAdd(grid, item, x, y) {
      const k = ((x / CELL) | 0) + "," + ((y / CELL) | 0);
      let cell = grid.get(k);
      if (!cell) grid.set(k, cell = []);
      cell.push(item);
    },

    _draw(dim, dpr) {
      const ctx = this._ctx, map = this._map, k = this._k, scale = 2 ** this._zoom / k, org = map.getPixelOrigin();
      const ox = (org.x + this._min.x) / k, oy = (org.y + this._min.y) / k, W = dim.x, H = dim.y, TAU = Math.PI * 2;
      const R = this.options.emojiSize;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const grid = this._grid = new Map();
      const vis = [];
      for (const pt of this._pts) {
        const x = pt._wx * scale - ox, y = pt._wy * scale - oy;
        if (x < -R || y < -R || x > W + R || y > H + R) continue;
        pt._cx = x; pt._cy = y;
        vis.push(pt);
      }
      this._mode = "dots";
      if (this._zoom < this.options.clusterBelow && vis.length > this.options.clusterMin) {
        this._mode = "clusters";
        const groups = new Map();
        for (const pt of vis) {
          const at = `${Math.floor(pt._cx / CLUSTER_PX)},${Math.floor(pt._cy / CLUSTER_PX)}`;
          (groups.get(at) || groups.set(at, []).get(at)).push(pt);
        }
        for (const pts of groups.values()) {
          if (pts.length === 1) { this._dot(ctx, pts[0], TAU); this._cellAdd(grid, pts[0], pts[0]._cx, pts[0]._cy); continue; }
          const x = pts.reduce((a, q) => a + q._cx, 0) / pts.length, y = pts.reduce((a, q) => a + q._cy, 0) / pts.length;
          const r = Math.min(20, 9 + Math.log2(pts.length) * 1.8);
          const cl = { cluster: pts, _cx: x, _cy: y, r, lat: 0, lng: 0 };
          ctx.globalAlpha = 0.88; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
          ctx.fillStyle = pts[0].fill; ctx.fill();
          ctx.globalAlpha = 1; ctx.lineWidth = 2; ctx.strokeStyle = "#ffffff"; ctx.stroke();
          ctx.fillStyle = "#ffffff"; ctx.font = `700 ${r > 16 ? 12 : 11}px system-ui, sans-serif`;
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(pts.length > 999 ? `${(pts.length / 1000).toFixed(1).replace(".", ",")}k` : String(pts.length), x, y + 0.5);
          this._cellAdd(grid, cl, x, y);
        }
        return;
      }
      if (this.options.emoji && this._zoom >= EMOJI_MIN_ZOOM && vis.length <= EMOJI_MAX_VISIBLE && vis.some((q) => q.emoji)) {
        this._mode = "emoji";
        const D = R * 1.75, occ = new Map(), badges = [], dots = [];
        for (let i = vis.length - 1; i >= 0; i--) {
          const pt = vis[i], gx = Math.floor(pt._cx / D), gy = Math.floor(pt._cy / D);
          this._cellAdd(grid, pt, pt._cx, pt._cy);
          let free = true;
          for (let a = -1; a <= 1 && free; a++) for (let b = -1; b <= 1 && free; b++) {
            for (const q of occ.get((gx + a) + "," + (gy + b)) || []) if (Math.hypot(q._cx - pt._cx, q._cy - pt._cy) < D) { free = false; break; }
          }
          if (free) { (occ.get(gx + "," + gy) || occ.set(gx + "," + gy, []).get(gx + "," + gy)).push(pt); pt._hr = R + 2; badges.push(pt); }
          else { pt._hr = Math.max(pt.r, 6) + 2; dots.push(pt); }
        }
        for (const pt of dots) this._dot(ctx, pt, TAU, Math.min(pt.r, R * 0.45));
        for (let i = badges.length - 1; i >= 0; i--) {
          const pt = badges[i], spr = pt.sprite ? pt.sprite(R, dpr) : badge(pt.emoji || "•", pt.fill, R, dpr), s = spr._s;
          ctx.drawImage(spr, pt._cx - s / 2, pt._cy - s / 2, s, s);
        }
        return;
      }
      // plain dots: one path per colour and size (one fill and one stroke for thousands of dots, not one each)
      for (const pt of vis) { this._cellAdd(grid, pt, pt._cx, pt._cy); pt._hr = Math.max(pt.r, 6) + 2; }
      for (const pts of byLook(vis)) {
        const r = pts[0].r;
        ctx.beginPath();
        for (const pt of pts) { ctx.moveTo(pt._cx + r, pt._cy); ctx.arc(pt._cx, pt._cy, r, 0, TAU); }
        ctx.globalAlpha = 0.95; ctx.fillStyle = pts[0].fill; ctx.fill();
        ctx.globalAlpha = 1; ctx.lineWidth = 1.2; ctx.strokeStyle = "#ffffff"; ctx.stroke();
      }
    },

    _dot(ctx, pt, TAU, r = pt.r) {
      ctx.globalAlpha = 0.95;
      ctx.beginPath(); ctx.arc(pt._cx, pt._cy, r, 0, TAU);
      ctx.fillStyle = pt.fill; ctx.fill();
      ctx.lineWidth = 1.2; ctx.strokeStyle = "#ffffff"; ctx.globalAlpha = 1; ctx.stroke();
    },

    hit(cp) {
      if (!this._grid || this._map._animatingZoom) return null;
      const lp = this._map.containerPointToLayerPoint(cp), x = (lp.x - this._min.x) / this._k, y = (lp.y - this._min.y) / this._k;
      const cx = (x / CELL) | 0, cy = (y / CELL) | 0;
      let best = null, bestD = Infinity;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        for (const p of this._grid.get((cx + i) + "," + (cy + j)) || []) {
          const d = Math.hypot(p._cx - x, p._cy - y), reach = p.cluster ? p.r + 2 : (p._hr || Math.max(p.r, 6) + 2);
          if (d <= reach && d <= bestD) { best = p; bestD = d; }
        }
      }
      return best;
    },

    _hit(e) { return this.hit(this._map.mouseEventToContainerPoint(e)); },
    _busy() { return this._map.getContainer().classList.contains("m-tool-on"); },

    _hover(e) {
      if (e.buttons) return this._hideTip();
      const now = performance.now();
      if (now - (this._lastHover || 0) < 30) return;
      this._lastHover = now;
      const p = this._hit(e);
      if (p === this._hot) return;
      this._hot = p;
      this._map.getContainer().classList.toggle("m-pt-hover", !!p && !this._busy());
      if (!p || !this.options.tooltip) return this._hideTip();
      const text = p.cluster ? `${p.cluster.length} · klikni za približanje` : this.options.tooltip(p);
      const ll = p.cluster ? this._map.layerPointToLatLng(L.point(p._cx * this._k + this._min.x, p._cy * this._k + this._min.y)) : [p.lat, p.lng];
      this._tip ||= L.tooltip({ direction: "top", opacity: 1 });
      this._tip.options.offset = [0, -(this._mode === "emoji" ? this.options.emojiSize : p.r)];
      this._tip.setLatLng(ll).setContent(typeof text === "string" ? document.createTextNode(text) : text);      // a name is never HTML
      if (!this._map.hasLayer(this._tip)) this._map.openTooltip(this._tip);
    },

    _hideTip() {
      this._hot = null;
      this._map?.getContainer().classList.remove("m-pt-hover");
      if (this._tip && this._map?.hasLayer(this._tip)) this._map.closeTooltip(this._tip);
    },

    _click(e) {
      if (this._map.dragging?.moved() || this._busy()) return;
      if (e.target.closest(".leaflet-control, .leaflet-popup, .leaflet-tooltip, .m-rail, .m-panel, button, input")) return;
      const p = this._hit(e);
      if (!p) return;
      e.stopPropagation();
      this._hideTip();
      if (p.cluster) {
        this._map.fitBounds(L.latLngBounds(p.cluster.map((q) => [q.lat, q.lng])), { padding: [40, 40], maxZoom: this.options.clusterBelow + 1 });
        return;
      }
      this.options.onClick?.(p);
    },
  });
  return new Layer(points, opts);
}
