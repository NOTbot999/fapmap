// "📥 Lidar 0,5 m (CLSS)" in the lidar panel (phase 11 piece 10): the official Slovenian lidar (GURS, CC BY 4.0) for
// the current view or the drawn rectangle (at most 25 km² at once). First the plan (sheets, MB to download, already
// in the cache, room in the cache), then the download as a background job on the server with progress and stop.
// Downloaded areas are listed (zoom, download again, 0,5 m sinkhole search, delete); the downloaded sheets are drawn
// on the map while the panel is open; the cache size and its limit (GB) are shown and can be changed; the CLSS
// terrain can be switched off. Every change of the terrain is sent as bus "lidar:uploads" (Slovenija 3D reloads).
// Server: /api/lidar/clss/* (app/lidar/clss_api.py).
//
// Contract: createClss(ctx, host) -> { render(body), refresh(), show(on), download(area, opts) (tests) }
//   host: { pickedArea() -> drawn/picked area or null, fit(area), search({id, name, area}) -> job, jobRunning(),
//           overlayChanged(), rerender() }

import { h, clear } from "../shell/dom.js";
import { wgs84ToD96, d96ToWgs84 } from "../shared/coords.js";
import { failed } from "./panel.js";
import { fitArea, km2, searchArea, sizeText, MAX_KM2 } from "./clssarea.js";

const num = (v, d = 1) => (v === undefined || v === null || v === "" ? "–" : Number(v).toLocaleString("sl-SI", { maximumFractionDigits: d }));

