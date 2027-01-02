// The three ways to see a list of mods in 🧩 Modi (user 27. 12. 2026: »opcija prestavljanja med mrezo, seznamom in karticami. na vseh menijih«):
//   grid = ▦ Mreža: small tiles, only the picture and the name, as many on the screen as fit; the switch and the buttons come up over the picture
//   list = ☰ Seznam: a row with everything        cards = ▣ Kartice: a big picture, the description, the numbers
// A tab only says what stands in an item (view.js: an entry); here it is drawn. The styles: library.css "the three views".
//
// Contract:
//   VIEWS = ["grid", "list", "cards"]; viewOf(saved, tab) -> the view of a tab: the chosen one, else as it was before (🌐 Repozitorij cards, the rest a list)
//   viewButtons({t, get, set, only?}) -> {el, paint()}   the three buttons (only: some of them); get() -> view, set(view)
//   drawItem(entry, view, {frame(it, size, seal), t}) -> <li>
//     entry = {it (the row, its picture), id, name, kind (text), colour, open(), cls, data ({} for dataset), sub (text), sw (the switch or null), acts [buttons],
//              place (below), tags [elements], desc (text), author, meta, note (cards), keep [elements that every view but the grid needs], more [elements of a row]}
//     place = {key: "none" | "off" | "on" | "gone" (facets.js placeOf), state (for dataset), text (when it says more than the name of the state), cls: "via" (through a collection) | "bad" (does not work), idle: switched on, but not running now, note: an element that says why}
//   placeSign(place, t) -> the small round sign of a state (the grid, the chips); placePill(place, t, cls) -> the sign with its words (the list, the cards, the page of a mod)
//   legend({t, get, set, go}) -> {el, paint(counts, away)}   the states above the list with their numbers: a click ticks the state in »Stanje« (get() -> Set, set([values])), again: all;
//     counts: Map(state -> n); away: {state: n} what this tab does not have, but another one does: go(state) leads there
//   listItem({cls, data, open}, ...children) -> <li> that a click and Enter open
//   arrows(list) -> listens on the <ul>: the arrow keys go from item to item

import { isNew } from "../shared/novo.js";
import { h } from "../shell/dom.js";

export const VIEWS = ["grid", "list", "cards"];
const ICON = { grid: "▦", list: "☰", cards: "▣" };
export const viewOf = (saved, tab) => (VIEWS.includes(saved?.[tab]) ? saved[tab] : tab === "browse" ? "cards" : "list");

export function viewButtons({ t, get, set, only = VIEWS }) {
  const all = only.map((v) => h("button", { type: "button", class: "l-view", dataset: { view: v }, title: t(`view.${v}_title`), "aria-label": t(`view.${v}`), onclick: () => { if (get() !== v) { set(v); paint(); } } },
    h("span", { "aria-hidden": "true" }, ICON[v]), h("span", { class: "l-view-name" }, t(`view.${v}`))));
  const paint = () => { for (const b of all) { const on = b.dataset.view === get(); b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); } };
  paint();
  return { el: h("div", { class: "l-views", role: "group", "aria-label": t("view.title") }, all), paint };
}

export function listItem({ cls, data, open, title }, ...children) {
  return h("li", { class: cls, dataset: data, tabindex: "0", title, onclick: open, onkeydown: (e) => { if (e.key === "Enter" && e.target === e.currentTarget) open(); } }, ...children);
}

// ------------------------------------------------------------------ the state of a mod: the same sign, colour and words everywhere (user 27. 12. 2026)
const SIGN = { none: "☁", off: "⬇", on: "✓", gone: "✕" };
const words = (p, t) => p.text || t(`place.${p.key}`), whole = (p, t) => [words(p, t), p.note?.textContent].filter(Boolean).join(", ");      // whole: with the note, where only the sign is drawn
const placeCls = (p) => `${p.key}${p.cls ? ` ${p.cls}` : ""}${p.idle ? " idle" : ""}`;
const sign = (p) => h("span", { class: "l-sign", "aria-hidden": "true" }, p.cls === "bad" ? "!" : SIGN[p.key]);
export const placeSign = (p, t) => h("span", { class: `l-place dot ${placeCls(p)}`, role: "img", "aria-label": whole(p, t), title: whole(p, t), dataset: { place: p.key } }, sign(p));
export const placePill = (p, t, cls = "") => h("span", { class: `l-place ${placeCls(p)}${cls ? ` ${cls}` : ""}`, title: p.text ? `${p.text}. ${t(`place.${p.key}_title`)}` : t(`place.${p.key}_title`), dataset: { place: p.key, state: p.state || p.key } }, sign(p), h("span", { class: "l-place-text" }, words(p, t)));

