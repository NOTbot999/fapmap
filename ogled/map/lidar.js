// Lidar tools (key V; phase 9): search for sinkholes (vrtače) and small steep pits (cave entrance candidates), or for
// possible man-made structures (kopišča, ploščadi, gomile, pravokotniki, obrisi; masks from OSM), in the 1 m lidar
// terrain over the visible area or a drawn rectangle (at most 3 × 3 km), as a background job with progress; saved
// results and the old Cave Mapper results (full build) are listed, shown as markers (red = pit, blue = sinkhole,
// violet = structure), exported as CSV / KML and deleted.
// Which results are shown is kept in /api/store/lidar/shown and sent as bus "lidar:changed" {shown}, so Slovenija 3D
// shows the same ones as labels. Server: /api/lidar/* (app/lidar/api.py).
// "Lastni lidar" (phase 11 piece 9): the user's own LAS / LAZ / GeoTIFF / ASC files are sent in 4 MB pieces
// (progress), processed on the server (0.5 m grid + overlay tiles, app/lidar/uploads.py) and listed with on/off (its
// heights win over the normal terrain while on; bus "lidar:uploads"), zoom, points in 3D (bus "lidar:points"),
// "Išči vrtače tukaj (0,5 m)" and delete.
// "📥 Lidar 0,5 m (CLSS)" (phase 11 piece 10): the official lidar downloaded per area, see clss.js.
//
// Contract: createPanel(ctx) -> panel; panel.search(area, kind = "vrtace" | "strukture") starts a search (tests);
//   panel.upload(file, crs = "auto") sends one own lidar file (tests); panel.shown -> Set of keys
//   keys: "u:<id>" saved result, "o:<id>" old result

import { h, clear } from "../shell/dom.js";
import { wgs84ToD96, d96ToWgs84 } from "../shared/coords.js";
import { has } from "../shared/texts.js";
import { makePanel, failed } from "./panel.js";
import { createPointLayer } from "./points.js";
import { createClss } from "./clss.js";
import { pointSource } from "../shared/sources.js";

const SHOWN_KEY = "/api/store/lidar/shown";
const MAX_SIDE = 3000;
const COLOURS = { jama: "#dc2626", vrtaca: "#2563eb", old: "#7c3aed" };
const PARAMS = { vrtace: ["min_depth", "min_area", "pit_depth", "pit_max_area"], strukture: ["max_rough"] };
const num = (v, d = 1) => (v === undefined || v === null || v === "" ? "–" : Number(v).toLocaleString("sl-SI", { maximumFractionDigits: d }));

