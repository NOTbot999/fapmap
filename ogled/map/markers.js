// Markers on the map: the same categories as the 3D view (data/layers/poi.json via /api/layers/poi, shared state
// "poi"). Each category is one fast canvas layer (points.js).
//   another source   from an extension (web/shared/sources.js; the mod Jame: "caves", the cave register as green
//                     markers, clustered; the popup opens the cave card in Jame)
//   source "safecaves" show caves and closed caves from OpenStreetMap (/api/map/poi/{id}; the rule is on the server,
//                     app/map/safecaves.py): the popup says "Turistična jama – obisk z vodnikom" or "Zaprta jama –
//                     vstop prepovedan" and the OSM source; the only caves of the public build
//   source "local"    the app's point files (hydrants, AED)
//   source "overpass" OpenStreetMap for the whole of Slovenia at once (/api/map/poi/{id}, kept 14 days)
//   source "firstaid" first aid from OpenStreetMap per block of the view (firstaid.js, /api/map/firstaid/points)
//   source "mod"      a marker mod (🧩 Modi): its points from c.url (/api/workshop/markers/<id>?v=<version>), with the
//                     mod's emoji and colour
// Tooltips are text nodes (names from OpenStreetMap or a mod are never read as HTML).
// A category that fails is asked again after 20 s … 5 min (like 3D); the toast says so once.
//
// Contract:
//   const K = new MapMarkers(ctx)      ctx = {L, map, api, bus, t, toast, popup(latlng, element)}
//   await K.init(); K.setActive([ids]); K.retry()   (call about once a minute)
//   await K.reload([ids])              the category list again (a mod was installed, switched or deleted): a category
//                                      that is gone or changed is dropped, then setActive(ids)
//   K.cats (Map id -> category), K.groups
//   K.owned() -> the layers of the active categories; K.reattach() puts back on the map those that are not (a category
//   that loaded while "Samo prva pomoč" had the map, view.solo, waits off the map)

import { d96ToWgs84, wgs84ToD96 } from "../shared/coords.js";
import { createPointLayer } from "./points.js";
import { h } from "../shell/dom.js";
import { onPoints, pointSource } from "../shared/sources.js";
import { infoRows, kindName, tagRows } from "../shared/osmtags.js";
import { tagList } from "../shared/markinfo.js";

const RETRY_MS = 20000, RETRY_MAX_MS = 300000;
const SLOW_MS = 20000;                // still loading after this: one line says the source is slow or down

export class MapMarkers {
  constructor(ctx) {
    this.ctx = ctx;
    this.cats = new Map();
    this.layers = new Map();          // id -> {layer, fails, retryAt, loading}
    this.active = new Set();
  }

  async init() {
    const doc = await this.ctx.api.get("/api/layers/poi");
    this.groups = doc.groups;
    for (const c of doc.categories) this.cats.set(c.id, c);
    onPoints((name) => { for (const id of this.active) if (this.cats.get(id).source === name) this._again(id); });
  }

  // an extension's source has other points: the layer on the map gets them when they are here, without a blink
  async _again(id) {
    const s = this.layers.get(id);
    if (!s) return;
    if (!s.layer) { s.again = true; return; }      // still loading (it asks once more when it is done), or it failed: _load asks the source itself
    const my = s.asked = (s.asked || 0) + 1;
    try {
      const pts = await this._points(this.cats.get(id));
      if (this.layers.get(id) !== s || s.asked !== my) return;
      s.layer.setPoints(pts);
      s.count = pts.length;
    } catch (e) { console.error(id, e); }
  }

  async reload(ids) {
    const old = this.cats;
    const doc = await this.ctx.api.get("/api/layers/poi");
    this.groups = doc.groups;
    this.cats = new Map(doc.categories.map((c) => [c.id, c]));
    for (const id of [...this.active]) {
      if (JSON.stringify(this.cats.get(id)) !== JSON.stringify(old.get(id))) { this._remove(id); this.active.delete(id); }
    }
    this.setActive(ids);
  }

  setActive(ids) {
    const next = new Set(ids.filter((id) => this.cats.has(id)));
    for (const id of this.active) if (!next.has(id)) this._remove(id);
    const added = [...next].filter((id) => !this.active.has(id));
    this.active = next;
    for (const id of added) this._load(id);
  }

  _remove(id) {
    const s = this.layers.get(id);
    if (s?.layer) this.ctx.map.removeLayer(s.layer);
    this.layers.delete(id);
  }

