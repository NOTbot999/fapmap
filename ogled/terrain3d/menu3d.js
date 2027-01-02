// The bottom 🧊 3D menu: Stavbe 3D, Mostovi, Predori (tunnels.js), Drevesa, "Lidar 0,5 m (CLSS) za drevesa in stavbe" (S.clss, phase 11
// piece 10 part B: real trees and measured building heights where the lidar is downloaded), "Višine stavb iz katastra
// (GURS)" (S.kataster, STATUS Q16: ridge heights from the real estate cadastre, fetched per tile, kataster3d.js),
// and the render distance in 5 steps. The two height sources (lidar CLSS, cadastre) with
// their notes sit in the folding sub-section "Natančne višine (lidar, kataster)", closed by default (S.sections.m3d_data,
// panelfold.js); the six switches and the range stay in sight. Under the range "🖥 Zmogljivost računalnika"
// (S.quality, quality.js: Šibek / Srednji / Močan / Zelo močan) with a one-line note of what the level sets, and a
// suggestion for this computer ("Predlagam: Šibek" + Uporabi) when it differs from the chosen level; never applied
// by itself.
// What mods add (Maketa, 🚂 Tiri, 🛣 Ceste, 🏗 Objekti iz modov, switches of code mods) stands under the four switches, marked
// 🧩 MOD (mods3d.js, user direction 2026-12-24; `mods` = its element).
// Contract: buildMenu3d({S, set, t, onOpen, mods}) -> element; RANGES[i] = {buildings: load radius m, lod: detail factor}
//   element.setClss(n)   n = downloaded CLSS sheets with nDMP: the switch's note says how many, or how to get some
//   element.setRange(i)  the range slider shows i (the quality level moved it)
//   element.setQuality(id)   the quality select and its note show level id
//   element.setSuggestion(id)   the level suggested for this computer (null: none)
//   element.setKataster(text)   the cadastre switch's note (statusText of kataster3d.js)
//   onOpen()             the menu was opened (the page refreshes the cadastre note)

import { h } from "../shell/dom.js";
import { check, fold, select, slider } from "./ui.js";
import { sectionOpen } from "./panelfold.js";
import { QUALITY_IDS, qualityOf } from "./quality.js";
import { FAR_BG, FAR_BG_MAX } from "./farforest.js";

export const RANGES = [{ buildings: 1500, lod: 1.6 }, { buildings: 2500, lod: 1.9 }, { buildings: 3500, lod: 2.2 },
  { buildings: 5000, lod: 2.7 }, { buildings: 7000, lod: 3.2 }];