export function createPanel(ctx) {
  const { L, map, t, api, view, bus } = ctx;
  const T = (k, v) => t(`map.lidar.${k}`, v);
  const panel = makePanel({ id: "lidar", title: T("title"), onClose: () => { stopRect(); shapes.clearLayers(); clss?.show(false); } });
  const shapes = L.layerGroup().addTo(map);
  const layers = new Map();               // key -> point layer
  let area = null, rect = false, first = null, poll = null, job = null, list = { results: [], old: [], defaults: {} };
  let kind = "vrtace", over = false;                 // over: the mod was switched off
  panel.shown = new Set();
  const names = new Map();            // key -> the name of a shown result
  let uploads = [], upLimits = {}, sending = null, upPoll = null, pointsOn = null;
  const fileIn = h("input", { type: "file", id: "m-own-file", accept: ".las,.laz,.tif,.tiff,.asc", style: "max-width:100%" });
  const jobBox = h("div"), ownBox = h("div");          // progress, drawn by itself: what is being typed elsewhere stays as it is
  const crsIn = h("select", { id: "m-own-crs" }, ["auto", "3794", "3912"].map((v) => h("option", { value: v }, T(`own_crs_${v}`))));

  // ------------------------------------------------------------ area
  const size = (a) => [a.e1 - a.e0, a.n1 - a.n0];
  function viewArea() {
    const b = map.getBounds(), c = wgs84ToD96(map.getCenter().lat, map.getCenter().lng);
    const sw = wgs84ToD96(b.getSouth(), b.getWest()), ne = wgs84ToD96(b.getNorth(), b.getEast());
    const half = MAX_SIDE / 2;                       // a bigger view: its middle 3 × 3 km
    area = { e0: Math.max(sw.e, c.e - half), n0: Math.max(sw.n, c.n - half), e1: Math.min(ne.e, c.e + half), n1: Math.min(ne.n, c.n + half) };
    for (const k of Object.keys(area)) area[k] = Math.round(area[k]);
    showArea();
  }
  function showArea() {
    shapes.clearLayers();
    if (!area) return;
    const a = d96ToWgs84(area.e0, area.n0), b = d96ToWgs84(area.e1, area.n1);
    const [w, hh] = size(area), ok = w <= MAX_SIDE && hh <= MAX_SIDE;
    L.rectangle([[a.lat, a.lon], [b.lat, b.lon]], { color: ok ? "#dc2626" : "#6b7280", weight: 2, dashArray: ok ? null : "6 4",
      fillOpacity: 0.05, pane: "vectors", interactive: false }).addTo(shapes);
  }
  const onRect = (e) => {
    const p = wgs84ToD96(e.latlng.lat, e.latlng.lng);
    if (!first) { first = p; return; }
    area = { e0: Math.round(Math.min(first.e, p.e)), n0: Math.round(Math.min(first.n, p.n)), e1: Math.round(Math.max(first.e, p.e)), n1: Math.round(Math.max(first.n, p.n)) };
    stopRect(); showArea(); render();
  };
  function startRect() { stopRect(); rect = true; first = null; view.setTool(true); map.on("click", onRect); view.toast(T("rect_hint")); render(); }
  function stopRect() { if (rect) { map.off("click", onRect); view.setTool(false); rect = false; } }

  // ------------------------------------------------------------ search job
  async function search(a = area, k = kind) {
    const name = panel.el.querySelector("#m-lidar-name")?.value.trim() || T(`default_name_${k}`);
    const params = {};
    for (const p of PARAMS[k]) {
      const v = panel.el.querySelector(`#m-lidar-${p}`)?.value;
      if (v !== undefined && v !== "") params[p] = +String(v).replace(",", ".");
    }
    try { job = (await api.post("/api/lidar/search", { name, kind: k, area: a, params })).job; watch(); }
    catch (e) { view.toast(T("failed", { error: e.message })); }
    render();
    return job;
  }
  function watch() {
    clearTimeout(poll);
    const tick = async () => {                       // one question at a time (a slow answer never overlaps the next)
      job = (await api.get("/api/lidar/search").catch(() => ({ job }))).job;      // no answer: the search still runs, asked again
      if (over) return;
      if (job?.running) { renderJob(); poll = setTimeout(tick, 700); return; }
      poll = null;
      if (job?.error) view.toast(T("failed", { error: job.error }));
      else if (job?.result && !job.cancelled) {
        view.toast(T("done", { name: job.name, n: job.found }));
        list = await api.get("/api/lidar/results").catch(() => list);
        if (!panel.shown.has(`u:${job.result}`)) await toggle(`u:${job.result}`, true);
      }
      render();
    };
    poll = setTimeout(tick, 700);
  }

  // ------------------------------------------------------------ shown results
  async function saveShown() {
    const shown = [...panel.shown];
    bus.emit("lidar:changed", { shown });
    await api.put(SHOWN_KEY, { shown }).catch(failed(ctx));
  }
  const url = (key) => (key.startsWith("o:") ? `/api/lidar/old/${key.slice(2)}` : `/api/lidar/results/${key.slice(2)}`);

  async function draw(key) {
    const doc = await api.get(url(key));
    const old = key.startsWith("o:"), struct = doc.kind === "strukture";
    const pts = (doc.candidates || []).map((c) => ({ ...c, lat: c.lat, lng: c.lon, r: c.kind === "jama" ? 5 : 4,
      fill: struct ? COLOURS.old : COLOURS[c.kind] || COLOURS.vrtaca, emoji: c.kind === "jama" ? "🕳" : struct ? "▦" : "◌",
      _doc: doc.name, _old: old, _struct: struct }));
    layers.get(key)?.remove();
    const layer = createPointLayer(L, pts, { pane: "vectors", clusterBelow: 12, clusterMin: 400, emoji: false,
      tooltip: (p) => `${p.id} · ${kindName(p.kind)}${p.depth !== undefined ? ` · ${num(p.depth, 2)} m` : p.L !== undefined ? ` · ${num(p.L)} × ${num(p.W)} m` : ""}`,
      onClick: (p) => popup(p) });
    layer.addTo(map);
    layers.set(key, layer);
    names.set(key, doc.name);
    return pts.length;
  }

  async function toggle(key, on) {
    if (on) {
      panel.shown.add(key);
      try { await draw(key); } catch (e) { panel.shown.delete(key); view.toast(T("failed", { error: e.message })); }
    } else {
      panel.shown.delete(key);
      layers.get(key)?.remove();
      layers.delete(key);
    }
    await saveShown();
    render();
  }

  // switched off or on in Slovenija 3D (lidar3d.js): the map follows; its own news says what it shows already
  bus.on("lidar:changed", async ({ shown = [] }) => {
    const off = [...panel.shown].filter((k) => !shown.includes(k)), on = shown.filter((k) => !panel.shown.has(k));
    if (!off.length && !on.length) return;
    for (const key of off) { panel.shown.delete(key); layers.get(key)?.remove(); layers.delete(key); }
    for (const key of on) { panel.shown.add(key); try { await draw(key); } catch { panel.shown.delete(key); } }
    render();
  });

  const kindName = (k) => (has(`map.lidar.kind_${k}`) ? T(`kind_${k}`) : k);
  function popup(p) {
    const rows = [h("div", { class: "muted" }, `${kindName(p.kind)} · ${p._doc}${p._old ? ` (${T("old")})` : ""}`)];
    const size = p.L !== undefined && p.L !== "" ? `${num(p.L)} × ${num(p.W)} m` : undefined;
    const kv = [["depth", p.depth, " m", 2], ["size", size, "", 0], ["area", p.area, " m²", 1], ["volume", p.volume, " m³", 1],
      ["wall", p.wall, "°", 1], ["edge", p.edge, "°", 1], ["zmin", p.zmin, " m", 1], ["zmid", p.zmid, " m", 1], ["height", p.height, " m", 2],
      ["landcover", p.landcover, "", 0], ["rough", p.rough, "", 3], ["score", p.score, "", 3]]
      .filter(([, v]) => v !== undefined && v !== null && v !== "");
    rows.push(h("dl", { class: "m-kv" }, kv.map(([k, v, u, d]) => [h("dt", {}, T(`f_${k}`)), h("dd", {}, typeof v === "number" ? `${num(v, d)}${u}` : String(v))])));
    rows.push(h("div", { class: "m-pop-coords" }, `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)} · D96/TM E ${Number(p.e).toFixed(0)} N ${Number(p.n).toFixed(0)}`));
    rows.push(h("div", { class: "m-pop-btns" },
      h("button", { type: "button", class: "m-btn", onclick: () => bus.emit("view:open", { view: "3d", at: { e: +p.e, n: +p.n } }) }, t("map.ctx.here3d")),
      h("button", { type: "button", class: "m-btn", onclick: (ev) => view.copy(`${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`, ev.target) }, t("map.copy"))));
    ctx.popup([p.lat, p.lon], h("div", { class: "m-pop", id: "m-lidar-pop" }, h("b", {}, p.id), ...rows));
  }

  async function refresh() {
    list = await api.get("/api/lidar/results").catch(() => list);
    job = (await api.get("/api/lidar/search").catch(() => ({ job }))).job;
    await loadUploads();
    if (job?.running && !poll) watch();
    render();
  }

  function fit(a) {
    const p = d96ToWgs84(a.e0, a.n0), q = d96ToWgs84(a.e1, a.n1);
    map.fitBounds([[p.lat, p.lon], [q.lat, q.lon]], { padding: [30, 30] });
  }

  async function remove(r) {
    if (!confirm(T("delete_q", { name: r.name }))) return;
    await toggle(`u:${r.id}`, false);
    await api.del(`/api/lidar/results/${r.id}`).catch((e) => view.toast(e.message));
    refresh();
  }

  // ------------------------------------------------------------ own lidar files
  async function loadUploads() {
    const r = await api.get("/api/lidar/uploads").catch(() => null);
    if (r) { uploads = r.uploads || []; upLimits = r.limits || {}; }
    if (uploads.some((u) => u.state === "processing")) watchUploads();
  }
  const overlayChanged = () => bus.emit("lidar:uploads", { version: Date.now() });

  async function upload(file, crs = crsIn.value) {
    if (!file) { view.toast(T("own_pick")); return null; }
    const PIECE = 4 * 1024 * 1024;
    sending = { name: file.name, sent: 0, size: file.size };
    render();
    let up = null;
    try {
      up = (await api.post("/api/lidar/uploads", { name: file.name, size: file.size, crs })).upload;
      for (let off = 0; off < file.size; off += PIECE) {
        const r = await fetch(`/api/lidar/uploads/${up.id}/data?offset=${off}`, { method: "PUT",
          headers: { "X-FAP": "1", "Content-Type": "application/octet-stream" }, body: file.slice(off, off + PIECE) });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
        sending.sent = Math.min(file.size, off + PIECE);
        renderOwn();
      }
      up = (await api.post(`/api/lidar/uploads/${up.id}/finish`, {})).upload;
      fileIn.value = "";
    } catch (e) {
      view.toast(T("own_failed", { error: e.message }));
      if (up?.id) await api.del(`/api/lidar/uploads/${up.id}`).catch(() => {});
      up = null;
    }
    sending = null;
    await loadUploads();
    render();
    return up;
  }

  function watchUploads() {
    if (upPoll) return;
    const tick = async () => {
      const before = new Map(uploads.map((u) => [u.id, u.state]));
      const r = await api.get("/api/lidar/uploads").catch(() => null);
      if (over) return;
      if (r) uploads = r.uploads || [];
      const done = uploads.filter((u) => before.get(u.id) === "processing" && u.state !== "processing");
      for (const u of done) view.toast(u.state === "ready" ? T("own_ready", { name: u.name }) : T("own_failed", { error: u.error }));
      if (done.some((u) => u.state === "ready" && u.enabled)) overlayChanged();
      renderOwn();
      upPoll = uploads.some((u) => u.state === "processing") ? setTimeout(tick, 800) : null;
    };
    upPoll = setTimeout(tick, 800);
  }

  async function setEnabled(u, on) {
    try { await patch(u.id, { enabled: on }); }
    catch (e) { view.toast(T("own_failed", { error: e.message })); }
    await loadUploads();
    overlayChanged();
    render();
  }
  async function patch(id, value) {
    const r = await fetch(`/api/lidar/uploads/${id}`, { method: "PATCH", headers: { "X-FAP": "1", "Content-Type": "application/json" },
      body: JSON.stringify(value) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.statusText);
    return j;
  }

  async function removeUpload(u) {
    if (!confirm(T("own_delete_q", { name: u.name }))) return;
    if (pointsOn === u.id) showPoints(u, false);
    await api.del(`/api/lidar/uploads/${u.id}`).catch((e) => view.toast(e.message));
    await loadUploads();
    if (u.state === "ready" && u.enabled) overlayChanged();
    render();
  }

  function showPoints(u, on = pointsOn !== u.id) {
    pointsOn = on ? u.id : null;
    bus.emit("lidar:points", { id: u.id, name: u.name, center: u.center, on });
    if (on) bus.emit("view:open", { view: "3d", at: { e: u.center.e, n: u.center.n } });
    render();
  }

  function zoomUpload(u) {
    fit(u.bounds);
    area = { e0: Math.ceil(u.bounds.e0), n0: Math.ceil(u.bounds.n0), e1: Math.floor(u.bounds.e1), n1: Math.floor(u.bounds.n1) };
    showArea();
    render();
  }

  async function searchUpload(u) {
    return searchHalf({ id: u.id, name: T("own_search_name", { name: u.name }) });
  }
  // the 0.5 m sinkhole search on an own upload or a downloaded CLSS area (area: its part to search)
  async function searchHalf({ id, name, area: part }) {
    const params = {};
    for (const p of PARAMS.vrtace) {
      const v = panel.el.querySelector(`#m-lidar-${p}`)?.value;
      if (v !== undefined && v !== "") params[p] = +String(v).replace(",", ".");
    }
    try {
      job = (await api.post("/api/lidar/search", { name, kind: "vrtace", upload: id, params, ...(part ? { area: part } : {}) })).job;
      watch();
    } catch (e) { view.toast(T("failed", { error: e.message })); }
    render();
    return job;
  }
  const clss = createClss(ctx, { pickedArea: () => (area ? { ...area } : null), fit: (a) => fit(a), search: searchHalf,
    jobRunning: () => !!job?.running, overlayChanged: () => overlayChanged(), rerender: () => render() });

  function ownSection(b) {
    b.append(h("h4", {}, T("own_title")),
      h("small", { class: "muted" }, T("own_intro", { mb: upLimits.file_mb ?? 400, km: num((upLimits.side_m ?? 2000) / 1000, 1) })),
      h("div", { class: "m-row" }, fileIn),
      h("label", { class: "m-row" }, h("span", { style: "flex:1" }, T("own_crs")), crsIn),
      h("div", { class: "m-row" }, h("button", { type: "button", class: "m-btn", id: "m-own-upload", disabled: !!sending,
        onclick: () => upload(fileIn.files?.[0]) }, T("own_upload"))), ownBox);
    renderOwn();
  }
  function renderOwn() {
    const mb = (n) => num(n / 1048576, 1), b = clear(ownBox);
    if (sending) {
      b.append(h("div", { id: "m-own-sending" }, h("progress", { max: sending.size || 1, value: sending.sent, style: "width:100%" }),
        h("small", { class: "muted" }, T("own_sending", { name: sending.name, sent: mb(sending.sent), size: mb(sending.size) }))));
    }
    if (!uploads.length) { b.append(h("small", { class: "muted" }, T("own_none"))); return; }
    b.append(h("ul", { class: "m-list m-own-list", id: "m-own-list" }, uploads.map((u) => {
      const ready = u.state === "ready";
      const info = ready
        ? T("own_info", { crs: u.crs, n: num(u.points, 0), d: u.density !== null && u.density !== undefined ? num(u.density, 1) : "–",
          res: u.source_res ? `${num(u.source_res, 2)} m` : T("own_points"), date: (u.processed || u.date || "").slice(0, 16) })
          + (u.classified === false ? ` · ${T("own_unclassified")}` : "")
        : u.state === "processing" ? T("own_processing", { p: num((u.progress || 0) * 100, 0), phase: u.phase || "" })
          : u.state === "uploading" ? T("own_incomplete") : T("own_error", { error: u.error || "?" });
      return h("li", { "data-id": u.id, style: "flex-wrap:wrap" },
        h("input", { type: "checkbox", checked: ready && u.enabled, disabled: !ready, title: T("own_on"), onchange: (e) => setEnabled(u, e.target.checked) }),
        h("span", { class: "grow", title: [u.file, ...(u.notes || [])].join("\n") }, `${u.name} `, h("small", { class: "muted" }, info)),
        ready ? h("button", { type: "button", title: T("zoom"), onclick: () => zoomUpload(u) }, "⌖") : null,
        ready ? h("button", { type: "button", title: T("own_points3d"), class: pointsOn === u.id ? "on" : "", onclick: () => showPoints(u) }, "☁") : null,
        h("button", { type: "button", title: T("delete"), disabled: u.state === "processing", onclick: () => removeUpload(u) }, "🗑"),
        u.state === "processing" ? h("progress", { max: 1, value: u.progress || 0, style: "width:100%" }) : null,
        ready ? h("div", { style: "width:100%" }, h("button", { type: "button", class: "m-btn m-own-search", disabled: !!job?.running,
          onclick: () => searchUpload(u) }, T("own_search"))) : null,
        u.notes?.length ? h("small", { class: "muted", style: "width:100%" }, `⚠ ${u.notes.join(" ")}`) : null);
    })));
  }

  function renderJob() {
    clear(jobBox);
    if (!job) return;
    jobBox.append(h("div", { id: "m-lidar-job" }, h("progress", { max: job.total || 1, value: job.done, style: "width:100%" }),
      h("small", { class: "muted" }, job.error ? T("failed", { error: job.error })
        : T(job.running ? (job.phase === "masks" ? "progress_masks" : "progress") : job.cancelled ? "cancelled" : "finished",
          { name: job.name, done: job.done, total: job.total, n: job.found, s: num(job.seconds, 0) }))));
  }

  // ------------------------------------------------------------ panel
  function render() {
    if (panel.el.hidden) return;
    const b = panel.body, d = list.defaults || {}, scroll = panel.el.scrollTop;   // kept: progress re-renders often
    const [w, hh] = area ? size(area) : [0, 0], tooBig = w > MAX_SIDE || hh > MAX_SIDE;
    const sd = list.struct_defaults || {};
    const field = (k, label, def = d) => h("label", { class: "m-row" }, h("span", { style: "flex:1" }, label),
      h("input", { type: "number", id: `m-lidar-${k}`, step: "any", min: 0, value: def[k] ?? "", style: "width:70px" }));
    // what was typed stays: the field itself goes over (a half-written number has no value to copy), with the cursor in it
    const typed = [...b.querySelectorAll("input")].filter((i) => i.id && ["text", "number"].includes(i.type) && (i.value !== i.defaultValue || i.validity?.badInput));
    const at = b.contains(document.activeElement) ? document.activeElement : null, caret = at?.type === "text" ? [at.selectionStart, at.selectionEnd] : null;
    const more = b.querySelector("details")?.open;
    const prevKind = b.dataset.kind;
    b.dataset.kind = kind;
    const pick = (k) => h("label", { class: "m-row" }, h("input", { type: "radio", name: "m-lidar-kind", id: `m-lidar-kind-${k}`,
      value: k, checked: kind === k, onchange: () => { kind = k; render(); } }), h("span", {}, T(`what_${k}`)));
    clear(b).append(
      h("small", { class: "muted" }, T(kind === "strukture" ? "intro_strukture" : "intro")),
      h("div", { id: "m-lidar-kind" }, pick("vrtace"), pick("strukture")),
      h("label", {}, T("name"), h("input", { type: "text", id: "m-lidar-name", value: T(`default_name_${kind}`) })),
      h("div", { class: "m-row" },
        h("button", { type: "button", class: "m-btn", id: "m-lidar-view", onclick: () => { viewArea(); render(); } }, T("use_view")),
        h("button", { type: "button", class: `m-btn${rect ? " on" : ""}`, id: "m-lidar-rect", onclick: startRect }, T("draw_rect"))),
      area ? h("p", { id: "m-lidar-area", class: tooBig ? "muted" : "" }, T(tooBig ? "too_big" : "area", { w: num(w / 1000, 2), h: num(hh / 1000, 2) })) : "",
      kind === "strukture"
        ? h("details", { open: more }, h("summary", {}, T("params")), field("max_rough", T("p_max_rough"), sd),
          h("small", { class: "muted" }, T("params_note_strukture")))
        : h("details", { open: more }, h("summary", {}, T("params")),
          field("min_depth", T("p_min_depth")), field("min_area", T("p_min_area")),
          field("pit_depth", T("p_pit_depth")), field("pit_max_area", T("p_pit_max_area")),
          h("small", { class: "muted" }, T("params_note"))),
      h("div", { class: "m-row" },
        h("button", { type: "button", class: "m-btn primary", id: "m-lidar-start", disabled: !area || tooBig || job?.running, onclick: () => search() }, T("start")),
        job?.running ? h("button", { type: "button", class: "m-btn danger", id: "m-lidar-cancel",
          onclick: () => api.post("/api/lidar/search/cancel", {}).then(refresh).catch(failed(ctx)) }, T("cancel")) : null));
    b.append(jobBox);
    renderJob();
    ownSection(b);
    clss.render(b);
    const item = (key, label, sub, btns) => h("li", {},
      h("input", { type: "checkbox", checked: panel.shown.has(key), title: T("show"), onchange: (e) => toggle(key, e.target.checked) }),
      h("span", { class: "grow", title: label }, `${label} `, h("small", { class: "muted" }, sub)), ...btns);
    const exp = (base, id) => ["csv", "kml"].map((to) => h("a", { href: `${base}/${id}/export?to=${to}`, download: `${id}.${to}`,
      class: "m-lidar-dl", title: T(`export_${to}`) }, to.toUpperCase()));
    b.append(h("h4", {}, T("results")), list.results.length ? h("ul", { class: "m-list", id: "m-lidar-results" }, list.results.map((r) =>
      item(`u:${r.id}`, r.name, T(r.kind === "strukture" ? "summary_strukture" : "summary", { date: (r.date || "").slice(0, 16), n: r.count, j: r.jame })
        + (r.spacing === 0.5 ? ` · ${T("own_half")}` : "") + (r.notes?.length ? ` · ⚠ ${r.notes.join(" ")}` : ""), [
        h("button", { type: "button", title: T("zoom"), onclick: () => fit(r.area) }, "⌖"), ...exp("/api/lidar/results", r.id),
        h("button", { type: "button", title: T("delete"), onclick: () => remove(r) }, "🗑")]))) : h("small", { class: "muted" }, T("no_results")));
    if (list.old?.length) {
      b.append(h("h4", {}, T("old_results")), h("small", { class: "muted" }, T("old_note")),
        h("ul", { class: "m-list", id: "m-lidar-old" }, list.old.map((o) =>
          item(`o:${o.id}`, `${o.name} – ${T(`old_${o.kind}`)}`, T("count", { n: o.count }), exp("/api/lidar/old", o.id)))));
    }
    const pits = !!pointSource("caves");          // possible cave entrances only with the mod Jame (docs/EXTENSIONS.md)
    b.append(h("p", { class: "muted m-lidar-legend" }, pits ? h("span", { style: `color:${COLOURS.jama}` }, "● ") : "", pits ? T("kind_jama") : "", "  ",
      h("span", { style: `color:${COLOURS.vrtaca}` }, "● "), T("kind_vrtaca"), "  ", h("span", { style: `color:${COLOURS.old}` }, "● "), T("legend_old")));
    for (const i of typed) if (i.id !== "m-lidar-name" || prevKind === kind) b.querySelector(`#${i.id}`)?.replaceWith(i);      // the name only for the same kind
    const back = at?.id ? b.querySelector(`#${at.id}`) : null;
    back?.focus({ preventScroll: true });
    if (back && caret) back.setSelectionRange(...caret);
    panel.el.scrollTop = scroll;
  }

  // shown results come back on start (before the panel is opened)
  api.get(SHOWN_KEY).then(async (s) => {
    for (const key of s?.shown || []) {
      panel.shown.add(key);
      try { await draw(key); } catch { panel.shown.delete(key); }
    }
    if (panel.shown.size) view.legend?.changed();
  }).catch(() => {});

  const origOpen = panel.open;
  panel.open = (arg) => { origOpen(arg); if (!area) viewArea(); else showArea(); render(); refresh(); clss.show(true); clss.refresh(); };
  panel.search = search;
  panel.upload = upload;
  panel.refresh = refresh;
  panel.toggle = toggle;
  panel.onMap = () => [...layers.keys()].map((key) => ({ key, name: names.get(key) || key }));      // for 📋 Vklopljeno (view.js)
  panel.clss = clss;
  panel.unsaved = () => (sending ? T("sending_unsaved") : "");
  panel.stop = () => { over = true; clearTimeout(poll); clearTimeout(upPoll); stopRect(); clss.stop(); bus.emit("lidar:changed", { shown: [] }); };      // the saved list of shown results stays
  return panel;
}
