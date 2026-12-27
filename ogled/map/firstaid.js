// "⛑ Prva pomoč" on the map (user wish I-2): first-aid kits, AED defibrillators, first-aid posts, hospitals and doctors
// from OpenStreetMap (server app/map/firstaid.py: Overpass per 0.2° block, cached 30 days), and a panel that lists the
// nearest ones to a point (the user's position, a map click, the right-click point, a marker such as a cave).
//   the layer   POI category "firstaid" (source "firstaid", Markerji menu): from zoom MIN_ZOOM the blocks of the view
//               are asked one at a time, nearest to the middle first; own icons (green cross = kit, heart with a bolt
//               = AED, white cross on teal = first-aid post, H = hospital, Dr = doctors)
//   the panel   rail button ⛑ and the right-click menu "⛑ Najbližja prva pomoč": the nearest 5 with distance and
//               direction; a click zooms to one and opens its popup, 🧭 opens the route (Navigacija) to it
//   empty map   "🗺 Samo prva pomoč (prazna karta)" in the panel (user decision I-2b): every other layer leaves the map
//               for a while (view.soloOn, solo.js; the shared state is not changed, so a reload shows the normal map),
//               a plain light background with the state border and municipality borders (the app's GURS layers, greyed)
//               and only first aid: kits, AED, posts (+ hospitals and doctors with the "Tudi …" switch), from zoom
//               ONLY_MIN_ZOOM, the panel's search point and the user's position; a legend with a way back. Closing the
//               panel keeps it (the legend's button or Esc leaves)
//
// Contract:
//   createFirstAidLayer(ctx, category, {minZoom = MIN_ZOOM, kinds = all, zoomToast = true}) -> Leaflet layer (the
//               canvas point layer, loads blocks while on the map); layer.setKinds([kind]) shows only these
//   createPanel(ctx) -> panel; panel.open({from: [lat, lon], label?} | {here: true} | undefined); panel.result;
//               panel.only {on, set(true|false)} (the empty map)
//   sprite(kind, R, dpr) -> canvas icon; showFirstAidPopup(ctx, point)

import { h, clear } from "../shell/dom.js";
import { makePanel } from "./panel.js";
import { createPointLayer } from "./points.js";
import { KINDS, NEAR_KINDS, ALL_KINDS, ONLY_MIN_ZOOM, shownKinds, blocksIn, blockBbox, fmtDist, arrow, DIR_WORDS, detailRows, osmUrl, title, accessText, whereText } from "./firstaidinfo.js";

const MIN_ZOOM = 12;
const MAX_BLOCKS_PER_VIEW = 12;
const MEM_BLOCKS = 60;
const RETRY_MS = 60000;
const AUTO_ROUNDS = 4;
const NOTE = "Podatke vpisujejo prostovoljci v OpenStreetMap – kovček morda ni vpisan ali ni več tam. Pri nesreči kliči 112.";
const SOURCE = "Vir: OpenStreetMap (ODbL)";

// ------------------------------------------------------------------ icons
const sprites = new Map();

export function sprite(kind, R, dpr) {
  const key = `${kind}|${R}|${dpr}`;
  let c = sprites.get(key);
  if (c) return c;
  const S = Math.ceil((R + 3) * 2), m = S / 2, col = KINDS[kind]?.fill || "#16a34a";
  c = document.createElement("canvas");
  c.width = c.height = S * dpr;
  const x = c.getContext("2d");
  x.scale(dpr, dpr);
  x.shadowColor = "rgba(0,0,0,.35)"; x.shadowBlur = 3; x.shadowOffsetY = 1;
  if (kind === "hospital") {
    const a = R * 0.95;
    x.beginPath(); x.roundRect(m - a, m - a, 2 * a, 2 * a, R * 0.3); x.fillStyle = col; x.fill();
  } else {
    x.beginPath(); x.arc(m, m, R, 0, Math.PI * 2);
    x.fillStyle = kind === "post" ? col : "#ffffff"; x.fill();
  }
  x.shadowColor = "transparent";
  if (kind !== "hospital") { x.lineWidth = Math.max(2, R / 5); x.strokeStyle = col; x.stroke(); }
  const cross = (fill) => {
    const w = R * 0.42, l = R * 1.3;
    x.fillStyle = fill;
    x.fillRect(m - w / 2, m - l / 2, w, l);
    x.fillRect(m - l / 2, m - w / 2, l, w);
  };
  if (kind === "kit") cross(col);
  else if (kind === "post") cross("#ffffff");
  else if (kind === "aed") {
    const k = R * 0.62;
    x.beginPath();
    x.moveTo(m, m + k * 1.0);
    x.bezierCurveTo(m - k * 1.7, m - k * 0.1, m - k * 0.75, m - k * 1.3, m, m - k * 0.45);
    x.bezierCurveTo(m + k * 0.75, m - k * 1.3, m + k * 1.7, m - k * 0.1, m, m + k * 1.0);
    x.fillStyle = col; x.fill();
    x.beginPath();
    for (const [a, b] of [[0.18, -0.8], [-0.32, 0.08], [-0.02, 0.08], [-0.16, 0.72], [0.34, -0.14], [0.04, -0.14]]) x.lineTo(m + a * k, m + b * k);
    x.closePath(); x.fillStyle = "#ffffff"; x.fill();
  } else {
    x.fillStyle = kind === "hospital" ? "#ffffff" : col;
    x.font = `700 ${Math.round(R * (kind === "hospital" ? 1.25 : 0.95))}px system-ui, sans-serif`;
    x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(KINDS[kind]?.glyph || "+", m, m + R * 0.06);
  }
  c._s = S;
  sprites.set(key, c);
  return c;
}

