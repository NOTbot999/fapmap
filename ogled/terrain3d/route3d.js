// 🧭 Navigacija in Slovenija 3D (user 2026-12-19: "navigacija ... manjka v 3D"): the ways of the map's 🧭 Navigacija
// (web/map/route.js sends them on the bus as "route:shown") are drawn on the terrain in the same colours: a ribbon
// on the ground (the chosen way wider) plus a thin line that stays seen from far, the walks to A / B in orange, A and B
// as labels. The rail button 🧭 opens a small box: the list of ways (a click chooses one, on the map too), "A / B na
// terenu" (one click on the terrain, the map computes the ways again), "Preleti pot" and "Uredi na Zemljevidu".
// Also 📍 Moja lokacija (the device's place, as on the map): flies there and pins it.
//
// Contract: const R = attachRoute3d(view, t, tools)   view = the View3D of view.js, tools = attachTools(...)
//   R.ways -> how many ways are drawn;  R.toggle() opens / closes the box, R.isOpen();  R.fly() flies over the chosen way
//   R.shown() -> is there a way (or A / B) on the terrain, R.show(on)    for 📋 Vklopljeno: hidden in 3D only, until the map sends a way again or 🧭 is opened
//   pure, for node tests: ribbon(pts2, width) -> [[x, y] left, [x, y] right] per point (pts2 = [[e, n], ...])

import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Line, LineBasicMaterial, Mesh, MeshBasicMaterial } from "./three.js";
import { GroundWatch } from "./groundwatch.js";
import { wgs84ToD96 } from "../shared/coords.js";
import { h, clear } from "../shell/dom.js";
import { extensionNow } from "../shared/extensions.js";

const STEP = 30, LIFT = 4;           // m: a point every STEP metres along the way, LIFT above the ground
const WIDE = 16, NARROW = 8;         // m: the ribbon of the chosen way / of the others
const WALK = "#f59e0b";

// the two edges of a flat ribbon of the given width along a line (each point offset across its direction)
export function ribbon(pts, width) {
  const out = [], half = width / 2;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const [x, y] = pts[i];
    out.push([[x - dy * half, y + dx * half], [x + dy * half, y - dx * half]]);
  }
  return out;
}

// the way's points in D96, with a point every STEP metres between them
function dense(latlons) {
  const p = latlons.map(([lat, lon]) => { const { e, n } = wgs84ToD96(lat, lon); return [e, n]; });
  const out = [];
  for (let i = 0; i < p.length; i++) {
    if (i > 0) {
      const [e0, n0] = p[i - 1], [e1, n1] = p[i], k = Math.max(1, Math.ceil(Math.hypot(e1 - e0, n1 - n0) / STEP));
      for (let j = 1; j < k; j++) out.push([e0 + (e1 - e0) * j / k, n0 + (n1 - n0) * j / k]);
    }
    out.push(p[i]);
  }
  return out;
}

