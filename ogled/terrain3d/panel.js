// The "3D teren" panel (right rail), redone on 2026-12-19 (user: "ne paše estetsko v aplikacijo", the panel of the
// first 3D tests: one long list of sliders). Three tabs in the look of the Sloji menu:
//   ⛰ Teren   relief colours as cards (the palettes drawn), shading, height, "Obarvaj teren" (terrain analysis) as the
//             same cards with the layer's colours (its options under them), "Natančne barve" (hue, saturation, lightness) folded
//   ☀ Okolje  the sun (with the sun in the sky, its path and ▶ Sonce v živo, sunpanel.js) and fog
//   🏗 Prikaz  buildings, trees, distance, 🖥 Zmogljivost … : the 🧊 3D menu (menu3d.js) is put here by view.js
// A mod's section (the mod Jame: "Jame") opens a fourth tab "Podzemlje" with ⛰ Prosojnost terena and Rentgen.
// Without such a mod those two show (folded) at the end of Teren only while one of them is in use, so a see-through
// terrain can always be set back.
// Out of the panel: the view mode, noclip, "Pregled celega območja" and "Nizek let" are the camera bar (camBar, at the
// bottom middle or right under the row of views, view.js, shell/viewbars.js); "Slika na terenu – vidnost" is gone (Sloji → Vidnost podlage does it).
// The open tab is kept in S.sections.tab, the folds in S.sections (panelfold.js).
// Contract: buildPanel({S, set, act, t}) -> element with .refresh(state),
//   .setSunClock({ms, azimuth, altitude, live})   the "Sonce v živo" clock line (sunpanel.js),
//   .addSection({id, title, children, after}) -> the section element (an extension's own section: tab Podzemlje)
//   .removeSection(element)   the extension was switched off
//   .dockPlace(tab, near) -> the element for the mods' tools under "sun" / "fog" of ☀ Okolje or at a tab's end (docks.js)
//   .tab(id) -> the body of tab id ("terrain", "env", "show", "under");  .showTab(id)
//   .camBar  the camera bar element (view.js puts it on the view)
//   set(key, value)   change one setting (dotted keys: "analysis.mode", "sections.tab")
//   act(name, arg)    actions: mode, noclip, fit, overview, low, sunnow, sunat (and the extensions' own)

import { h, clear } from "../shell/dom.js";
import { slider, check, select, fold } from "./ui.js";
import { sectionOpen, tabOf } from "./panelfold.js";
import { PALETTES } from "./palettes.js";
import { buildSunPlay } from "./sunpanel.js";
import { Color } from "./three.js";

const pct = (v) => `${Math.round(v * 100)} %`;
// the colours of the analysis layers (shaders.js), for the cards and the legend
const HEIGHT = ["#338c4d", "#edde73", "#9e6138", "#f7f7f7"];
const SLOPE = ["#5fbf4d", "#f6c42a", "#f5731a", "#d91f1f", "#80268c"];
const ASPECT = ["#3366e6", "#f2d933", "#e6331f", "#40b34d", "#bfbfbf"];
const ramp = `linear-gradient(90deg, ${HEIGHT.join(", ")})`;
const steps = SLOPE.map((c, i) => `${c} ${i * 100 / SLOPE.length}% ${(i + 1) * 100 / SLOPE.length}%`).join(", ");
// kind of analysis -> the picture on its card: nothing = struck through, aspect = a compass (north up; the wide card needs wide north and south)
const MODE_PICTURES = {
  none: "linear-gradient(to top right, #0000 48.5%, #8a94a3 48.5% 51.5%, #0000 51.5%)",
  height: ramp,
  slope: `linear-gradient(90deg, ${steps})`,
  aspect: `conic-gradient(${ASPECT[0]} 50deg, ${ASPECT[1]} 78deg 102deg, ${ASPECT[2]} 130deg 230deg, ${ASPECT[3]} 258deg 282deg, ${ASPECT[0]} 310deg)`,
};

