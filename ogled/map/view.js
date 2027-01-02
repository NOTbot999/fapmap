// The "Zemljevid" view (SPEC Part 2 A): a Leaflet map with the shared layers and markers, the cave register, search,
// right-click menu, drawing and measuring, routes, tracks, offline areas and settings. Parts are loaded when first
// used (panels/*.js).
//
// Contract (shell view): mount(el, {bus, state, api}); show(); hide()
// Bus: listens to view:open (at {lat, lon, zoom?} or {e, n}), layers:changed, poi:changed, pin, settings:changed,
//      workshop:installed (layer and marker mods: the lists are read again);
//      sends view:open (3D / Jame), pin, cave:focus.
// Keys (when the map is shown and no text field has focus): WASD pan (Shift faster), Ctrl+K search, L layers,
//      P markers, R drawing, M measure distance, Shift+M area, N route, T tracks, O offline, V lidar tools, C compare,
//      Esc close (with no panel open: leaves "Samo prva pomoč").
// Solo (firstaid.js "🗺 Samo prva pomoč"): soloOn(keep, exit) takes every other layer off the map, soloOff() puts them
//      back as they were (solo.js); meanwhile changes of layers and markers wait in the shared state.
// Test hook: in ?test=1 the view is globalThis.__fapMap.

import { openWindows } from "../shell/windows.js";
import { t, loadPartTexts } from "../shared/texts.js";
import { h, clear } from "../shell/dom.js";
import { passClicks } from "./canvasclick.js";
import { clearPlace, shownProps } from "./popupplace.js";
import { wgs84ToD96, d96ToWgs84 } from "../shared/coords.js";
import { net, bgFetch } from "../shared/net.js";
import { openMenu } from "../shell/menus.js";
import { createFab } from "../shell/fab.js";
import { MAP_BASIC } from "../shell/firststate.js";
import { createLegend } from "../shell/legend.js";
import { loadLeaflet } from "./leaflet.js";
import { MapLayers } from "./layers.js";
import { MapMarkers } from "./markers.js";
import { d96Cell } from "./grid.js";
import { createSolo } from "./solo.js";
import { attachHooks, attachNow, extensionNow, modsChanged, runningNow } from "../shared/extensions.js";
import { TOOL_MODS, toolOn } from "./toolmod.js";
import { mapForMod } from "./modmap.js";
import { createSteps } from "../shared/steps.js";
import { layerInfo } from "../shared/sources.js";
import { createPanelDocks } from "./docks.js";
import { rowPlace } from "../shared/modparts.js";
import { createCollections } from "../shared/collections.js";
import { failed } from "./panel.js";
import { createFrame } from "./frame.js";
import { createScaleBar } from "./scalebar.js";
import { scale } from "../shell/uisize.js";

const START = { center: [46.12, 14.82], zoom: 8 };
const SLOVENIA = [[45.42, 13.38], [46.88, 16.61]];   // the start and ⌂: the whole country, as large as the window lets it
const room = () => ({ paddingTopLeft: [24, 14], paddingBottomRight: [72 * scale(), 14] });   // the buttons on the right; under the pill there is only Austria
const VIEW_KEY = "/api/store/map/view";
const PANELS = { search: "./search.js", draw: "./draw.js", offline: "./offline.js",
  settings: "./settings.js", scale: "./scalepanel.js", compare: "./compare.js",
  firstaid: "./firstaid.js" };
const PAN_PX = 120;
// mods that cannot stand beside others: they take every click on the map as long as they are open (drevesa: a click measures a tree; slovenija-po-blokih: also a deeper zoom of every layer)
const ALONE = new Set(["drevesa", "slovenija-po-blokih"]);

let V = null;

export async function mount(el, ctx) {
  V = new MapView(el, ctx);
  await V.init();
}
// hidden: map loads still waiting in the shared queue (web/shared/net.js) wait until the map is shown again
export function show() { net.resume("map"); net.resume("map-slow"); V?.show(); }
export function hide() { net.pause("map"); net.pause("map-slow"); V?.hide(); }

export class MapView {
  constructor(el, { bus, state, api }) {
    Object.assign(this, { el, bus, state, api });
    this.test = new URLSearchParams(location.search).get("test") === "1";
    if (this.test) globalThis.__fapMap = this;
    this.panels = new Map();
    this.shownParts = new Map();        // id of a mod -> () => [{key, icon, name, where, off, on, open?}]: what it drew, one by one, for 📋 Vklopljeno (else it is one line)
    this.solo = createSolo();
    this.shown = true;
    this.shapeTools = [];               // what mods do with a drawn line or area (addShapeTool, draw.js)
    this._timers = new Set();
  }

