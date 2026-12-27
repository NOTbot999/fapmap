// 📏 Merjenje v 3D (phase 11 piece 4, the old Cave Mapper's "Measure (M)"): clicked points on the terrain or on a
// cave shell make a polyline; every leg shows its 3D length in the view, the box shows the last leg (3D,
// horizontal, height difference, slope, direction) and the whole line (3D and horizontal length, climb and drop,
// difference first to last). Heights are true metres: the height exaggeration does not change the numbers.
//
// Three ways (buttons in the box, 2026-12-16 "merjenje radiusa okoli točke in merjenje iz točke"):
//   path    〰 Zaporedno: one leg after another (as before)
//   star    ✳ Iz prve točke: every next point is measured from the first one (lines from it, a label on each)
//   circle  ⭕ Polmer: the first point is the centre, the second sets the radius; the circle lies on the ground
//           (needs heightAt) and the box shows radius, diameter, circumference and area (horizontal)
//
// Contract:
//   measureStats([{E, N, z}], mode = "path") -> {n, segments: [{d3, dh, dz, slopeDeg, slopePct, azimuth}], total3d, totalH, up,
//                                  down, dz, straight3d, straightH}       (pure; the browser self-test checks it)
//   fmtM(x, d = 2) -> "12,34"   (Slovenian decimal comma)
//   const M = new Measure({engine, layer, anchor, t, onChange, heightAt});  M.start(); M.add({E, N, z, on}); M.undo();
//   M.end(); M.clear(); M.setMode(mode); M.draw() (after each drawn frame); M.active, M.points, M.mode

import { h } from "../shell/dom.js";
import { BufferGeometry, Float32BufferAttribute, Group, Line, LineBasicMaterial, LineSegments, Points, PointsMaterial } from "./three.js";

const DEG = 180 / Math.PI;
const COLOR = 0xffd34d, CAVE_COLOR = 0x5fd0ff;

export function measureStats(pts, mode = "path") {
  const segments = [];
  let total3d = 0, totalH = 0, up = 0, down = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = mode === "path" ? pts[i - 1] : pts[0], b = pts[i], dE = b.E - a.E, dN = b.N - a.N;
    const dh = Math.hypot(dE, dN), dz = b.z - a.z, d3 = Math.hypot(dh, dz);
    segments.push({ d3, dh, dz, slopeDeg: d3 > 0 ? Math.atan2(dz, dh) * DEG : 0, slopePct: dh > 1e-6 ? (dz / dh) * 100 : null,
      azimuth: dh > 1e-6 ? (Math.atan2(dE, dN) * DEG + 360) % 360 : null });
    total3d += d3;
    totalH += dh;
    if (dz > 0) up += dz; else down -= dz;
  }
  const a = pts[0], b = pts[pts.length - 1];
  const straightH = pts.length > 1 ? Math.hypot(b.E - a.E, b.N - a.N) : 0;
  return { n: pts.length, segments, total3d, totalH, up, down, dz: pts.length > 1 ? b.z - a.z : 0,
    straightH, straight3d: pts.length > 1 ? Math.hypot(straightH, b.z - a.z) : 0 };
}

export const fmtM = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d).replace(".", ",").replace(/^-(0,0*)$/, "$1") : "–");
const signed = (x, d = 2) => (x > 0 ? "+" : "") + fmtM(x, d);

export class Measure {
  constructor({ engine, layer, anchor, t, onChange = () => {}, heightAt = null }) {
    this.eng = engine;
    this.heightAt = heightAt;
    this.mode = "path";
    this.layer = layer;
    this.T = (k, v) => t(`tools3d.measure.${k}`, v);
    this.onChange = onChange;
    this.points = [];
    this.active = false;
    this.group = new Group();
    this.group.name = "Merjenje";
    this.group.renderOrder = 999;
    engine.world.add(this.group);
    this.labels = [];
    this.box = h("div", { class: "t3-measure", hidden: true });
    anchor.append(this.box);
  }

  start() {
    this.clear();
    this.active = true;
    this._render();
  }

  end() {
    if (!this.active) return;
    this.active = false;
    if (this.points.length < 2) this.clear();
    else this._render();
  }

  clear() {
    this.points = [];
    this.active = false;
    this._render();
  }

