// Drawing and measuring (one panel, key R; SPEC A "Drawing and measuring").
//   Drawing: point, line and area; click adds a point, Enter (or a click on the last point) finishes, Esc cancels,
//   Razveljavi removes the last point. Drawing layers: colour, show/hide, zoom to, export, delete, the active one
//   gets new items. Items: name and note, zoom to, delete; lines show a lidar height profile.
//   Moje karte: the whole drawing as a named map with a description (/api/store/mymaps/<id>); open, Nova karta.
//   Import / export: GeoJSON, KML, GPX (geoio.js); import also of tables, Excel and CSV (table.js: which column is what).
//   Measuring: distance (M), area (Shift+M), midpoint between two points; right-click "Meri od tukaj".
//   Krog / ⭕ Polmer (2026-12-16): click the centre, then a second click (or type the radius in metres, Enter) sets the
//   radius; a drawn circle is an item {type: "circle", coords: [lat, lon] centre, radius} (exported as an area of 64
//   points with its radius); ⭕ Polmer only measures (keep it as a drawing if wanted).
//   ✳ Iz točke (2026-12-16): the first click is the centre, every next click a spoke with its distance and direction
//   from the centre; Enter ends (the spokes stay, keep them as lines), Esc cancels.
// The current drawing is kept in /api/store/map/drawing (format "fapmap-drawing", the same as the old map's, see
// app/map/oldimport.py), saved at once after every change by drawkeep.js (retries, two windows, closing).
//
// Contract: createPanel(ctx) -> panel; panel.open({marker: [lat, lon]} | {measure: "line"|"area", from?} | undefined)
//   panel.doc (the drawing), panel.addFeature(f), panel.finish(), panel.cancel()   (tests)
//   panel.ask("line" | "area") -> Promise<[[lat, lon] …] | null>   the user draws one shape for another part (a mod, through
//   view.drawShape); it is not kept in the drawing; null = cancelled (Esc, another tool)
//   panel.openDoc(drawing, copies, title) -> Promise<bool>   another drawing comes in the place of this one (asked first, unless this one is in Moje karte or in copies)
//   panel.ready: a promise, the kept drawing was read (or the first try failed);   panel.unread() -> it could not be read yet, panel.doc is not all of it
//   panel.sameAs(drawing) -> the drawing shown now holds the same work;   panel.onChange(fn) -> off()   the drawing was changed or another one came
// view.shapeTools (view.addShapeTool, docs/EXTENSIONS.md): what mods do with a line or an area. A tool has a button in the
// row Meri (draw, then run; not when its mod already has a place at the end of this panel, docks.js) and one at every measured or saved line / area; under the height profile for lines.

import { h, clear } from "../shell/dom.js";
import { wgs84ToD96 } from "../shared/coords.js";
import { makePanel, pathLength, polygonArea, fmtLen, fmtArea, profile, showProfile as profileIn, download, pickFile, distance, bearing, circleRing } from "./panel.js";
import { toGeoJSON, toKML, toGPX, parse, readText, fileError, HEX } from "./geoio.js";
import { isTable, readTable, tableForm } from "./table.js";
import { keepDrawing } from "./drawkeep.js";