  async init() {
    await loadPartTexts("map", "/map/sl.json");
    if (!document.querySelector("link[data-map-css]")) {
      // waited for: Leaflet looks at the map's CSS position when it starts; without map.css it writes its own
      // "position: relative" on the element, which then stays 0 px high = an empty map (2026-12-21, a slow stylesheet)
      await new Promise((done) => document.head.append(h("link", { rel: "stylesheet", href: "/map/map.css", dataset: { mapCss: "1" }, onload: done, onerror: done })));
    }
    const L = this.L = await loadLeaflet();
    passClicks(L);
    this.mapEl = h("div", { class: "m-map", id: "m-map" });
    this.bar = h("div", { class: "m-bar", id: "m-bar" });
    this.toastEl = h("div", { class: "m-toast", role: "status", hidden: true });
    this.panelHost = h("div", { class: "m-panels" });
    this.wrap = h("div", { class: "m-wrap" }, this.mapEl, this.panelHost, this.bar, this.toastEl);
    this.el.append(this.wrap);

    let view = START;
    try { const s = await this.api.get(VIEW_KEY); if (Array.isArray(s?.center) && s.center.length === 2 && s.center.every(Number.isFinite) && Number.isFinite(s.zoom)) view = s; } catch { /* first start */ }
    const map = this.map = L.map(this.mapEl, { center: view.center, zoom: view.zoom, zoomControl: false, preferCanvas: true,
      zoomSnap: 0.5, zoomDelta: 0.5, wheelPxPerZoomLevel: 110, maxZoom: 21, minZoom: 6, attributionControl: true });
    if (view === START) map.fitBounds(SLOVENIA, { ...room(), animate: false });
    map.attributionControl.setPrefix("Leaflet");
    map.createPane("overlays").style.zIndex = 300;
    map.createPane("cmpA").style.zIndex = 360;
    map.createPane("vectors").style.zIndex = 450;
    map.createPane("top").style.zIndex = 650;
    this.scale = createScaleBar({ map, el: this.el, state: this.state, bus: this.bus, t, onOpen: () => this.openPanel("scale") });
    map.on("moveend", () => this._saveView());
    // the bar shows the place under the mouse; after a jump (search, a link) the middle of the map until the mouse moves
    map.on("mousemove", (e) => { this._mouse = e.containerPoint; this._coords(e.latlng); });
    map.on("moveend zoomend", () => this._coords(this._mouse ? map.containerPointToLatLng(this._mouse) : map.getCenter()));
    map.on("popupopen", (e) => this._clearOfPanels(e.popup));
    map.on("popupclose", () => this._collapsePanels(false));
    this.panelHost.addEventListener("click", () => this._collapsePanels(false));   // a click on a folded panel opens it again

    this.ctx = { L, map, api: this.api, bus: this.bus, state: this.state, t, toast: (m) => this.toast(m),
      fetchJson: (url, ttl) => this.fetchJson(url, ttl), fetchText: (url, ttl) => this.fetchText(url, ttl),
      bgJson: (url, ttl) => this.fetchJson(url, ttl, true), bgText: (url, ttl) => this.fetchText(url, ttl, true),
      bg: (url, init) => bgFetch(url, { group: "map", priority: 6, init }), every: (fn, ms) => this.every(fn, ms),
      popup: (ll, content) => L.popup({ autoPanPadding: [40, 40], ...this._popupWidth(content) }).setLatLng(ll).setContent(content).openOn(map),
      view: this, openPanel: (n, arg) => this.openPanel(n, arg),
      addPanelTool: (tool) => this.docks.add(tool),       // a mod's panel as a fold in one of the map's own (docks.js)
      steps: (tool) => createSteps(tool, t) };      // ↶ ↷ 🗑 ↺ of a mod's panel (shared/steps.js)
    this.docks = createPanelDocks({ where: (n) => (toolOn(n) ? n : "draw"), ensure: (n) => this.ensurePanel(n), get: (n) => this.panels.get(n), t, need: (n) => this.fab.need(n),
      hushed: (mod) => this.collections.hushed(mod), float: () => this.panelHost, toRow: (mod) => !!this.collections?.toRow(mod), lit: (id) => !!this.fab.button(id)?.classList.contains("on"),
      show: (n) => (this.panels.get(n)?.isOpen?.() ? null : this.openPanel(n)) });
    this.layers = new MapLayers(this.ctx);
    this.markers = new MapMarkers(this.ctx);
    await Promise.all([this.layers.load(), this.markers.init()]);
    this._applySettings();
    this.frame = createFrame(this.ctx);
    this.layers.onBase = (id) => this.frame.base(id);
    this.layers.sync(this.state.get("base"), this.state.get("overlays"));
    this.markers.setActive(this.state.get("poi"));
    this._buildRail();
    this._wireNetwork();
    this._wireBus();
    this._wireKeys();
    this._wireClicks();
    this.every(() => this.markers.retry(), 30000);
    this._coords(map.getCenter());
    // the extensions' map parts (docs/EXTENSIONS.md, host "map": the same ctx as the map's own parts); not waited for,
    // so a slow or broken mod never holds the map back (attachHooks logs a failed one)
    attachHooks("map", { ...this.ctx, forExtension: (e, scope) => mapForMod(this.ctx, e, scope) });
    await this.ensurePanel("draw");
    const at = this.bus.last("view:open");
    if (at?.view === "map" && at.at) this.goTo(at.at);
    const pin = this.bus.last("pin");
    if (pin && pin.from !== "map") this.showPin(pin);
    if (this.bus.last("lidar:open")) this._openLidar();
  }

  _openLidar() { if (!this.panels.get("lidar")?.isOpen?.()) this.openPanel("lidar"); }          // asked for in Slovenija 3D (menu3d.js)

  // ---------------------------------------------------------------- helpers
  // an outside address through the app's cache; bg = a background refresh: it goes through the shared queue
  // (web/shared/net.js, group "map", waits while the map is hidden); without bg the user waits for it (search, route)
  _fetch(url, ttl, bg) {
    const u = `/api/map/fetch?ttl=${Math.round(ttl)}&url=${encodeURIComponent(url)}`;
    return bg ? bgFetch(u, { group: "map", priority: 6 }) : fetch(u);
  }

