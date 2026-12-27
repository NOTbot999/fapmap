// ✏ Risbe v Slovenija 3D (user 2026-12-15: "Merjenje in risbe v 3D pogledu ne delujejo" – the map's drawings were
// on the 2D map only): the current drawing of ✏ Risanje in merjenje (web/map/draw.js, /api/store/map/drawing) is
// shown on the terrain: lines and area outlines follow the ground (points every STEP metres, LIFT metres above it,
// drawn over the terrain like 📏 Merjenje), markers are labels with their name. Only the drawing layers that are
// visible on the map, in the layer's colour (or the item's own). Read again every POLL_MS while the 3D view is
// shown (a cheap small file; drawn again only when it changed or the terrain under it did, groundwatch.js).
//
// Contract: const D = attachDrawings3d(view)   view = the View3D of view.js (eng, api, labels, heightAt, state, legend)
//   D.reload()   reads the drawing now;   D.items -> how many items are shown
//   D.onMap() -> [{key, name}] the drawing layers that are shown, D.show(key, on)    for 📋 Vklopljeno: hidden in 3D only (the drawing itself belongs to
//                the map's window), until it is changed on the map

import { BufferGeometry, Float32BufferAttribute, Group, Line, LineBasicMaterial, Color } from "./three.js";
import { GroundWatch } from "./groundwatch.js";
import { wgs84ToD96 } from "../shared/coords.js";
import { circleRing } from "../map/panel.js";

const STORE = "/api/store/map/drawing";
const POLL_MS = 10000, STEP = 25, LIFT = 3;

export function attachDrawings3d(v) {
  const group = new Group();
  group.name = "Risbe";
  group.renderOrder = 998;
  v.eng.world.add(group);
  const watch = new GroundWatch(v.tiles);
  let sig = "", seen = "", busy = false, doc = null, shown = new Map();       // shown: drawing layer id -> its name
  const hidden = new Set();
  const api = { items: 0, reload, onMap: () => [...shown].map(([key, name]) => ({ key, name })), show(key, on) { if (on) hidden.delete(key); else hidden.add(key); build(); } };

  function clear() {
    for (const o of [...group.children]) { o.geometry.dispose(); o.material.dispose(); group.remove(o); }
    v.labels.removeGroup("drawings");
  }

  // a path on the ground: the drawn corners with points every STEP metres between them, each LIFT m over the terrain
  function ground(coords, closed) {
    const pts = coords.map(([lat, lon]) => wgs84ToD96(lat, lon)).map(({ e, n }) => [e, n]);
    if (closed && pts.length > 2) pts.push(pts[0]);
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const [e1, n1] = pts[i];
      if (i > 0) {
        const [e0, n0] = pts[i - 1], k = Math.max(1, Math.ceil(Math.hypot(e1 - e0, n1 - n0) / STEP));
        for (let j = 1; j < k; j++) out.push([e0 + (e1 - e0) * j / k, n0 + (n1 - n0) * j / k]);
      }
      out.push([e1, n1]);
    }
    const pos = [];
    for (const [e, n] of out) {
      const h = v.heightAt(e, n);
      watch.add(e, n, h);
      if (h === null || h === undefined) continue;
      const p = v.eng.frame.toLocal(e, n, h + LIFT);
      pos.push(p.x, p.y, p.z);
    }
    return pos;
  }

  function build() {
    clear();
    watch.clear();
    shown = new Map();
    api.items = 0;
    v.legend?.changed();
    if (!doc) return;
    const layers = new Map((doc.layers || []).map((l) => [l.id, l]));
    const marks = [];
    let n = 0;
    for (const f of doc.features || []) {
      const ly = layers.get(f.layer) || doc.layers?.[0], key = ly?.id || "";        // without a layer: the first one's, as on the map
      if (ly && ly.visible === false || hidden.has(key)) continue;
      const colour = f.color || ly?.color || "#f59e0b";
      if (f.type === "marker" && Array.isArray(f.coords)) {
        const { e, n: N } = wgs84ToD96(f.coords[0], f.coords[1]);
        shown.set(key, ly?.name || "");
        marks.push({ E: e, N, name: f.name || "✏", color: colour });
        n++;
        continue;
      }
      const circle = f.type === "circle" && Array.isArray(f.coords) && f.radius > 0;
      if (circle) {                                        // a circle (⭕ Krog): its ring on the ground, its name at the centre
        const { e, n: N } = wgs84ToD96(f.coords[0], f.coords[1]);
        marks.push({ E: e, N, name: f.name || "⭕", color: colour });
      } else if ((f.type !== "line" && f.type !== "area") || !Array.isArray(f.coords) || f.coords.length < 2) continue;
      shown.set(key, ly?.name || "");
      const pos = ground(circle ? circleRing(f.coords, f.radius, 96) : f.coords, f.type === "area" || circle);
      if (pos.length < 6) continue;
      const line = new Line(new BufferGeometry().setAttribute("position", new Float32BufferAttribute(pos, 3)),
        new LineBasicMaterial({ color: new Color(colour), depthTest: false, depthWrite: false, transparent: true, fog: false }));
      line.renderOrder = 998;
      line.frustumCulled = false;
      group.add(line);
      n++;
    }
    if (marks.length) v.labels.setGroup("drawings", marks, { rank: 1, dist: 30000, cls: "t3-draw", icon: "✏" });
    api.items = n;
    v.eng.markDirty();
  }

  async function reload() {
    if (busy) return;
    busy = true;
    try {
      doc = await v.api.get(STORE).catch((e) => (e.status === 404 ? null : doc));      // not read now: what is shown stays
      const s = doc ? JSON.stringify([doc.layers, doc.features]) : "";
      if (doc && s !== seen) { seen = s; hidden.clear(); }
      if (s !== sig || watch.changed()) {    // changed, or the terrain under it did
        sig = s;
        build();
      }
    } finally {
      busy = false;
    }
  }

  reload();
  setInterval(() => { if (v.state.get("view") === "3d") reload(); }, POLL_MS);
  return api;
}
