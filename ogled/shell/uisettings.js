// The shared part of Nastavitve, drawn like "Nastavitve karte" of FAP MAP 2.0 (user direction 2026-12-11, the parts
// circled blue in posnetki/2026-12-11_meni_2_0_vzor.webp): Pogledi (the view pill), Gumbi na zaslonu (drag to order,
// switch to show, "Ponastavi položaj"), first of all Velikost besedila in menijev (uisize.js), Velikost gumbov, and Videz (see-through and blur for the buttons and for the
// tools, menus and panels; neon underglow). Used by the map's settings panel (web/map/settings.js) and by the settings
// panel of Slovenija 3D (openSettingsPanel here).
//
// Contract:
//   (Pogledi and Kamera: which rows of buttons and which of their buttons are shown, viewbars.js)
//   renderUiSettings(el, {fab, state, t, foot = true}) -> draws into el (again on every switch); sliders save while dragged. foot: false where more settings
//                         follow it: the line of update.js stands at the very end, the panel puts it there
//   redrawUiSettings()    the drawn ones once more, after something else changed the settings (guide.js)
//   openSettingsPanel({host, fab, state, t, id}) -> a floating dark panel on the left of host with the shared part;
//                                                   a second call closes it (returns null then)
//   moveInList(order, from, to) -> a new order (pure, tested)
//   guideUrl(view) -> the user's guide (web/vodic.html) at the part about that view (pure, tested)
//   openGuide(view)    the guide in its own window (the "📖 Navodila" button at the top of Nastavitve)

import { h, clear } from "./dom.js";
import { icon } from "./icons.js";
import { GLOWS, INKS, LOOK_DEFAULTS, cleanLook, lookVars } from "./look.js";
import { joins, scaleOf } from "./fab.js";
import { openWindows } from "./windows.js";
import { COLOURS, MODES, cleanBars } from "./barcolours.js";
import { wordsSwitch } from "../shared/markinfo.js";
import { boxOf, pointOf, scrollBack, sizeControls } from "./uisize.js";

import { VIEWS } from "./views.js";
import { CAMS, barState, camTop, flipBar, flipButton } from "./viewbars.js";
import { openTour } from "./guide.js";
import { iconPart } from "./appicon.js";
import { updateCard } from "./update.js";
import { keepPlace } from "./keepplace.js";
import { has } from "../shared/texts.js";
import { modBadge } from "../shared/modplaces.js";

// core + extension views; a switched-off extension's views are not offered (they are not in the bar either)
const pillViews = () => VIEWS.filter((v) => v.id !== "map" && v.id !== "info").map((v) => v.id);

export function moveInList(order, from, to) {
  const o = [...order];
  const [x] = o.splice(from, 1);
  o.splice(Math.max(0, Math.min(o.length, to)), 0, x);
  return o;
}

// the user's guide (user request 2026-12-13: "navodila v nastavitve, gumb ki bo odpru ta text"), at the part about
// the view the user is in
const GUIDE_PART = { map: "zemljevid", "3d": "slo3d", caves: "jame", builder: "graditelj", library: "knjiznica", info: "info" };
export function guideUrl(view) {
  const part = GUIDE_PART[view];
  return part ? `/vodic.html#${part}` : "/vodic.html";
}

export function openGuide(view) {
  const w = window.open(guideUrl(view), "fapmap-vodic");
  if (w) { try { w.focus(); } catch { /* another window's focus */ } return; }
  const a = h("a", { href: guideUrl(view), target: "_blank", rel: "noopener" });   // a blocked pop-up: a plain link
  document.body.append(a);
  a.click();
  a.remove();
}

const sw = (on, attrs) => h("button", { type: "button", class: `ui-switch${on ? " on" : ""}`, role: "switch", "aria-checked": String(on), ...attrs }, h("span"));

const drawn = new Map();                      // el -> draws it again
export function redrawUiSettings() {
  for (const [el, again] of [...drawn]) if (el.isConnected) again();
}

joins.stretched = redrawUiSettings;

