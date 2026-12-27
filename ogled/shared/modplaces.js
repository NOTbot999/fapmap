// Where a mod's button goes (user 24. 12. 2026: »mode dodaj v already there tools/buttons, le označi zraven njih da so
// mod«): not into the column of buttons and not into a window of the mods, but as one line, marked 🧩 MOD, in the app's own
// window it belongs to. The line opens the mod's tool. The button itself can be switched on in Nastavitve → Gumbi na
// zaslonu (web/shell/fab.js). A mod with a panel that fits into the window takes addPanelTool (docks.js) instead.
//
// Contract:
//   placeOf("map" | "3d", id, asked?) -> on the map "layers" | "poi" (▤ Sloji, 📍 Markerji) or a panel ("search", "draw", "route" …);
//       in Slovenija 3D a tab of ⛰ 3D teren ("terrain", "env", "show"). asked = the button's own `in` / `tab`, or the mod's "place" in mod.json; a mod
//       nobody has placed goes among the tools (✏ Risanje in merjenje, 🏗 Prikaz); null: no line, the mod has its own section there
//   modBadge(title?) -> the small 🧩 MOD mark
//   modEntry(button, before?) -> the line: {id, text | icon, label, onClick}; before() is called first (closes a menu)

import { h } from "../shell/dom.js";
import { icon } from "../shell/icons.js";
import { plainLabel } from "../shell/fab.js";

const PLACES = {
  map: { navigacija: "column", "sledi-gpx": "column", "skupno-delo": "column", "lidar-orodja": "column",      // tools with a button of their own (web/map/toolmod.js)
    "moji-kraji": "poi", parcela: "layers", "voda-gasilci": "poi",
    // the mods with a fold (addPanelTool says it too; here for 🧩 Modi, which tells it also of a mod that is switched off; tests/test_docks.py)
    "baterija-do-vrha": "route", drevesa: "lidar", "gradnja-cest": "draw", "karta-splet": "draw", "na-sanke": "route", pregledano: "tracks", prerez: "draw",
    "razlika-terenov": "lidar", "strmi-travnik": "draw", tisk: "draw", tovornjak: "route", "umik-nevihta": "tracks", zdravje: "settings" },
  "3d": { "urejevalnik-3d": "terrain", peskovnik: "terrain", gladina: "terrain", kaplja: "terrain", reka: "terrain", "voda-teren": "terrain",
    "dezna-igra": "env", "geoloski-rentgen": "terrain", "gladke-ceste": "terrain", "gradnja-cest": "terrain", "nad-meglo": "env", "nocno-nebo": "env", pobocja: "terrain", "poplavni-scenarij": "terrain",
    razgled: "terrain", sence: "env", udar: "terrain", "zivali-v-gozdu": "env", "zvocna-pokrajina": "env", caves: null, jame: null, napoved: null, "napoved-jam": null },
};
const REST = { map: "draw", "3d": "show" };
// they only change how Slovenija 3D looks, or have their part in a panel: nothing to open with a click on the name (collections.js)
const NO_WINDOW = ["realisticna-slovenija", "promet-videz", "predmeti-3d", "napoved-jam"];
export const hasWindow = (row) => ["map", "terrain3d"].some((k) => (row?.hooks || []).includes(k)) && !NO_WINDOW.includes(row.id);

export const placeOf = (view, id, asked = "") => asked || (id in PLACES[view] ? PLACES[view][id] : REST[view]);

export const modBadge = (title = "Orodje iz moda (🧩 Modi)", text = "🧩 MOD") => h("span", { class: "menu-mod-badge", title }, text);

export function modEntry(b, before = null) {
  return h("button", { type: "button", class: "mod-entry", title: b.label, dataset: { modEntry: b.id },
    onclick: (e) => { before?.(); b.onClick?.(e); } },
  h("span", { class: "mod-entry-icon", "aria-hidden": "true" }, b.icon ? icon(b.icon) : b.text || "🧩"),
  h("span", { class: "mod-entry-name" }, plainLabel(b.label)), modBadge());
}
