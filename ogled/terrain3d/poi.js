// Markers (points of interest) in 3D: the same categories as the map (data/layers/poi.json, "in3d"), shown as
// labels.
//   another source    from an extension (web/shared/sources.js; the mod Jame: "caves", the cave register)
//   source "safecaves" show caves and closed caves from OpenStreetMap (GET /api/map/poi/{id}, the rule is on the
//                     server, app/map/safecaves.py): the only caves of the public build; drawn like caves
//   source "local"    the app's point files (hydrants, AED)
//   source "overpass" OpenStreetMap: GET /api/map/poi/{id} = the whole of Slovenia at once (the server races the
//                     Overpass mirrors and keeps the answer 14 days). Until phase-5 fix the 3D view asked 0.2° cells
//                     per category (45 questions at once), most of which the public servers refused.
//   source "firstaid" first aid from OpenStreetMap (/api/map/firstaid/points): the block of 0.2° (about 15 × 22 km)
//                     under the camera, asked again when the camera moves into another block
//   source "mod"      a marker mod (🧩 Modi): GET c.url (/api/workshop/markers/<id>?v=<version>)
// A category that fails is asked again after 20 s, 40 s … at most 5 min; the error toast says so once.
//
// Contract:
//   const P = new Poi({labels, onError})
//   await P.init()                      loads the category list
//   P.setActive([ids])                  categories switched on (state "poi")
//   await P.reload([ids])               the category list again (a mod came, went or changed), then setActive
//   P.update(E, N, altitude)            retries failed categories when due (call about once a second)

import { api } from "../shared/api.js";
import { d96ToWgs84, wgs84ToD96 } from "../shared/coords.js";
import { KINDS, ALL_KINDS, PER_DEG, blockBbox, detail } from "../map/firstaidinfo.js";
import { onPoints, pointSource } from "../shared/sources.js";

const RETRY_MS = 20000, RETRY_MAX_MS = 300000;
const STYLE = {                      // draw order (lower wins space), how far a label is shown
  caves: { rank: 0, dist: 6000, cls: "cave" },
  peak: { rank: 2, dist: 9000, cls: "peak" },
  default: { rank: 4, dist: 3500, cls: "poi" },
};

export class Poi {
  constructor({ labels, onError = () => {}, onMessage = () => {} }) {
    this.labels = labels;
    this.onError = onError;
    this.onMessage = onMessage;      // (category, text): an extension source's note (sources.js), e.g. a missing key
    this.cats = new Map();
    this.active = new Set();
    this.data = new Map();           // id -> {items, fails, retryAt, loading, asked}
    onPoints((name) => { for (const id of this.active) if (this.cats.get(id)?.source === name) this._loadWhole(id); });
  }

  async init() {
    const doc = await api.get("/api/layers/poi");
    for (const c of doc.categories) if (c.in3d) this.cats.set(c.id, c);
  }

  async reload(ids) {
    const doc = await api.get("/api/layers/poi");
    const old = this.cats;
    this.cats = new Map(doc.categories.filter((c) => c.in3d).map((c) => [c.id, c]));
    for (const id of [...this.active]) {
      if (JSON.stringify(this.cats.get(id)) !== JSON.stringify(old.get(id))) {
        this.labels.removeGroup(`poi:${id}`); this.data.delete(id); this.active.delete(id);
      }
    }
    this.setActive(ids);
  }

  setActive(ids) {
    const next = new Set(ids.filter((id) => this.cats.has(id)));
    for (const id of this.active) if (!next.has(id)) { this.labels.removeGroup(`poi:${id}`); this.data.delete(id); }
    const added = [...next].filter((id) => !this.active.has(id));
    this.active = next;
    for (const id of added) this._loadWhole(id);
  }

  _style(c) { return c.source === "caves" || c.source === "safecaves" ? STYLE.caves : STYLE[c.id] || STYLE.default; }