const CANVAS_FROM = 300;             // this many markers and more are drawn on the canvas, not as page elements
const LIST_STEP = 200;               // items of the panel's list shown at once
const COLOURS = ["#f59e0b", "#e11d48", "#2563eb", "#16a34a", "#7c3aed", "#0891b2", "#111827"];
let uidN = 0;                        // a big import makes thousands in one millisecond: the count keeps them apart
const uid = (p) => `${p}_${Date.now().toString(36)}${(uidN++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const blank = () => ({ format: "fapmap-drawing", version: 1, id: uid("m"), title: "Nova karta", description: "", date: "",
  active: "ly_1", layers: [{ id: "ly_1", name: "Sloj 1", color: COLOURS[0], visible: true }], features: [] });

const keyOf = (id) => (id || uid("m")).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 60);      // the key of a map in Moje karte

// do two drawings hold the same work? What is only a choice (the shown layers, the active one) does not count
export function sameWork(a, b) {
  const what = (x) => JSON.stringify([x.title, x.description || "", x.layers.map(({ visible, ...l }) => l), x.features, x.unshown || []]);
  return !!a && !!b && what(a) === what(b);
}

export function createPanel(ctx) {
  const { L, map, t, api, view } = ctx;
  const T = (k, v) => t(`map.draw.${k}`, v);
  const groups = new Map();          // layer id -> L.featureGroup
  const shapes = new Map();          // item id -> its Leaflet layer
  const tmp = L.featureGroup().addTo(map);
  let doc = blank(), tool = null, pts = [], rubber = null, measureOut = null, mid = null, spokes = [], asked = null, table = null;

  const panel = makePanel({ id: "draw", title: T("title"), onClose: () => cancel() });
  const ui = { body: panel.body };

  // ---------------------------------------------------------------- storage
  let listN = LIST_STEP;
  const keep = keepDrawing({ api, uid, blank, get: () => doc, set: (d) => { doc = d; }, shown: () => { redraw(); tell(); }, copied: () => renderMaps(),
    say: (key, v, ms) => view.toast(T(key, v), ms), T });
  const { load, sane, take } = keep, heard = new Set();
  const tell = () => { for (const f of heard) f(); };
  const save = () => { const r = keep.save(); tell(); return r; };

  const layerOf = (id) => doc.layers.find((l) => l.id === id) || doc.layers[0];
  const mark = () => h("i", { class: "view-mod" }, "MOD");          // a mod's button among the app's own
  const toolsFor = (kind, coords, name = "") => view.shapeTools.filter((s) => s.kind === kind).map((s) => h("button", { type: "button", class: "m-btn",
    title: s.title, dataset: { shapeTool: s.id }, onclick: () => { map.closePopup(); s.run({ coords: coords.map((c) => [...c]), name }); } }, s.label, mark()));

  // ---------------------------------------------------------------- map drawing of the saved items
  function redraw() {
    for (const g of groups.values()) map.removeLayer(g);
    groups.clear();
    shapes.clear();
    onCanvas = manyMarkers();
    for (const ly of doc.layers) {
      const g = L.featureGroup();
      groups.set(ly.id, g);
      if (ly.visible !== false) g.addTo(map);
    }
    for (const f of doc.features) put(f);
    render();
  }

  function showLayer(ly, on) { ly.visible = on; save(); redraw(); }

  let onCanvas = false;
  const manyMarkers = () => doc.features.reduce((n, f) => n + (f.type === "marker"), 0) >= CANVAS_FROM;

  function put(f) {
    try {
      const s = shape(f);
      shapes.set(f.id, s);
      s.addTo(groups.get(f.layer) || groups.get(doc.layers[0].id));
    } catch (e) { console.warn("drawing item not shown", f, e); }        // one bad item never hides the others
  }

  // a mod with the same tool for a line and for an area: the button says which one it is
  const labelOf = (s) => (view.shapeTools.some((x) => x !== s && x.label === s.label) ? `${s.label} · ${T(s.kind === "area" ? "type_area" : "type_line")}` : s.label);
  const colorOf = (f) => (HEX.test(f.color || "") ? f.color : layerOf(f.layer).color);      // imported files: no HTML in the colour

  function shape(f) {
    const color = colorOf(f);
    let s;
    if (f.type === "marker" && onCanvas) {
      s = L.circleMarker(f.coords, { pane: "vectors", radius: 7, color: "#fff", weight: 2, fillColor: color, fillOpacity: 1 });
    } else if (f.type === "marker") {
      s = L.marker(f.coords, { pane: "top", icon: L.divIcon({ className: "", iconSize: [16, 16], iconAnchor: [8, 8],
        html: `<div style="width:14px;height:14px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45)"></div>` }) });
    } else if (f.type === "circle") {
      s = L.featureGroup([L.circle(f.coords, { pane: "vectors", radius: f.radius, color, weight: 3, fillOpacity: 0.15 }),
        L.circleMarker(f.coords, { pane: "vectors", radius: 3, color, weight: 2, fillOpacity: 1 })]);
    } else if (f.type === "line") s = L.polyline(f.coords, { pane: "vectors", color, weight: 4 });
    else s = L.polygon(f.coords, { pane: "vectors", color, weight: 3, fillOpacity: 0.2 });
    if (f.name) s.bindTooltip(() => h("span", {}, f.name), { direction: "top" });
    s.on("click", (e) => { if (view.toolActive()) return; L.DomEvent.stopPropagation(e); itemPopup(f, e.latlng); });
    return s;
  }

  const circleText = (r) => T("circle_stats", { r: fmtLen(r), d: fmtLen(2 * r), c: fmtLen(2 * Math.PI * r), a: fmtArea(Math.PI * r * r) });
  const ringOf = (f) => (f.type === "circle" ? circleRing(f.coords, f.radius) : f.type === "marker" ? [f.coords] : f.coords);
  // a circle leaves the app (export) as an area of 64 points with its radius
  const plain = (fs) => fs.map((f) => (f.type === "circle" ? { ...f, type: "area", coords: circleRing(f.coords, f.radius), note: `${f.note ? `${f.note} · ` : ""}${T("radius")} ${fmtLen(f.radius)}` } : f));

  function measureOf(f) {
    if (f.type === "circle") return circleText(f.radius);
    if (f.type === "line") return fmtLen(pathLength(f.coords));
    if (f.type === "area") return `${fmtArea(polygonArea(f.coords))} · ${T("perimeter")} ${fmtLen(pathLength([...f.coords, f.coords[0]]))}`;
    const { e, n } = wgs84ToD96(f.coords[0], f.coords[1]);
    return `${f.coords[0].toFixed(6)}, ${f.coords[1].toFixed(6)} · D96 ${e.toFixed(0)} ${n.toFixed(0)}${f.ele != null ? ` · ${Math.round(f.ele)} m` : ""}`;
  }

  function itemPopup(f, ll) {
    const name = h("input", { type: "text", value: f.name || "", placeholder: T("name") });
    const note = h("textarea", { rows: 2, placeholder: T("note") }, f.note || "");
    const prof = h("div");
    const rad = f.type === "circle" ? h("input", { type: "number", min: 0.1, step: "any", value: Math.round(f.radius * 10) / 10, id: "m-item-radius" }) : null;
    ctx.popup(ll, h("div", { class: "m-pop", id: "m-item-pop" }, h("b", {}, f.name || T(`type_${f.type}`)), h("div", { class: "muted" }, measureOf(f)),
      rad ? h("label", {}, T("radius_m"), rad) : null, name, note, prof,
      h("div", { class: "m-pop-btns" },
        h("button", { type: "button", class: "m-btn primary", onclick: () => {
          f.name = name.value.trim(); f.note = note.value;
          if (rad && +rad.value > 0) f.radius = +rad.value;
          save(); redraw(); map.closePopup();
        } }, T("save_item")),
        f.type === "line" ? h("button", { type: "button", class: "m-btn", onclick: () => showProfile(f, prof) }, T("profile")) : null,
        f.type === "area" ? toolsFor("area", f.coords, f.name) : null,
        h("button", { type: "button", class: "m-btn danger", onclick: () => { remove(f); map.closePopup(); } }, T("delete")))));
  }

  async function showProfile(f, host) {
    clear(host).append(h("small", { class: "muted" }, T("profile_loading")));
    await profileIn(host, t, () => profile(api, f.coords));
    host.append(h("div", { class: "m-pop-btns" }, toolsFor("line", f.coords, f.name)));
    map._popup?._adjustPan?.();                      // it has grown: back onto the screen
  }

  function addFeature(f) {
    const full = { id: uid("f"), name: "", note: "", layer: doc.active, color: layerOf(doc.active).color, ...f };
    doc.features.push(full);
    save();
    if (manyMarkers() !== onCanvas) redraw(); else { put(full); render(); }
    if (full.type === "marker") {
      const { e, n } = wgs84ToD96(full.coords[0], full.coords[1]);
      api.get(`/api/terrain/height?e=${e.toFixed(2)}&n=${n.toFixed(2)}`).then((r) => { full.ele = r.h; save(); render(); }).catch(() => {});
    }
    return full;
  }

  function remove(f) {
    doc.features = doc.features.filter((x) => x !== f);
    save();
    const s = shapes.get(f.id);
    shapes.delete(f.id);
    for (const g of groups.values()) if (s) g.removeLayer(s);
    render();
  }

  // ---------------------------------------------------------------- tools
  function start(kind, from) {
    cancel();
    tool = kind;
    pts = from ? [from] : [];
    view.setTool(true);
    map.on("click", onClick);
    map.on("mousemove", onMove);
    document.addEventListener("keydown", onKey, true);
    render();
    updateTmp();
  }

  function onClick(e) {
    const ll = [e.latlng.lat, e.latlng.lng];
    if (tool === "circle" || tool === "measure-circle") {
      if (!pts.length) { pts = [ll]; updateTmp(); return; }       // the centre
      finishCircle(distance(pts[0], ll));
      return;
    }
    if (tool === "measure-from") {
      if (!pts.length) pts = [ll]; else spokes.push(ll);        // the centre, then the spokes
      updateTmp();
      return;
    }
    if (tool === "marker") { addFeature({ type: "marker", coords: ll, name: T("marker_n", { n: doc.features.filter((f) => f.type === "marker").length + 1 }) }); cancel(); return; }
    if (tool === "mid") {
      pts.push(ll);
      if (pts.length === 2) {
        const m = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2];
        mid = { pts: [...pts], m };
        cancel(true);
        L.marker(m, { pane: "top", icon: L.divIcon({ className: "", html: '<div class="m-vertex" style="border-color:#e11d48"></div>', iconSize: [10, 10] }) })
          .bindTooltip(`${T("midpoint")} · ${fmtLen(distance(mid.pts[0], m))} ${T("from_each")}`, { permanent: true, direction: "top" }).addTo(tmp);
        L.polyline(mid.pts, { color: "#e11d48", weight: 2, dashArray: "5,6", pane: "vectors" }).addTo(tmp);
        render();
        return;
      }
      updateTmp();
      return;
    }
    const last = pts.at(-1);
    if (last && pts.length >= (tool.endsWith("area") ? 3 : 2) && map.latLngToContainerPoint(last).distanceTo(e.containerPoint) < 8) { finish(); return; }
    if (tool.endsWith("area") && pts.length >= 3 && map.latLngToContainerPoint(pts[0]).distanceTo(e.containerPoint) < 8) { finish(); return; }
    pts.push(ll);
    updateTmp();
  }

  function onMove(e) {
    if (!pts.length || tool === "marker") return;
    rubber?.remove();
    if (tool === "circle" || tool === "measure-circle") {
      const r = distance(pts[0], [e.latlng.lat, e.latlng.lng]);
      rubber = L.featureGroup([L.circle(pts[0], { radius: r, color: "#1f2933", weight: 2, dashArray: "4,6", fill: false, pane: "vectors", interactive: false }),
        L.polyline([pts[0], e.latlng], { color: "#1f2933", weight: 2, dashArray: "4,6", pane: "vectors", interactive: false })
          .bindTooltip(fmtLen(r), { permanent: true, direction: "center", className: "m-measure-label" })]).addTo(map);
      return;
    }
    if (tool === "measure-from") {
      const ll = [e.latlng.lat, e.latlng.lng];
      rubber = L.polyline([pts[0], ll], { color: "#1f2933", weight: 2, dashArray: "4,6", pane: "vectors", interactive: false })
        .bindTooltip(`${fmtLen(distance(pts[0], ll))} · ${Math.round(bearing(pts[0], ll))}°`, { permanent: true, direction: "center", className: "m-measure-label" }).addTo(map);
      return;
    }
    rubber = L.polyline([pts.at(-1), e.latlng], { color: "#1f2933", weight: 2, dashArray: "4,6", pane: "vectors", interactive: false }).addTo(map);
  }

  function onKey(e) {
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); finish(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); }
    else if (e.key === "Backspace" || (e.key === "z" && e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); undo(); }
  }

  function undo() { if (tool === "measure-from" && spokes.length) spokes.pop(); else pts.pop(); updateTmp(); }

  // a circle: the centre in pts[0], radius r metres -> an item (Krog) or a measurement (⭕ Polmer)
  function finishCircle(r) {
    if (!(r > 0) || !pts.length) return;
    const center = pts[0];
    if (tool === "circle") {
      addFeature({ type: "circle", coords: center, radius: r, name: T("circle_n", { n: doc.features.filter((f) => f.type === "circle").length + 1 }) });
      cancel();
      return;
    }
    measureOut = { type: "circle", coords: center, radius: r };
    cancel(true);
    L.circle(center, { radius: r, color: "#1f2933", weight: 2, fillOpacity: 0.08, pane: "vectors" })
      .bindTooltip(circleText(r), { permanent: true, direction: "center" }).addTo(tmp);
    L.polyline([center, circleRing(center, r, 4)[1]], { color: "#1f2933", weight: 2, dashArray: "4,6", pane: "vectors" }).addTo(tmp);
    render();
  }

  function updateTmp() {
    tmp.clearLayers();
    if (!pts.length) { render(); return; }
    if (tool === "circle" || tool === "measure-circle" || tool === "measure-from") {
      L.marker(pts[0], { pane: "top", interactive: false, icon: L.divIcon({ className: "", html: '<div class="m-vertex" style="border-color:#e11d48"></div>', iconSize: [10, 10] }) }).addTo(tmp);
      for (const s of tool === "measure-from" ? spokes : []) {
        L.polyline([pts[0], s], { color: "#1f2933", weight: 3, pane: "vectors", interactive: false })
          .bindTooltip(`${fmtLen(distance(pts[0], s))} · ${Math.round(bearing(pts[0], s))}°`, { permanent: true, direction: "center", className: "m-measure-label" }).addTo(tmp);
        L.marker(s, { pane: "top", interactive: false, icon: L.divIcon({ className: "", html: '<div class="m-vertex"></div>', iconSize: [10, 10] }) }).addTo(tmp);
      }
      render();
      return;
    }
    const area = tool?.endsWith("area");
    const color = tool?.startsWith("measure") ? "#1f2933" : layerOf(doc.active).color;
    (area && pts.length > 2 ? L.polygon(pts, { color, weight: 3, fillOpacity: 0.15, pane: "vectors", interactive: false })
      : L.polyline(pts, { color, weight: 3, pane: "vectors", interactive: false })).addTo(tmp);
    for (const p of pts) L.marker(p, { pane: "top", interactive: false, icon: L.divIcon({ className: "", html: '<div class="m-vertex"></div>', iconSize: [10, 10] }) }).addTo(tmp);
    if (tool?.startsWith("measure") && pts.length > 1) {
      const text = area ? fmtArea(polygonArea(pts)) : fmtLen(pathLength(pts));
      L.marker(pts.at(-1), { pane: "top", interactive: false, icon: L.divIcon({ className: "", iconSize: null, html: `<div class="m-measure-label">${text}</div>` }) }).addTo(tmp);
    }
    render();
  }

  function finish() {
    if (!tool) return;
    if (tool === "circle" || tool === "measure-circle") {
      const r = +(ui.body.querySelector("#m-draw-radius")?.value || 0);
      if (r > 0 && pts.length) finishCircle(r); else cancel();
      return;
    }
    if (tool === "measure-from") {
      if (!spokes.length) { cancel(); return; }
      measureOut = { type: "from", coords: pts[0], spokes: [...spokes] };
      const keep = [...spokes];
      cancel(true);
      spokes = [];
      measureOut.spokes = keep;
      render();
      return;
    }
    const area = tool.endsWith("area"), need = area ? 3 : 2;
    if (pts.length < need) { cancel(); return; }
    if (asked) {                                     // drawn for another part: it gets the points, nothing stays here
      const give = asked, got = [...pts];
      asked = null;
      cancel();
      give(got);
      return;
    }
    if (tool.startsWith("measure")) {
      measureOut = { type: area ? "area" : "line", coords: [...pts] };
      cancel(true);
      (area ? L.polygon(measureOut.coords, { color: "#1f2933", weight: 2, fillOpacity: 0.1, pane: "vectors" }) : L.polyline(measureOut.coords, { color: "#1f2933", weight: 3, pane: "vectors" }))
        .bindTooltip(area ? fmtArea(polygonArea(measureOut.coords)) : fmtLen(pathLength(measureOut.coords)), { permanent: true, direction: "center" }).addTo(tmp);
      render();
      return;
    }
    const n = doc.features.filter((f) => f.type === (area ? "area" : "line")).length + 1;
    addFeature({ type: area ? "area" : "line", coords: [...pts], name: T(area ? "area_n" : "line_n", { n }) });
    cancel();
  }

  function cancel(keepTmp = false) {
    map.off("click", onClick);
    map.off("mousemove", onMove);
    document.removeEventListener("keydown", onKey, true);
    rubber?.remove(); rubber = null;
    if (!keepTmp) { tmp.clearLayers(); measureOut = null; mid = null; }
    if (!keepTmp) spokes = [];
    tool = null; pts = [];
    view.setTool(false);
    render();
    const drop = asked;
    asked = null;
    drop?.(null);
  }

  function ask(kind) {
    start(kind === "area" ? "measure-area" : "measure-line");
    view.toast(T("hint"), 8000);
    return new Promise((resolve) => { asked = resolve; });
  }

  // ---------------------------------------------------------------- Moje karte, import, export
  async function listMaps() {
    let unread = false;
    const keys = (await api.get("/api/store/mymaps").catch(() => { unread = true; return {}; })).keys || [];
    const maps = (await Promise.all(keys.map((k) => api.get(`/api/store/mymaps/${k}`).then((d) => ({ ...d, key: k })).catch(() => { unread = true; return null; })))).filter(Boolean);
    return { maps, unread };
  }

  async function saveMap() {
    const key = keyOf(doc.id);
    doc.id = key;
    doc.date = new Date().toLocaleString("sl-SI");
    try { await api.put(`/api/store/mymaps/${key}`, doc); } catch (e) {
      view.toast(T("map_not_saved", { error: e.status ? e.message : t("map.no_reply") }), 9000);
      return;
    }
    save();
    view.toast(T("map_saved", { title: doc.title }));
    renderMaps();
  }

  // another map comes in the place of the drawing: asked first, unless it is empty or all of it is in Moje karte
  // (read again now: another window may have saved or deleted one since the list was drawn)
  async function openMap(old) {
    mapsRead = listMaps();
    const { maps } = await mapsRead, m = maps.find((x) => x.key === old.key) || old;
    replaceBy(m, [maps.find((x) => x.key === keyOf(doc.id))]);
  }
  // copies: where the drawing shown now may already be kept; in none of them: the user is asked first
  function replaceBy(m, copies, title = m.title) {
    const d = sane(m);
    if (!d) return false;
    if (doc.features.length && !copies.some((c) => sameWork(sane(doc), sane(c))) && !confirm(T("open_map_q", { title }))) return false;
    take(d); delete doc.key; save(); redraw(); zoomAll();
    return true;
  }

  // again = false: a click in the panel only draws the list as it was read last; read again after a save, a deletion and an opening
  let mapsRead = null;
  async function renderMaps(again = true) {
    if (!ui.maps) return;
    if (again || !mapsRead) mapsRead = listMaps();
    const mine = mapsRead, { maps, unread } = await mine;
    if (mine !== mapsRead) return;                   // a newer reading draws
    if (unread) mapsRead = null;
    clear(ui.maps).append(maps.length ? h("ul", { class: "m-list", id: "m-mymaps" }, maps.map((m) => h("li", {},
      h("span", { class: "grow", title: m.description }, `${m.title} `, h("small", { class: "muted" }, `${m.features?.length || 0} · ${m.date || ""}`)),
      h("button", { type: "button", title: T("open"), onclick: () => openMap(m) }, "📂"),
      h("button", { type: "button", title: T("delete"), onclick: () => deleteMap(m) }, "🗑"))))
      : unread ? "" : h("small", { class: "muted" }, T("no_maps")), unread ? h("small", { class: "muted", role: "status" }, T("maps_unread")) : "");
  }

  async function deleteMap(m) {
    if (!confirm(T("delete_map_q", { title: m.title }))) return;
    try { await api.del(`/api/store/mymaps/${m.key}`); } catch (e) {
      view.toast(T("map_not_deleted", { title: m.title, error: e.status ? e.message : t("map.no_reply") }), 9000);
    }
    renderMaps();
  }

  async function importFiles() {
    let added = false;
    for (const file of await pickFile(".geojson,.json,.kml,.gpx,.csv,.tsv,.txt,.xlsx,.xls")) {
      try {
        if (isTable(file.name)) {
          const rows = await readTable(file);
          if (rows.length) await askTable(rows, file.name); else view.toast(T("import_empty", { file: file.name }), 9000);
          continue;
        }
        const { features, tracks, skipped, holes } = parse(await readText(file), file.name);
        if (!features.length && !tracks.length) { view.toast(T("import_empty", { file: file.name }) + (skipped ? ` ${T("import_skipped", { n: skipped })}` : ""), 9000); continue; }
        added = true;
        const ly = { id: uid("ly"), name: file.name.replace(/\.[^.]+$/, ""), color: COLOURS[doc.layers.length % COLOURS.length], visible: true, imported: true };
        doc.layers.push(ly);
        for (const f of features) doc.features.push({ id: uid("f"), note: "", ...f, layer: ly.id });
        for (const tr of tracks) doc.features.push({ id: uid("f"), type: "line", name: tr.name || t("map.tracks.track"), note: "", color: ly.color, layer: ly.id, coords: tr.pts.map((p) => [p.lat, p.lon]) });
        view.toast(T("imported", { n: features.length + tracks.length, file: file.name }) + (skipped ? ` ${T("import_skipped", { n: skipped })}` : "") + (holes ? ` ${T("import_holes", { n: holes })}` : ""), skipped || holes ? 9000 : undefined);
      } catch (e) { view.toast(T("import_failed", { file: file.name, error: fileError(e, t) })); }
    }
    if (!added) return;
    save();
    redraw();
    zoomAll();
  }

  // the form of a table stands in the panel until its points are drawn or it is cancelled
  function askTable(rows, file) {
    table?.end();
    return new Promise((resolve) => {
      const end = () => { table?.el.stop(); table = null; render(); resolve(); };
      const find = async (q) => {
        const r = await view.fetchJson(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=1&countrycodes=si&accept-language=sl`, 30 * 86400);
        return r[0] ? [+r[0].lat, +r[0].lon] : null;
      };
      const onDone = ({ layers, skipped, failed }) => {
        for (const { features, ...one } of layers) {
          const ly = { id: uid("ly"), visible: true, imported: true, ...one };
          doc.layers.push(ly);
          for (const f of features) doc.features.push({ id: uid("f"), ...f, layer: ly.id });
        }
        view.toast(T("imported", { n: layers.reduce((n, l) => n + l.features.length, 0), file }) + (skipped ? ` ${t("map.table.skipped", { n: skipped })}` : "") + (failed ? ` ${t("map.table.part_answer")}` : ""), skipped ? 9000 : undefined);
        save(); redraw(); zoomAll(layers.length === 1 ? doc.layers.at(-1).id : undefined);
        end();
      };
      table = { el: tableForm({ rows, file, h, t, find, onDone, onCancel: end }), end };
      render();
    });
  }

  function exportAs(kind, features = doc.features, base = doc.title) {
    const name = (base || "karta").replace(/[^\p{L}\p{N}_ -]/gu, "_");
    features = plain(features);
    if (kind === "geojson") download(`${name}.geojson`, toGeoJSON(features), "application/geo+json");
    if (kind === "kml") download(`${name}.kml`, toKML(features, base), "application/vnd.google-earth.kml+xml");
    if (kind === "gpx") download(`${name}.gpx`, toGPX(features, base), "application/gpx+xml");
  }

  function zoomAll(layerId) {
    const b = L.latLngBounds([]);
    for (const f of doc.features) if (!layerId || f.layer === layerId) b.extend(ringOf(f));
    if (b.isValid()) map.fitBounds(b, { padding: [40, 40], maxZoom: 17 });
  }

  // ---------------------------------------------------------------- panel
  function render() {
    if (panel.el.hidden) return;
    const b = ui.body;
    clear(b);
    const btn = (id, label, fn, cls = "m-btn") => h("button", { type: "button", class: `${cls}${tool === id ? " on" : ""}`, id: `m-draw-${id}`, onclick: fn }, label);
    if (table) b.append(table.el);
    b.append(
      h("label", {}, T("map_title"), h("input", { type: "text", id: "m-draw-title", value: doc.title, onchange: (e) => { doc.title = e.target.value; save(); } })),
      h("label", {}, T("map_desc"), h("textarea", { rows: 2, onchange: (e) => { doc.description = e.target.value; save(); } }, doc.description || "")),
      h("div", { class: "m-row" },
        btn("new", T("new_map"), () => { if (!doc.features.length || confirm(T("new_map_q"))) { doc = blank(); save(); redraw(); } }),
        btn("save", T("save_map"), saveMap, "m-btn primary"),
        btn("import", T("import"), importFiles),
        h("select", { id: "m-draw-export", onchange: (e) => { if (e.target.value) exportAs(e.target.value); e.target.value = ""; } },
          h("option", { value: "" }, T("export")), h("option", { value: "geojson" }, "GeoJSON"), h("option", { value: "kml" }, "KML"), h("option", { value: "gpx" }, "GPX"))),
      h("div", { class: "m-row" }, h("b", {}, T("draw")), btn("marker", `📍 ${T("type_marker")}`, () => start("marker")),
        btn("line", `〰 ${T("type_line")}`, () => start("line")), btn("area", `⬠ ${T("type_area")}`, () => start("area")),
        btn("circle", `⭕ ${T("type_circle")}`, () => start("circle"))),
      h("div", { class: "m-row" }, h("b", {}, T("measure")), btn("measure-line", `📏 ${T("distance")}`, () => start("measure-line")),
        btn("measure-area", `▱ ${T("area")}`, () => start("measure-area")), btn("mid", `⊕ ${T("midpoint")}`, () => start("mid")),
        btn("measure-circle", `⭕ ${T("radius")}`, () => start("measure-circle")), btn("measure-from", `✳ ${T("from_point")}`, () => start("measure-from")),
        view.shapeTools.filter((s) => !view.docks?.stands(s.id, "draw")).map((s) => h("button", { type: "button", class: "m-btn", title: s.title, dataset: { shapeTool: s.id },
          onclick: async () => { const coords = await ask(s.kind); if (coords) s.run({ coords, name: "" }); } }, labelOf(s), mark()))));
    if (tool === "circle" || tool === "measure-circle" || tool === "measure-from") {
      const r = h("input", { type: "number", min: 0.1, step: "any", id: "m-draw-radius", placeholder: T("radius_m"),
        onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); finish(); } } });
      b.append(h("div", { class: "m-row", id: "m-draw-hint" },
        h("small", { class: "muted" }, T(tool === "measure-from" ? (pts.length ? "hint_from2" : "hint_from") : pts.length ? "hint_circle2" : "hint_circle")),
        tool !== "measure-from" && pts.length ? r : null,
        tool !== "measure-from" && pts.length ? btn("circle-ok", T("draw_it"), finish, "m-btn primary") : null,
        tool === "measure-from" && spokes.length ? btn("from-end", T("end"), finish, "m-btn primary") : null,
        btn("undo", T("undo"), undo), btn("cancel", T("cancel"), () => cancel())));
      if (tool === "measure-from" && spokes.length) {
        b.append(h("ul", { class: "m-list", id: "m-from-list" }, spokes.map((s, i) => h("li", {},
          h("span", { class: "grow" }, `${i + 1}. ${fmtLen(distance(pts[0], s))} · ${Math.round(bearing(pts[0], s))}°`)))));
      }
    } else if (tool) {
      const area = tool.endsWith("area"), live = pts.length > 1 ? (area ? fmtArea(polygonArea(pts)) : fmtLen(pathLength(pts))) : "";
      b.append(h("div", { class: "m-row", id: "m-draw-hint" }, h("small", { class: "muted" }, T(tool === "marker" ? "hint_marker" : tool === "mid" ? "hint_mid" : "hint")),
        live ? h("b", { class: "m-stat", id: "m-draw-live" }, live) : null,
        tool !== "marker" ? btn("undo", T("undo"), undo) : null, btn("cancel", T("cancel"), () => cancel())));
    }
    if (measureOut?.type === "circle") {
      const m = measureOut;
      b.append(h("div", { class: "m-row", id: "m-measure-out" }, h("b", { class: "m-stat" }, circleText(m.radius)),
        btn("keep", T("keep"), () => { addFeature({ type: "circle", coords: m.coords, radius: m.radius, name: T("circle_n", { n: doc.features.filter((f) => f.type === "circle").length + 1 }) }); cancel(); }),
        btn("clear", T("clear"), () => cancel())));
    } else if (measureOut?.type === "from") {
      const m = measureOut;
      b.append(h("div", { class: "m-row", id: "m-measure-out" }, h("b", {}, T("from_n", { n: m.spokes.length })),
        btn("keep", T("keep"), () => {
          m.spokes.forEach((s, i) => addFeature({ type: "line", coords: [m.coords, s], name: `${T("from_point")} ${i + 1} · ${fmtLen(distance(m.coords, s))}` }));
          cancel();
        }),
        btn("clear", T("clear"), () => cancel())),
      h("ul", { class: "m-list", id: "m-from-list" }, m.spokes.map((s, i) => h("li", {},
        h("span", { class: "grow" }, `${i + 1}. ${fmtLen(distance(m.coords, s))} · ${Math.round(bearing(m.coords, s))}°`)))));
    } else if (measureOut) {
      const m = measureOut;
      b.append(h("div", { class: "m-row", id: "m-measure-out" }, h("b", { class: "m-stat" }, m.type === "area" ? fmtArea(polygonArea(m.coords)) : fmtLen(pathLength(m.coords))),
        btn("keep", T("keep"), () => { addFeature({ type: m.type, coords: m.coords, name: T(m.type === "area" ? "area_n" : "line_n", { n: doc.features.length + 1 }) }); cancel(); }),
        toolsFor(m.type, m.coords),
        btn("clear", T("clear"), () => cancel())));
    }
    if (mid) {
      const { e, n } = wgs84ToD96(mid.m[0], mid.m[1]);
      b.append(h("div", { class: "m-row", id: "m-mid-out" }, h("span", { class: "m-stat" }, `${mid.m[0].toFixed(6)}, ${mid.m[1].toFixed(6)} · D96 ${e.toFixed(0)} ${n.toFixed(0)}`),
        btn("keep-mid", T("keep"), () => { addFeature({ type: "marker", coords: mid.m, name: T("midpoint") }); cancel(); })));
    }
    // layers
    b.append(h("div", { class: "m-row" }, h("b", {}, T("layers")), btn("add-layer", `+ ${T("new_layer")}`, () => {
      const ly = { id: uid("ly"), name: T("layer_n", { n: doc.layers.length + 1 }), color: COLOURS[doc.layers.length % COLOURS.length], visible: true };
      doc.layers.push(ly); doc.active = ly.id; save(); redraw();
    })));
    b.append(h("ul", { class: "m-list", id: "m-draw-layers" }, doc.layers.map((ly) => h("li", {},
      h("input", { type: "radio", name: "m-active-layer", checked: doc.active === ly.id, title: T("active"), onchange: () => { doc.active = ly.id; save(); render(); } }),
      h("input", { type: "color", value: ly.color, title: T("colour"), onchange: (e) => { ly.color = e.target.value; for (const f of doc.features) if (f.layer === ly.id) f.color = ly.color; save(); redraw(); } }),
      h("input", { type: "text", class: "grow", value: ly.name, onchange: (e) => { ly.name = e.target.value; save(); } }),
      h("button", { type: "button", title: T("show_hide"), onclick: () => showLayer(ly, ly.visible === false) }, ly.visible === false ? "◌" : "◉"),
      h("button", { type: "button", title: T("zoom_to"), onclick: () => zoomAll(ly.id) }, "⌖"),
      h("button", { type: "button", title: T("export"), onclick: () => exportAs("geojson", doc.features.filter((f) => f.layer === ly.id), ly.name) }, "⤓"),
      doc.layers.length > 1 ? h("button", { type: "button", title: T("delete"), onclick: () => {
        if (!confirm(T("delete_layer_q", { name: ly.name }))) return;
        doc.features = doc.features.filter((f) => f.layer !== ly.id); doc.layers = doc.layers.filter((x) => x !== ly);
        if (doc.active === ly.id) doc.active = doc.layers[0].id; save(); redraw();
      } }, "🗑") : null))));
    // items
    b.append(h("b", {}, T("items", { n: doc.features.length })));
    b.append(h("ul", { class: "m-list", id: "m-draw-items" }, doc.features.slice(-listN).map((f) => h("li", {},
      h("span", { class: "m-swatch", style: `background:${colorOf(f)}` }),
      h("span", { class: "grow", title: f.note }, `${f.name || T(`type_${f.type}`)} `, h("small", { class: "muted" }, f.type === "marker" ? "" : measureOf(f))),
      h("button", { type: "button", title: T("zoom_to"), onclick: () => (f.type === "marker" ? map.setView(f.coords, Math.max(map.getZoom(), 16)) : map.fitBounds(L.latLngBounds(ringOf(f)), { padding: [40, 40] })) }, "⌖"),
      h("button", { type: "button", title: T("edit"), onclick: () => itemPopup(f, f.type === "marker" || f.type === "circle" ? L.latLng(f.coords) : L.latLngBounds(f.coords).getCenter()) }, "✎"),
      h("button", { type: "button", title: T("delete"), onclick: () => remove(f) }, "🗑")))));
    if (doc.features.length > listN) {
      b.append(h("div", { class: "m-row", id: "m-draw-more" }, h("small", { class: "muted" }, T("items_last", { n: listN })),
        btn("more", T("items_more"), () => { listN += LIST_STEP; render(); })));
    }
    b.append(h("b", {}, T("my_maps")));
    ui.maps = h("div");
    b.append(ui.maps);
    renderMaps(false);
  }

  const origOpen = panel.open;
  panel.open = (arg) => {
    origOpen(arg);
    mapsRead = null;
    render();
    if (arg?.marker) addFeature({ type: "marker", coords: arg.marker, name: T("marker_n", { n: doc.features.filter((f) => f.type === "marker").length + 1 }) });
    if (arg?.measure) start(arg.measure === "area" ? "measure-area" : "measure-line", arg.from);
  };
  panel.escape = () => (tool ? cancel() : panel.close());
  panel.addFeature = addFeature;
  panel.reload = load;
  // for 📋 Vklopljeno (view.js): the drawing's layers with something on the map, and one of them hidden or shown
  panel.onMap = () => doc.layers.filter((ly) => ly.visible !== false && doc.features.some((f) => (groups.has(f.layer) ? f.layer : doc.layers[0].id) === ly.id)).map((ly) => ({ key: ly.id, name: ly.name }));
  panel.show = (id, on) => { const ly = doc.layers.find((x) => x.id === id); if (ly) showLayer(ly, on); };
  panel.finish = finish;
  panel.ask = ask;
  panel.onChange = (fn) => { heard.add(fn); return () => heard.delete(fn); };
  panel.openDoc = async (d, copies = [], title) => replaceBy(d, [...copies, (await listMaps()).maps.find((x) => x.key === keyOf(doc.id))], title);
  panel.sameAs = (d) => sameWork(sane(doc), sane(d));
  panel.refresh = () => { mapsRead = null; render(); };
  panel.cancel = cancel;
  panel.click = (lat, lon) => onClick({ latlng: L.latLng(lat, lon), containerPoint: map.latLngToContainerPoint([lat, lon]) });
  Object.defineProperty(panel, "doc", { get: () => doc });
  panel.unread = keep.unread;
  panel.ready = load();
  return panel;
}