  async _points(c) {
    const { api } = this.ctx;
    const ll = (e, n) => d96ToWgs84(e, n);
    const ext = pointSource(c.source);                   // an extension's source (the mod Jame: "caves")
    if (ext) {
      const got = await ext.points(c);
      if (got.message && !this._said?.has(c.id)) {          // e.g. a missing key: said once
        (this._said ??= new Set()).add(c.id);
        this.ctx.toast(`${c.name}: ${got.message}`);
      }
      return got.map((p) => {
        const { lat, lon } = ll(p.e, p.n);
        return { fill: c.colour, emoji: c.emoji, ...p, lat, lng: lon };
      });
    }
    if (c.source === "mod") {
      if (!/^\/api\/workshop\/markers\//.test(c.url || "")) return [];
      const doc = await api.get(c.url);
      return doc.points.map(([E, N, name, sub, info]) => ({ ...this._ll(E, N), e: E, n: N, name, sub, info, fill: c.colour, emoji: c.emoji }));
    }
    if (c.source === "local") {
      const doc = await api.get(`/api/map/points/${c.id}`);
      return doc.points.map(([E, N, name, info]) => ({ ...this._ll(E, N), e: E, n: N, name, info, fill: c.colour, emoji: c.emoji }));
    }
    const doc = await api.bg(`/api/map/poi/${encodeURIComponent(c.id)}`, { priority: 2, group: "map" });
    return doc.points.map(([E, N, name, sub, info, tags]) => ({ ...this._ll(E, N), e: E, n: N, name, sub, info, tags, fill: c.colour, emoji: c.emoji }));
  }

  _ll(e, n) { const { lat, lon } = d96ToWgs84(e, n); return { lat, lng: lon }; }

  async _load(id) {
    const c = this.cats.get(id), { L, map } = this.ctx;
    const s = this.layers.get(id) || { fails: 0, retryAt: 0 };
    this.layers.set(id, s);
    s.loading = true;
    // a source that keeps answering "wait" (Overpass busy, 2026-12-14 test: "nalagam" for minutes without a word)
    const slow = setTimeout(() => {
      if (s.loading && this.layers.get(id) === s && !s.slowSaid) { s.slowSaid = true; this.ctx.toast(this.ctx.t("map.markers.slow", { name: c.name })); }
    }, SLOW_MS);
    try {
      if (c.source === "firstaid") {             // its own layer: asks the blocks of the view while it is shown
        const { createFirstAidLayer } = await import("./firstaid.js");
        if (this.layers.get(id) !== s) return;
        s.layer = createFirstAidLayer(this.ctx, c);
        if (!this._held()) s.layer.addTo(map);
        s.fails = 0;
        return;
      }
      const pts = await this._points(c);
      if (this.layers.get(id) !== s) return;
      const reg = !!pointSource(c.source)?.clusters;  // an extension's source may ask for clusters (the cave register)
      s.layer = createPointLayer(L, pts, { pane: "vectors", clusterBelow: reg ? 12 : 10, clusterMin: reg ? 60 : 2500,
        tooltip: (p) => document.createTextNode(`${c.emoji || ""} ${p.name}${p.sub ? " · " + p.sub : ""}`),
        onClick: (p) => this._popup(c, p) });
      if (!this._held()) s.layer.addTo(map);
      s.fails = 0;
      s.count = pts.length;
    } catch {
      s.fails++;
      s.retryAt = performance.now() + Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** (s.fails - 1));
      if (s.fails === 1) this.ctx.toast(this.ctx.t("map.markers.failed", { name: c.name }));
    } finally {
      clearTimeout(slow);
      s.loading = false;
      if (s.again) { s.again = false; if (s.layer) this._again(id); }
    }
  }

  _held() { return !!this.ctx.view?.solo?.on; }

  owned() { return [...this.layers.values()].map((s) => s.layer).filter(Boolean); }

  reattach() {
    for (const l of this.owned()) if (!l._map) l.addTo(this.ctx.map);
  }

  retry() {
    if (this._held()) return;
    const now = performance.now();
    for (const id of this.active) {
      const s = this.layers.get(id);
      if (s && s.fails && !s.loading && now >= s.retryAt) this._load(id);
    }
  }

  _popup(c, p) {
    const { t, bus } = this.ctx;
    const fmt = (v) => Number(v).toFixed(0);
    const rows = [], ext = pointSource(c.source), data = p.tags ? tagRows(p.tags, p.name) : infoRows(p.info);
    const kind = kindName(p.tags) || (c.source === "local" && kindName({ emergency: c.id === "hydrant" ? "fire_hydrant" : c.id })) || c.name;
    const own = p.name && p.name !== c.name && p.name.toLowerCase() !== kind.toLowerCase();       // a place without a name carries the name of its kind; the same word is not said twice
    const title = own ? p.name : kind;
    if (ext?.popupRows) {
      rows.push(...ext.popupRows(p, { h, t, fmt }));
    } else {
      if (own) rows.push(h("div", { class: "muted" }, `${c.emoji || ""} ${kind}`));
      if (data) rows.push(tagList(h, data));
      if (p.sub && !p.tags) rows.push(h("div", {}, p.sub));
      if (p.info && !data) rows.push(h("div", { class: "m-pop-info" }, p.info));
    }
    const { e, n } = p.e != null ? p : wgs84ToD96(p.lat, p.lng);
    rows.push(h("div", { class: "m-pop-coords" }, `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)} · D96/TM E ${e.toFixed(0)} N ${n.toFixed(0)}`));
    const btns = h("div", { class: "m-pop-btns" });
    if (ext?.popupButtons) btns.append(...ext.popupButtons(p, { h, t, bus }));
    btns.append(h("button", { type: "button", class: "m-btn", id: "m-pop-firstaid",
      onclick: () => this.ctx.view.openPanel("firstaid", { from: [p.lat, p.lng], label: p.name || c.name }) }, t("map.firstaid.nearest_here")));
    btns.append(h("button", { type: "button", class: "m-btn", onclick: () => bus.emit("view:open", { view: "3d", at: { e, n } }) }, t("map.ctx.here3d")),
      h("button", { type: "button", class: "m-btn", onclick: (ev) => {
        const text = `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;
        navigator.clipboard.writeText(text).then(() => { ev.target.textContent = t("map.copied"); }, () => {});
      } }, t("map.copy")));
    rows.push(btns);
    this.ctx.popup([p.lat, p.lng], h("div", { class: "m-pop m-pop-big" }, h("b", {}, own || ext?.popupRows ? title : `${c.emoji || ""} ${title}`.trim()), ...rows));
  }
}