export function renderUiSettings(el, { fab, state, t, foot = true }) {
  const T = (k, v) => t(`ui.${k}`, v);
  const S = () => state.get("settings");
  const UI = () => ({ hiddenViews: [], ...(S().ui || {}) });
  const setUi = (patch) => state.setSetting("ui", { ...UI(), ...patch });
  const again = () => renderUiSettings(el, { fab, state, t, foot });
  for (const x of [...drawn.keys()]) if (!x.isConnected) drawn.delete(x);
  drawn.set(el, again);
  const ui = UI(), look = cleanLook(ui.look);

  const slider = (key, min, max, unit, value, save) => {
    const out = h("b", { class: "ui-val" }, `${value}${unit}`);
    const input = h("input", { type: "range", min, max, step: 1, value, dataset: { uiRange: key },
      oninput: (e) => { out.textContent = `${e.target.value}${unit}`; save(+e.target.value); } });
    return [h("div", { class: "ui-srow" }, h("span", { class: "ui-label" }, T(`r_${key}`)), out), input,
      h("div", { class: "ui-minmax" }, h("span", {}, `${min}${unit}`), h("span", {}, `${max}${unit}`))];
  };
  const setLook = (patch) => setUi({ look: { ...cleanLook(UI().look), ...patch } });

  // ---- Velikost besedila in menijev (the same as behind the button Aa)
  const size = [h("div", { class: "ui-slabel" }, T("size_title")), h("div", { class: "ui-help" }, T("size_help")),
    sizeControls({ state, t, moved: scrollBack }), h("div", { class: "ui-div" }),
    h("div", { class: "ui-slabel" }, t("marks.switch")), h("div", { class: "ui-help" }, t("marks.help")), wordsSwitch(h), h("div", { class: "ui-div" })];

  // ---- Navodila (the user's guide, web/vodic.html, with pictures of every view)
  const guide = [
    h("div", { class: "ui-slabel" }, T("guide_title")),
    h("div", { class: "ui-srow ui-guide" }, h("span", { class: "ui-help grow" }, T("guide_help")),
      h("button", { type: "button", class: "ui-btn", id: "ui-guide", onclick: () => openGuide(state.get("view")) },
        icon("book"), " ", T("guide_open"))),
    h("div", { class: "ui-srow ui-guide" }, h("span", { class: "ui-help grow" }, T("tour_help")),
      h("button", { type: "button", class: "ui-btn", id: "ui-tour", onclick: () => openTour({ state, t }) }, T("tour_open"))),
    h("div", { class: "ui-div" }),
  ];

  // ---- Pogledi (the pill) and Kamera (the row of Slovenija 3D): the same rows for both (viewbars.js)
  const barPart = ({ bar, id, sign, title, help, show, items, more = [] }) => {
    const { off, hidden } = barState(ui, bar);
    return [
      h("div", { class: "ui-slabel" }, title),
      h("div", { class: "ui-help" }, help),
      h("div", { class: `ui-row${off ? " off" : ""}` }, icon(sign), h("span", { class: "grow" }, show),
        sw(!off, { id, "aria-label": show, onclick: () => { setUi(flipBar(UI(), bar)); again(); } })),
      ...more,
      ...items.map(({ id: x, name, data }) => h("div", { class: `ui-row${hidden.has(x) ? " off" : ""}` }, h("span", { class: "grow" }, name),
        sw(!hidden.has(x), { dataset: data, "aria-label": name, onclick: () => { setUi(flipButton(UI(), bar, x)); again(); } }))),
    ];
  };
  const viewLabel = (v) => { const label = VIEWS.find((x) => x.id === v)?.label; return label && !has(`views.${v}`) ? label : t(`views.${v}`); };
  const views = [
    ...barPart({ bar: "views", id: "ui-pill-show", sign: "views", title: T("views_title"), help: T("views_help"), show: T("pill_show"),
      items: pillViews().map((v) => ({ id: v, name: viewLabel(v), data: { uiView: v } })) }),
    h("div", { class: "ui-div" }),
    ...barPart({ bar: "cam", id: "ui-cam-show", sign: "eye", title: T("cam_title"), help: T("cam_help"), show: T("cam_show"),
      items: CAMS.map((c) => ({ id: c, name: T(`cam.${c}`), data: { uiCam: c } })),
      more: [h("div", { class: `ui-row${camTop(ui) ? "" : " off"}` }, icon("side_top"), h("span", { class: "grow" }, T("cam_top")),
        sw(camTop(ui), { id: "ui-cam-top", "aria-label": T("cam_top"), onclick: () => { setUi({ camTop: !camTop(UI()) }); again(); } }))] }),
  ];

  // ---- Na zaslonu: the button F11 (f11.js; also on a phone over the whole screen) and the line with the coordinates (map, Slovenija 3D); body.no-f11, body.no-coords (shell.js)
  const shownRow = (key, id, name, help) => [
    h("div", { class: `ui-row${ui[key] ? " off" : ""}` }, h("span", { class: "grow" }, name),
      sw(!ui[key], { id, "aria-label": name, onclick: () => { setUi({ [key]: !UI()[key] }); again(); } })),
    h("div", { class: "ui-help" }, help)];
  const screen = [h("div", { class: "ui-div" }), h("div", { class: "ui-slabel" }, T("screen_title")),
    ...shownRow("f11Hidden", "ui-f11-show", T("screen_f11"), T("screen_f11_help")),
    ...shownRow("coordsHidden", "ui-coords-show", T("screen_coords"), T("screen_coords_help"))];

  // ---- Gumbi na zaslonu
  let buttons = [];
  if (fab) {
    const list = h("div", { class: "ui-btnlist" }, fab.list().map((b) => h("div", { class: `ui-row${b.visible ? "" : " off"}`, dataset: { id: b.id } },
      h("span", { class: "ui-grip", dataset: { grip: "1" }, title: T("drag") }, icon("grip")),
      b.icon ? icon(b.icon) : h("span", { class: "ui-emoji" }, b.text || "•"),
      h("span", { class: "grow" }, b.label, b.mod ? [" ", modBadge()] : ""),
      sw(b.visible, { dataset: { uiBtn: b.id }, onclick: () => { fab.toggleHidden(b.id); again(); } }))));
    enableReorder(list, (order) => fab.setOrder(order));
    const vOn = fab.viewsShown();                  // the views button: always right under the gear, not dragged
    const viewsRow = h("div", { class: `ui-row ui-fixed${vOn ? "" : " off"}` },
      h("span", { class: "ui-grip ui-nogrip" }), icon("views"), h("span", { class: "grow" }, T("views_btn_row")),
      sw(vOn, { dataset: { uiBtn: "views" }, onclick: () => { fab.toggleHidden("views"); again(); } }));
    buttons = [
      h("div", { class: "ui-div" }),
      h("div", { class: "ui-slabel" }, T("buttons_title")),
      h("div", { class: "ui-help" }, T("buttons_help")),
      viewsRow,
      list,
      h("div", { class: "ui-srow ui-reset" }, h("span", { class: "ui-help grow" }, T("move_help")),
        h("button", { type: "button", class: "ui-btn", id: "ui-fab-reset", disabled: !fab.isMoved(), onclick: () => { fab.dock(null); fab.resetPos(); again(); } },
          icon("rotateCcw"), " ", T("reset_pos"))),
      h("div", { class: "ui-srow ui-edges", role: "group", "aria-label": T("edge") }, h("span", { class: "grow" }, T("edge")),
        ["left", "right", "top", "bottom"].map((side) => { const on = fab.edge?.() === side; return h("button", { type: "button", class: `ui-btn${on ? " on" : ""}`, title: T(`edge_${side}`), "aria-label": T(`edge_${side}`),
          "aria-pressed": String(on), dataset: { edge: side }, onclick: () => { fab.dock(on ? null : side); again(); } }, icon(`side_${side}`)); })),
      fab.setLines ? h("div", { class: "ui-srow ui-lines", role: "group", "aria-label": T("lines") }, h("span", { class: "grow" }, T("lines")),
        [[-1, "−", "less"], [1, "+", "more"]].map(([by, sign, k]) => h("button", { type: "button", class: "ui-btn", title: T(`lines_${k}`), "aria-label": T(`lines_${k}`), dataset: { lines: k },
          disabled: by < 0 ? fab.lines() <= 1 : fab.lines() >= fab.mostLines(), onclick: () => { fab.setLines(fab.lines() + by); again(); } }, sign)).toSpliced(1, 0, h("b", { class: "ui-val" }, String(fab.lines())))) : "",
    ];
  }

  // ---- Velikost gumbov
  const scale = [h("div", { class: "ui-div" }),
    ...slider("scale", 50, 300, "%", scaleOf(S()), (v) => setUi({ buttonScale: v }))];

  // ---- Videz
  const glows = h("div", { class: "ui-glows", role: "radiogroup", "aria-label": T("glow") }, Object.entries(GLOWS).map(([k, c]) =>
    h("button", { type: "button", class: `ui-glow${look.glow === k ? " on" : ""}`, role: "radio", "aria-checked": String(look.glow === k),
      dataset: { glow: k }, title: T(`glow_${k}`), style: c ? `--g:${c}` : null,
      onclick: () => { setLook({ glow: k }); again(); } }, h("i"), h("span", {}, T(`glow_${k}`)))));
  const fills = h("div", { class: "ui-glows", role: "radiogroup", "aria-label": T("fill") }, Object.entries(GLOWS).map(([k, c]) =>
    h("button", { type: "button", class: `ui-glow ui-fill${look.fill === k ? " on" : ""}`, role: "radio", "aria-checked": String(look.fill === k),
      dataset: { fill: k }, title: T(`glow_${k}`), style: c ? `--g:${c}` : null,
      onclick: () => { setLook({ fill: k }); again(); } }, h("i"), h("span", {}, T(`glow_${k}`)))));
  const inks = h("div", { class: "ui-glows ui-inks", role: "radiogroup", "aria-label": T("ink") }, INKS.map((k) => {
    const v = lookVars({ ...look, ink: k });
    return h("button", { type: "button", class: `ui-glow${look.ink === k ? " on" : ""}`, role: "radio", "aria-checked": String(look.ink === k),
      dataset: { ink: k }, onclick: () => { setLook({ ink: k }); again(); } },
    h("b", { style: `background:${v["--look-active"]};color:${v["--look-active-fg"]}` }, "Abc"), h("span", {}, T(`ink_${k}`)));
  }));
  const lookPart = [
    h("div", { class: "ui-div" }),
    h("div", { class: "ui-slabel" }, T("look_title")),
    h("div", { class: "ui-help" }, T("look_help")),
    h("div", { class: "ui-sub" }, T("look_buttons")),
    ...slider("btnOpacity", 30, 100, "%", look.btnOpacity, (v) => setLook({ btnOpacity: v })),
    ...slider("btnBlur", 0, 20, " px", look.btnBlur, (v) => setLook({ btnBlur: v })),
    h("div", { class: "ui-sub" }, T("look_panels")),
    ...slider("panelOpacity", 30, 100, "%", look.panelOpacity, (v) => setLook({ panelOpacity: v })),
    ...slider("panelBlur", 0, 20, " px", look.panelBlur, (v) => setLook({ panelBlur: v })),
    h("div", { class: "ui-sub" }, T("glow")),
    glows,
    h("div", { class: "ui-sub" }, T("fill")),
    h("div", { class: "ui-help" }, T("fill_help")),
    fills,
    h("div", { class: "ui-sub" }, T("ink")),
    h("div", { class: "ui-help" }, T("ink_help")),
    inks,
    h("div", { class: "ui-srow" }, h("span", { class: "grow" }),
      h("button", { type: "button", class: "ui-btn", id: "ui-look-reset", onclick: () => { setUi({ look: { ...LOOK_DEFAULTS } }); again(); } },
        icon("rotateCcw"), " ", T("look_reset"))),
  ];

  // ---- Okna (windows.js)
  const wins = openWindows(), view = state.get("view");
  const windowsPart = wins ? [
    h("div", { class: "ui-div" }),
    h("div", { class: "ui-slabel" }, t("windows.title")),
    h("div", { class: "ui-help" }, t("windows.set_help")),
    h("div", { class: `ui-row${wins.isOne(view) ? "" : " off"}` }, h("span", { class: "grow" }, t("windows.one")),
      sw(wins.isOne(view), { id: "ui-windows-one", onclick: () => { wins.setOne(view, !wins.isOne(view)); again(); } })),
    h("div", { class: "ui-sub" }, t("windows.bars")),
    h("div", { class: "ui-help" }, t("windows.bars_help")),
    h("div", { class: "ui-glows ui-bars", role: "radiogroup", "aria-label": t("windows.bars") }, MODES.map((k) => {
      const now = cleanBars(UI().bars), on = now.mode === k;
      return h("button", { type: "button", class: `ui-glow${on ? " on" : ""}`, role: "radio", "aria-checked": String(on), dataset: { bars: k }, onclick: () => { setUi({ bars: { ...cleanBars(UI().bars), mode: k } }); again(); } },
        h("b", { "aria-hidden": "true" }, (COLOURS[k] || ["#374151"]).slice(0, 4).map((c) => h("span", { style: `background:${c}` }))), h("span", {}, t(`windows.bars_${k}`)));
    })),
    h("div", { class: "ui-srow" }, h("span", { class: "grow" }),
      h("button", { type: "button", class: "ui-btn", id: "ui-windows-reset", onclick: () => { wins.resetAll(); again(); } },
        icon("rotateCcw"), " ", t("windows.reset_all"))),
  ] : [];

  const draw = () => clear(el).append(h("div", { class: "ui-set" }, updateCard("top"), ...size, ...guide, ...views, ...screen, ...buttons, ...scale, ...windowsPart, ...lookPart, iconPart({ T, sw }), foot ? updateCard("foot") : ""));
  keepPlace(el, draw);
}

