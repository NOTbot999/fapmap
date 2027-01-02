// The window »Lidar« (key V), the mod mods/lidar-orodja:
// "Lastni lidar" (phase 11 piece 9): the user's own LAS / LAZ / GeoTIFF / ASC files are sent in 4 MB pieces
// (progress), processed on the server (0.5 m grid + overlay tiles, app/lidar/uploads.py) and listed with on/off (its
// heights win over the normal terrain while on; bus "lidar:uploads"), zoom, points in 3D (bus "lidar:points") and delete.
// "📥 Lidar 0,5 m (CLSS)" (phase 11 piece 10): the official lidar downloaded per area, see clss.js.
// Another mod can stand in the same window with a part of its own (lidarpart.js): it searches in the same area and the same lidar.
//
// Contract: createPanel(ctx) -> panel;
//   panel.upload(file, crs = "auto") sends one own lidar file (tests); panel.clss (clss.js); panel.part: the part of the other mod or null

import { h, clear } from "../shell/dom.js";
import { wgs84ToD96, d96ToWgs84 } from "../shared/coords.js";
import { makePanel } from "./panel.js";
import { createClss } from "./clss.js";
import { km2, MAX_KM2 } from "./clssarea.js";
import { joinPart } from "./lidarpart.js";

const MAX_SIDE = 3000;                  // the frame taken from the view; a drawn one may be as big as a download (clssarea.js MAX_KM2)
const num = (v, d = 1) => (v === undefined || v === null || v === "" ? "–" : Number(v).toLocaleString("sl-SI", { maximumFractionDigits: d }));

