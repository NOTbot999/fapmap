// How a marker's data is drawn: a line of big signs on top (what is obvious needs no words), rows of text under it, all of it readable and nothing behind a
// click (user 27. 12. 2026: »info za vse vrste markerjev na večje, tudi mode, vso dato«, »lahko tudi označiš samo z simboli«, »dodaj še legendo nekam«,
// »dodaj še opcijo texta za ljudi, ki ne znajo brati slik«). One drawing for the popup of the map, the pin of Slovenija 3D, first aid and the markers of mods;
// the meaning of the tags is in osmtags.js. A sign that says no is crossed out, so it does not hang on the colour; its word is there on hover, on a tap and
// for a screen reader, and always beside it with settings.ui.markWords.
//
// Contract:
//   tagList(h, {signs, rows, more}) -> the element (class "o-tags", web/shell/shell.css); »?« opens the legend in it, above the rows (it never covers the buttons)
//   signLegend(h) -> every sign with its word and its crossed-out meaning (from SIGNS of osmtags.js) + the switch;   legendBox(h, open?, onToggle?) -> the same, folded
//   wordsSwitch(h) -> "Simboli | Simboli in besedilo" (settings.ui.markWords, everywhere at once);   bindWords(state) once at the start (shell.js): sets it on the page now and at every change

import { SIGNS } from "./osmtags.js";
import { icon } from "../shell/icons.js";
import { t } from "./texts.js";

let state = { get: () => ({}), setSetting() {}, subscribe: () => () => {} };      // until bindWords: signs only
export function bindWords(s) {
  state = s;
  const paint = () => document.documentElement.classList.toggle("mark-words", !!s.get("settings")?.ui?.markWords);
  s.subscribe("settings", paint);
  paint();
}

const glyph = (h, name, no) => h("span", { class: `o-glyph${no ? " no" : ""}`, "aria-hidden": "true" }, name.startsWith("svg:") ? icon(name.slice(4)) : name);

function sign(h, s) {
  const word = s.note ? `${s.word}: ${s.note}` : s.word;
  return h("button", { type: "button", class: "o-sign", title: word, onclick: (e) => e.currentTarget.classList.toggle("say") },
    glyph(h, s.icon, s.no), s.note ? h("span", { class: "o-note", "aria-hidden": "true" }, s.note) : null, h("span", { class: "o-word" }, s.word), s.note ? h("span", { class: "o-read" }, `: ${s.note}`) : null);
}

export function wordsSwitch(h) {
  const on = () => !!state.get("settings").ui?.markWords;
  const set = (v) => { if (v !== on()) state.setSetting("ui", { ...(state.get("settings").ui || {}), markWords: v }); };
  const B = (v, text) => h("button", { type: "button", class: "ui-btn", dataset: { markWords: String(v) }, onclick: () => set(v) }, text);
  const both = [B(false, t("marks.signs")), B(true, t("marks.words"))], el = h("div", { class: "o-switch", role: "group", "aria-label": t("marks.switch") }, both);
  let seen = false;
  const paint = () => {
    if (el.isConnected) seen = true; else if (seen) { off(); return; }      // drawn anew by its owner
    for (const b of both) b.setAttribute("aria-pressed", String(b.dataset.markWords === String(on())));
  };
  const off = state.subscribe("settings", paint);
  paint();
  return el;
}

export function signLegend(h) {
  return h("div", { class: "o-legend" }, h("small", {}, t("marks.crossed")), wordsSwitch(h),
    h("ul", {}, SIGNS.filter((s, i) => SIGNS.findIndex((x) => x.icon === s.icon && x.yes === s.yes) === i).map((s) => h("li", {}, [[s.yes, false], [s.no, true]].filter(([w]) => w).map(([w, no]) => h("span", {}, glyph(h, s.icon, no), w))))));
}

export const legendBox = (h, open = false, onToggle = () => {}) => h("details", { class: "o-legend-box", open: open || null, ontoggle: (e) => onToggle(e.currentTarget.open) }, h("summary", {}, t("marks.legend")), signLegend(h));

export function tagList(h, { signs = [], rows = [], more = [] }) {
  const val = (r) => (r.href ? h("a", { href: r.href, ...(/^http/.test(r.href) ? { target: "_blank", rel: "noopener noreferrer" } : {}) }, r.value) : r.value);
  const row = (r) => h("div", { class: `o-row${r.none ? " none" : ""}` }, h("dt", {}, h("span", { class: "o-ico", "aria-hidden": "true" }, r.icon || ""), h("span", {}, r.label)), h("dd", {}, val(r)));
  let top = null;
  if (signs.length) {
    const open = h("button", { type: "button", class: "o-ask", title: t("marks.legend"), "aria-label": t("marks.legend"), "aria-expanded": "false", onclick: () => {
      const was = top.querySelector(".o-legend");
      if (was) was.remove(); else top.append(signLegend(h));
      open.setAttribute("aria-expanded", String(!was));
    } }, "?");
    top = h("div", { class: "o-top" }, h("div", { class: "o-signs" }, signs.map((s) => sign(h, s))), open);
  }
  return h("div", { class: "o-tags" }, top, h("dl", { class: "o-rows" }, [...rows, ...more].map(row)));
}