export function buildMenu3d({ S, set, t, onOpen = null, inline = false, mods = null, onLidar = null }) {
  const M = (k) => t(`terrain3d.menu3d.${k}`), names = t.list("terrain3d.menu3d.ranges");
  const val = h("b", {}, names[S.range] || "");
  const range = h("input", { type: "range", min: 0, max: RANGES.length - 1, step: 1, value: S.range });
  range.addEventListener("input", () => { val.textContent = names[+range.value]; set("range", +range.value); });
  const count = h("i", {});
  const clssNote = h("small", { class: "note t3-clss-note" }, M("clss_none"));
  const clss = check({ label: ["📡 ", M("clss"), " ", h("small", {}, M("clss_sub"))], value: S.clss !== false,
    onChange: (v) => set("clss", v) });
  clss.classList.add("t3-clss");
  const lidarBtn = onLidar ? h("button", { type: "button", id: "t3-lidar", title: M("lidar_tip"), onclick: () => onLidar() }, M("lidar_open")) : null;
  const katNote = h("small", { class: "note t3-kataster-note" }, "");
  const kat = check({ label: ["🏢 ", M("kataster"), " ", h("small", {}, M("kataster_sub"))], value: S.kataster !== false,
    onChange: (v) => set("kataster", v) });
  kat.classList.add("t3-kataster");
  const katLic = h("small", { class: "note t3-kataster-lic" }, M("kataster_licence"));
  const qName = (id) => M(`quality_${id}`);
  const qNote = h("small", { class: "note t3-quality-note" }, "");
  const qual = select({ label: ["🖥 ", M("quality")], options: QUALITY_IDS.map((id) => [id, qName(id)]),
    value: QUALITY_IDS.includes(S.quality) ? S.quality : "medium",
    onChange: (v) => set("quality", v) });
  qual.classList.add("t3-quality");
  let suggested = null;
  const sugText = h("span", {}, "");
  const sugBtn = h("button", { type: "button", class: "t3-quality-use", onclick: () => { if (suggested) set("quality", suggested); } },
    M("quality_use"));
  const sug = h("small", { class: "note t3-quality-suggest", hidden: true }, "💡 ", sugText, " ", sugBtn);
  // 🌲 Daljni gozd (farforest.js): blocks of forest past the trees, up to this distance; 0 = off
  const farForest = slider({ label: ["🌲 ", M("far_forest"), " "], min: 0, max: FAR_BG_MAX, step: 500,
    value: Number.isFinite(S.farForest) ? S.farForest : FAR_BG,
    fmt: (v) => (v ? t("terrain3d.menu3d.far_forest_km", { km: (v / 1000).toLocaleString("sl-SI") }) : M("far_forest_off")),
    onChange: (v) => set("farForest", v) });
  farForest.classList.add("t3-far-forest");
  const switchKeys = ["buildings", "bridges", "tunnels", "trees"];
  const boxes = {};
  const box = (key, label, sub) => (boxes[key] = boxRaw(key, label, sub));
  const boxRaw = (key, label, sub) => check({ label: h("span", { class: "t3-swlab" }, label, h("small", {}, sub)), value: S[key], onChange: (v) => {
    set(key, v);
    paint();
  } });
  const menu = h("div", { class: `t3-menu3d${inline ? " t3-inline" : ""}`, hidden: !inline },
    inline ? null : h("div", { class: "t" }, M("title")),
    box("buildings", ["🏠 ", M("buildings")], M("buildings_sub")),
    box("bridges", ["🌉 ", M("bridges")], M("bridges_sub")),
    box("tunnels", ["🚇 ", M("tunnels")], M("tunnels_sub")),
    box("trees", ["🌲 ", M("trees")], M("trees_sub")),
    mods,
    fold({ title: M("data"), open: sectionOpen(S.sections, "m3d_data"), onToggle: (v) => set("sections.m3d_data", v) },
      clss, clssNote, lidarBtn, kat, katNote, katLic),
    h("div", { class: "t" }, M("range"), " ", val), range, h("small", { class: "note" }, M("range_note")),
    qual, qNote, sug, farForest, h("small", { class: "note" }, M("far_forest_note")));
  const btn = h("button", { type: "button", class: "t3-3dbtn", "aria-expanded": "false",
    onclick: () => {
      menu.hidden = !menu.hidden;
      btn.setAttribute("aria-expanded", String(!menu.hidden));
      if (!menu.hidden) onOpen?.();
    } }, "🧊 ", M("button"), " ", count);
  const paint = () => {
    const keys = switchKeys, n = keys.filter((k) => S[k]).length;
    count.textContent = `${n}/${keys.length}`;
    btn.classList.toggle("on", n > 0);
  };
  paint();
  // inline (2026-12-19): the menu's content is the tab 🏗 Prikaz of the ⛰ 3D teren panel, no button, never hidden
  const el = inline ? menu : h("div", { class: "t3-menu3d-wrap" }, menu, btn);
  el.setClss = (n) => {
    clssNote.textContent = n ? t("terrain3d.menu3d.clss_some", { n }) : M("clss_none");
    clss.querySelector("input").disabled = !n;
  };
  el.setClss(0);
  el.setKataster = (text) => { katNote.textContent = text; };
  el.setRange = (i) => { range.value = i; val.textContent = names[i] || ""; };
  const paintSug = () => {
    const cur = QUALITY_IDS.includes(S.quality) ? S.quality : "medium";
    sug.hidden = !suggested || suggested === cur;
    sugText.textContent = suggested ? t("terrain3d.menu3d.quality_suggest", { name: qName(suggested) }) : "";
  };
  el.setQuality = (id) => {
    const q = qualityOf(id);
    qual.set(QUALITY_IDS.includes(id) ? id : "medium");
    qNote.textContent = t("terrain3d.menu3d.quality_note", { ratio: String(q.maxRatio).replace(".", ","),
      trees: (q.trees.far / 1000).toLocaleString("sl-SI"), load: Math.round(q.loadK * 100) });
    paintSug();
  };
  el.setSuggestion = (id) => { suggested = QUALITY_IDS.includes(id) ? id : null; paintSug(); };
  el.setQuality(S.quality);
  if (!inline) document.addEventListener("pointerdown", (e) => { if (!menu.hidden && !el.contains(e.target)) { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); } });
  return el;
}
