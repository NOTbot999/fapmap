// The pin: a clicked spot with its GPS and D96/TM coordinates and height, a copy button and "Zemljevid"
// (the same spot on the map). It follows the spot on the screen.
// Contract: const pin = new Pin({layer, engine, heightAt, rough, t, onMap, onChange}); pin.show(E, N, title?, info[]);   info: lines, or {signs, rows, more} of shared/osmtags.js
//   beside() -> an element (the button column) a pin with a marker's data does not go under
//   pin.hide(); pin.draw()
//   pin.at -> {E, N, z, lat, lon, title, info} or null;   onChange()  it came or went;   rough() -> true: the last height came from a far level (tiles.js coarsest), the exact one is asked

import { h } from "../shell/dom.js";
import { d96ToWgs84, formatWgs84 } from "../shared/coords.js";
import { rowsText } from "../shared/osmtags.js";
import { tagList } from "../shared/markinfo.js";

export class Pin {
  constructor({ layer, engine, heightAt, rough = () => false, t, onMap, onChange = () => {}, beside = () => null }) {
    this.beside = beside;
    this.eng = engine;
    this.onChange = onChange;
    this.heightAt = heightAt;
    this.rough = rough;
    this.t = t;
    this.at = null;
    const P = (k) => t(`terrain3d.pin.${k}`);
    this.title = h("div", { class: "t" });
    this.info = h("div", { class: "info" });
    this.ll = h("div", { class: "ll" });
    this.d96 = h("small", {});
    this.z = h("small", {});
    this.copyBtn = h("button", { type: "button", onclick: () => this._copy() }, P("copy"));
    this.box = h("div", { class: "t3-pin", hidden: true },
      h("button", { type: "button", class: "x", title: P("close"), onclick: () => this.hide() }, "×"),
      this.title, this.info, this.ll, this.d96, this.z,
      h("div", { class: "btns" }, h("button", { type: "button", onclick: () => this.at && onMap(this.at) }, P("map")), this.copyBtn));
    this.dot = h("div", { class: "t3-dot", hidden: true });
    layer.append(this.dot, this.box);
    this.size = [220, 0];                              // measured when it changes, not at every picture
    if (globalThis.ResizeObserver) new ResizeObserver(() => { this._measure(); engine.markDirty(); }).observe(this.box);
  }

  _measure() {
    this.size = [this.box.offsetWidth, this.box.offsetHeight];
    const b = this.at?.info.some((x) => x?.rows) && this.beside(), r = b?.getBoundingClientRect?.(), o = this.box.parentNode?.getBoundingClientRect?.(), k = this.box.currentCSSZoom || 1;
    this.keep = r?.width && o ? { l: (r.left - o.left) / k, r: (r.right - o.left) / k, t: (r.top - o.top) / k, b: (r.bottom - o.top) / k } : null;
  }

  show(E, N, title = "", info = []) {
    const z = this.heightAt(E, N), { lat, lon } = d96ToWgs84(E, N);
    this.at = { E, N, z, lat, lon, title, info };
    this.title.textContent = title;
    this.title.hidden = !title;
    this.info.replaceChildren(...info.map((x) => (x?.rows ? tagList(h, x) : h("div", {}, x))));
    this.ll.textContent = formatWgs84(lat, lon);
    this.d96.textContent = `D96/TM e ${E.toFixed(1)} n ${N.toFixed(1)}`;
    const say = (v) => { this.z.textContent = v !== null ? this.t("terrain3d.pin.height", { h: v.toFixed(1) }) : ""; }, at = this.at;
    if (z !== null && this.rough()) {
      say(at.z = null);
      fetch(`/api/terrain/height?e=${E}&n=${N}`).then((r) => (r.ok ? r.json() : null)).then((a) => { if (a && this.at === at) { say(at.z = a.h); this.eng.markDirty(); } }).catch(() => {});
    } else say(z);
    this.copyBtn.textContent = this.t("terrain3d.pin.copy");
    this.box.hidden = this.dot.hidden = false;
    this._measure();
    this.eng.markDirty();
    this.onChange();
  }

  hide() { this.at = null; this.box.hidden = this.dot.hidden = true; this.onChange(); }

  async _copy() {
    const a = this.at;
    const text = [a.title, ...a.info.map((x) => (x?.rows ? rowsText(x) : x)), formatWgs84(a.lat, a.lon), `D96/TM e ${a.E.toFixed(1)} n ${a.N.toFixed(1)}`,
      a.z !== null ? this.t("terrain3d.pin.height", { h: a.z.toFixed(1) }) : ""].filter(Boolean).join("\n");
    try { await navigator.clipboard.writeText(text); this.copyBtn.textContent = this.t("terrain3d.pin.copied"); }
    catch { this.copyBtn.textContent = this.t("terrain3d.pin.copy_failed"); }
  }

  draw() {
    if (!this.at) return;
    const a = this.at, z = a.z ?? this.heightAt(a.E, a.N) ?? 0;
    const v = this.eng.frame.toWorld(a.E, a.N, z).project(this.eng.camera);
    const vis = v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2, W = this.box.parentNode.clientWidth, H = this.box.parentNode.clientHeight;
    for (const el of [this.box, this.dot]) {
      el.style.visibility = vis ? "" : "hidden";
      el.style.left = `${((v.x + 1) / 2) * W}px`;
      el.style.top = `${((1 - v.y) / 2) * H}px`;
    }
    if (vis && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1) {       // a tall one (a marker with many rows) stays in the picture
      const w = this.size[0] / 2 + 8, y = Math.max(((1 - v.y) / 2) * H, this.size[1] + 20), q = this.keep;
      let x = Math.min(Math.max(((v.x + 1) / 2) * W, w), Math.max(w, W - w));
      if (q && x + w > q.l && x - w < q.r && y > q.t && y - this.size[1] - 12 < q.b) {      // beside the buttons, on the nearer side with room for it
        const left = q.l - w, right = q.r + w, L = left - w >= 0, R = right + w <= W;
        if (L && (!R || x - left <= right - x)) x = left; else if (R) x = right;
      }
      this.box.style.left = `${x}px`;
      this.box.style.top = `${y}px`;
    }
  }
}