  _show(id) {
    const c = this.cats.get(id), d = this.data.get(id);
    if (!c || !d || !this.active.has(id)) return;
    this.labels.setGroup(`poi:${id}`, d.items, { ...this._style(c), icon: c.source === "firstaid" ? "" : c.emoji || "" });
  }

  async _loadWhole(id) {
    const c = this.cats.get(id);
    const d = this.data.get(id) || { items: [], fails: 0, retryAt: 0 };
    d.loading = true;
    this.data.set(id, d);
    try {
      if (c.source === "firstaid") {
        d.items = [];                 // loaded around the camera by update()
        d.block = null;
      } else if (pointSource(c.source)) {       // an extension's source (the mod Jame: "caves", the cave register)
        const my = d.asked = (d.asked || 0) + 1, got = await pointSource(c.source).points(c);
        if (d.asked !== my) return;             // asked again meanwhile (onPoints): only the last answer counts
        if (got.message) this.onMessage(c, got.message);
        d.items = got.map((p) => ({ ...p, E: p.e, N: p.n }));
      } else if (c.source === "mod") {
        const doc = /^\/api\/workshop\/markers\//.test(c.url || "") ? await api.get(c.url) : { points: [] };
        d.items = doc.points.map(([E, N, name, sub, info]) => ({ E, N, name, sub, info }));
      } else if (c.source === "local") {
        const doc = await api.get(`/api/map/points/${id}`);
        d.items = doc.points.map(([E, N, name, info]) => ({ E, N, name, info }));
      } else if (c.query || c.source === "safecaves") {
        d.items = await this._overpass(id);
      }
      d.fails = 0;
    } catch {
      d.fails++;
      d.retryAt = performance.now() + Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** (d.fails - 1));
      if (d.fails === 1) this.onError(c);
    } finally {
      d.loading = false;
    }
    if (this.data.get(id) === d) this._show(id);
  }

  async _overpass(id) {
    const doc = await api.bg(`/api/map/poi/${encodeURIComponent(id)}`, { priority: 2, group: "3d" });
    return doc.points.map(([E, N, name, sub, info, tags]) => ({ E, N, name, sub, info, tags, kind: this.cats.get(id)?.name }));
  }

  update(E, N) {
    const now = performance.now();
    for (const id of this.active) {
      const d = this.data.get(id);
      if (this.cats.get(id)?.source === "firstaid") { if (d && !d.loading && Number.isFinite(E)) this._firstAid(id, d, E, N, now); continue; }
      if (d && d.fails && !d.loading && now >= d.retryAt) this._loadWhole(id);
    }
  }

  async _firstAid(id, d, E, N, now) {
    const { lat, lon } = d96ToWgs84(E, N);
    const bx = Math.floor(lon * PER_DEG), by = Math.floor(lat * PER_DEG), key = `${bx},${by}`;
    if (d.block === key || (d.fails && now < d.retryAt) || lat < 45.3 || lat > 47 || lon < 13.3 || lon > 16.7) return;
    d.loading = true;
    try {
      const doc = await api.bg(`/api/map/firstaid/points?bbox=${blockBbox(bx, by)}&kinds=${ALL_KINDS}`, { priority: 4, group: "3d" });
      d.items = doc.points.map((p) => {
        const k = KINDS[p.kind], { e, n } = wgs84ToD96(p.lat, p.lon);
        return { E: e, N: n, name: `${k.text} ${p.name || k.label}`, sub: p.name ? k.label : "",
          rows: detail(p), info: "Vir: OpenStreetMap (ODbL)" };
      });
      d.block = doc.missing ? null : key;
      d.fails = 0;
      if (doc.missing) { d.fails = 1; d.retryAt = performance.now() + RETRY_MS * 3; }
    } catch {
      d.fails++;
      d.retryAt = performance.now() + Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** (d.fails - 1));
      if (d.fails === 1) this.onError(this.cats.get(id));
    } finally {
      d.loading = false;
    }
    if (this.data.get(id) === d) this._show(id);
  }
}
