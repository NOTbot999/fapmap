// "Mreža 1 × 1 km (D96/TM)" (layer type "computed", kind grid_d96_1km): the grid of the national coordinate system,
// the same 1 km blocks as the lidar and DOF sheets (named after the lower-left corner in km, e.g. 462_101).
// Port of the old map's grid.js, drawn per map tile on a canvas, so it stays sharp and aligned at any zoom:
//   zoom ≥ 11 every 1 km line (10 km lines thicker) · zoom 8–10 only 10 km lines · zoom ≥ 13 cell labels E_N.
//
// Contract: createGridLayer(L, opacity) -> L.GridLayer;  d96Cell(lat, lon) -> {id: "462_101", e, n}

import { wgs84ToD96, d96ToWgs84 } from "../shared/coords.js";
import { scale } from "../shell/uisize.js";

const TILE = 256;

export function createGridLayer(L, opacity = 1) {
  const Grid = L.GridLayer.extend({
    options: { pane: "overlays", minZoom: 8, maxZoom: 22, tileSize: TILE, updateWhenZooming: false, zIndex: 400, color: "#000000" },
    createTile(coords) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cv = document.createElement("canvas");
      cv.width = cv.height = TILE * dpr;
      const ctx = cv.getContext("2d");
      ctx.scale(dpr, dpr);
      const map = this._map, z = coords.z;
      const origin = coords.scaleBy(L.point(TILE, TILE));
      const toPx = (e, n) => { const { lat, lon } = d96ToWgs84(e, n); return map.project([lat, lon], z).subtract(origin); };
      const corners = [[0, 0], [TILE, 0], [0, TILE], [TILE, TILE]]
        .map(([dx, dy]) => map.unproject(origin.add([dx, dy]), z)).map((ll) => wgs84ToD96(ll.lat, ll.lng));
      const minE = Math.min(...corners.map((c) => c.e)), maxE = Math.max(...corners.map((c) => c.e));
      const minN = Math.min(...corners.map((c) => c.n)), maxN = Math.max(...corners.map((c) => c.n));
      const fine = z >= 11, step = fine ? 1000 : 10000, lines = [];
      for (let e = Math.ceil(minE / step) * step; e <= maxE; e += step) lines.push([toPx(e, minN - step), toPx(e, maxN + step), e % 10000 === 0]);
      for (let n = Math.ceil(minN / step) * step; n <= maxN; n += step) lines.push([toPx(minE - step, n), toPx(maxE + step, n), n % 10000 === 0]);
      const stroke = (width, color, alpha) => {
        ctx.strokeStyle = color; ctx.globalAlpha = alpha;
        for (const [a, b, major] of lines) {
          ctx.lineWidth = width + (major && fine ? 1.2 : 0);
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      };
      stroke(3, "#ffffff", 0.45);
      stroke(1, this.options.color, 0.95);
      if (z >= 13) {
        ctx.globalAlpha = 1;
        const k = scale();                                        // the size of the text (uisize.js); the lines stay
        ctx.font = `600 ${(z >= 15 ? 13 : 11) * k}px system-ui, sans-serif`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
        for (let e = Math.floor(minE / 1000) * 1000; e <= maxE; e += 1000) {
          for (let n = Math.floor(minN / 1000) * 1000; n <= maxN; n += 1000) {
            const c = toPx(e + 500, n + 500);
            if (c.x < -50 * k || c.y < -12 * k || c.x >= TILE + 50 * k || c.y >= TILE + 12 * k) continue;
            const label = `${e / 1000}_${n / 1000}`;
            ctx.lineWidth = 3.5 * k; ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.strokeText(label, c.x, c.y);
            ctx.fillStyle = this.options.color; ctx.fillText(label, c.x, c.y);
          }
        }
      }
      return cv;
    },
    // taken off and put back (Leaflet's redraw() would ask for tiles at the map's half zoom steps, view.js _showNetwork)
    textSized() { const m = this._map; if (m) setTimeout(() => { if (this._map === m) { m.removeLayer(this); m.addLayer(this); } }); },
  });
  return new Grid({ opacity, attribution: "Mreža D96/TM" });
}

export function d96Cell(lat, lon) {
  const { e, n } = wgs84ToD96(lat, lon);
  const e0 = Math.floor(e / 1000) * 1000, n0 = Math.floor(n / 1000) * 1000;
  return { id: `${e0 / 1000}_${n0 / 1000}`, e: e0, n: n0 };
}