export function createPanel(ctx) {
  const { L, map, t, api, view, bus } = ctx;
  const T = (k, v) => t(`map.lidar.${k}`, v);
  const panel = makePanel({ id: "lidar", title: T("title"), onClose: () => { stopRect(); shapes.clearLayers(); clss?.show(false); } });
  const shapes = L.layerGroup().addTo(map);
  let area = null, rect = false, first = null, over = false;                 // over: the mod was switched off
  panel.part = null;
  let uploads = [], upLimits = {}, sending = null, upPoll = null, pointsOn = null;
  const fileIn = h("input", { type: "file", id: "m-own-file", accept: ".las,.laz,.tif,.tiff,.asc", style: "max-width:100%" });
  const ownBox = h("div");          // progress, drawn by itself: what is being typed elsewhere stays as it is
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
  const tooBig = () => { const [w, hh] = size(area), side = panel.part?.maxSide; return side ? w > side || hh > side : km2(area) > MAX_KM2; };
  function showArea() {
    shapes.clearLayers();
    if (!area) return;
    const a = d96ToWgs84(area.e0, area.n0), b = d96ToWgs84(area.e1, area.n1);
    const ok = !tooBig();
    L.rectangle([[a.lat, a.lon], [b.lat, b.lon]], { color: ok ? "#dc2626" : "#6b7280", weight: 2, dashArray: ok ? null : "6 4",
      fillOpacity: 0.05, pane: "vectors", interactive: false }).addTo(shapes);
  }
  const onRect = (e) => {
    const p = wgs84ToD96(e.latlng.lat, e.latlng.lng);
    if (!first) { first = p; return; }
    area = { e0: Math.round(Math.min(first.e, p.e)), n0: Math.round(Math.min(first.n, p.n)), e1: Math.round(Math.max(first.e, p.e)), n1: Math.round(Math.max(first.n, p.n)) };
    stopRect(); showArea(); render();
  };
  function startRect() { stopRect(); rect = true; first = null; view.setTool(true); map.on("click", onRect); view.toast(panel.part?.rectHint || T("rect_hint")); render(); }
  function stopRect() { if (rect) { map.off("click", onRect); view.setTool(false); rect = false; } }

  async function refresh() {
    await Promise.all([loadUploads(), panel.part?.refresh()]);
    render();
  }

  function fit(a) {
    const p = d96ToWgs84(a.e0, a.n0), q = d96ToWgs84(a.e1, a.n1);
    map.fitBounds([[p.lat, p.lon], [q.lat, q.lon]], { padding: [30, 30] });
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

  const clss = createClss(ctx, { pickedArea: () => (area ? { ...area } : null), fit: (a) => fit(a), half: () => panel.part?.half || null,
    overlayChanged: () => overlayChanged(), rerender: () => render() });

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
        ready && panel.part?.half ? h("div", { style: "width:100%" }, h("button", { type: "button", class: "m-btn m-own-search", disabled: panel.part.half.busy(),
          onclick: () => panel.part.half.own(u) }, panel.part.half.label)) : null,
        u.notes?.length ? h("small", { class: "muted", style: "width:100%" }, `⚠ ${u.notes.join(" ")}`) : null);
    })));
  }

  // ------------------------------------------------------------ panel
  function render() {
    if (panel.el.hidden) return;
    const b = panel.body, part = panel.part, scroll = panel.el.scrollTop;   // kept: progress re-renders often
    const [w, hh] = area ? size(area) : [0, 0], big = !!area && tooBig();
    // what was typed stays: the field itself goes over (a half-written number has no value to copy), with the cursor in it
    const typed = [...b.querySelectorAll("input")].filter((i) => i.id && ["text", "number"].includes(i.type) && (i.value !== i.defaultValue || i.validity?.badInput));
    const at = b.contains(document.activeElement) ? document.activeElement : null, caret = at?.type === "text" ? [at.selectionStart, at.selectionEnd] : null;
    const was = part?.keep?.(b);
    clear(b);
    if (part) part.top(b); else b.append(h("small", { class: "muted" }, T("intro")));
    b.append(
      h("div", { class: "m-row" },
        h("button", { type: "button", class: "m-btn", id: "m-lidar-view", onclick: () => { viewArea(); render(); } }, T("use_view")),
        h("button", { type: "button", class: `m-btn${rect ? " on" : ""}`, id: "m-lidar-rect", onclick: startRect }, T("draw_rect"))),
      area ? h("p", { id: "m-lidar-area", class: big ? "muted" : "" }, big && part ? part.tooBig(num(w / 1000, 2), num(hh / 1000, 2)) : T(big ? "too_big" : "area", { w: num(w / 1000, 2), h: num(hh / 1000, 2), max: MAX_KM2 })) : "");
    part?.middle(b, { area, big, was });
    ownSection(b);
    clss.render(b);
    part?.bottom(b);
    for (const i of typed) { const now = b.querySelector(`#${i.id}`); if (now && now.dataset.kind === i.dataset.kind) now.replaceWith(i); }      // a name typed for another kind of search does not go over
    const back = at?.id ? b.querySelector(`#${at.id}`) : null;
    back?.focus({ preventScroll: true });
    if (back && caret) back.setSelectionRange(...caret);
    panel.el.scrollTop = scroll;
  }

  // the part of another mod: it gets the area and the window, and draws itself when the window is drawn
  const leave = joinPart((make) => {
    panel.part?.stop();
    panel.part = make ? make({ el: panel.el, area: () => area, fit, render, open: () => view.openPanel("lidar") }) : null;
    if (area && panel.isOpen()) showArea();
    if (panel.isOpen()) { render(); panel.part?.refresh().then(render); }
  });

  const origOpen = panel.open;
  panel.open = (arg) => { origOpen(arg); if (!area) viewArea(); else showArea(); render(); refresh(); clss.show(true); clss.refresh(); };
  panel.upload = upload;
  panel.refresh = refresh;
  panel.clss = clss;
  panel.unsaved = () => (sending ? T("sending_unsaved") : "");
  panel.stop = () => { over = true; leave(); clearTimeout(upPoll); stopRect(); clss.stop(); };
  return panel;
}