  add(p) {
    if (!this.active) return;
    if (this.mode === "circle" && this.points.length >= 2) this.points = [this.points[0]];   // a click sets a new radius
    this.points.push(p);
    this._render();
  }

  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    if (this.mode === "circle" && this.points.length > 2) this.points = this.points.slice(0, 2);
    this._render();
  }

  undo() {
    if (!this.points.length) return false;
    this.points.pop();
    this._render();
    return true;
  }

  // ---- drawing: a yellow line and dots (cave points blue) seen through everything, a label on every leg
  _geometry() {
    for (const o of [...this.group.children]) { o.geometry.dispose(); o.material.dispose(); this.group.remove(o); }
    if (!this.points.length) return;
    const f = this.eng.frame, pos = [], col = [];
    for (const p of this.points) {
      const v = f.toLocal(p.E, p.N, p.z);
      pos.push(v.x, v.y, v.z);
      const c = p.on === "cave" ? CAVE_COLOR : COLOR;
      col.push(((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255);
    }
    const geo = () => new BufferGeometry().setAttribute("position", new Float32BufferAttribute(pos, 3));
    const common = { depthTest: false, depthWrite: false, transparent: true, fog: false };
    const dots = new Points(geo().setAttribute("color", new Float32BufferAttribute(col, 3)),
      new PointsMaterial({ size: 9, sizeAttenuation: false, vertexColors: true, ...common }));
    const parts = [dots];
    const lineOf = (arr) => new BufferGeometry().setAttribute("position", new Float32BufferAttribute(arr, 3));
    if (this.mode !== "path" && this.points.length > 1) {        // spokes from the first point (star and circle)
      const seg = [];
      for (let i = 1; i < this.points.length; i++) seg.push(pos[0], pos[1], pos[2], pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]);
      parts.push(new LineSegments(lineOf(seg), new LineBasicMaterial({ color: COLOR, ...common })));
      if (this.mode === "circle") {                              // the circle on the ground
        const c = this.points[0], b = this.points[1], r = Math.hypot(b.E - c.E, b.N - c.N), ring = [];
        const n = Math.max(48, Math.min(360, Math.round(r / 10)));
        for (let k = 0; k <= n; k++) {
          const a = (2 * Math.PI * k) / n, E = c.E + r * Math.sin(a), N = c.N + r * Math.cos(a);
          const z = (this.heightAt?.(E, N) ?? c.z) + 2;
          const v = f.toLocal(E, N, z);
          ring.push(v.x, v.y, v.z);
        }
        parts.push(new Line(lineOf(ring), new LineBasicMaterial({ color: COLOR, ...common })));
      }
    } else if (this.points.length > 1) parts.push(new Line(geo(), new LineBasicMaterial({ color: COLOR, ...common })));
    for (const o of parts) { o.renderOrder = 999; o.frustumCulled = false; this.group.add(o); }
  }

  _render() {
    this._geometry();
    const st = measureStats(this.points, this.mode);
    for (const el of this.labels) el.remove();
    this.labels = st.segments.map((s) => {
      const el = h("div", { class: "t3-mlab" }, h("b", {}, `${fmtM(s.d3)} m`),
        h("small", {}, `↕ ${signed(s.dz)} m · ${fmtM(s.slopeDeg, 1)}°`));
      this.layer.append(el);
      return el;
    });
    this._box(st);
    this.eng.markDirty();
    this.onChange(this);
  }

  _box(st) {
    const T = this.T, b = this.box;
    b.hidden = !this.active && !this.points.length;
    if (b.hidden) return;
    const btn = (label, fn, title = "") => h("button", { type: "button", title, onclick: fn }, label);
    const last = st.segments[st.segments.length - 1];
    const rows = [h("div", { class: "t3-measure-head" }, h("strong", {}, T("title")),
      btn("×", () => this.clear(), T("clear")))];
    const mode = (m, label) => h("button", { type: "button", class: this.mode === m ? "on" : "", dataset: { mode: m },
      onclick: () => { if (!this.active) this.start(); this.setMode(m); } }, label);
    rows.push(h("div", { class: "btns t3-measure-modes" }, mode("path", T("mode_path")), mode("star", T("mode_star")), mode("circle", T("mode_circle"))));
    if (!st.segments.length) rows.push(h("p", {}, T(this.points.length ? (this.mode === "circle" ? "second_circle" : "second")
      : this.mode === "circle" ? "first_circle" : "first")));
    if (this.mode === "circle" && last) {
      const r = last.dh;
      rows.push(h("div", { class: "sec" }, T("circle_title")),
        h("div", { class: "big", id: "t3-measure-radius" }, `${fmtM(r)} m`),
        h("div", {}, T("circle_stats", { d: fmtM(2 * r), c: fmtM(2 * Math.PI * r), a: fmtM(Math.PI * r * r / 10000, 2) })));
    } else if (this.mode === "star" && last) {
      rows.push(h("div", { class: "sec" }, T("star_title", { n: st.segments.length })),
        ...this._starRows(st).map((s) => h("div", {}, s)));
    } else if (last) {
      rows.push(h("div", { class: "sec" }, T("last", { n: st.segments.length })),
        h("div", { class: "big", id: "t3-measure-d3" }, `${fmtM(last.d3)} m`),
        h("div", {}, T("leg", { dh: fmtM(last.dh), dz: signed(last.dz) })),
        h("div", {}, T("slope", { deg: fmtM(last.slopeDeg, 1), pct: last.slopePct === null ? "–" : fmtM(last.slopePct, 1),
          az: last.azimuth === null ? "–" : fmtM(last.azimuth, 0) })));
    }
    if (st.segments.length > 1 && this.mode === "path") {
      rows.push(h("div", { class: "sec" }, T("total", { n: st.n })),
        h("div", { id: "t3-measure-total" }, T("total_len", { d3: fmtM(st.total3d), dh: fmtM(st.totalH) })),
        h("div", {}, T("total_z", { up: fmtM(st.up), down: fmtM(st.down), dz: signed(st.dz) })),
        h("div", {}, T("straight", { d3: fmtM(st.straight3d), dh: fmtM(st.straightH) })));
    }
    if (this.points.some((p) => p.on === "cave")) rows.push(h("small", { class: "note" }, T("on_cave")));
    rows.push(h("div", { class: "btns" }, this.active
      ? [btn(T("undo"), () => this.undo(), T("undo_title")), btn(T("end"), () => this.end(), T("end_title"))]
      : [btn(T("again"), () => this.start(), T("again_title")), btn(T("copy"), () => this._copy(st))]),
    h("small", { class: "note" }, T(this.active ? "help" : "ended")));
    b.replaceChildren(...rows);
  }

  // the numbers of the chosen way of measuring, as text
  _result(st) {
    const T = this.T, last = st.segments.at(-1);
    if (this.mode === "circle" && last) {
      const r = last.dh;
      return [`${T("circle_title")}: ${fmtM(r)} m`, T("circle_stats", { d: fmtM(2 * r), c: fmtM(2 * Math.PI * r), a: fmtM(Math.PI * r * r / 10000, 2) })];
    }
    if (this.mode === "star" && last) return [T("star_title", { n: st.segments.length }), ...this._starRows(st)];
    return [T("total_len", { d3: fmtM(st.total3d), dh: fmtM(st.totalH) }), T("total_z", { up: fmtM(st.up), down: fmtM(st.down), dz: signed(st.dz) })];
  }

  _starRows(st) {
    return st.segments.map((s, i) => this.T("star_row", { i: i + 1, d3: fmtM(s.d3), dh: fmtM(s.dh), dz: signed(s.dz),
      az: s.azimuth === null ? "–" : fmtM(s.azimuth, 0) }));
  }

  async _copy(st) {
    const lines = [this.T("title"), ...this.points.map((p, i) => `${i + 1}: e ${p.E.toFixed(2)} n ${p.N.toFixed(2)} h ${p.z.toFixed(2)}${p.on === "cave" ? " (jama)" : ""}`),
      ...this._result(st)];
    try { await navigator.clipboard.writeText(lines.join("\n")); } catch { /* the numbers stay on the screen */ }
  }

  draw() {
    if (!this.labels.length) return;
    const f = this.eng.frame, cam = this.eng.camera, W = this.layer.clientWidth, H = this.layer.clientHeight;
    this.labels.forEach((el, i) => {
      const a = this.mode === "path" ? this.points[i] : this.points[0], b = this.points[i + 1];
      if (!a || !b) return;
      const v = f.toWorld((a.E + b.E) / 2, (a.N + b.N) / 2, (a.z + b.z) / 2).project(cam);
      const vis = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      el.style.visibility = vis ? "" : "hidden";
      el.style.left = `${((v.x + 1) / 2) * W}px`;
      el.style.top = `${((1 - v.y) / 2) * H}px`;
    });
  }
}