export function legend({ t, get, set, go }) {
  let led = "";                                                        // it led to another tab: there the same button has the focus again
  const all = ["none", "off", "on"].map((k) => {
    const n = h("b", {}), more = h("span", { "aria-hidden": "true" });
    return { k, n, more, b: h("button", { type: "button", class: `l-place l-key ${k}`, dataset: { legend: k }, onclick: () => {
      const b = all.find((x) => x.k === k);
      if (b.away) { led = k; go(k); } else set(get().has(k) && [...get()].length === 1 ? [] : [k]);
    } }, sign({ key: k }), h("span", {}, t(`place.${k}`)), n, more) };
  });
  const el = h("div", { class: "l-legend", role: "group", "aria-label": t("place.title") }, all.map((x) => x.b),
    h("span", { class: "l-signed muted small" }, h("span", { class: "l-signed-mark", "aria-hidden": "true" }, "✓"), t("place.signed")));
  return { el, paint(counts, away = {}) {
    el.hidden = false;
    for (const x of all) {
      const here = counts.get(x.k) || 0, on = get().has(x.k);
      x.away = !here && !on && !!away[x.k];
      x.n.textContent = String(x.away ? away[x.k] : here);
      x.more.textContent = x.away ? "→" : "";
      x.b.disabled = !here && !on && !x.away;
      x.b.classList.toggle("picked", on);
      x.b.setAttribute("aria-pressed", String(on));
      if (led === x.k) { led = ""; if (!document.activeElement || document.activeElement === document.body) x.b.focus({ preventScroll: true }); }
      x.b.title = `${t(`place.${x.k}_title`)} ${x.away ? t(x.k === "none" ? "place.to_repo" : "place.to_mine") : on ? t("place.click_all") : t("place.click")}`;
    }
  } };
}

const still = (cls, ...children) => h("div", { class: cls, onclick: (e) => e.stopPropagation() }, ...children);      // a click on a button does not open the mod
// "🗑 Odstrani" -> "🗑" with the whole text as its name
function small(b) {
  const text = b.textContent.trim(), first = text.split(" ")[0];
  if (first !== text && !/[\p{L}\p{N}]/u.test(first)) { b.textContent = first; b.setAttribute("aria-label", text); b.title = b.title ? `${text} – ${b.title}` : text; }
  return b;
}

// before the name, in its line: it covers neither the picture nor the state
const newSign = (e, t) => (isNew(e.it) ? [h("span", { class: "l-new", title: t("new.title") }, t("new.sign")), " "] : null);

export function drawItem(e, view, { frame, t }) {
  const p = e.place, lit = p.key === "on" && !p.idle && p.cls !== "bad", acts = e.acts.filter(Boolean), at = { cls: "", data: { id: e.id, ...e.data }, open: e.open };
  if (view === "grid") {
    const keys = acts.filter((b) => !b.dataset.newer), notes = acts.filter((b) => b.dataset.newer).map((b) => b.textContent);      // "needs a newer app": words, no button
    return listItem({ ...at, cls: `l-mini${lit ? " lit" : ""}${e.cls ? ` ${e.cls}` : ""}`, title: [e.name, e.kind, whole(p, t), ...notes].filter(Boolean).join(" · ") },
      h("div", { class: "l-mini-pic framed", style: `--k:${e.colour}` }, frame(e.it), placeSign(p, t)),
      h("div", { class: "l-mini-name" }, newSign(e, t), e.name),
      e.sw || keys.length ? still("l-mini-acts", e.sw, keys.map(small)) : null);
  }
  if (view === "cards") {
    return listItem({ ...at, cls: `l-tile${lit ? " have" : ""}${e.cls ? ` ${e.cls}` : ""}` },
      h("div", { class: "l-tile-top" }, h("span", { class: "l-tile-pic framed", style: `--k:${e.colour}` }, frame(e.it, null, .36)), placePill(p, t, "l-ribbon"), h("span", { class: "l-tile-type" }, e.kind)),
      h("div", { class: "l-tile-body" },
        h("div", { class: "l-tile-name" }, newSign(e, t), e.name),
        e.author ? h("div", { class: "l-tile-author muted small" }, e.author) : null,
        e.desc ? h("div", { class: "l-tile-what small" }, e.desc) : null,
        e.meta, e.note, e.tags.flat().some(Boolean) ? h("div", { class: "l-tags" }, e.tags) : null, e.keep,
        e.sw || acts.length ? still("l-tile-acts", e.sw, acts) : null));
  }
  return listItem({ ...at, cls: `l-item l-mrow${e.sw ? "" : " nosw"}${e.cls ? ` ${e.cls}` : ""}` },
    e.sw, h("span", { class: "l-thumb framed" }, frame(e.it, 46)),
    h("div", { class: "l-mrow-main" },
      h("div", {}, newSign(e, t), h("span", { class: "l-name" }, e.name), " ", h("small", { class: "muted" }, e.sub)),
      h("div", { class: "l-tags" }, placePill(p, t), e.tags),
      e.desc ? h("div", { class: "small l-what" }, e.desc) : null,
      e.meta, e.note, e.more, e.keep),
    still("l-row-acts", acts));
}

export function arrows(list) {
  list.addEventListener("keydown", (e) => {
    const li = e.target, step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!step || li.parentElement !== list || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const all = [...list.children].filter((x) => x.dataset.id), from = all.indexOf(li), sideways = e.key === "ArrowLeft" || e.key === "ArrowRight";
    let to = all[from + step];
    if (!sideways) {                                                    // the nearest one in the next line
      const box = li.getBoundingClientRect(), mid = box.left + box.width / 2;
      let line = null, best = Infinity;
      to = null;
      for (let i = from + step; all[i]; i += step) {
        const b = all[i].getBoundingClientRect();
        if (Math.abs(b.top - box.top) < 2) continue;
        if (line !== null && Math.abs(b.top - line) >= 2) break;
        line = b.top;
        const far = Math.abs(b.left + b.width / 2 - mid);
        if (far < best) { best = far; to = all[i]; }
      }
    }
    if (!to) return;
    e.preventDefault();
    to.focus();
  });
}