// Pointer-based drag to reorder (works with touch, as in 2.0)
function enableReorder(list, onDone) {
  let drag = null;
  const rows = () => [...list.querySelectorAll(":scope > .ui-row")];
  list.addEventListener("pointerdown", (e) => {
    const grip = e.target.closest("[data-grip]");
    if (!grip) return;
    e.preventDefault();
    const row = grip.closest(".ui-row");
    try { grip.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
    drag = { row, startY: pointOf(e, row).y, moved: false };
    row.classList.add("dragging");
  });
  list.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const all = rows(), y = pointOf(e, drag.row).y;
    drag.row.style.transform = `translateY(${y - drag.startY}px)`;
    const top = boxOf(drag.row).top, mid = top + drag.row.offsetHeight / 2;
    const i = all.indexOf(drag.row), prev = all[i - 1], next = all[i + 1];
    const centre = (r) => { const b = boxOf(r); return b.top + b.height / 2; };
    let moved = false;
    if (prev && mid < centre(prev)) { prev.before(drag.row); moved = true; }
    else if (next && mid > centre(next)) { next.after(drag.row); moved = true; }
    if (moved) {
      drag.moved = true;
      drag.row.style.transform = "";
      const off = top - boxOf(drag.row).top;
      drag.row.style.transform = `translateY(${off}px)`;
      drag.startY = y - off;
    }
  });
  const end = () => {
    if (!drag) return;
    drag.row.classList.remove("dragging");
    drag.row.style.transform = "";
    const moved = drag.moved;
    drag = null;
    if (moved) onDone(rows().map((r) => r.dataset.id));
  };
  list.addEventListener("pointerup", end);
  list.addEventListener("pointercancel", end);
}

const openPanels = new Map();

export function openSettingsPanel({ host, fab, state, t, id = "ui-settings" }) {
  const old = openPanels.get(id);
  if (old?.isConnected) { old.remove(); openPanels.delete(id); fab?.setOn("settings", false); return null; }
  const body = h("div", { class: "ui-panel-body" });
  const close = () => { panel.remove(); openPanels.delete(id); fab?.setOn("settings", false); };
  const panel = h("div", { class: "ui-panel", id },
    h("div", { class: "ui-panel-head" }, h("b", {}, t("ui.settings")),
      h("button", { type: "button", class: "ui-x", title: t("ui.close"), "aria-label": t("ui.close"), onclick: close }, icon("x"))),
    body);
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  renderUiSettings(body, { fab, state, t });
  host.append(panel);
  openPanels.set(id, panel);
  fab?.setOn("settings", true);
  return panel;
}