  async fetchJson(url, ttl = 86400, bg = false) {
    const r = await this._fetch(url, ttl, bg);
    if (!r.ok) {
      const body = await r.text().catch(() => "");
      let said = "";
      try { said = JSON.parse(body).error; } catch { /* a plain text of the service: in body */ }
      throw Object.assign(new Error(said || `HTTP ${r.status}`), { status: r.status, body });
    }
    return r.json();
  }

  async fetchText(url, ttl = 86400, bg = false) {
    const r = await this._fetch(url, ttl, bg);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.text();
  }

  // every(fn, ms) -> stop(): a repeating refresh that runs only while the map is shown (the review of 2026-12-13:
  // weather, flights, stations, NAP and team work kept polling behind the other views); a tick missed while the map
  // was hidden runs once when it is shown again
  every(fn, ms) {
    const job = { fn, missed: false, id: 0 };
    job.id = setInterval(() => { if (this.shown) fn(); else job.missed = true; }, ms);
    this._timers.add(job);
    return () => { clearInterval(job.id); this._timers.delete(job); };
  }

  // "Brez povezave" (the network switch of Nastavitve and of the offline panel): while it is on, the map gets only
  // tiles that are already saved, so a pill above the bottom bar says so and switches the network back on
  async _wireNetwork() {
    this.netEl = h("div", { class: "m-net-off", id: "m-net-off", role: "status", hidden: true },
      h("span", {}, t("map.offline.pill")),
      h("button", { type: "button", id: "m-net-on", onclick: () => this.setNetwork(false) }, t("map.offline.pill_on")));
    this.wrap.append(this.netEl);
    this.bus.on("map:network", ({ offline }) => this._showNetwork(offline));
    const r = await this.api.get("/api/map/network").catch(() => null);
    if (r) this._showNetwork(!!r.offline);
  }

  _showNetwork(offline) {
    const was = this._offline;
    this._offline = offline;
    this.netEl.hidden = !offline;
    if (was && !offline) {               // tiles that failed while offline: off and on again (Leaflet's redraw() would ask
      for (const l of this.layers.owned()) {   // for zoom 12.5 tiles at the map's half zoom steps)
        const m = l._map;
        if (m) { m.removeLayer(l); m.addLayer(l); }
      }
    }
  }

  async setNetwork(offline) {
    const r = await this.api.put("/api/map/network", { offline }).catch(failed({ view: this, t }));
    if (!r) return;
    this.bus.emit("map:network", { offline: !!r.offline });
    this.toast(r.offline ? t("map.offline.now_offline") : t("map.offline.now_online"));
  }

