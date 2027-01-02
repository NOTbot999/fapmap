// The settings of the map's scale (scalebar.js): a window of its own (a click on the scale) and a part of Nastavitve, both drawn by scaleSettings().
// Every change is seen on the map at once and kept in settings.mapScale.
//
// Contract: createPanel(ctx) -> panel;  scaleSettings(ctx) -> {el, draw()}

import { keepPlace } from "../shell/keepplace.js";
import { h, clear } from "../shell/dom.js";
import { icon } from "../shell/icons.js";
import { makePanel } from "./panel.js";
import { cleanScale, COLOURS, LIMITS, PLACES } from "./scalebar.js";

export function scaleSettings({ t, state, view }) {
  const T = (k, v) => t(`map.scale.${k}`, v), S = () => cleanScale(state.get("settings").mapScale);
  const el = h("div", { class: "ui-set m-scale-set" }), note = h("div", { class: "ui-help", role: "status", dataset: { scale: "now" } });
  const set = (patch) => state.setSetting("mapScale", { ...S(), ...patch });
  let open = false;

  const tell = () => { const p = view.scale?.now(); const text = p ? T("is", { now: view.scale.told(p) }) + (p.auto ? ` ${T("auto_now")}` : "") : ""; if (note.textContent !== text) note.textContent = text; };      // it is read aloud: only when it changed
  view.scale?.watch(tell);

  const slider = (key, unit) => {
    const [min, max] = LIMITS[key], v = S()[key], out = h("b", { class: "ui-val" }, `${v}${unit}`);
    return [h("div", { class: "ui-srow" }, h("span", { class: "ui-label" }, T(key)), out),
      h("input", { type: "range", min, max, step: unit ? 5 : 1, value: v, "aria-label": T(key), dataset: { scale: key }, oninput: (e) => { out.textContent = `${e.target.value}${unit}`; set({ [key]: +e.target.value }); } }),
      h("div", { class: "ui-minmax" }, h("span", {}, `${min}${unit}`), h("span", {}, `${max}${unit}`))];
  };
  const pick = (key, list) => h("label", { class: "ui-srow" }, h("span", { class: "ui-label" }, T(key)),
    h("select", { dataset: { scale: key }, onchange: (e) => set({ [key]: e.target.value }) }, list.map((v) => h("option", { value: v, selected: S()[key] === v }, T(`${key}_${v}`)))));
  const colour = (key) => h("label", { class: "ui-srow" }, h("span", { class: "ui-label" }, T(`colour_${key}`)),
    h("input", { type: "color", value: S()[key] || COLOURS[key], dataset: { scale: key }, oninput: (e) => set({ [key]: e.target.value }) }));

  const draw = () => keepPlace(el, paint);
  function paint() {
    const step = h("input", { type: "number", min: LIMITS.step[0], max: LIMITS.step[1], step: "any", inputmode: "decimal", value: S().step || "", placeholder: T("step_auto"), dataset: { scale: "step" },
      oninput: (e) => { if (!e.target.validity.badInput) set({ step: e.target.value === "" ? 0 : Math.max(0, +e.target.value) }); }, onchange: (e) => { e.target.value = S().step || ""; } });
    clear(el).append(...slider("size", " %"), ...slider("fields", ""), note,
      h("details", { open, ontoggle: (e) => { open = e.target.open; } }, h("summary", {}, T("custom")),
        h("label", { class: "ui-srow" }, h("span", { class: "ui-label" }, T("step")), step),
        ...slider("height", " %"), colour("a"), colour("b"),
        pick("labels", ["all", "ends", "none"]), pick("unit", ["auto", "m", "km"]), pick("place", PLACES)),
      h("div", { class: "ui-srow ui-reset" }, h("span", { class: "grow" }),
        h("button", { type: "button", class: "ui-btn", dataset: { scale: "reset" }, onclick: () => { state.setSetting("mapScale", {}); draw(); } }, icon("rotateCcw"), " ", T("reset"))));
    tell();
  }
  return { el, draw };
}

export function createPanel(ctx) {
  const part = scaleSettings(ctx), again = () => ctx.view.scale.refresh();
  const panel = makePanel({ id: "scale", title: ctx.t("map.scale.title"), onOpen: () => { part.draw(); again(); }, onClose: again });
  panel.body.append(part.el);
  return panel;
}
