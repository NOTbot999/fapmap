// Offline maps (key O; SPEC A "Offline maps (O)"): download the tiles of the base map and the active layers over an
// area (the current view or a drawn rectangle) for zoom levels from–to, where the provider allows it (OSM tiles do
// not: noBulk). The network switch makes the app use only what is stored. Cache sizes and clearing are here too.
// Server: /api/map/offline/*, /api/map/network, /api/map/cache (app/map/api.py).
//
// Contract: createPanel(ctx) -> panel; panel.estimate() -> server estimate (tests)

import { h, clear } from "../shell/dom.js";
import { makePanel, failed } from "./panel.js";

const mb = (b) => `${(b / 1048576).toFixed(1).replace(".", ",")} MB`;

export function createPanel(ctx) {
  const { L, map, t, api, view, state } = ctx;
  const T = (k, v) => t(`map.offline.${k}`, v);
  const panel = makePanel({ id: "offline", title: T("title"), onClose: () => { clearInterval(poll); stopRect(); } });
  const shapes = L.layerGroup().addTo(map), say = failed(ctx);
  let bbox = null, rect = null, poll = null, chosen = null, est = null, job = null, offline = false, cache = null, areas = [];
  ctx.bus.on("map:network", (m) => { offline = !!m.offline; render(); });      // also switched in Nastavitve and on the map

  const layerChoices = () => {
    const ids = [state.get("base"), ...state.get("overlays").filter((o) => o.visible !== false).map((o) => o.id)];
    return ids.map((id) => view.layers.cfg(id)).filter((c) => c && !c.version && ["xyz", "wms", "arcgis_export"].includes(c.type));
  };
  // made once and put back at every render (each second while a download runs): what is typed stays
  let typed = false;                          // the zooms were chosen by the user
  const zoomInput = (id) => h("input", { type: "number", id, min: 6, max: 19, style: "width:60px", oninput: () => { typed = true; }, onchange: () => estimate() });
  const inp = { name: h("input", { type: "text", id: "m-off-name", value: T("area") }), zmin: zoomInput("m-off-zmin"), zmax: zoomInput("m-off-zmax") };
  function setZooms() {
    const z = Math.round(map.getZoom());
    inp.zmin.value = Math.max(6, z - 1);
    inp.zmax.value = Math.min(17, z + 3);
  }
  const spec = (name) => ({ name, bbox, zmin: +inp.zmin.value, zmax: +inp.zmax.value,
    layers: [...chosen] });

  function viewBox() {
    const b = map.getBounds();
    bbox = [+b.getSouth().toFixed(6), +b.getWest().toFixed(6), +b.getNorth().toFixed(6), +b.getEast().toFixed(6)];
    if (!typed) setZooms();
    showBox();
  }
  function showBox() {
    shapes.clearLayers();
    if (bbox) L.rectangle([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { color: "#f59e0b", weight: 2, fillOpacity: 0.08, pane: "vectors", interactive: false }).addTo(shapes);
  }

  let first = null;
  const onRect = (e) => {
    if (!first) { first = e.latlng; return; }
    const a = first, b2 = e.latlng;
    bbox = [Math.min(a.lat, b2.lat), Math.min(a.lng, b2.lng), Math.max(a.lat, b2.lat), Math.max(a.lng, b2.lng)].map((v) => +v.toFixed(6));
    stopRect(); showBox(); estimate();
  };
  function startRect() { stopRect(); rect = true; first = null; view.setTool(true); map.on("click", onRect); view.toast(T("rect_hint")); }
  function stopRect() { if (rect) { map.off("click", onRect); view.setTool(false); rect = null; } }

  async function estimate() {
    if (!bbox || !chosen?.size) { est = null; render(); return null; }
    try { est = await api.post("/api/map/offline/estimate", spec("")); } catch (e) { est = { error: e.status ? e.message : t("map.no_reply") }; }
    render();
    return est;
  }

  async function start() {
    const name = inp.name.value.trim() || T("area");
    try { job = await api.post("/api/map/offline/start", spec(name)); watch(); } catch (e) { view.toast(T("failed", { error: e.status ? e.message : t("map.no_reply") })); }
    render();
  }

  function watch() {
    clearInterval(poll);
    poll = setInterval(async () => {
      job = (await api.get("/api/map/offline/status").catch(() => ({ job }))).job;      // no answer: the download still runs, asked again
      if (!job?.running) { clearInterval(poll); await refresh(); if (job && !job.cancelled) view.toast(T("done", { name: job.name, n: job.got })); }
      render();
    }, 1000);
  }

  async function refresh() {
    let bad = null;                           // what cannot be read stays as it was, and that is said once
    const read = (url, old) => api.get(url).catch((e) => { bad = e; return old; });
    offline = (await read("/api/map/network", { offline })).offline;
    cache = await read("/api/map/cache", cache);
    areas = (await read("/api/map/offline/areas", { areas })).areas || [];
    job = (await read("/api/map/offline/status", { job })).job;
    if (bad) say(bad);
    if (job?.running) watch();
    render();
  }

  function render() {
    if (panel.el.hidden) return;
    const b = panel.body, layers = layerChoices();
    chosen ??= new Set(layers.filter((l) => !l.noBulk).map((l) => l.id));
    const at = document.activeElement, focused = at?.id && b.contains(at) ? at.id : null;
    clear(b).append(
      h("label", { class: "m-row" }, h("input", { type: "checkbox", id: "m-off-network", checked: offline, onchange: async (e) => {
        try { offline = (await api.put("/api/map/network", { offline: e.target.checked })).offline; } catch (err) { e.target.checked = offline; say(err); return; }
        view.bus.emit("map:network", { offline });
        view.toast(offline ? T("now_offline") : T("now_online"));
        render();
      } }), " ", h("b", {}, T("offline_switch"))),
      h("small", { class: "muted" }, T("offline_note")),
      h("h4", {}, T("new_area")),
      h("label", {}, T("name"), inp.name),
      h("div", { class: "m-row" }, h("button", { type: "button", class: "m-btn", id: "m-off-view", onclick: () => { viewBox(); estimate(); } }, T("use_view")),
        h("button", { type: "button", class: `m-btn${rect ? " on" : ""}`, onclick: startRect }, T("draw_rect")),
        bbox ? h("small", { class: "muted" }, `${bbox.map((v) => v.toFixed(3)).join(", ")}`) : null),
      h("div", { class: "m-row" }, T("zoom_from"), inp.zmin,
        T("zoom_to"), inp.zmax),
      h("div", {}, layers.map((l) => h("label", { class: "menu-item" }, h("input", { type: "checkbox", disabled: !!l.noBulk, checked: chosen.has(l.id) && !l.noBulk,
        onchange: (e) => { if (e.target.checked) chosen.add(l.id); else chosen.delete(l.id); estimate(); } }), " ", l.name,
      l.noBulk ? h("small", { class: "muted" }, ` – ${T("no_bulk")}`) : null))),
      est ? h("p", { id: "m-off-estimate", class: est.too_many || est.error ? "muted" : "" }, est.error ? est.error
        : T(est.too_many ? "too_many" : "estimate", { n: est.tiles.toLocaleString("sl-SI"), max: est.max?.toLocaleString("sl-SI") })) : "",
      h("div", { class: "m-row" }, h("button", { type: "button", class: "m-btn primary", id: "m-off-start", disabled: !est || est.error || est.too_many || !est.tiles || job?.running || offline,
        onclick: start }, T("download")),
      job?.running ? h("button", { type: "button", class: "m-btn danger", onclick: () => api.post("/api/map/offline/cancel", {}).then(refresh).catch(say) }, T("cancel")) : null));
    if (job) {
      b.append(h("div", { id: "m-off-job" }, h("progress", { max: job.total || 1, value: job.done, style: "width:100%" }),
        h("small", { class: "muted" }, T(job.running ? "progress" : job.cancelled ? "cancelled" : "finished", { name: job.name, done: job.done, total: job.total, failed: job.failed }))));
    }
    b.append(h("h4", {}, T("areas")), areas.length ? h("ul", { class: "m-list", id: "m-off-areas" }, areas.map((a) => h("li", {},
      h("span", { class: "grow" }, `${a.name} `, h("small", { class: "muted" }, `${a.date || ""} · z ${a.zmin}–${a.zmax}${a.tiles != null ? ` · ${a.tiles}` : ""}${a.old ? ` · ${T("from_old")}` : ""}`)),
      h("button", { type: "button", title: T("show"), onclick: () => { bbox = a.bbox; showBox(); map.fitBounds([[a.bbox[0], a.bbox[1]], [a.bbox[2], a.bbox[3]]]); } }, "⌖")))) : h("small", { class: "muted" }, T("no_areas")));
    if (cache) {
      b.append(h("h4", {}, T("cache")), h("p", { class: "m-stat", id: "m-off-cache" }, T("cache_stats", {
        tiles: cache.tiles.files.toLocaleString("sl-SI"), size: mb(cache.tiles.bytes), max: mb(cache.tiles.max_bytes),
        off: cache.tiles.offline_files.toLocaleString("sl-SI"), offsize: mb(cache.tiles.offline_bytes), svc: mb(cache.services.bytes) })),
      h("div", { class: "m-row" }, h("button", { type: "button", class: "m-btn", onclick: async () => {
        if (!confirm(T("clear_q"))) return;
        await api.del("/api/map/cache").then(refresh).catch(say);
      } }, T("clear")), h("button", { type: "button", class: "m-btn danger", onclick: async () => {
        if (!confirm(T("clear_all_q"))) return;
        await api.del("/api/map/cache?offline=1").then(refresh).catch(say);
      } }, T("clear_all"))));
    }
    if (focused) b.querySelector(`#${focused}`)?.focus();
  }

  const origOpen = panel.open;
  panel.open = (arg) => { origOpen(arg); chosen = null; typed = false; setZooms(); if (!bbox) viewBox(); render(); refresh().then(estimate); };
  panel.estimate = estimate;
  return panel;
}