export function attachRoute3d(v, t, tools) {
  const T = (k, x) => t(`tools3d.route.${k}`, x);
  const group = new Group();
  group.name = "Navigacija";
  group.renderOrder = 997;
  v.eng.world.add(group);
  const watch = new GroundWatch(v.tiles);
  let doc = null, open = false, hidden = false;
  const api = { ways: 0, toggle, fly, isOpen: () => open, shown: () => !hidden && !!(doc?.alts?.length || doc?.A || doc?.B), show(on) { hidden = !on; build(); } };

  let btn = null;                       // only with the mod 🧭 Navigacija (web/map/toolmod.js)
  v.fab.add({ id: "locate", icon: "locate", label: T("locate"), onClick: () => locate() });
  const box = h("div", { class: "t3-measure t3-route", id: "t3-route", hidden: true });
  v.el.append(box);

  function clearScene() {
    for (const o of [...group.children]) { o.geometry.dispose(); o.material.dispose(); group.remove(o); }
    v.labels.removeGroup("route");
  }

  // [x, y, z] in the world group for a ground point, or null while the terrain there is not loaded
  function at(e, n) {
    const z = v.heightAt(e, n);
    if (z === null || z === undefined) return null;
    const p = v.eng.frame.toLocal(e, n, z + LIFT);
    return [p.x, p.y, p.z];
  }

  function line(pts, colour, opacity) {
    const pos = [];
    for (const [e, n] of pts) { const p = at(e, n); watch.add(e, n, p ? p[1] - LIFT : null); if (p) pos.push(...p); }
    if (pos.length < 6) return;
    const o = new Line(new BufferGeometry().setAttribute("position", new Float32BufferAttribute(pos, 3)),
      new LineBasicMaterial({ color: new Color(colour), depthTest: false, depthWrite: false, transparent: true, opacity, fog: false }));
    o.renderOrder = 998; o.frustumCulled = false;
    group.add(o);
  }

  function band(pts, colour, width, opacity) {
    const pos = [], idx = [];
    for (const [[le, ln], [re, rn]] of ribbon(pts, width)) {
      const l = at(le, ln), r = at(re, rn);
      if (!l || !r) continue;
      const k = pos.length / 3;
      pos.push(...l, ...r);
      if (k >= 2) idx.push(k - 2, k - 1, k, k - 1, k + 1, k);
    }
    if (idx.length < 6) return;
    const g = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const o = new Mesh(g, new MeshBasicMaterial({ color: new Color(colour), side: DoubleSide, depthTest: false, depthWrite: false,
      transparent: true, opacity, fog: false }));
    o.renderOrder = 997; o.frustumCulled = false;
    group.add(o);
  }

  function build() {
    clearScene();
    watch.clear();
    api.ways = 0;
    v.legend?.changed();
    v.eng.markDirty();
    if (!doc || hidden) return;
    (doc.alts || []).forEach((a, i) => {
      if (i === doc.sel) return;
      const p = dense(a.pts);
      band(p, a.colour, NARROW, 0.55);
      line(p, a.colour, 0.8);
      api.ways++;
    });
    const s = doc.alts?.[doc.sel];
    if (s) {
      const p = dense(s.pts);
      band(p, "#ffffff", WIDE * 1.5, 0.55);
      band(p, s.colour, WIDE, 0.95);
      line(p, s.colour, 1);
      for (const w of s.walks || []) { const q = dense(w); band(q, WALK, NARROW, 0.9); line(q, WALK, 1); }
      api.ways++;
    }
    const marks = [];
    for (const [k, ll, colour] of [["A", doc.A, "#16a34a"], ["B", doc.B, "#dc2626"]]) {
      if (!ll) continue;
      const { e, n } = wgs84ToD96(ll[0], ll[1]);
      marks.push({ E: e, N: n, name: k, color: colour });
    }
    if (marks.length) v.labels.setGroup("route", marks, { rank: 0, dist: 300000, cls: "t3-draw", icon: "🧭" });
  }

  function render() {
    btn?.classList.toggle("on", open);
    box.hidden = !open;
    if (!open) return;
    const pickAt = (which) => () => tools?.startPick({ hint: T("pick_hint", { which }), done: (r) => {
      if (r && Number.isFinite(r.lat)) v.bus.emit("route:set", { which, lat: r.lat, lon: r.lon });
    } });
    const alts = doc?.alts || [];
    clear(box).append(
      h("div", { class: "t3-measure-head" }, h("b", {}, T("title")), h("button", { type: "button", onclick: () => toggle() }, "×")),
      alts.length ? h("div", { class: "t3-route-list" }, alts.map((a, i) => h("button", { type: "button", class: `t3-route-alt${i === doc.sel ? " on" : ""}`,
        onclick: () => v.bus.emit("route:pick", { i }) }, h("i", { style: `background:${a.colour}` }), h("span", {}, a.name), h("b", {}, a.len), h("span", {}, a.time))))
        : h("p", { class: "note" }, T("none")),
      h("div", { class: "btns" }, h("button", { type: "button", id: "t3-route-a", onclick: pickAt("A") }, T("set_a")),
        h("button", { type: "button", id: "t3-route-b", onclick: pickAt("B") }, T("set_b"))),
      h("div", { class: "btns" }, alts.length ? h("button", { type: "button", onclick: () => fly() }, T("fly")) : null,
        h("button", { type: "button", onclick: () => { v.bus.emit("view:open", { view: "map" }); v.bus.emit("route:edit", {}); } }, T("edit"))),
      h("small", { class: "note" }, T("hint")));
  }

  function toggle() { open = !open; if (open) { prepare(); if (hidden) api.show(true); } render(); }

  // the ways are computed by the map's 🧭 Navigacija: when Slovenija 3D is opened first, the map is loaded hidden
  function prepare() { if (!doc) v.bus.emit("view:prepare", { view: "map" }); }

  // the whole chosen way in sight: seen from the south, from above
  function fly() {
    const s = doc?.alts?.[doc.sel];
    if (!s) return;
    const p = s.pts.map(([lat, lon]) => wgs84ToD96(lat, lon));
    const es = p.map((q) => q.e), ns = p.map((q) => q.n);
    const e = (Math.min(...es) + Math.max(...es)) / 2, n = (Math.min(...ns) + Math.max(...ns)) / 2;
    const d = Math.max(1500, Math.max(...es) - Math.min(...es), Math.max(...ns) - Math.min(...ns));
    const z = v.heightAt(e, n) ?? 500, f = v.eng.frame;
    v.controls.setMode("free");
    v.controls.look(f.toWorld(e, n - d * 0.9, z + d * 0.75), f.toWorld(e, n, z), Math.max(40, d / 20));
  }

  function locate() {
    if (!navigator.geolocation) { v.toast(T("no_locate")); return; }
    navigator.geolocation.getCurrentPosition((g) => v._goTo({ lat: g.coords.latitude, lon: g.coords.longitude, title: T("here") }),
      () => v.toast(T("no_locate")), { enableHighAccuracy: true, timeout: 15000 });
  }

  v.bus.on("route:shown", (d) => { doc = d; hidden = false; build(); render(); });
  doc = v.bus.last("route:shown") || null;
  build();
  const saved = () => v.api.get("/api/store/map/route").then((r) => { if ((r?.wps || []).filter(Boolean).length >= 2) prepare(); }).catch(() => {});
  function sync() {
    const on = !!extensionNow("navigacija");
    if (on === !!btn) return;
    if (on) { btn = v.fab.add({ id: "route", icon: "route", label: T("rail"), after: "low", onClick: () => toggle() }); if (!doc) saved(); return; }
    if (open) toggle();
    v.fab.remove("route");
    btn = null;
  }
  sync();
  v.bus.on("workshop:installed", sync);
  // terrain (or finer terrain) arrived under the way: draw again
  setInterval(() => { if (v.state.get("view") === "3d" && watch.changed()) build(); }, 3000);
  return api;
}