export function createClss(ctx, host) {
  const { L, map, t, api, view } = ctx;
  const T = (k, v) => t(`map.lidar.clss_${k}`, v);
  const layer = L.layerGroup();
  let st = null, plan = null, planSpec = null, poll = null, shown = false, busy = false, ndmp = true;
  const jobBox = h("div");                   // the progress, drawn by itself: what is being typed in the panel stays as it is

  async function refresh() {
    st = await api.get("/api/lidar/clss").catch(() => st);
    if (st?.job?.running) watch();
    drawSheets();
    host.rerender();
  }

  function viewArea() {
    const b = map.getBounds();
    const sw = wgs84ToD96(b.getSouth(), b.getWest()), ne = wgs84ToD96(b.getNorth(), b.getEast());
    return fitArea({ e0: sw.e, n0: sw.n, e1: ne.e, n1: ne.n });
  }

  async function ask(source) {
    const area = source === "rect" ? host.pickedArea() : viewArea();
    if (!area) { view.toast(T("no_rect")); return; }
    if (km2(area) > MAX_KM2) { view.toast(T("too_big", { km2: num(km2(area), 1), max: MAX_KM2 })); return; }
    planSpec = { area, ndmp };
    busy = true; host.rerender();
    try { plan = (await api.post("/api/lidar/clss/plan", planSpec)).plan; }
    catch (e) { plan = null; view.toast(T("refused", { error: e.message })); }
    busy = false; host.rerender();
  }

  async function download(area = planSpec?.area, opts = {}) {
    if (!area) return null;
    const name = opts.name ?? panelName();
    try {
      const job = (await api.post("/api/lidar/clss/download", { area, ndmp: opts.ndmp ?? ndmp, name, ...(opts.id ? { id: opts.id } : {}) })).job;
      plan = null; planSpec = null;
      const typed = document.querySelector("#m-clss-name");
      if (typed && opts.name === undefined && panelName() === name) typed.value = "";       // used; a name typed meanwhile is of the next area
      st = { ...(st || {}), job };
      watch();
      host.rerender();
      return job;
    } catch (e) { view.toast(T("refused", { error: e.message })); return null; }
  }
  const panelName = () => document.querySelector("#m-clss-name")?.value.trim() || "";

  let over = false;                              // the mod was switched off
  function watch() {
    if (poll) return;
    const tick = async () => {
      const job = (await api.get("/api/lidar/clss/download").catch(() => ({ job: st?.job }))).job;
      st = { ...(st || {}), job };
      if (over) return;
      if (job?.running) { renderJob(); poll = setTimeout(tick, 1000); return; }
      poll = null;
      if (job?.error) view.toast(T("failed", { error: job.error }));
      else if (job?.cancelled) view.toast(T("stopped"));
      else if (job) view.toast(T("done", { name: job.name, n: job.fetched, skipped: job.skipped?.length || 0 }));
      host.overlayChanged();
      await refresh();
    };
    poll = setTimeout(tick, 1000);
  }

  async function patch(value) {
    const r = await fetch("/api/lidar/clss", { method: "PATCH", headers: { "X-FAP": "1", "Content-Type": "application/json" },
      body: JSON.stringify(value) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.statusText);
    st = { ...(st || {}), ...j };
    return j;
  }
  async function setCap() {
    const typed = document.querySelector("#m-clss-cap"), v = +String(typed?.value || "").replace(",", ".");
    try { await patch({ cap_gb: v }); if (typed) typed.defaultValue = typed.value; view.toast(T("cap_saved", { gb: num(v, 2) })); host.overlayChanged(); }
    catch (e) { view.toast(T("failed", { error: e.message })); }
    await refresh();
  }
  async function setEnabled(on) {
    try { await patch({ enabled: on }); } catch (e) { view.toast(T("failed", { error: e.message })); }
    host.overlayChanged();
    await refresh();
  }
  async function remove(a) {
    if (!confirm(T("delete_q", { name: a.name }))) return;
    await api.del(`/api/lidar/clss/areas/${a.id}`).catch((e) => view.toast(e.message));
    host.overlayChanged();
    await refresh();
  }
  function search(a) {
    return host.search({ id: a.id, name: T("search_name", { name: a.name }), area: searchArea(a.area, host.pickedArea()) });
  }

  // ------------------------------------------------------------ the downloaded sheets on the map
  function drawSheets() {
    layer.clearLayers();
    if (!shown || !st?.sheets) return;
    for (const [x, y, nd] of st.sheets) {
      const a = d96ToWgs84(x * 1000, y * 1000), b = d96ToWgs84(x * 1000 + 1000, y * 1000 + 1000);
      L.rectangle([[a.lat, a.lon], [b.lat, b.lon]], { color: nd ? "#059669" : "#0ea5e9", weight: 1, fillOpacity: 0.06,
        pane: "vectors", interactive: false }).addTo(layer);
    }
  }
  function show(on) {
    shown = on;
    if (on) { layer.addTo(map); drawSheets(); } else layer.remove();
  }

  // ------------------------------------------------------------ the section
  function renderJob() {
    const job = st?.job;
    clear(jobBox);
    if (!job) return;
    const pct = job.bytes_total ? Math.min(100, (100 * job.bytes) / job.bytes_total) : 0;
    jobBox.append(h("div", { id: "m-clss-job" },
      h("progress", { max: job.total || 1, value: job.done, style: "width:100%" }),
      h("small", { class: "muted" }, job.running
        ? T("progress", { name: job.name, done: job.done, total: job.total, mb: sizeText(job.bytes / 1048576),
          of: sizeText(job.bytes_total / 1048576), pct: num(pct, 0), phase: T(`phase_${job.phase}`) })
        : job.error ? T("failed", { error: job.error }) : job.cancelled ? T("stopped")
          : T("finished", { name: job.name, n: job.fetched, total: job.total, s: num(job.seconds, 0) })),
      job.running ? h("button", { type: "button", class: "m-btn danger", id: "m-clss-stop",
        onclick: () => api.post("/api/lidar/clss/download/cancel", {}).then(refresh).catch(failed(ctx)) }, T("stop")) : null));
  }

  function render(b) {
    const u = st?.usage || { used: 0, cap: 0 }, job = st?.job;
    const mb = (bytes) => sizeText((bytes || 0) / 1048576);
    b.append(h("h4", { id: "m-clss" }, T("title")),
      h("small", { class: "muted" }, T("intro", { max: MAX_KM2 })));
    if (st && st.index === false) { b.append(h("p", { class: "muted" }, T("no_index"))); return; }
    b.append(
      h("label", {}, T("name"), h("input", { type: "text", id: "m-clss-name", placeholder: T("name_hint") })),
      h("label", { class: "m-row" }, h("input", { type: "checkbox", id: "m-clss-ndmp", checked: ndmp,
        onchange: (e) => { ndmp = e.target.checked; plan = null; host.rerender(); } }), h("span", {}, T("ndmp"))),
      h("div", { class: "m-row" },
        h("button", { type: "button", class: "m-btn", id: "m-clss-view", disabled: busy || job?.running, onclick: () => ask("view") }, T("for_view")),
        h("button", { type: "button", class: "m-btn", id: "m-clss-rect", disabled: busy || job?.running || !host.pickedArea(),
          title: T("rect_hint"), onclick: () => ask("rect") }, T("for_rect"))));
    if (plan) {
      const p = plan;
      b.append(h("div", { id: "m-clss-plan", class: "m-clss-box" },
        h("div", {}, T("plan", { n: p.sheets, km2: num(p.km2, 2), cached: p.cached, missing: p.missing })),
        h("div", {}, T("plan_mb", { down: sizeText(p.download_mb), disk: sizeText(p.disk_mb) })),
        h("small", { class: "muted" }, T("plan_cache", { used: sizeText(p.used_mb), cap: sizeText(p.cap_mb) })),
        p.survey?.length ? h("small", { class: "muted", style: "display:block" }, T("survey", { dates: p.survey.join(", ") })) : null,
        p.fits ? null : h("p", { class: "m-clss-warn" }, T("over_cap")),
        h("div", { class: "m-row" },
          h("button", { type: "button", class: "m-btn primary", id: "m-clss-start", disabled: !p.fits || job?.running,
            onclick: () => download() }, p.missing ? T("start") : T("start_cached")),
          h("button", { type: "button", class: "m-btn", onclick: () => { plan = null; host.rerender(); } }, T("cancel")))));
    }
    b.append(jobBox);
    renderJob();
    const areas = st?.areas || [];
    b.append(h("div", { class: "m-row" }, h("b", {}, T("areas"))));
    if (!areas.length) b.append(h("small", { class: "muted" }, T("none")));
    else b.append(h("ul", { class: "m-list", id: "m-clss-list" }, areas.map((a) => {
      const full = a.cached >= a.count;
      return h("li", { "data-id": a.id, style: "flex-wrap:wrap" },
        h("span", { class: "grow", title: a.name }, `${a.name} `, h("small", { class: "muted" },
          T("area_info", { cached: a.cached, count: a.count, mb: sizeText(a.mb), date: (a.date || "").slice(0, 16) })
          + (a.cached_ndmp ? ` · ${T("with_ndmp")}` : ""))),
        h("button", { type: "button", title: T("zoom"), onclick: () => host.fit(a.area) }, "⌖"),
        full ? null : h("button", { type: "button", title: T("again"), disabled: job?.running,
          onclick: () => download(a.area, { name: a.name, id: a.id, ndmp: a.ndmp }) }, "⟳"),
        h("button", { type: "button", title: T("delete"), disabled: job?.running && job.area_id === a.id, onclick: () => remove(a) }, "🗑"),
        a.cached ? h("div", { style: "width:100%" }, h("button", { type: "button", class: "m-btn m-clss-search",
          disabled: host.jobRunning(), onclick: () => search(a) }, T("search"))) : null);
    })));
    b.append(
      h("div", { class: "m-row", id: "m-clss-usage" }, h("span", { style: "flex:1" },
        T("usage", { used: mb(u.used), cap: mb(u.cap), n: u.sheets ?? 0 }))),
      h("label", { class: "m-row" }, h("span", { style: "flex:1" }, T("cap")),
        h("input", { type: "number", id: "m-clss-cap", min: 0.05, step: 0.5, value: st?.cap_gb ?? 5, style: "width:70px" }),
        h("button", { type: "button", class: "m-btn", onclick: setCap }, T("cap_save"))),
      h("small", { class: "muted", style: "display:block" }, T("cap_note")),
      h("label", { class: "m-row" }, h("input", { type: "checkbox", id: "m-clss-on", checked: st?.enabled !== false,
        onchange: (e) => setEnabled(e.target.checked) }), h("span", {}, T("on"))),
      h("small", { class: "muted m-clss-attr", style: "display:block" }, st?.attribution || "Lidar: GURS, CLSS, CC BY 4.0"));
  }

  return { render, refresh, show, download, ask, stop: () => { over = true; clearTimeout(poll); } };
}
