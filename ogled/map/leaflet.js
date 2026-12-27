// Loads the vendored Leaflet 1.9.4 once (a classic script that sets window.L) and its stylesheet.
// Contract: const L = await loadLeaflet()
// Patched once on load: a tile that finishes loading after its layer was taken off the map, or whose "tileload" event
// takes the layer off (a quick change of the base map, e.g. when Kje sem? gives the user's base back), is ignored
// instead of throwing "_fadeAnimated" of null
// (Leaflet 1.9.4 GridLayer._tileReady; seen 2026-12-15).
// While a tool takes the clicks (view.setTool: drawing, measuring, a mod that asks for a point), a click on a parcel, a
// marker or any other layer with a popup goes to the tool and opens no popup (24. 12. 2026).
// Larger text (web/shell/uisize.js): the map itself keeps its size, its HTML markers and tooltips have a CSS zoom of their own
// (shell.css). Leaflet moves them with a translate(), which that zoom would multiply as well: sized() divides it, so a marker stands
// on its place at every size. A layer that draws its names on a canvas (grid.js, points.js) has textSized(), called after a change.

import { scale } from "../shell/uisize.js";

let loading = null;

export function loadLeaflet() {
  if (globalThis.L?.version) return Promise.resolve(globalThis.L);
  loading ??= new Promise((resolve, reject) => {
    if (!document.querySelector("link[data-leaflet]")) {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = "/vendor/leaflet/leaflet.css";
      css.dataset.leaflet = "1";
      document.head.append(css);
    }
    const s = document.createElement("script");
    s.src = "/vendor/leaflet/leaflet.js";
    s.onload = () => (globalThis.L ? resolve(patch(globalThis.L)) : reject(new Error("Leaflet did not load")));
    s.onerror = () => reject(new Error("Leaflet did not load"));
    document.head.append(s);
  });
  return loading;
}

export function patch(L) {
  const G = L.GridLayer?.prototype;
  if (G && !G._fapReadyGuard) {
    const ready = G._tileReady;
    // also when a "tileload" listener takes the layer off in the middle (this._map is null after the event)
    G._tileReady = function (...a) {
      if (!this._map) return undefined;
      try { return ready.apply(this, a); } catch (err) { if (this._map) throw err; return undefined; }
    };
    G._fapReadyGuard = true;
  }
  const P = L.Layer?.prototype;
  if (P && !P._fapToolGuard) {
    const open = P._openPopup;                         // it stops the event, so the map (and the tool) never gets it
    P._openPopup = function (e) {
      const map = this._map;
      if (!map?.getContainer().classList.contains("m-tool-on")) return open.call(this, e);
      // areas and lines pass the click on to the map by themselves, markers do not
      if ((e.layer || e.target || this).options?.bubblingMouseEvents === false)
        map.fire("click", { latlng: e.latlng, layerPoint: e.layerPoint, containerPoint: e.containerPoint, originalEvent: e.originalEvent });
      return undefined;
    };
    P._fapToolGuard = true;
  }
  sized(L);
  return L;
}

function sized(L) {
  const M = L.Marker?.prototype, T = L.Tooltip?.prototype, D = L.Draggable?.prototype;
  if (!M || !T || !D || M._fapSized) return;
  M._fapSized = true;
  const move = (el, at) => { if (el && scale() !== 1) L.DomUtil.setTransform(el, at.divideBy(scale())); };
  const setPos = M._setPos, anchor = M._getPopupAnchor, dragged = D._updatePosition, place = T._setPosition;
  M._setPos = function (at) { setPos.call(this, at); move(this._icon, at); move(this._shadow, at); };
  M._getPopupAnchor = function () { const a = anchor.call(this); return scale() === 1 ? a : L.point(a).multiplyBy(scale()); };
  D._updatePosition = function () { dragged.call(this); if (this._element.classList.contains("leaflet-marker-icon")) move(this._element, this._newPos); };
  T._setPosition = function (at) {                       // counted in the tooltip's own px
    const o = this.options, way = o.direction, map = this._map;
    if (scale() === 1) return place.call(this, at);
    if (way === "auto") o.direction = map.layerPointToContainerPoint(at).x < map.getSize().x / 2 ? "right" : "left";
    try { return place.call(this, at.divideBy(scale())); } finally { o.direction = way; }
  };
  L.Map.addInitHook(function () {
    const again = () => this.eachLayer((l) => { if (l instanceof L.Marker || l instanceof L.DivOverlay) l.update(); l.textSized?.(); });
    window.addEventListener("fapmap:ui-size", again);
    this.on("unload", () => window.removeEventListener("fapmap:ui-size", again));
  });
}
