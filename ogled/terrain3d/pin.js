// The pin: a clicked spot with its GPS and D96/TM coordinates and height, a copy button and "Zemljevid"
// (the same spot on the map). It follows the spot on the screen.
// Contract: const pin = new Pin({layer, engine, heightAt, rough, t, onMap, onChange}); pin.show(E, N, title?, info[]); pin.hide(); pin.draw()
//   pin.at -> {E, N, z, lat, lon, title, info} or null;   onChange()  it came or went;   rough() -> true: the last height came from a far level (tiles.js coarsest), the exact one is asked

import { h } from "../shell/dom.js";
import { d96ToWgs84, formatWgs84 } from "../shared/coords.js";

export class Pin {
  constructor({ layer, engine, heightAt, rough = () => false, t, onMap, onChange = () => {} }) {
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
  }

  show(E, N, title = "", info = []) {
    const z = this.heightAt(E, N), { lat, lon } = d96ToWgs84(E, N);
    this.at = { E, N, z, lat, lon, title, info };
    this.title.textContent = title;
    this.title.hidden = !title;
    this.info.replaceChildren(...info.map((x) => h("div", {}, x)));
    this.ll.textContent = formatWgs84(lat, lon);
    this.d96.textContent = `D96/TM e ${E.toFixed(1)} n ${N.toFixed(1)}`;
    const say = (v) => { this.z.textContent = v !== null ? this.t("terrain3d.pin.height", { h: v.toFixed(1) }) : ""; }, at = this.at;
    if (z !== null && this.rough()) {
      say(at.z = null);
      fetch(`/api/terrain/height?e=${E}&n=${N}`).then((r) => (r.ok ? r.json() : null)).then((a) => { if (a && this.at === at) { say(at.z = a.h); this.eng.markDirty(); } }).catch(() => {});
    } else say(z);
    this.copyBtn.textContent = this.t("terrain3d.pin.copy");
    this.box.hidden = this.dot.hidden = false;
    this.eng.markDirty();
    this.onChange();
  }

  hide() { this.at = null; this.box.hidden = this.dot.hidden = true; this.onChange(); }

  async _copy() {
    const a = this.at;
    const text = [a.title, ...a.info, formatWgs84(a.lat, a.lon), `D96/TM e ${a.E.toFixed(1)} n ${a.N.toFixed(1)}`,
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
  }
}