// "Topografska (zelena–rjava–bela)" -> "Topografska" (the card; the whole name is its tooltip)
export const shortName = (name) => String(name || "").split(/\s[(–-]/)[0];

// a palette as a CSS gradient (low to high ground), for its card
export function paletteCss(id) {
  const p = PALETTES[id], c = new Color();
  if (!p) return "#555";
  const at = (t) => { p.ramp(t, c); return `rgb(${Math.round(c.r * 255)} ${Math.round(c.g * 255)} ${Math.round(c.b * 255)})`; };
  return `linear-gradient(135deg, ${at(0)}, ${at(0.5)}, ${at(1)})`;
}

export function buildPanel({ S, set, act, t }) {
  const P = (k) => t(`terrain3d.panel.${k}`);
  const A = S.analysis;
  const legend = h("div", { class: "t3-legend" });
  const bands = h("div", { class: "t3-bands" });
  const h0 = h("input", { type: "number", step: 50, value: A.h0 }), h1 = h("input", { type: "number", step: 50, value: A.h1 });
  h0.addEventListener("change", () => set("analysis.h0", +h0.value));
  h1.addEventListener("change", () => set("analysis.h1", +h1.value));
  const exagOut = (v) => (v === 1 ? "1:1" : `${v.toFixed(1)}×`);
  const C = {
    relief: check({ label: P("relief"), value: S.relief, onChange: (v) => set("relief", v) }),
    around: check({ label: P("around"), value: S.around, onChange: (v) => set("around", v) }),
    hue: slider({ label: P("hue"), min: -180, max: 180, step: 5, value: S.palette.hue, fmt: (v) => `${v}°`, onChange: (v) => set("palette.hue", v) }),
    sat: slider({ label: P("sat"), min: 0, max: 2, step: 0.05, value: S.palette.sat, fmt: pct, onChange: (v) => set("palette.sat", v) }),
    light: slider({ label: P("light"), min: 0.4, max: 1.6, step: 0.05, value: S.palette.light, fmt: pct, onChange: (v) => set("palette.light", v) }),
    shade: slider({ label: P("shade"), min: 0, max: 100, step: 5, value: S.shade, fmt: (v) => `${v} %`, onInput: (v) => set("shade", v) }),
    mix: slider({ label: P("mix"), min: 0, max: 1, step: 0.05, value: A.mix, fmt: pct, onInput: (v) => set("analysis.mix", v) }),
    band: select({ label: P("bands"), value: A.band, onChange: (v) => set("analysis.band", +v),
      options: [["0", P("continuous")], ...[25, 50, 100, 200].map((b) => [String(b), `${b} m`])] }),
    contour: select({ label: P("contours"), value: A.contour, onChange: (v) => set("analysis.contour", +v),
      options: [["0", P("off")], ...[1, 5, 10, 20, 50, 100].map((c) => [String(c), `${c} m`])] }),
    fade: check({ label: P("fade"), value: A.fade, onChange: (v) => set("analysis.fade", v) }),
    exag: slider({ label: P("height"), min: 1, max: 3, step: 0.1, value: S.exag, fmt: exagOut, onChange: (v) => set("exag", v) }),
    sun: slider({ label: P("sun_dir"), min: 0, max: 360, step: 5, value: S.sun, fmt: (v) => `${v}°`,
      onInput: (v) => { if (S.sunPlay.on) set("sunPlay.on", false); set("sun", v); } }),   // the hand pauses "Sonce v živo"
    sunSky: check({ label: P("sun_sky"), value: S.sunSky !== false, onChange: (v) => set("sunSky", v) }),
    sunPath: check({ label: P("sun_path"), value: !!S.sunPath, onChange: (v) => set("sunPath", v) }),
    fog: slider({ label: P("fog_amount"), min: 0, max: 200, step: 5, value: S.fog, fmt: (v) => (v === 0 ? P("fog_off") : `${v} %`), onInput: (v) => set("fog", v) }),
    opacity: slider({ label: P("terrain_opacity"), min: 0, max: 1, step: 0.05, value: S.terrainOpacity, fmt: pct, onInput: (v) => set("terrainOpacity", v) }),
    xray: check({ label: P("xray"), value: S.xray, onChange: (v) => set("xray", v) }),
  };
  const sunBox = buildSunPlay({ S, set, act, P });
  bands.append(C.band, h("span", { class: "t3-range" }, P("from"), " ", h0, " ", P("to"), " ", h1, " m ",
    h("button", { type: "button", title: P("fit_title"), onclick: () => act("fit") }, P("fit"))));
  const sec = (id, title, ...children) => {
    const box = fold({ title, open: sectionOpen(S.sections, id), onToggle: (v) => set(`sections.${id}`, v) }, ...children);
    box.dataset.sec = id;
    return box;
  };
  const label = (text) => h("div", { class: "t3-lab" }, text);
  const near = (id) => h("div", { class: "t3-docks", dataset: { near: id } });

  // a choice as a card: its colours, its name under them
  const card = (dataset, colours, name, title, onclick) => h("button", { type: "button", class: "t3-card", dataset, title, onclick },
    h("i", { style: `background:${colours}` }), h("span", {}, name));
  const mark = (b, on) => { b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); };
  // ---- relief colours: one card per palette
  const cards = Object.keys(PALETTES).map((id) => { const name = t(`terrain3d.palette.${id}`);
    return card({ pal: id }, paletteCss(id), shortName(name), name, () => { set("palette.name", id); paint(); }); });
  // ---- analysis: one card per kind
  const modeCards = Object.entries(MODE_PICTURES).map(([m, colours]) =>
    card({ mode: m }, colours, P(`mode_${m}`), P(`mode_tip_${m}`), () => { set("analysis.mode", m); el.refresh(); }));
  const analysisMore = h("div", { class: "t3-sub" }, C.mix, bands, legend);
  const exagRow = h("div", { class: "t3-row2" }, C.exag,
    h("button", { type: "button", class: "t3-mini", title: P("real"), onclick: () => { set("exag", 1); C.exag.set(1); } }, "↺"));

  const under = sec("under", P("under"), C.opacity, C.xray);
  under.classList.add("t3-under");
  const tabs = {
    terrain: h("div", { class: "t3-tab", dataset: { tab: "terrain" } },
      label(P("colours")), h("div", { class: "t3-cards" }, cards), C.relief, C.around, C.shade, exagRow,
      h("section", { class: "t3-box" }, label([P("analysis"), " ", h("small", {}, P("analysis_note"))]),
        h("div", { class: "t3-cards t3-modes" }, modeCards), analysisMore), C.contour, C.fade,
      sec("colours_more", P("colours_more"), C.hue, C.sat, C.light,
        h("button", { type: "button", class: "t3-mini", title: P("colours_reset_title"), onclick: () => {
          set("palette.hue", 0); set("palette.sat", 1); set("palette.light", 1);
          C.hue.set(0); C.sat.set(1); C.light.set(1);
        } }, P("colours_reset"))), under),
    env: h("div", { class: "t3-tab", dataset: { tab: "env" } },
      label(P("sun")), C.sun, C.sunSky, C.sunPath, sunBox, near("sun"),
      label(P("fog")), C.fog, h("small", { class: "note" }, P("fog_note")), near("fog")),
    show: h("div", { class: "t3-tab", dataset: { tab: "show" } }),
    under: h("div", { class: "t3-tab", dataset: { tab: "under" } }),
  };
  const tabBtns = Object.fromEntries(["terrain", "env", "show", "under"].map((id) =>
    [id, h("button", { type: "button", dataset: { tab: id }, onclick: () => showTab(id, true) }, P(`tab_${id}`))]));
  tabBtns.under.hidden = true;
  const el = h("aside", { class: "t3-panel", hidden: true },
    h("div", { class: "t3-head" }, h("b", {}, P("title")), h("button", { type: "button", class: "x", title: P("close"), onclick: () => act("panel", false) }, "×")),
    h("div", { class: "t3-tabs" }, Object.values(tabBtns)), ...Object.values(tabs));
  let current = tabOf(S.sections, false);

  function showTab(id, save = false) {
    if (tabBtns[id]?.hidden) id = "terrain";
    current = id;
    for (const [k, b] of Object.entries(tabBtns)) b.classList.toggle("on", k === id);
    for (const [k, body] of Object.entries(tabs)) body.hidden = k !== id;
    if (save) set("sections.tab", id);
  }

  function paint() {
    for (const c of cards) mark(c, c.dataset.pal === S.palette.name);
  }

  // ---- the camera bar: view mode, noclip, the whole area, low flight
  // (which of them are shown and where the row stands: Nastavitve → Kamera, shell/viewbars.js)
  const camBtn = (id, onclick, title = null) => h("button", { type: "button", dataset: { cam: id }, title, onclick }, t(`ui.cam.${id}`));
  const camBtns = { free: camBtn("free", () => act("mode", "free")), orbit: camBtn("orbit", () => act("mode", "orbit")) };
  const noclipBtn = camBtn("noclip", () => act("noclip", !noclipBtn.classList.contains("on")), P("noclip"));
  el.camBar = h("div", { class: "t3-cambar", id: "t3-cambar" }, camBtns.free, camBtns.orbit, noclipBtn,
    camBtn("overview", () => act("overview"), P("overview")), camBtn("low", () => act("low"), P("low")));

  el.refresh = (state = {}) => {
    const a = S.analysis;
    for (const c of modeCards) mark(c, c.dataset.mode === a.mode);
    analysisMore.hidden = a.mode === "none";
    C.mix.hidden = a.mode === "none";
    bands.hidden = a.mode !== "height";
    h0.value = a.h0; h1.value = a.h1;
    if (state.mode !== undefined) for (const [m, b] of Object.entries(camBtns)) b.classList.toggle("on", state.mode === m);
    if (state.noclip !== undefined) noclipBtn.classList.toggle("on", !!state.noclip);
    C.opacity.set(S.terrainOpacity);
    C.xray.set(S.xray);
    // Podzemlje: in its own tab with a mod's section, else at the end of Teren only while it is in use
    under.hidden = tabBtns.under.hidden && S.terrainOpacity >= 0.999 && !S.xray;
    sunBox.refresh();
    paint();
    clear(legend);
    if (a.mode === "height") legend.append(h("i", { class: "ramp", style: `background:${ramp}` }), h("span", {}, `${a.h0} m`), h("span", {}, `${a.h1} m`));
    const leg = a.mode === "slope" ? [SLOPE, "legend_slope"] : a.mode === "aspect" ? [ASPECT, "legend_aspect"] : null;
    if (leg) t.list(`terrain3d.panel.${leg[1]}`).forEach((txt, i) => legend.append(h("b", { style: `background:${leg[0][i]}` }, txt)));
  };
  el.setSunClock = (st) => {
    sunBox.show(st);
    if (st.live) C.sun.set(Math.round(st.azimuth));          // the slider shows where the real sun stands
  };
  // an extension's section (the mod Jame: "Jame"): in the tab Podzemlje, with ⛰ Prosojnost terena and Rentgen
  el.addSection = ({ id, title, children = [] }) => {
    const box = sec(id, title, ...children);
    box.classList.add("t3-sec-ext");
    tabs.under.append(box);
    if (tabBtns.under.hidden) {
      tabBtns.under.hidden = false;
      tabs.under.append(under);
      under.setOpen(true);
    }
    showTab(current);
    el.refresh();
    return box;
  };
  // a mod switched off (modview.js); the tab goes with the last section of the mods
  el.removeSection = (box) => {
    box.remove();
    if (tabs.under.querySelector(":scope > .t3-sec-ext")) return;
    tabBtns.under.hidden = true;
    tabs.terrain.insertBefore(under, tabs.terrain.querySelector(":scope > .t3-docks"));
    under.setOpen(sectionOpen(S.sections, "under"));
    if (current === "under") showTab("terrain", true); else showTab(current);
    el.refresh();
  };
  el.tab = (id) => tabs[id];
  // where a mod's tool goes (docks.js): under the part `id` of the tab, else at the tab's end
  el.dockPlace = (tab, id = "") => {
    const body = tabs[tab] || tabs.terrain;
    let box = [...body.children].find((c) => c.classList.contains("t3-docks") && c.dataset.near === id);
    if (!box) body.append(box = near(id));
    return box;
  };
  el.showTab = (id) => showTab(id, true);
  showTab(current);
  return el;
}
