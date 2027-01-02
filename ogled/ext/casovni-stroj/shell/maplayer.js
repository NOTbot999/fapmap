// »Časovni stroj« on the 2D map (mod casovni-stroj): the layer »🕰 Časovni stroj« (▤ Sloji → Zgodovinski ortofoto,
// offered by the mod's server part) is drawn here. While it is on, the panel (shared/panel.js) is a window of the map like all others (shell/windows.js: moved, sized, tabs) and
// the old GURS orthophoto of the picked year lies over the map as it is (base and layers below):
//   ▣ Cel pogled – the old photo over the whole map (where a year has no photo, the map shows through)
//   ◧ Zavesa     – the old photo right of a line you drag
//   ◐ Prelivanje – the old photo see-through by the slider
//   🔍 Lupa      – the old photo only in a circle around the mouse
// The counted change of a square is an image overlay (reprojected from D96/TM, reproject.js); the stories are
// 📖 points (a click shows the story). The panel's ✕ switches the layer off (state.setLayers).
//
// Contract: mapLayer(ctx, {api, state, layerId}) -> a Leaflet layer   ctx: the map's layer context {L, map, toast, t}
//   test pages (?test=1): globalThis.__casovniStrojMap = {state(), panel()} while the layer is on

import { h } from "/shell/dom.js";
import { wgs84ToD96, d96ToWgs84 } from "/shared/coords.js";
import { bgSlot } from "/shared/net.js";
import { host } from "../map/hook.js";
import { sharedKeep } from "../shared/keep.js";
import { yearsFrom, FALLBACK } from "../shared/years.js";
import { createPanel, prefsOf } from "../shared/panel.js";
import { boundsOf, reproject } from "../shared/reproject.js";

const SI_BOUNDS = [[45.2, 13.2], [47.0, 16.8]];
const LUPA_R = 130;

