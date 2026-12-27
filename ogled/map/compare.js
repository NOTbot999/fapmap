// Layer compare (key C; SPEC A "Layer compare: two layers side by side with a slider"): the chosen layer is drawn
// on the right of a vertical line over the map as it is (base + active layers) on the left; drag the line.
// Useful with the historical orthophotos (Zgodovinski ortofoto) against today's, and with the kept old versions of a
// layer ("<id>@<version>", app/core/versions.py) against the layer as it is now.
//
// Contract: createPanel(ctx) -> panel; panel.set(layerId), panel.setX(0..1); panel.open("<id>@<version>") opens it
//   with that layer on the right; panel.curtain(layer | null, onEnd) puts a mod's own Leaflet layer (made for the pane "cmpA")
//   right of the line without opening the window; onEnd when something else is put there or the window is closed

import { h, clear } from "../shell/dom.js";
import { makePanel } from "./panel.js";
import { scale } from "../shell/uisize.js";

export function createPanel(ctx) {
  const { map, t, view, api } = ctx;
  const T = (k, v) => t(`map.compare.${k}`, v);
  let layer = null, id = null, x = 0.5, kept = {}, ended = null;
  const line = h("div", { class: "m-compare-line", id: "m-compare-line", hidden: true });
  view.el.querySelector(".m-wrap").append(line);
  const pane = map.getPane("cmpA");
  const panel = makePanel({ id: "compare", title: T("title"), onClose: () => set(null) });

  function clip() {
    if (!layer) { pane.style.clip = ""; line.hidden = true; return; }
    const size = map.getSize(), nw = map.containerPointToLayerPoint([0, 0]), se = map.containerPointToLayerPoint(size);
    const cx = map.containerPointToLayerPoint([size.x * x, 0]).x;
    pane.style.clip = `rect(${nw.y}px, ${se.x}px, ${se.y}px, ${cx}px)`;
    line.hidden = false;
    line.style.left = `${size.x * x / scale()}px`;           // the map's px into the line's own (larger text: uisize.js)
  }

  function curtain(own, onEnd = null) {
    const before = ended;
    ended = null;
    if (layer) { map.removeLayer(layer); layer = null; }
    before?.();
    id = null;
    if (own) { layer = own.addTo(map); ended = onEnd; }
    clip();
    render();
  }

  function set(lid) {
    curtain(null);
    id = lid;
    if (lid) {
      const cfg = view.layers.cfg(lid);
      layer = view.layers.make(cfg, 1, "cmpA", 1);
      layer.addTo(map);
    }
    clip();
    render();
  }

  map.on("move zoom resize", clip);
  line.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    line.setPointerCapture(e.pointerId);
    map.dragging.disable();
    const box = view.mapEl.getBoundingClientRect();
    const move = (ev) => { x = Math.min(0.98, Math.max(0.02, (ev.clientX - box.left) / box.width)); clip(); };
    const up = () => {
      for (const n of ["pointerup", "pointercancel"]) line.removeEventListener(n, up);
      line.removeEventListener("pointermove", move);
      map.dragging.enable();
    };
    line.addEventListener("pointermove", move);
    line.addEventListener("pointerup", up);
    line.addEventListener("pointercancel", up);
  });

  function render() {
    if (panel.el.hidden) return;
    const raster = view.layers.list.filter((l) => l.proxy || l.type === "arcgis_d96");
    const cats = view.layers.categories;
    clear(panel.body).append(h("small", { class: "muted" }, T("hint")),
      h("label", {}, T("right"), h("select", { id: "m-compare-layer", onchange: (e) => set(e.target.value || null) },
        h("option", { value: "" }, T("none")),
        cats.map((c) => {
          const ls = raster.filter((l) => l.category === c.id);
          return ls.length ? h("optgroup", { label: c.name }, ls.map((l) => h("option", { value: l.id, selected: l.id === id }, l.name))) : null;
        }),
        Object.keys(kept).length ? h("optgroup", { label: T("versions") }, Object.entries(kept).flatMap(([lid, vs]) => vs.map((v) => {
          const vid = `${lid}@${v.name}`;
          return h("option", { value: vid, selected: vid === id }, `${view.layers.cfg(lid)?.name || lid} – ${v.date}${v.kind === "manual" ? ` (${T("manual")})` : ""}`);
        }))) : null)));
  }

  async function loadKept() {
    try { kept = (await api.get("/api/layers/versions")).layers || {}; } catch { kept = {}; }
    render();
  }

  const origOpen = panel.open;
  panel.open = (arg) => {
    origOpen(arg);
    render();
    loadKept();
    if (typeof arg === "string" && view.layers.cfg(arg)) set(arg);
    else if (!id) set(view.layers.list.find((l) => l.category === "zgodovinski" && l.proxy)?.id || null);
  };
  panel.set = set;
  panel.curtain = curtain;
  panel.setX = (v) => { x = v; clip(); };
  return panel;
}