function icon(kind, size = 18) {
  const c = sprite(kind, 12, 2);
  return h("img", { src: c.toDataURL(), width: size, height: size, alt: KINDS[kind]?.label || "", class: "m-fa-ico" });
}

// ------------------------------------------------------------------ popup
export function showFirstAidPopup(ctx, p) {
  const { t, view } = ctx;
  const T = (k, v) => t(`map.firstaid.${k}`, v);
  const rows = detailRows(p);
  const url = osmUrl(p.id);
  ctx.popup([p.lat, p.lon ?? p.lng], h("div", { class: "m-pop", id: "m-fa-pop" },
    h("div", { class: "m-fa-head" }, icon(p.kind, 22), h("b", {}, title(p))),
    p.dist_m != null ? h("div", { class: "muted" }, `${fmtDist(p.dist_m)} ${arrow(p.bearing)} ${DIR_WORDS[p.dir] || ""}`) : null,
    h("dl", { class: "m-kv" }, rows.map(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
    h("div", { class: "m-pop-info" }, SOURCE, url ? [" · ", h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, T("osm_link"))] : null),
    h("div", { class: "m-pop-btns" },
      h("button", { type: "button", class: "m-btn", onclick: () => view.openPanel("firstaid", { from: [p.lat, p.lon ?? p.lng], label: title(p) }) }, T("nearest_here")),
      h("button", { type: "button", class: "m-btn", onclick: () => view.openPanel("route", { to: [p.lat, p.lon ?? p.lng] }) }, `🧭 ${t("map.ctx.route_to")}`))));
}

// ------------------------------------------------------------------ the layer
export function createFirstAidLayer(ctx, category, { minZoom = MIN_ZOOM, kinds = null, zoomToast = true } = {}) {
  const { L, map, api, t } = ctx;
  let show = kinds ? new Set(kinds) : null;     // null: every kind
  const T = (k, v) => t(`map.firstaid.${k}`, v);
  const blocks = new Map();                  // "bx,by" -> points ([] while loading is not stored)
  const failedAt = new Map();                // "bx,by" -> time of the last failure
  let busy = false, again = false, told = { zoom: false, missing: false, stale: false };
  const toPt = (p) => ({ ...p, lng: p.lon, fill: KINDS[p.kind]?.fill || category.colour, r: 5,
    emoji: KINDS[p.kind]?.glyph || "+", sprite: (R, dpr) => sprite(p.kind, R, dpr) });
  const layer = createPointLayer(L, [], { pane: "vectors", clusterBelow: 0, clusterMin: 1e9,
    tooltip: (p) => `${title(p)} · ${KINDS[p.kind]?.label || ""}`, onClick: (p) => showFirstAidPopup(ctx, p) });

  const redraw = () => {
    const seen = new Set(), pts = [];
    for (const list of blocks.values()) for (const p of list) {
      if (!seen.has(p.id) && (!show || show.has(p.kind))) { seen.add(p.id); pts.push(toPt(p)); }
    }
    layer.setPoints(pts);
  };
  layer.setKinds = (list) => { show = list ? new Set(list) : null; redraw(); };

  async function refresh() {
    if (busy) { again = true; return; }
    if (!layer._map) return;
    if (map.getZoom() < minZoom) {
      if (!told.zoom && zoomToast) { told.zoom = true; ctx.toast(T("zoom_in", { z: minZoom })); }
      return;
    }
    busy = true;
    try {
      const b = map.getBounds().pad(0.15), c = map.getCenter(), now = performance.now();
      const todo = blocksIn(b.getWest(), b.getSouth(), b.getEast(), b.getNorth())
        .map(([x, y]) => ({ key: `${x},${y}`, x, y, d: Math.hypot((x + 0.5) / 5 - c.lng, (y + 0.5) / 5 - c.lat) }))
        .sort((a, q) => a.d - q.d).slice(0, MAX_BLOCKS_PER_VIEW)
        .filter((k) => (!blocks.has(k.key) || failedAt.has(k.key)) && !(now - (failedAt.get(k.key) || -1e9) < RETRY_MS));
      for (const k of todo) {
        if (!layer._map || map.getZoom() < minZoom) break;
        try {
          const doc = await api.bg(`/api/map/firstaid/points?bbox=${blockBbox(k.x, k.y)}&kinds=${ALL_KINDS}`, { priority: 2, group: "map" });
          if (doc.missing) {
            failedAt.set(k.key, performance.now());
            if (!told.missing) { told.missing = true; ctx.toast(T(doc.points.length ? "may_miss" : "osm_down")); }
            if (doc.points.length) { blocks.set(k.key, doc.points); redraw(); }          // a part is better than nothing; asked again
            continue;
          }
          if (doc.stale && !told.stale) { told.stale = true; ctx.toast(T("stale")); }
          failedAt.delete(k.key); blocks.delete(k.key);
          blocks.set(k.key, doc.points);
          while (blocks.size > MEM_BLOCKS) blocks.delete(blocks.keys().next().value);
          redraw();
        } catch {
          failedAt.set(k.key, performance.now());
          if (!told.missing) { told.missing = true; ctx.toast(T("osm_down")); }
        }
      }
    } finally {
      busy = false;
    }
    if (again) { again = false; refresh(); }
  }

  const onMove = () => refresh();
  layer.on("add", () => { map.on("moveend", onMove); refresh(); });
  layer.on("remove", () => { map.off("moveend", onMove); });
  return layer;
}

// ------------------------------------------------------------------ the empty map ("🗺 Samo prva pomoč")
// keep() -> the panel's own layers that stay (the search point); onChange() after on / off
function createOnlyView(ctx, { keep, onChange }) {
  const { L, map, t, view } = ctx;
  const T = (k, v) => t(`map.firstaid.${k}`, v);
  let group = null, fa = null, legend = null, all = false;

  // the state border and the municipality borders from the app's own layers (GURS, through the tile cache), greyed
  const lines = () => [["gurs_drzavna_meja", 0.5], ["rpe_obcine", 0.28]].map(([id, opacity], i) => {
    const cfg = view.layers.cfg(id) || view.layers.support.find((x) => x.id === id);
    if (!cfg) return null;
    const l = view.layers.make(cfg, opacity, "overlays", 2 + i);
    if (l.options) l.options.className = `${l.options.className || ""} m-solo-line`.trim();
    return l;
  }).filter(Boolean);

  function drawLegend() {
    if (!legend) return;
    clear(legend).append(...[
      h("b", {}, `🗺 ${T("solo_title")}`),
      h("ul", { class: "m-fa-legend-list" },
        shownKinds(all).map((k) => h("li", {}, icon(k), h("span", {}, KINDS[k].label))),
        h("li", {}, h("span", { class: "m-fa-key m-fa-key-from" }), h("span", {}, T("solo_from"))),
        h("li", {}, h("span", { class: "m-fa-key m-fa-key-me" }), h("span", {}, T("solo_me"))),
        h("li", {}, h("span", { class: "m-fa-key m-fa-key-line" }), h("span", {}, T("solo_lines")))),
      map.getZoom() < ONLY_MIN_ZOOM ? h("p", { class: "m-fa-legend-zoom", id: "m-fa-legend-zoom" }, T("solo_zoom", { z: ONLY_MIN_ZOOM })) : null,
      h("p", { class: "muted m-fa-src" }, SOURCE, " · ", T("solo_112")),
      h("button", { type: "button", class: "m-btn primary", id: "m-fa-only-off", onclick: () => set(false) }, T("solo_off")),
    ].filter(Boolean));
  }

  function set(on) {
    on = !!on;
    if (on === !!group) return;
    if (on) {
      view.soloOn([...keep(), view.locMarker].filter(Boolean), () => set(false));
      fa = createFirstAidLayer(ctx, view.markers.cats.get("firstaid") || { colour: KINDS.kit.fill },
        { minZoom: ONLY_MIN_ZOOM, kinds: shownKinds(all), zoomToast: false });
      group = L.layerGroup([...lines(), fa]).addTo(map);
      legend = h("div", { class: "m-fa-legend", id: "m-fa-legend" });
      view.panelHost.parentElement.append(legend);
      map.on("zoomend", drawLegend);
      drawLegend();
    } else {
      map.off("zoomend", drawLegend);
      group.remove();
      legend.remove();
      group = fa = legend = null;
      view.soloOff();
    }
    onChange();
  }

  return {
    get on() { return !!group; },
    set,
    setAll(v) { all = !!v; fa?.setKinds(shownKinds(all)); drawLegend(); },
  };
}

// ------------------------------------------------------------------ the panel
export function createPanel(ctx) {
  const { L, map, api, t, view, state } = ctx;
  const T = (k, v) => t(`map.firstaid.${k}`, v);
  const panel = makePanel({ id: "firstaid", title: `⛑ ${T("title")}`, onClose: () => { stopPick(); marks.clearLayers(); } });
  const marks = L.layerGroup().addTo(map);
  let from = null, label = "", result = null, busy = false, err = "", all = false, picking = false, pickFn = null, sel = -1, searchId = 0;
  const only = createOnlyView(ctx, { keep: () => [marks], onChange: () => render() });

  function stopPick() {
    if (pickFn) map.off("click", pickFn);
    pickFn = null;
    if (picking) { picking = false; view.setTool(false); }
  }

  function startPick() {
    stopPick();
    picking = true;
    view.setTool(true);
    pickFn = (e) => { stopPick(); search([e.latlng.lat, e.latlng.lng], ""); };
    map.on("click", pickFn);
    render();
  }

  function fromMe() {
    if (!navigator.geolocation) { view.toast(t("map.locate.none")); return; }
    busy = true; err = ""; render();
    navigator.geolocation.getCurrentPosition((p) => search([p.coords.latitude, p.coords.longitude], T("my_place")),
      () => { busy = false; err = t("map.locate.denied"); render(); }, { enableHighAccuracy: true, timeout: 15000 });
  }

  function drawMarks() {
    marks.clearLayers();
    if (!from) return;
    L.circleMarker(from, { radius: 7, color: "#fff", weight: 2, fillColor: "#e11d48", fillOpacity: 1, pane: "top" })
      .bindTooltip(h("span", {}, label || T("from_here"))).addTo(marks);
    const it = result?.items?.[sel];
    if (it) L.polyline([from, [it.lat, it.lon]], { color: "#e11d48", weight: 2, dashArray: "6 6", pane: "vectors" }).addTo(marks);
  }

  // the server asks at most a few new blocks per search; a partial answer is continued (up to AUTO_ROUNDS times)
  async function search(at, name) {
    const my = ++searchId;
    from = at; label = name || ""; result = null; err = ""; busy = true; sel = -1;
    drawMarks(); render();
    for (let round = 0; round < AUTO_ROUNDS; round++) {
      try {
        result = await api.bg(`/api/map/firstaid/nearest?lat=${at[0].toFixed(6)}&lon=${at[1].toFixed(6)}&n=5&kinds=${all ? ALL_KINDS : NEAR_KINDS}`, { priority: 0 });
      } catch (e) {
        err = e.status === 400 ? T("outside") : T("failed", { error: e.message });
      }
      if (my !== searchId) return;                      // a newer search started meanwhile
      if (!result?.partial) break;
      render();                                         // what is known so far, then the next blocks
    }
    busy = false;
    if (result?.items?.length) {
      const b = L.latLngBounds([from, ...result.items.map((p) => [p.lat, p.lon])]);
      map.fitBounds(b, { padding: [60, 60], maxZoom: 17 });
    }
    drawMarks();
    render();
  }

  function pick(i) {
    sel = i;
    const p = result.items[i];
    drawMarks();
    map.once("moveend", () => showFirstAidPopup(ctx, p));     // after the move, so the popup pans clear of the panel
    map.setView([p.lat, p.lon], Math.max(map.getZoom(), 17));
    render();
  }

  function render() {
    if (panel.el.hidden) return;
    const b = panel.body;
    const on = new Set(state.get("poi"));
    clear(b).append(
      h("p", { class: "m-fa-note", id: "m-fa-note" }, NOTE),
      h("label", {}, h("input", { type: "checkbox", id: "m-fa-show", checked: on.has("firstaid"), onchange: (e) => {
        const next = new Set(state.get("poi"));
        if (e.target.checked) next.add("firstaid"); else next.delete("firstaid");
        state.setPoi([...next]);
      } }), " ", T("show_layer")),
      h("label", { class: "m-fa-only" }, h("input", { type: "checkbox", id: "m-fa-only", checked: only.on, onchange: (e) => only.set(e.target.checked) }),
        " 🗺 ", T("solo")),
      h("label", {}, h("input", { type: "checkbox", id: "m-fa-all", checked: all, onchange: (e) => {
        all = e.target.checked;
        only.setAll(all);
        if (from) search(from, label);
      } }), " ", T("all_kinds")),
      h("div", { class: "m-row" },
        h("button", { type: "button", class: "m-btn", id: "m-fa-me", onclick: fromMe }, `◎ ${T("from_me")}`),
        h("button", { type: "button", class: `m-btn${picking ? " on" : ""}`, id: "m-fa-pick", onclick: startPick }, `⌖ ${T("pick")}`),
        h("button", { type: "button", class: "m-btn", id: "m-fa-centre", onclick: () => { const c = map.getCenter(); search([c.lat, c.lng], T("map_centre")); } }, T("from_centre"))));
    if (picking) b.append(h("p", { class: "muted" }, T("pick_hint")));
    if (from) b.append(h("div", { class: "muted m-stat" }, T("from", { where: label || `${from[0].toFixed(5)}, ${from[1].toFixed(5)}` })));
    if (busy) b.append(h("p", { class: "muted", id: "m-fa-busy" }, T("searching")));
    if (err) b.append(h("p", { class: "muted", id: "m-fa-error" }, err));
    if (result) {
      const r = result;
      if (!busy && r.missing) b.append(h("p", { class: "m-fa-note", role: "alert", id: "m-fa-missing" }, T("may_miss")));
      if (r.items.length) {
        b.append(h("ul", { class: "m-list", id: "m-fa-list" }, r.items.map((p, i) => h("li", { class: i === sel ? "on" : "" },
          icon(p.kind),
          h("button", { type: "button", class: "grow m-fa-item", title: T("zoom_to"), onclick: () => pick(i) },
            h("b", {}, title(p)), h("br"), h("small", { class: "muted" }, [p.name ? KINDS[p.kind]?.label : "", accessText(p.tags?.access), whereText(p.tags)].filter(Boolean).join(" · "))),
          h("span", { class: "m-stat m-fa-dist", title: DIR_WORDS[p.dir] || "" }, `${fmtDist(p.dist_m)} ${arrow(p.bearing)} ${p.dir}`),
          h("button", { type: "button", title: t("map.ctx.route_to"), onclick: () => view.openPanel("route", { from, to: [p.lat, p.lon] }) }, "🧭")))));
      } else if (!busy) {
        b.append(h("p", { id: "m-fa-none" }, r.missing && !r.radius_m ? T("nothing_cached") : T("none", { km: fmtDist(r.radius_m) })));
      }
      if (!busy && r.items.length && r.items.length < 5 && r.radius_m) b.append(h("p", { class: "muted" }, T("only_these", { km: fmtDist(r.radius_m) })));
      if (r.stale) b.append(h("p", { class: "muted" }, T("stale")));
      if (!busy && (r.partial || r.missing)) b.append(h("p", { class: "muted" }, T("partial"), " ",
        h("button", { type: "button", class: "m-btn", id: "m-fa-again", onclick: () => search(from, label) }, T("again"))));
    }
    b.append(h("p", { class: "muted m-fa-src" }, SOURCE, " · ", T("straight_line")));
  }

  const origOpen = panel.open;
  panel.open = (arg) => {
    origOpen(arg);
    render();
    if (arg?.from) search(arg.from, arg.label || "");
    else if (arg?.here) fromMe();
  };
  Object.defineProperty(panel, "result", { get: () => result });
  panel.only = only;
  return panel;
}