export function mapLayer(ctx, { api, state, layerId, t: tt }) {
  const { L } = ctx;
  const t = ctx.t || tt;
  const T = (k, v) => t(`casovni.${k}`, v);
  const keep = sharedKeep(api);
  let map = null, panel = null, years = FALLBACK.slice(), year = years[0], prefs = prefsOf({}), old = null, oldId = null;
  let line = null, ring = null, change = null, stories = null, mouse = null, offStories = null, gen = 0;

  if (!document.querySelector("link[data-casovni-stroj]")) {
    document.head.append(h("link", { rel: "stylesheet", href: "/ext/casovni-stroj/shared/casovni.css", dataset: { casovniStroj: "1" } }));
  }

  const toEN = (ll) => { const p = wgs84ToD96(ll.lat, ll.lng); return { E: p.e, N: p.n }; };
  const pane = () => map.getPane("ctsOld");

  // ------------------------------------------------------------------ the old photo
  // its tiles wait in the app's queue for pictures, as the app's own layers do (web/map/layers.js): when GURS is slow, they
  // must not take every connection a click needs
  const Photo = L.TileLayer.extend({
    createTile(coords, done) {
      const tile = document.createElement("img"), url = this.getTileUrl(coords);
      L.DomEvent.on(tile, "load", L.Util.bind(this._tileOnLoad, this, done, tile));
      L.DomEvent.on(tile, "error", L.Util.bind(this._tileOnError, this, done, tile));
      tile.alt = "";
      bgSlot({ priority: 1, group: "map" }).then((release) => {
        if (!tile.parentNode || !this._map) { release(); return; }     // dropped (zoomed / panned away) meanwhile
        for (const k of ["load", "error"]) tile.addEventListener(k, () => release(), { once: true });
        setTimeout(release, 30000);                                    // never kept for good
        tile.src = url;
      });
      return tile;
    },
  });
  function setYear() {
    const y = year;
    if (old && oldId === y.id) return;
    if (old) map.removeLayer(old);
    oldId = y.id;
    old = new Photo(`/api/layers/tile/${y.id}/{z}/{x}/{y}`, { pane: "ctsOld", maxZoom: 21, maxNativeZoom: 20,
      keepBuffer: 1, bounds: L.latLngBounds(SI_BOUNDS), attribution: "© GURS (CC BY 4.0)" });
    old.addTo(map);
  }

  function clip() {
    if (!map) return;
    const p = pane(), size = map.getSize();
    p.style.clip = ""; p.style.clipPath = ""; p.style.opacity = "";
    line.hidden = true; ring.hidden = true;
    if (prefs.mode === "zavesa") {
      const nw = map.containerPointToLayerPoint([0, 0]), se = map.containerPointToLayerPoint(size);
      const cx = map.containerPointToLayerPoint([size.x * prefs.split, 0]).x;
      p.style.clip = `rect(${nw.y}px, ${se.x}px, ${se.y}px, ${cx}px)`;
      line.hidden = false;
      line.style.left = `${size.x * prefs.split}px`;
      line.querySelector(".cts-split-r").textContent = year.label;
    } else if (prefs.mode === "preliv") {
      p.style.opacity = String(1 - prefs.mix);
    } else if (prefs.mode === "lupa") {
      if (!mouse) { p.style.clipPath = "circle(0px at 0 0)"; return; }
      const lp = map.containerPointToLayerPoint(mouse);
      p.style.clipPath = `circle(${LUPA_R}px at ${lp.x}px ${lp.y}px)`;
      ring.hidden = false;
      ring.style.left = `${mouse.x - LUPA_R}px`; ring.style.top = `${mouse.y - LUPA_R}px`;
    }
  }

  function apply(p, y) {
    const stories0 = prefs.showStories;
    prefs = p;
    if (y) year = y;
    if (!map) return;
    setYear();
    clip();
    if (stories0 !== p.showStories) paintStories();
  }

  // ------------------------------------------------------------------ the counted change
  function showChange(a) {
    if (!map) return;                                          // a count that ended after the layer was switched off
    if (change) { map.removeLayer(change); change = null; }
    if (!a) return;
    const b = boundsOf(a.box, (e, n) => d96ToWgs84(e, n));
    const src = a.canvas.getContext("2d").getImageData(0, 0, a.box.px, a.box.px).data;
    const W = a.box.px, H = a.box.px;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    c.getContext("2d").putImageData(new ImageData(reproject(src, a.box, b, W, H, (lat, lon) => wgs84ToD96(lat, lon)), W, H), 0, 0);
    change = L.imageOverlay(c.toDataURL("image/png"), [[b.south, b.west], [b.north, b.east]], { pane: "ctsChange", interactive: false });
    change.addTo(map);
  }

  // ------------------------------------------------------------------ stories
  function paintStories() {
    if (!map) return;
    if (stories) { map.removeLayer(stories); stories = null; }
    if (!prefs.showStories) return;
    stories = L.layerGroup();
    for (const s of keep.stories()) {
      const ll = d96ToWgs84(s.E, s.N);
      const m = L.circleMarker([ll.lat, ll.lon], { pane: "ctsChange", radius: 7, color: "#7c2d12", weight: 2, fillColor: "#fbbf24", fillOpacity: 0.95 });
      m.bindTooltip(h("span", {}, `📖 ${s.year ? `${s.year} · ` : ""}${s.title}`), { direction: "top" });   // text, never HTML
      m.bindPopup(() => h("div", { class: "cts-pop" }, h("b", {}, `📖 ${s.title}`), s.year ? h("div", { class: "cts-muted" }, String(s.year)) : null,
        h("div", { class: "cts-pop-text" }, s.text || T("story_no_text")), h("div", { class: "cts-muted" }, T("story_mine"))));
      stories.addLayer(m);
    }
    stories.addTo(map);
  }

  // ------------------------------------------------------------------ clicks on the map
  function pick(done) {
    // through the row of the mods, so that a click for another mod is not taken here and this one's click is not taken by the map (feature info)
    const el = map.getContainer(), mine = host.ctx, view = mine?.view, on = mine?.map || map;
    let over = false;
    view?.panels?.get("draw")?.cancel?.();                     // one tool at a time
    const onClick = (e) => finish(toEN(e.latlng));
    const onKey = (e) => { if (e.key === "Escape" && !e.cancelBubble && (view?.myTurn?.() ?? true)) { e.stopPropagation(); finish(null); } };
    function stop() {
      on.off("click", onClick); view?.setTool(false);
      window.removeEventListener("keydown", onKey, true);
      el.classList.remove("cts-picking");
    }
    function finish(p) { if (over) return; over = true; stop(); done(p); }
    view?.setTool(true); on.on("click", onClick);
    window.addEventListener("keydown", onKey, true);
    el.classList.add("cts-picking");
    return () => { if (!over) { over = true; stop(); } };
  }

  // ------------------------------------------------------------------ the line and the magnifier
  function makeLine() {
    const el = h("div", { class: "cts-split cts-split-map", hidden: true },
      h("span", { class: "cts-split-l" }, T("now")), h("span", { class: "cts-split-r" }, ""), h("i", { class: "cts-split-grip" }, "⇔"));
    let drag = false;
    el.addEventListener("pointerdown", (e) => { drag = true; el.setPointerCapture(e.pointerId); e.stopPropagation(); e.preventDefault(); });
    el.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const r = map.getContainer().getBoundingClientRect();
      panel?.set({ split: Math.max(0.02, Math.min(0.98, (e.clientX - r.left) / r.width)) });
    });
    el.addEventListener("pointerup", (e) => { drag = false; el.releasePointerCapture?.(e.pointerId); });
    L.DomEvent.disableClickPropagation(el);
    return el;
  }
  const onMove = (e) => { mouse = e.containerPoint; if (prefs.mode === "lupa") clip(); };
  const onOut = () => { mouse = null; if (prefs.mode === "lupa") clip(); };

  // ------------------------------------------------------------------ the layer
  const Layer = L.Layer.extend({
    onAdd(m) {
      map = m;
      const my = ++gen;                                          // switched off and on again quickly: only the last one builds
      for (const [name, z] of [["ctsOld", 450], ["ctsChange", 460]]) {
        if (!map.getPane(name)) { const p = map.createPane(name); p.style.zIndex = String(z); p.style.pointerEvents = name === "ctsOld" ? "none" : ""; }
      }
      const box = map.getContainer();
      line = makeLine(); ring = h("div", { class: "cts-ring", hidden: true, style: `width:${2 * LUPA_R}px;height:${2 * LUPA_R}px` });
      box.append(line, ring);
      map.on("move zoom viewreset resize", clip);
      map.on("mousemove", onMove);
      map.on("mouseout", onOut);
      Promise.all([keep.load(), api.get("/api/layers").then((doc) => { years = yearsFrom(doc); }).catch(() => {})]).then(() => {
        if (my !== gen || !map) return;
        panel = createPanel({
          where: "map", t, api, keep, years, modes: ["cel", "zavesa", "preliv", "lupa"], pick,
          middle: () => toEN(map.getCenter()),
          goTo: (s) => { const ll = d96ToWgs84(s.E, s.N); map.setView([ll.lat, ll.lon], Math.max(map.getZoom(), 16)); },
          apply, showChange, steps: ctx.steps, toast: (msg) => ctx.toast?.(msg),
          close: () => state.setLayers({ overlays: state.get("overlays").filter((o) => o.id !== layerId) }),
        });
        panel.el.addEventListener("click", () => host.ctx?.view.raiseTool?.("casovni-stroj"), true);      // a click in its window: its turn again
        L.DomEvent.disableClickPropagation(panel.el);
        L.DomEvent.disableScrollPropagation(panel.el);
        const place = box.closest(".m-wrap")?.querySelector(".m-panels");      // inside the map itself the app does not look for windows
        if (place) panel.el.classList.add("m-panel");
        (place || box).append(panel.el);
        offStories = keep.onChange((what) => { if (what === "stories") paintStories(); });
        paintStories();
        if (new URLSearchParams(location.search).get("test") === "1") {
          globalThis.__casovniStrojMap = { panel: () => panel, state: () => ({ on: true, prefs: { ...prefs }, year: oldId,
            clip: pane().style.clip, clipPath: pane().style.clipPath, opacity: pane().style.opacity, change: !!change,
            stories: stories ? stories.getLayers().length : 0, panel: panel?.state() }) };
        }
      });
      return this;
    },
    onRemove(m) {
      gen++;
      panel?.dispose(); panel?.el.remove(); panel = null;
      offStories?.(); offStories = null;
      for (const x of [old, change, stories]) if (x) m.removeLayer(x);
      old = oldId = change = stories = null;
      const p = m.getPane("ctsOld");
      if (p) { p.style.clip = ""; p.style.clipPath = ""; p.style.opacity = ""; }
      line?.remove(); ring?.remove(); line = ring = null;
      m.off("move zoom viewreset resize", clip);
      m.off("mousemove", onMove);
      m.off("mouseout", onOut);
      if (globalThis.__casovniStrojMap) globalThis.__casovniStrojMap = null;
      map = null;
      return this;
    },
  });
  return new Layer();
}
