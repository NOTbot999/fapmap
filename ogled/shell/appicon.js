// ⚙ Nastavitve → Ikona aplikacije: the icon of the app changes at every start, or stays the one that is clicked (user 1. 1. 2027; app/core/appicon.py).
// A package without the folder ikone has no such icons: the server says "on": false and nothing is shown.
//
// Contract: iconPart({T, sw}) -> element (empty until the server has answered, and where there is nothing to choose)
import { h, clear } from "./dom.js";
import { api } from "../shared/api.js";
import { keepPlace } from "./keepplace.js";

let known = null;                                      // what the server said last: the settings are drawn again at every click

const wear = () => { const l = document.querySelector('link[rel="icon"]'); if (l) l.href = `/favicon.ico?${known.now}`; };      // the window shows it at once

export function iconPart({ T, sw }) {
  const el = h("div", { class: "ui-icons" });
  const set = async (mode) => {
    try { known = await api.put("/api/core/icon", { mode }); wear(); draw(); } catch (e) { el.append(h("div", { class: "ui-help", role: "alert" }, T("icon_failed", { error: e?.message || String(e) }))); }
  };
  const draw = () => keepPlace(el, paint);
  function paint() {
    clear(el);
    if (!known?.on) return;
    const change = known.mode === "change";
    el.append(h("div", { class: "ui-div" }), h("div", { class: "ui-slabel" }, T("icon_title")), h("div", { class: "ui-help" }, T("icon_help")),
      h("div", { class: `ui-row${change ? "" : " off"}` }, h("span", { class: "grow" }, T("icon_change")),
        sw(change, { id: "ui-icon-change", "aria-label": T("icon_change"), onclick: () => set(change ? known.now : "change") })),
      h("div", { class: "ui-help" }, T("icon_pick")),
      h("div", { class: "ui-glows ui-appicons", role: "radiogroup", "aria-label": T("icon_title") }, known.items.map(({ id, name }) =>
        h("button", { type: "button", class: `ui-glow${known.mode === id ? " on" : ""}`, role: "radio", "aria-checked": String(known.mode === id), dataset: { appicon: id }, title: name, onclick: () => set(id) },
          h("img", { src: `/api/core/icon/${id}.ico`, alt: "", width: 48, height: 48 }), h("span", {}, name)))));
  }
  draw();
  if (!known) api.get("/api/core/icon").then((r) => { known = r; draw(); }).catch(() => {});
  return el;
}