  toast(msg, ms = 4500) {
    this.toastEl.textContent = msg;
    this.toastEl.hidden = false;
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { this.toastEl.hidden = true; }, ms);
  }

  _saveView() {
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => {
      const c = this.map.getCenter();
      this.api.put(VIEW_KEY, { center: [+c.lat.toFixed(5), +c.lng.toFixed(5)], zoom: this.map.getZoom() }).catch(() => {});
    }, 800);
  }

  settings() { return { coordFormat: "dec", ...(this.state.get("settings").map || {}) }; }

  _applySettings() {
    const s = this.settings();
    this.layers.setBaseOpacity(s.baseOpacity ?? 1);
  }

  fmtLatLon(lat, lon) {
    if (this.settings().coordFormat !== "dms") return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
    const dms = (v, p, n) => {
      const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60), s = ((a - d) * 60 - m) * 60;
      return `${d}°${String(m).padStart(2, "0")}'${s.toFixed(1).padStart(4, "0")}"${v >= 0 ? p : n}`;
    };
    return `${dms(lat, "N", "S")} ${dms(lon, "E", "W")}`;
  }

  _coords(ll) {
    const { e, n } = wgs84ToD96(ll.lat, ll.lng);
    const cell = d96Cell(ll.lat, ll.lng).id;
    clear(this.bar).append(
      h("span", { id: "m-bar-wgs" }, `WGS84 ${this.fmtLatLon(ll.lat, ll.lng)}`),
      h("span", { id: "m-bar-d96" }, `D96/TM e ${e.toFixed(0)} n ${n.toFixed(0)}`),
      h("span", { title: t("map.bar.cell_title") }, `${t("map.bar.cell")} ${cell}`),
      h("span", {}, `${t("map.bar.zoom")} ${this.map.getZoom()}`));
  }

  // ---------------------------------------------------------------- rail
  // the right column of buttons as in FAP MAP 2.0 (web/shell/fab.js): grip, fold, ⚙, views pill, then these in the
  // user's order (Nastavitve → Gumbi na zaslonu); a button lights up while its panel is open
  _buildRail() {
    const B = (id, icon, fn, text) => ({ id, icon, text, label: t(`map.rail.${id}`), onClick: fn, elId: `m-btn-${id}` });
    const all = [
      B("layers", "layers", () => this._menu("layers")),
      B("poi", "pin", () => this._menu("poi")),
      B("legend", "legend", () => this.legend.toggle()),          // 📋 Vklopljeno: what is on, 🧹 Počisti vse (shell/legend.js)
      B("search", "search", () => this.openPanel("search")),
      B("draw", "pencil", () => this.openPanel("draw")),
      B("locate", "locate", () => this.locate()),
      B("compare", "columns", () => this.openPanel("compare")),
      B("offline", "wifiOff", () => this.openPanel("offline")),
      { ...B("mods", null, () => this.collections.toggle(), "🧩"), label: t("modi.button") },
      B("zoomin", "plus", () => this.map.zoomIn()),
      B("zoomout", "minus", () => this.map.zoomOut()),
      B("home", "home", () => this.map.flyToBounds(SLOVENIA, { ...room(), duration: 0.8 })),
    ];
    this.railButtons = all.map((b) => b.id);
    // the map's buttons were kept in settings.map before 2026-12-12 (order, hidden): taken over once
    const legacy = () => {
      const m = this.state.get("settings").map || {};
      return m.buttonOrder || m.hiddenButtons ? { order: m.buttonOrder || [], hidden: m.hiddenButtons || [] } : null;
    };
    this.fab = createFab({ viewId: "map", host: this.wrap, state: this.state, t, buttons: all, legacy, shown: [...MAP_BASIC, ...Object.keys(TOOL_MODS)],
      onSettings: () => this.openPanel("settings"), onMod: (b) => this.docks.entry(b), onGone: (id) => this.docks.leave(id) });
    this.collections = createCollections({ viewId: "map", host: this.el, fab: this.fab, docks: () => this.docks, bus: this.bus, api: this.api, t, state: this.state,
      toast: (m) => this.toast(m), openMenu: (kind) => this._menu(kind, true) });      // asked to be there: an open one is not closed
    // from here on only the mods add buttons (view.fab.add in their hooks): a line in one of the app's windows (docks.js entry)
    const add = this.fab.add;
    this.fab.add = (b) => add({ ...b, mod: b.column ? undefined : b.mod || true });      // column: one of the app's own tools (toolmod.js)
    this.rail = this.fab.el;
    this.rail.id = "m-rail";
    this.legend = createLegend({ api: this.api, bus: this.bus, state: this.state, host: this.el, filter3d: false,
      onToggle: (on) => this.fab?.setOn("legend", on), onCount: (n) => this.fab?.setCount("legend", n), parts: () => this._shownParts(), openMenu: (kind) => this._menu(kind, true) });
    this.map.on("layeradd layerremove", () => this.legend.changed());        // a mod drew something, a track came …
    this.wrap.append(this.rail);
    // a panel's button lights up while the panel is open
    const sync = () => { for (const [n, p] of this.panels) this.fab.setOn(n, !!p.isOpen?.()); };
    new MutationObserver(sync).observe(this.panelHost, { subtree: true, attributes: true, attributeFilter: ["hidden"], childList: true });
    new MutationObserver(sync).observe(this.wrap, { childList: true });
    this._lit = new MutationObserver(sync);                                  // the search box stands over the map itself and closes by itself (Esc, a result): ensurePanel
  }

  async _menu(kind, stay = false) {
    await openMenu(kind, { stay, state: this.state, api: this.api, t, anchor: this.el, filter3d: false, map: true, mapView: this, tools: () => this.docks.tools(kind) });
  }

  // what is on the map besides ▤ Sloji and 📍 Markerji, for 📋 Vklopljeno (shell/legend.js)
  _shownParts() {
    if (this.solo.on) return this._parts || [];              // first aid has the map for itself for a while
    const P = (name) => this.panels.get(name), go = (name) => () => { if (!P(name)?.isOpen?.()) this.openPanel(name); };
    const out = [...(this.shownParts?.values() || [])].flatMap((list) => list());
    for (const [name, icon, where] of [["draw", "✏", t("shown.drawing")], ["tracks", "👣", t("shown.track")]]) {
      for (const x of P(name)?.onMap() || []) out.push({ key: `${name}:${x.key}`, icon, name: x.name, where, open: go(name), off: () => P(name).show(x.key, false), on: () => P(name).show(x.key, true) });
    }
    const route = P("route");
    let back = null;
    if (route?.used()) out.push({ key: "route", icon: "🧭", name: t("shown.route_name"), where: t("shown.route"), open: go("route"), off: () => { back = route.empty(); }, on: () => back?.() });
    const pin = this.pin;
    if (pin && this.map.hasLayer(pin)) out.push({ key: "pin", icon: "📌", name: t("shown.pin"), off: () => pin.remove(), on: () => pin.addTo(this.map) });
    for (const { ext, scope } of runningNow()) {
      const d = scope.drawing;
      if (Object.values(TOOL_MODS).includes(ext.id) || this.shownParts?.has(ext.id)) continue;       // told above, one by one
      if (d?.on()) out.push({ key: `mod:${ext.id}`, icon: ext.icon || "🧩", name: ext.name || ext.id, where: t("shown.mod"), open: () => { if (!this.collections.open(ext.id)) this.collections.toggle(); }, off: () => d.hide(), on: () => d.show() });
    }
    return (this._parts = out);
  }

  // a panel module, made once (drawings and tracks show on the map from the start, before their panel is opened)
  async ensurePanel(name) {
    const path = PANELS[name];
    if (!path && !TOOL_MODS[name]) return null;
    let p = this.panels.get(name) || (path ? null : await this._startTool(name));
    if (!p) {
      const mod = await import(path);
      p = this.panels.get(name);                 // another caller (a mod's fold at the start) may have made it meanwhile
      if (!p) { p = mod.createPanel(this.ctx); this.panels.set(name, p); }
    }
    if (p.el && !p.el.isConnected) (name === "search" ? this.el.querySelector(".m-wrap") : this.panelHost).append(p.el);
    if (p.el && name === "search") this._lit?.observe(p.el, { attributes: true, attributeFilter: ["hidden"] });
    return p;
  }

  // a tool that is a mod (toolmod.js) and is asked for while it is off (»Pot do sem«, a mod that uses the ways): it runs until the app ends, its
  // tick in 🧩 Modi stays as it is
  _startTool(name) {
    const id = TOOL_MODS[name], going = (this._starting ||= new Map());
    if (!going.has(name)) going.set(name, (async () => {
      if (!extensionNow(id)) {
        const rec = await this.api.post(`/api/workshop/run/${id}`, {});
        await modsChanged([{ id, version: rec.version, enabled: true, type: "extension" }]);
      }
      await attachNow(id, "map");
      const p = this.panels.get(name);
      if (!p) throw new Error(t("map.tool_off", { name: t(`shown.tool_${name}`) }));
      return p;
    })().finally(() => going.delete(name)));
    return going.get(name);
  }

  // for mods (docs/EXTENSIONS.md): a tool for a drawn line or area, {id, label, title, kind: "line" | "area",
  // run({coords: [[lat, lon] …], name})}: buttons in the drawing panel and at every line / area
  addShapeTool(tool) {
    this.shapeTools = [...this.shapeTools.filter((s) => s.id !== tool.id), tool];
    this.panels.get("draw")?.refresh();
  }

  removeShapeTool(tool) {                    // the mod was switched off (modmap.js)
    this.shapeTools = this.shapeTools.filter((s) => s !== tool);
    this.panels.get("draw")?.refresh();
  }

  // the user draws one line or area on the map (Enter or a click on the last point ends) -> [[lat, lon] …] or null
  async drawShape(kind) { return (await this.ensurePanel("draw")).ask(kind); }

  // the side panels of the app close each other and make room for a mod; the windows of mods stay beside each other (user, 1. 1. 2027: »Da, vsi modi«). ofMod: written on the panel by
  // modmap.js. A mod that opens its own panel (view.panels.set) calls it too
  // (one that lies in a core panel, docks.js, keeps that panel and opens it when it is closed)
  closeOthers(panel) {
    const inRow = (q) => q.el?.dataset.noWindow !== undefined;            // it stands in a row of 🧩 Modi (docks.js rowTool): nobody is in its way
    if (inRow(panel) || rowPlace("map", [...this.panels].find(([, q]) => q === panel)?.[0])) return;
    const host = this.docks.hostOf(panel);
    const together = (p) => p.ofMod && !ALONE.has(p.ofMod);
    const holds = (q) => [...this.panels.values()].some((o) => o !== panel && o.ofMod && o.isOpen?.() && this.docks.hostOf(o) === q);      // an open tool of a mod stands in it
    for (const q of this.panels.values()) if (q !== panel && q !== host && q.exclusive && q.isOpen?.() && !inRow(q) && !(together(panel) && (together(q) || holds(q)))) q.close();
    if (host && !host.isOpen()) host.open();
  }

  async openPanel(name, arg) {
    const p = await this.ensurePanel(name).catch((e) => this._notLoaded(e));
    if (!p) return null;
    if (p.isOpen?.() && arg === undefined && name !== "search") { p.close(); this.fab?.setOn(name, false); return p; }
    this.closeOthers(p);
    const done = openWindows()?.asked("map");
    p.open(arg);
    done?.();                                  // open already, but only its bar was left
    this.fab?.setOn(name, !!p.isOpen?.());
    return p;
  }

  // a part of the page that did not come (its file is asked at the first click): the user hears why nothing opens
  async _notLoaded(e) {
    console.error(e);
    const up = await this.api.get("/api/core/status").then(() => true, (x) => !!x.status);
    failed({ view: this, t })(up ? { status: 1, message: e.message } : e);
    return null;
  }

  // A popup is seen whole when it opens and when it grows: the map moves so that it stands beside the button column, the windows and the row of
  // the views, wherever they are (they lie above the map: a covered button would not take the click). No such place: the side panels at the left
  // edge fold to their bars (shell/windows.js) until the popup closes.
  _clearOfPanels(popup) {
    if (popup.options.autoPan === false || !popup.getElement()) return;
    if (popup.options.big) {                           // the window or the phone was turned: the width is another
      const turned = () => { Object.assign(popup.options, this._popupWidth(popup.getContent())); popup.update(); if (popup.options.wide) this._railAway(popup); };
      this.map.on("resize", turned);
      popup.once("remove", () => this.map.off("resize", turned));
    }
    if (popup.options.wide) this._railAway(popup);      // the whole width of a phone: no place beside the buttons
    let mine = true;                                  // until the user moves the map: then it stays as they put it
    popup._adjustPan = () => { if (mine && popup.isOpen() && popup.getElement()) this._keepSeen(popup); };      // Leaflet asks for it again with every new content
    popup._adjustPan();
    // text that comes later (the address, the height) makes it higher without Leaflet knowing
    const grown = new ResizeObserver(() => popup._adjustPan()), el = popup.getElement(), left = () => { mine = false; grown.disconnect(); };
    grown.observe(el);
    this.map.once("dragstart zoomstart", left);
    popup.once("remove", () => { grown.disconnect(); this.map.off("dragstart zoomstart", left); });
  }

  _keepSeen(popup) {
    this.map._panAnim?.stop();                         // its place is measured at rest
    const m = this.mapEl.getBoundingClientRect(), k = scale();
    const move = (windows = ", .fw-win:not(.fw-away), .fw-bar") => {
      const q = popup.getElement().getBoundingClientRect();
      const over = [...(this.rail.classList.contains("m-under") ? [] : [this.rail]), ...document.querySelectorAll(`.view-pill, .m-search:not([hidden])${windows}`)]
        .map((el) => el.getBoundingClientRect()).filter((r) => r.width && r.height).map((r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom }));
      const to = clearPlace({ x: q.left, y: q.top, w: q.width, h: q.height }, { l: m.left + 8 - (popup.options.wide ? 4 : 0), t: m.top + (popup.options.wide ? 44 * k : 8), r: m.right - 8, b: m.bottom - 30 * k }, over, 8 * k);
      if (!to) return false;
      const dx = Math.round(q.left - to.x), dy = Math.round(q.top - to.y);
      if (dx || dy) this.map.panBy([dx, dy]);
      return true;
    };
    if (move()) return;
    const open = [...this.panelHost.querySelectorAll(".m-panel:not([hidden])")].filter((p) => {      // moved away (windows.js): not in the way
      const r = p.getBoundingClientRect();
      return r.width && r.left - m.left < 60 * k && r.top - m.top < 100 * k;
    });
    if (open.length) { this._collapsePanels(true); if (move()) return; }
    if (!open.length && move("")) return;              // a window over the whole map: at least beside the buttons
    if (popup.options.big && !this.rail.classList.contains("m-under")) { this._railAway(popup); if (move()) return; }      // a marker's rows are read: the buttons wait
    // still none: under the folded bars, at the usual distance from the edges
    const side = popup.options.autoPanPadding[0];
    popup.options.autoPanPaddingTopLeft = [side, Math.max(40, ...open.map((p) => p.getBoundingClientRect().bottom - m.top + 10))];
    const rail = this.rail.getBoundingClientRect();
    popup.options.autoPanPaddingBottomRight = [!this.rail.classList.contains("m-under") && rail.left > m.left + m.width / 2 ? Math.max(side, m.right - rail.left + 10) : side, 40];      // beside the buttons
    Object.getPrototypeOf(popup)._adjustPan.call(popup);
  }

  // the button column is out of sight until this popup closes
  _railAway(popup) {
    if (popup.railAway) return;
    const seen = popup.railAway = () => {             // dragged out of the picture: the buttons are back
      const p = popup.getElement()?.getBoundingClientRect(), m = this.mapEl.getBoundingClientRect();
      this.rail.classList.toggle("m-under", !!p && p.right > m.left && p.left < m.right && p.bottom > m.top && p.top < m.bottom);
    };
    this.rail.classList.add("m-under");
    this.map.on("moveend", seen);
    popup.once("remove", () => { popup.railAway = null; this.map.off("moveend", seen); this.rail.classList.remove("m-under"); });
  }

  // what a marker says is wide enough to read; on a narrow screen it takes the whole width (Leaflet counts in the px of the popup: the text size Aa)
  _popupWidth(content) {
    if (!content?.classList?.contains("m-pop-big")) return { maxWidth: 340 };
    const w = Math.floor(this.mapEl.getBoundingClientRect().width / scale()) - 60;      // 48 are its own edges
    return w < 400 ? { maxWidth: w, minWidth: w, autoPanPadding: [6, 40], wide: true, big: true } : { maxWidth: 420, minWidth: 400, autoPanPadding: [40, 40], wide: false, big: true };
  }

  _collapsePanels(on) {
    this.panelHost.classList.toggle("m-folded", on);
    openWindows()?.sync();                       // a divided window is one bar with tabs then
  }

  // ---------------------------------------------------------------- moving and pins
  goTo(at) {
    if (!this.mapEl.offsetWidth) { this._pending = at; return; }       // hidden: Leaflet would centre wrongly
    this._pending = null;
    let lat = at.lat, lon = at.lon;
    if ((lat == null || lon == null) && at.e != null) ({ lat, lon } = d96ToWgs84(at.e, at.n));
    if (lat == null) return;
    this._mouse = null;                          // the bar follows the jump, not the old place of the mouse
    this.map.setView([lat, lon], at.zoom || Math.max(this.map.getZoom(), 15));
    this.showPin({ lat, lon });
  }

  showPin({ lat, lon }) {
    const { L } = this;
    this.pin?.remove();
    this.pin = L.marker([lat, lon], { pane: "top", icon: L.divIcon({ className: "", iconSize: [22, 22], iconAnchor: [11, 22],
      html: '<div class="m-pin"></div>' }) }).addTo(this.map);
    this.pin.on("click", () => this.whatsHere(L.latLng(lat, lon)));
  }

  async locate() {
    if (!navigator.geolocation) { this.toast(t("map.locate.none")); return; }
    navigator.geolocation.getCurrentPosition((p) => {
      const ll = [p.coords.latitude, p.coords.longitude];
      this.map.setView(ll, Math.max(this.map.getZoom(), 15));
      this.locMarker?.remove();
      this.locMarker = this.L.circle(ll, { radius: p.coords.accuracy || 20, pane: "top", color: "#2563eb", weight: 2, fillOpacity: 0.15 }).addTo(this.map);
    }, () => this.toast(t("map.locate.denied")), { enableHighAccuracy: true, timeout: 15000 });
  }

  // "Kaj je tukaj?": address (Nominatim), height (lidar), D96 cell, coordinates
  async whatsHere(ll) {
    const { e, n } = wgs84ToD96(ll.lat, ll.lng);
    const addr = h("div", { class: "muted", id: "m-here-addr" }, t("map.here.loading"));
    const height = h("div", { id: "m-here-h" }, "");
    const pop = h("div", { class: "m-pop", id: "m-here" }, h("b", {}, t("map.here.title")), addr, height,
      h("div", { class: "m-pop-coords" }, `WGS84 ${this.fmtLatLon(ll.lat, ll.lng)}`),
      h("div", { class: "m-pop-coords" }, `D96/TM e ${e.toFixed(1)} n ${n.toFixed(1)} · ${t("map.bar.cell")} ${d96Cell(ll.lat, ll.lng).id}`),
      h("div", { class: "m-pop-btns" },
        h("button", { type: "button", class: "m-btn", onclick: () => this.bus.emit("view:open", { view: "3d", at: { e, n } }) }, t("map.ctx.here3d")),
        h("button", { type: "button", class: "m-btn", onclick: (ev) => this.copy(`${ll.lat.toFixed(6)}, ${ll.lng.toFixed(6)}`, ev.target) }, t("map.copy"))));
    this.ctx.popup(ll, pop);
    this.api.get(`/api/terrain/height?e=${e.toFixed(2)}&n=${n.toFixed(2)}`)
      .then((r) => { height.textContent = t("map.here.height", { h: r.h.toFixed(1).replace(".", ",") }); }).catch(() => {});
    try {
      const r = await this.fetchJson(`https://nominatim.openstreetmap.org/reverse?lat=${ll.lat.toFixed(6)}&lon=${ll.lng.toFixed(6)}&format=json&addressdetails=1&zoom=18&accept-language=sl`, 30 * 86400);
      addr.textContent = r.display_name || t("map.here.no_address");
    } catch { addr.textContent = t("map.here.no_address"); }
  }

  copy(text, btn) {
    navigator.clipboard.writeText(text).then(() => { if (btn) btn.textContent = t("map.copied"); else this.toast(t("map.copied")); },
      () => this.toast(text));
  }

  // ---------------------------------------------------------------- clicks: feature info, right-click menu
  _wireClicks() {
    let timer = null;
    this.map.on("click", (e) => {                            // (the first to hear a click)
      this.turnOf(e);
      clearTimeout(timer);
      if (this.toolActive() || this.solo.on) return;
      timer = setTimeout(() => this._featureInfo(e.latlng), 300);
    });
    this.map.on("zoomstart dblclick", () => clearTimeout(timer));
    this.map.on("contextmenu", (e) => { if (!this.toolActive()) import("./ctxmenu.js").then((m) => m.openContextMenu(this.ctx, e)).catch((x) => this._notLoaded(x)); });
  }

  toolActive() { return this.mapEl.classList.contains("m-tool-on"); }
  // who waits for a click on the map: several windows of mods may, the last one gets it (a click in the window of another one puts that one last, modmap.js); "" = the app's own tools
  setTool(on, who = "") {
    this._takers = (this._takers || []).filter((x) => x !== who);
    if (on) this._takers.push(who);
    const any = this._takers.length > 0;
    this.mapEl.classList.toggle("m-tool-on", any); this.collections?.picking(any); this.map.doubleClickZoom[any ? "disable" : "enable"]();
  }
  clickFor() { return this._takers?.at(-1) ?? null; }
  // the same for everyone who hears this one click, also when the first of them has given its turn back
  turnOf(e) { if (!this._turn || this._turn.e !== e) this._turn = { e, who: this.clickFor() }; return this._turn.who; }
  raiseTool(who) { if (this._takers?.includes(who) && ![who, ""].includes(this.clickFor())) this.setTool(true, who); }

  async _featureInfo(ll) {
    const z = this.map.getZoom();
    const shown = this.state.get("overlays").filter((o) => o.visible !== false).map((o) => this.layers.cfg(o.id));
    // what the mods tell about their own layers (shared/sources.js): at once, the answers of the servers come under it
    const place = { lat: ll.lat, lon: ll.lng, ...wgs84ToD96(ll.lat, ll.lng) };
    const told = [...new Set(shown.map((c) => c && !(c.zoom?.min > z) && layerInfo(c.id)?.at).filter(Boolean))].map((at) => {
      try { return at(place); } catch (e) { console.error("layer info", e); return null; }
    }).filter(Boolean);
    const box = h("div", { class: told.length ? "m-pop m-pop-big" : "m-pop", id: "m-fi" }, h("b", {}, t("map.fi.title")), ...told);
    const pop = told.length ? this.ctx.popup(ll, box) : null;
    if (pop) box.addEventListener("fapmap:grown", () => { if (pop.isOpen()) pop.update(); });
    const layers = shown
      .filter((c) => c && c.type === "wms" && !c.version && !(c.zoom?.min > z) && /(^|\.)(ipi\.eprostor\.gov\.si|gis\.arso\.gov\.si)$/.test(new URL(c.url).hostname));
    if (!layers.length) return;
    const res = 2 * 20037508.342789244 / (256 * 2 ** z), p = this.L.CRS.EPSG3857.project(ll), PX = 101, half = (PX / 2) * res;
    const hits = (await Promise.all(layers.map(async (cfg) => {
      const q = new URLSearchParams({ SERVICE: "WMS", REQUEST: "GetFeatureInfo", VERSION: "1.3.0", LAYERS: cfg.params.layers,
        QUERY_LAYERS: cfg.params.layers, STYLES: "", CRS: "EPSG:3857", BBOX: [p.x - half, p.y - half, p.x + half, p.y + half].map((v) => v.toFixed(2)).join(","),
        WIDTH: PX, HEIGHT: PX, I: 50, J: 50, INFO_FORMAT: "application/json", FEATURE_COUNT: 5, BUFFER: 6 });
      try {
        const r = await this.fetchJson(`${cfg.url}${cfg.url.includes("?") ? "&" : "?"}${q}`, 7 * 86400);
        return { cfg, features: (r?.features || []).filter((f) => shownProps(f).length) };
      } catch { return { cfg, features: [] }; }
    }))).filter((x) => x.features.length);
    if (!hits.length) return;
    const blocks = hits.flatMap(({ cfg, features }) => features.slice(0, 5).map((f) => h("div", { class: "m-fi" },
      h("div", { class: "m-fi-title" }, cfg.name),
      h("dl", { class: "m-kv" }, shownProps(f).slice(0, 14)
        .map(([k, v]) => [h("dt", {}, k), h("dd", {}, String(v))])))));
    box.append(...blocks);
    if (!pop) this.ctx.popup(ll, box); else if (pop.isOpen()) pop.update();
  }

  // ---------------------------------------------------------------- bus and keys
  _wireBus() {
    const b = this.bus;
    b.on("view:open", ({ view, at }) => { if (view === "map" && at) this.goTo(at); });
    b.on("lidar:open", () => this._openLidar());
    b.on("layers:changed", ({ base, overlays }) => { if (this._soloWaits()) return; this.layers.sync(base, overlays); });
    b.on("poi:changed", ({ categories }) => { if (this._soloWaits()) return; this.markers.setActive(categories || []); });
    b.on("pin", (p) => { if (p.from !== "map") this.showPin(p); });
    b.on("settings:changed", ({ key }) => {
      if (key === "map") this._applySettings();
      // without the line with the coordinates the map is higher; a hidden map has no size and would come back moved by half of it: show() measures it then
      if (key === "ui") setTimeout(() => { if (this.mapEl.offsetWidth) this.map.invalidateSize({ pan: false }); }, 0);
    });
    b.on("workshop:installed", async () => {          // 🧩 Modi: a layer / marker mod came, went or was switched
      const read = await Promise.allSettled([this.layers.reload(), this.markers.reload(this.state.get("poi"))]);
      if (read.some((r) => r.status === "rejected")) this.toast(t("map.layers.not_read"), 9000);       // what was read before stays
      if (!this.solo.on) this.layers.sync(this.state.get("base"), this.state.get("overlays"));
    });
  }

  _wireKeys() {
    window.addEventListener("keydown", (e) => {
      if (this.el.hidden || this.state.get("view") !== "map") return;
      const tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || e.target.isContentEditable) {
        if (e.key === "Escape") e.target.blur();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); this.openPanel("search"); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase(), step = PAN_PX * (e.shiftKey ? 3 : 1);
      const pan = { w: [0, -step], s: [0, step], a: [-step, 0], d: [step, 0] }[k];
      if (pan) { this.map.panBy(pan, { animate: true, duration: 0.15 }); e.preventDefault(); return; }
      const act = { l: () => this._menu("layers"), p: () => this._menu("poi"), r: () => this.openPanel("draw"),
        o: () => this.openPanel("offline"), ...Object.fromEntries([["n", "route"], ["t", "tracks"], ["v", "lidar"]].filter(([, n]) => toolOn(n)).map(([key, n]) => [key, () => this.openPanel(n)])),
        c: () => this.openPanel("compare"), m: () => this.openPanel("draw", { measure: e.shiftKey ? "area" : "line" }) }[k];
      if (act) { e.preventDefault(); act(); return; }
      if (e.key === "Escape") {
        this.map.closePopup();
        const open = [...this.panels.values()].find((p) => p.isOpen?.());
        if (open) open.escape ? open.escape() : open.close();
        else if (this.solo.on) this._soloExit?.();
      }
    });
  }

  // ---------------------------------------------------------------- solo ("🗺 Samo prva pomoč")
  _onMap() { const out = []; this.map.eachLayer((l) => out.push(l)); return out; }

  _soloState() { return { base: this.state.get("base"), overlays: this.state.get("overlays"), poi: this.state.get("poi") }; }

  _soloWaits() {
    if (!this.solo.on) return false;
    this.toast(t("map.firstaid.solo_waits"));
    return true;
  }

  // keep: layers that stay (renderers, popups and tooltips always stay with their owners); exit() leaves (Esc)
  soloOn(keep = [], exit = null) {
    if (this.solo.on) return;
    const { L } = this;
    this.map.closePopup();
    const onMap = this._onMap();
    const fixed = onMap.filter((l) => l instanceof L.Renderer || l instanceof L.DivOverlay);
    const hidden = this.solo.enter({ onMap, keep: [...keep, ...fixed],
      managed: [...this.layers.owned(), ...this.layers.retiringLayers(), ...this.markers.owned()],
      children: (l) => (l instanceof L.LayerGroup ? l.getLayers() : []), state: this._soloState() });
    for (const l of hidden) this.map.removeLayer(l);
    this._soloExit = exit;
    this.mapEl.classList.add("m-solo");
  }

  soloOff() {
    if (!this.solo.on) return;
    const owned = new Set([...this.layers.owned(), ...this.markers.owned()]);
    const st = this._soloState();
    const r = this.solo.leave({ onMap: this._onMap(), owned: (l) => owned.has(l), state: st });
    this._soloExit = null;
    this.mapEl.classList.remove("m-solo");
    for (const l of r.back) l.addTo(this.map);
    if (r.changed.includes("base") || r.changed.includes("overlays")) this.layers.sync(st.base, st.overlays);
    if (r.changed.includes("poi")) this.markers.setActive(st.poi);
    this.markers.reattach();
    this.frame.check();                                      // the zoom may be another one than when it was taken off
  }

  show() {
    this.shown = true;
    for (const job of this._timers) if (job.missed) { job.missed = false; job.fn(); }
    setTimeout(() => {
      if (!this.map) return;
      this.map.invalidateSize();
      if (this._pending) this.goTo(this._pending);
    }, 0);
  }
  hide() { this.shown = false; }
}
