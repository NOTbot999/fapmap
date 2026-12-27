// The graphics card took the drawing away (webglcontextlost: too little memory, a driver restart). When it gives it back, the engine draws again
// by itself (three.js, buildings.js graphicsBack); when it does not, the view would stay white without a word. So after a second a box says what
// happened and offers to load the page again, also with the next lower level of »Zmogljivost računalnika«.
//
//   watchGraphics({canvas, box: element for the message, t: texts of the 3D view, level: () -> quality id, setLevel(id)})
import { h } from "../shell/dom.js";
import { QUALITY_IDS } from "./quality.js";

const WAIT_MS = 1000, SAVED_MS = 1200;             // a short break needs no message; a setting is written 0.8 s after it changed

export function watchGraphics({ canvas, box, t, level, setLevel }) {
  let timer = 0, note = null;
  const reload = (e) => { e.target.disabled = true; setTimeout(() => location.reload(), SAVED_MS); };
  function show() {
    const was = level(), lower = QUALITY_IDS[QUALITY_IDS.indexOf(was) - 1], button = (text, fn) => h("button", { type: "button", onclick: fn }, text);
    note = h("div", { class: "t3-lost", role: "alert" }, t("terrain3d.errors.lost"), h("div", {}, button(t("terrain3d.errors.lost_reload"), reload),
      lower ? button(t("terrain3d.errors.lost_lower", { name: t(`terrain3d.menu3d.quality_${lower}`).replace(/ \(.*/, "") }), (e) => { if (level() === was) setLevel(lower); reload(e); }) : null));
    box.append(note);
  }
  canvas.addEventListener("webglcontextlost", () => { clearTimeout(timer); if (!note) timer = setTimeout(show, WAIT_MS); });
  canvas.addEventListener("webglcontextrestored", () => { clearTimeout(timer); note?.remove(); note = null; });
}
